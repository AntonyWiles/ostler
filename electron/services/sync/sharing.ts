/**
 * Sharing a project through a folder, and joining one from an invite
 * (docs/plans/integrations/shared-folder-sync.md, "Joining and catching up", S7c).
 *
 * The folder holds `share.json` (`{ formatVersion, shareId, projectId }`, not
 * secret), one `members/<member id>.ostlermember` per member, `snapshots/` and
 * `changes/`. A member file is a sealed envelope (envelope.ts) whose plain header
 * carries the member's public key; it is signed with that key and encrypted with
 * the project key, so only someone holding the invite can add a member
 * (decision 2: anyone with the invite is an editor).
 *
 * The invite is `ostler-invite:1:` plus base64url JSON `{ shareId, projectId,
 * projectKey }`. It is a secret: it goes to the clipboard, never to a log or the
 * renderer. This module only touches the database and the folder; the project's
 * entry in the config store (name, colour, no folder) is made by the caller from
 * what `joinShare` returns.
 */
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { newDeviceId } from '@shared/sync/clock'
import { newProjectKey } from './change-file'
import { openEnvelope, PROJECT_KEY_BYTES, sealEnvelope, type EnvelopeKind } from './envelope'
import { SyncTransportError, type SyncTransport } from './folder-transport'
import { type SnapshotProject } from './snapshot-file'
import { latestSnapshot, loadSnapshot, readSnapshotFile, writeSnapshot } from './snapshots'
import { identityKeys, projectKeyFor, storeProjectKey } from './sync-keys'
import { pullChanges, type PullResult } from './sync-runner'

export const SHARE_FORMAT_VERSION = 1
const INVITE_PREFIX = 'ostler-invite:1:'
const MEMBER_PATTERN = /^members\/([A-Za-z0-9-]+)\.ostlermember$/

export interface Invite {
  shareId: string
  projectId: string
  projectKey: Buffer
}

export interface MemberProblem {
  path: string
  reason: string
}

export interface JoinResult {
  projectId: string
  /** The project's own settings from the newest snapshot; null when it has none. */
  project: SnapshotProject | null
  pulled: PullResult
}

export class SharingError extends Error {
  constructor(
    readonly reason:
      'already-shared' | 'not-an-invite' | 'wrong-folder' | 'not-a-share-folder' | 'no-snapshot'
  ) {
    super(`Sharing refused: ${reason}`)
    this.name = 'SharingError'
  }
}

class MemberFileError extends Error {
  constructor(readonly reason: string) {
    super(`Member file refused: ${reason}`)
  }
}

const MEMBER_FILE: EnvelopeKind = {
  magic: Buffer.from('OSTLERMB', 'ascii'),
  version: 1,
  maxBytes: 64 * 1024,
  refuse: (reason) => {
    throw new MemberFileError(reason)
  }
}

interface MemberHeader {
  shareId: string
  memberId: string
  publicKey: string
}

/**
 * Starts sharing a project through `folder` (already opened as `transport`):
 * writes this PC's share, member and first snapshot, and returns the invite.
 */
export async function shareProject(
  db: Database.Database,
  transport: SyncTransport,
  projectId: string,
  options: { folder: string; memberName: string; project: SnapshotProject }
): Promise<string> {
  if (db.prepare('SELECT 1 FROM sync_shares WHERE project_id = @projectId').get({ projectId })) {
    throw new SharingError('already-shared')
  }
  if ((await transport.list('')).includes('share.json')) throw new SharingError('wrong-folder')

  const invite: Invite = { shareId: randomUUID(), projectId, projectKey: newProjectKey() }
  const memberId = randomUUID()
  insertShare(db, invite, options.folder, memberId)

  await transport.writeOnce(
    'share.json',
    Buffer.from(
      JSON.stringify({
        formatVersion: SHARE_FORMAT_VERSION,
        shareId: invite.shareId,
        projectId
      }),
      'utf8'
    )
  )
  await writeMember(db, transport, invite, memberId, options.memberName)
  await writeSnapshot(
    db,
    transport,
    projectId,
    { projectKey: invite.projectKey, privateKey: identityKeys(db).privateKey },
    options.project
  )
  return formatInvite(invite)
}

