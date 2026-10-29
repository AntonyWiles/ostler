/**
 * Every project on every device (docs/plans/people-and-devices/overview.md, D17; prompt 11).
 *
 * The personal share keeps one sealed entry per shared project, `shares/<projectId>/<stamp>.ostlershare`,
 * with the invite that project is joined with, the project's folder (relative to the synced root that
 * holds the space, a hint only) or a sync server's address, and `removed` when the person deleted the
 * project or left its share. The newest stamp wins, as `records.ts` does. A device of the same person
 * reads the entries after it pulls the personal share and joins each share it does not have yet
 * (`SyncService`), so a project made on one PC is on the others.
 *
 * Every entry is a sealed envelope (`envelope.ts`) under the personal share's key, so only this
 * person's devices can read it. An invite is a secret: it is stored sealed with `sealSecret` in
 * `sync_shares.joined_invite` and never leaves the main process. This module reads and writes the
 * folder and the database only; the service decides which shares to publish, join or leave.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type Database from 'better-sqlite3'
import { localStamp } from './capture'
import { openEnvelope, sealEnvelope, type EnvelopeKind, type SyncFileRefusal } from './envelope'
import { SyncTransportError, type SyncTransport } from './folder-transport'
import { inviteFor, parseInvite, shareFileFrom } from './sharing'
import { PERSONAL_PROJECT_ID } from './synced-tables'
import { identityKeys, keyGenerationOf, projectKeyFor, projectKeyring } from './sync-keys'
import { openSecret, sealSecret } from '../../safe-storage'

/** The folder of the personal share's entries. */
export const SHARES_FOLDER = 'shares'
/** The folder the projects this person shares are made in, inside the space (`<root>/Ostler/Projects`). */
export const PROJECTS_FOLDER = 'Projects'

const ENTRY_PATTERN = /^shares\/([A-Za-z0-9-]+)\/([^/]+)\.ostlershare$/

export class ShareEntryError extends Error {
  constructor(readonly reason: SyncFileRefusal) {
    super(`Share entry refused: ${reason}`)
    this.name = 'ShareEntryError'
  }
}

export const SHARE_ENTRY_FILE: EnvelopeKind = {
  magic: Buffer.from('OSTLERSH', 'ascii'),
  version: 1,
  maxBytes: 256 * 1024,
  refuse: (reason) => {
    throw new ShareEntryError(reason)
  }
}

/** One project's entry, as the newest file for it says. */
export interface ShareEntry {
  projectId: string
  /** The invite the project's share is joined with (a secret; never shown or logged). */
  invite: string
  /** The folder relative to the synced root that holds the space, with `/` separators; null when none. */
  folderRelativeToRoot: string | null
  /** The sync server address the share is kept on; null for a folder. */
  location: string | null
  addedAt: number
  /** The person deleted the project or left its share: the other devices leave it and keep their copy. */
  removed: boolean
}

export interface ShareEntryProblem {
  path: string
  reason: string
}

interface EntryHeader {
  shareId: string
  memberId: string
  projectId: string
  stamp: string
}

/** A share this PC has, as the service describes it for publishing. */
export interface ShareToPublish {
  projectId: string
  /** The share's folder relative to the synced root that holds the space; null when it is elsewhere. */
  folderRelativeToRoot: string | null
  /** The sync server address the share is kept on; null for a folder. */
  location: string | null
}

/**
 * The invite to publish for a share this PC has: a fresh one when this PC's person is an Owner of
 * it (the key may have changed since it was joined), else the invite the share was joined with.
 * Null when neither is known.
 */
export function publishedInvite(db: Database.Database, projectId: string): string | null {
  const fresh = inviteFor(db, projectId, 'editor')
  if (fresh) return fresh
  const row = db
    .prepare('SELECT joined_invite FROM sync_shares WHERE project_id = @projectId')
    .get({ projectId }) as { joined_invite: string | null } | undefined
  return row?.joined_invite ? openSecret(row.joined_invite) : null
}