/** The invite for a project this PC shares; null when it isn't shared. A secret: never log it. */
export function inviteFor(db: Database.Database, projectId: string): string | null {
  const share = db
    .prepare('SELECT share_id FROM sync_shares WHERE project_id = @projectId')
    .get({ projectId }) as { share_id: string } | undefined
  const projectKey = projectKeyFor(db, projectId)
  if (!share || !projectKey) return null
  return formatInvite({ shareId: share.share_id, projectId, projectKey })
}

/**
 * Joins a shared project from an invite, through `folder` (already opened as
 * `transport`): adds this PC as a member, loads the newest snapshot and pulls.
 */
export async function joinShare(
  db: Database.Database,
  transport: SyncTransport,
  inviteText: string,
  options: { folder: string; memberName: string }
): Promise<JoinResult> {
  const invite = parseInvite(inviteText)
  const share = await readShareFile(transport)
  if (share.shareId !== invite.shareId || share.projectId !== invite.projectId) {
    throw new SharingError('wrong-folder')
  }
  if (
    db
      .prepare('SELECT 1 FROM sync_shares WHERE project_id = @projectId')
      .get({ projectId: invite.projectId })
  ) {
    throw new SharingError('already-shared')
  }

  const memberId = randomUUID()
  insertShare(db, invite, options.folder, memberId)
  await writeMember(db, transport, invite, memberId, options.memberName)
  await refreshMembers(db, transport, invite.shareId, invite.projectKey)

  const latest = await latestSnapshot(transport)
  if (!latest) throw new SharingError('no-snapshot')
  const snapshot = await readSnapshotFile(db, transport, invite.shareId, latest, invite.projectKey)
  loadSnapshot(db, invite.projectId, snapshot)
  const pulled = await pullChanges(db, transport, invite.projectId, {
    projectKey: invite.projectKey
  })
  return { projectId: invite.projectId, project: snapshot.project ?? null, pulled }
}

/**
 * Reads every member file and records the members in `sync_members`, so their
 * change files can be checked. Runs before every pull.
 */
export async function refreshMembers(
  db: Database.Database,
  transport: SyncTransport,
  shareId: string,
  projectKey: Buffer
): Promise<{ members: number; problems: MemberProblem[] }> {
  const upsert = db.prepare(
    `INSERT INTO sync_members (share_id, member_id, person_id, name, public_key, joined_at)
     VALUES (@shareId, @memberId, NULL, @name, @publicKey, @joinedAt)
     ON CONFLICT(share_id, member_id) DO UPDATE SET name = excluded.name, joined_at = excluded.joined_at
     WHERE sync_members.public_key = excluded.public_key`
  )
  const problems: MemberProblem[] = []
  let members = 0
  for (const relativePath of await transport.list('members')) {
    const match = MEMBER_PATTERN.exec(relativePath)
    if (!match) continue
    try {
      // A member file is signed with the key its own header names; the project key proves it is from a member.
      let named: MemberHeader | null = null
      const { header, payload } = openEnvelope(
        MEMBER_FILE,
        await transport.read(relativePath),
        { projectKey, publicKeyFor: () => named?.publicKey ?? null },
        (raw) => (named = parseMemberHeader(raw))
      )
      if (header.shareId !== shareId || header.memberId !== match[1]) {
        problems.push({ path: relativePath, reason: 'mismatch' })
        continue
      }
      const { name, joinedAt } = payload as { name?: unknown; joinedAt?: unknown }
      if (typeof name !== 'string' || typeof joinedAt !== 'number') {
        problems.push({ path: relativePath, reason: 'not-a-change-file' })
        continue
      }
      upsert.run({
        shareId,
        memberId: header.memberId,
        name,
        publicKey: header.publicKey,
        joinedAt
      })
      members++
    } catch (error) {
      if (error instanceof MemberFileError) {
        problems.push({ path: relativePath, reason: error.reason })
        continue
      }
      problems.push({ path: relativePath, reason: 'unreadable' })
    }
  }
  return { members, problems }
}