/** Stores the invite a share was joined with, sealed (`sync_shares.joined_invite`). */
export function rememberJoinedInvite(
  db: Database.Database,
  projectId: string,
  invite: string
): void {
  db.prepare(
    "UPDATE sync_shares SET joined_invite = @invite WHERE project_id = @projectId AND kind = 'project'"
  ).run({ invite: sealSecret(invite), projectId })
}

/** The folder relative to `root`, with `/` separators, when `folder` is inside it; else null. */
export function folderRelativeTo(root: string, folder: string): string | null {
  const relative = path.relative(root, folder)
  if (!relative || path.isAbsolute(relative) || relative.split(path.sep)[0] === '..') return null
  return relative.split(path.sep).join('/')
}

/** The name of a project's folder in `Projects/`: its name and the first eight characters of its id. */
export function projectFolderName(name: string, projectId: string): string {
  const clean =
    name
      .replace(/[<>:"/\\|?*]/g, '-')
      .trim()
      .replace(/[. ]+$/, '') || 'Project'
  return `${clean} (${projectId.slice(0, 8)})`
}

/**
 * A project's folder in `Projects/`: its name and the first eight characters of its id. A folder
 * already there gets " 2", " 3", … after the name, so nothing is ever written into another folder.
 */
export function pickProjectFolder(projectsFolder: string, name: string, projectId: string): string {
  const base = projectFolderName(name, projectId)
  let candidate = path.join(projectsFolder, base)
  for (let copy = 2; fs.existsSync(candidate); copy++) {
    candidate = path.join(projectsFolder, `${base} ${copy}`)
  }
  return candidate
}

/**
 * Reads every entry in the personal share, keeping the newest per project. Entries whose seal does
 * not check, or whose writer is not a current device of this person, are reported and skipped.
 */
export async function readShareEntries(
  db: Database.Database,
  transport: SyncTransport
): Promise<{ entries: ShareEntry[]; problems: ShareEntryProblem[] }> {
  const personal = personalShareRow(db)
  const newest = new Map<string, { stamp: string; entry: ShareEntry }>()
  const problems: ShareEntryProblem[] = []
  if (!personal) return { entries: [], problems }
  const members = db.prepare(
    `SELECT public_key FROM sync_members
     WHERE share_id = @shareId AND member_id = @memberId AND removed_at IS NULL`
  )
  for (const relativePath of await transport.list(SHARES_FOLDER)) {
    const match = ENTRY_PATTERN.exec(relativePath)
    if (!match) continue
    try {
      const { header, payload } = openEnvelope(
        SHARE_ENTRY_FILE,
        await transport.read(relativePath),
        {
          projectKey: projectKeyring(db, PERSONAL_PROJECT_ID),
          publicKeyFor: (memberId) =>
            (
              members.get({ shareId: personal.share_id, memberId }) as
                { public_key: string } | undefined
            )?.public_key ?? null
        },
        parseEntryHeader
      )
      if (
        header.shareId !== personal.share_id ||
        header.projectId !== match[1] ||
        header.stamp !== match[2]
      ) {
        problems.push({ path: relativePath, reason: 'mismatch' })
        continue
      }
      const entry = entryOf(payload)
      if (!entry || entry.projectId !== match[1]) {
        problems.push({ path: relativePath, reason: 'not-a-change-file' })
        continue
      }
      const known = newest.get(entry.projectId)
      if (!known || header.stamp > known.stamp)
        newest.set(entry.projectId, { stamp: header.stamp, entry })
    } catch (error) {
      problems.push({
        path: relativePath,
        reason: error instanceof ShareEntryError ? error.reason : 'unreadable'
      })
    }
  }
  return { entries: [...newest.values()].map((value) => value.entry), problems }
}

/**
 * Writes this PC's entry for a share when it differs from `newest`, the newest entry the folder
 * holds for it (a new stamp, so the others read it as newer). Returns whether a file was written.
 * `removed: true` writes the marker that makes the others leave the share.
 */
export async function writeShareEntry(
  db: Database.Database,
  transport: SyncTransport,
  share: ShareToPublish,
  newest: ShareEntry | undefined,
  options: { removed: boolean; now?: number } = { removed: false }
): Promise<boolean> {
  const personal = personalShareRow(db)
  if (!personal) return false
  const invite = options.removed ? null : publishedInvite(db, share.projectId)
  if (!options.removed && !invite) return false
  const entry: ShareEntry = {
    projectId: share.projectId,
    invite: invite ?? '',
    folderRelativeToRoot: share.location ? null : share.folderRelativeToRoot,
    location: share.location,
    addedAt: options.now ?? Date.now(),
    removed: options.removed
  }
  if (newest && sameEntry(newest, entry)) return false

  const keys = {
    projectKey: projectKeyFor(db, PERSONAL_PROJECT_ID) as Buffer,
    keyGeneration: keyGenerationOf(db, PERSONAL_PROJECT_ID),
    privateKey: identityKeys(db).privateKey
  }
  const stamp = localStamp(personal.device_id)
  const bytes = sealEnvelope(
    SHARE_ENTRY_FILE,
    {
      formatVersion: 1,
      shareId: personal.share_id,
      memberId: personal.member_id,
      projectId: share.projectId,
      stamp
    },
    entry,
    keys
  )
  try {
    await transport.writeOnce(`${SHARES_FOLDER}/${share.projectId}/${stamp}.ostlershare`, bytes)
  } catch (error) {
    if (!(error instanceof SyncTransportError && error.reason === 'exists')) throw error
  }
  return true
}

/** Whether `folder` holds the `share.json` of `shareId`. Reads one small file; never throws. */
export function holdsShare(folder: string, shareId: string): boolean {
  try {
    const text = fs.readFileSync(path.join(folder, 'share.json'), 'utf8')
    return shareFileFrom(text)?.shareId === shareId
  } catch {
    return false
  }
}

/** The shareId an invite names, or null when the text is not an invite. */
export function inviteShareId(invite: string): string | null {
  try {
    return parseInvite(invite).shareId
  } catch {
    return null
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────

function personalShareRow(
  db: Database.Database
): { share_id: string; member_id: string; device_id: string } | null {
  return (
    (db
      .prepare("SELECT share_id, member_id, device_id FROM sync_shares WHERE kind = 'personal'")
      .get() as { share_id: string; member_id: string; device_id: string } | undefined) ?? null
  )
}

function sameEntry(a: ShareEntry, b: ShareEntry): boolean {
  return (
    a.removed === b.removed &&
    a.invite === b.invite &&
    a.folderRelativeToRoot === b.folderRelativeToRoot &&
    a.location === b.location
  )
}

function parseEntryHeader(header: Record<string, unknown>): EntryHeader {
  if (
    header.formatVersion !== 1 ||
    typeof header.shareId !== 'string' ||
    typeof header.memberId !== 'string' ||
    typeof header.projectId !== 'string' ||
    typeof header.stamp !== 'string'
  ) {
    throw new ShareEntryError('not-a-change-file')
  }
  return {
    shareId: header.shareId,
    memberId: header.memberId,
    projectId: header.projectId,
    stamp: header.stamp
  }
}

/** The entry in a payload, when every field has its type; else null. */
function entryOf(value: unknown): ShareEntry | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (
    typeof entry.projectId !== 'string' ||
    typeof entry.invite !== 'string' ||
    (entry.folderRelativeToRoot !== null && typeof entry.folderRelativeToRoot !== 'string') ||
    (entry.location !== null && typeof entry.location !== 'string') ||
    typeof entry.addedAt !== 'number' ||
    typeof entry.removed !== 'boolean'
  ) {
    return null
  }
  return {
    projectId: entry.projectId,
    invite: entry.invite,
    folderRelativeToRoot: entry.folderRelativeToRoot as string | null,
    location: entry.location as string | null,
    addedAt: entry.addedAt,
    removed: entry.removed
  }
}