export function formatInvite(invite: Invite): string {
  return (
    INVITE_PREFIX +
    Buffer.from(
      JSON.stringify({
        shareId: invite.shareId,
        projectId: invite.projectId,
        projectKey: invite.projectKey.toString('base64')
      }),
      'utf8'
    ).toString('base64url')
  )
}

export function parseInvite(text: string): Invite {
  const trimmed = text.trim()
  if (!trimmed.startsWith(INVITE_PREFIX)) throw new SharingError('not-an-invite')
  let parsed: unknown
  try {
    parsed = JSON.parse(
      Buffer.from(trimmed.slice(INVITE_PREFIX.length), 'base64url').toString('utf8')
    )
  } catch {
    throw new SharingError('not-an-invite')
  }
  const { shareId, projectId, projectKey } = (parsed ?? {}) as Record<string, unknown>
  if (
    typeof shareId !== 'string' ||
    typeof projectId !== 'string' ||
    typeof projectKey !== 'string'
  ) {
    throw new SharingError('not-an-invite')
  }
  const key = Buffer.from(projectKey, 'base64')
  if (key.length !== PROJECT_KEY_BYTES) throw new SharingError('not-an-invite')
  return { shareId, projectId, projectKey: key }
}

/** `share.json` of a shared folder. */
export async function readShareFile(
  transport: SyncTransport
): Promise<{ shareId: string; projectId: string }> {
  let parsed: unknown
  try {
    parsed = JSON.parse((await transport.read('share.json')).toString('utf8'))
  } catch {
    throw new SharingError('not-a-share-folder')
  }
  const { formatVersion, shareId, projectId } = (parsed ?? {}) as Record<string, unknown>
  if (
    formatVersion !== SHARE_FORMAT_VERSION ||
    typeof shareId !== 'string' ||
    typeof projectId !== 'string'
  ) {
    throw new SharingError('not-a-share-folder')
  }
  return { shareId, projectId }
}

function insertShare(
  db: Database.Database,
  invite: Invite,
  folder: string,
  memberId: string
): void {
  db.transaction(() => {
    db.prepare(
      `INSERT INTO sync_shares (project_id, share_id, folder, member_id, device_id, format_version, created_at)
       VALUES (@projectId, @shareId, @folder, @memberId, @deviceId, @formatVersion, @createdAt)`
    ).run({
      projectId: invite.projectId,
      shareId: invite.shareId,
      folder,
      memberId,
      deviceId: newDeviceId(),
      formatVersion: SHARE_FORMAT_VERSION,
      createdAt: Date.now()
    })
    storeProjectKey(db, invite.projectId, invite.projectKey)
  })()
}

async function writeMember(
  db: Database.Database,
  transport: SyncTransport,
  invite: Invite,
  memberId: string,
  name: string
): Promise<void> {
  const identity = identityKeys(db)
  const joinedAt = Date.now()
  const bytes = sealEnvelope(
    MEMBER_FILE,
    { formatVersion: 1, shareId: invite.shareId, memberId, publicKey: identity.publicKey },
    { name, joinedAt },
    { projectKey: invite.projectKey, privateKey: identity.privateKey }
  )
  try {
    await transport.writeOnce(`members/${memberId}.ostlermember`, bytes)
  } catch (error) {
    if (!(error instanceof SyncTransportError && error.reason === 'exists')) throw error
  }
  db.prepare(
    `INSERT OR REPLACE INTO sync_members (share_id, member_id, person_id, name, public_key, joined_at)
     VALUES (@shareId, @memberId, NULL, @name, @publicKey, @joinedAt)`
  ).run({ shareId: invite.shareId, memberId, name, publicKey: identity.publicKey, joinedAt })
}

function parseMemberHeader(header: Record<string, unknown>): MemberHeader {
  if (
    header.formatVersion !== 1 ||
    typeof header.shareId !== 'string' ||
    typeof header.memberId !== 'string' ||
    typeof header.publicKey !== 'string'
  ) {
    throw new MemberFileError('not-a-change-file')
  }
  return { shareId: header.shareId, memberId: header.memberId, publicKey: header.publicKey }
}
