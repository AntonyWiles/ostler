import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { attachChangeRecorder } from '../../electron/services/change-history/recorder'
import { randomUUID } from 'node:crypto'
import { newIdentityKeys, type IdentityKeys } from '../../electron/services/sync/change-file'
import { sealEnvelope } from '../../electron/services/sync/envelope'
import { FolderTransport } from '../../electron/services/sync/folder-transport'
import {
  inviteFor,
  joinShare,
  MEMBER_FILE,
  parseInvite,
  refreshMembers,
  shareProject,
  SharingError
} from '../../electron/services/sync/sharing'
import { pullChanges, pushChanges } from '../../electron/services/sync/sync-runner'
import { certifyDevice, identityKeys, projectKeyFor } from '../../electron/services/sync/sync-keys'
import { createMigratedDatabase } from '../helpers/database'

const PROJECT = 'house-project'
const SETTINGS = { name: 'House', color: '#336699', notes: 'Our house', tags: ['home'] }

describe('sharing a project and joining it', () => {
  let tempDir: string
  let folder: string
  let dbA: Database.Database
  let dbB: Database.Database

  const transport = (): FolderTransport => new FolderTransport(folder)

  const openPc = async (name: string) => {
    const db = new Database(await createMigratedDatabase(fs.mkdtempSync(path.join(tempDir, name))))
    attachChangeRecorder(db)
    return db
  }

  const insertItem = (db: Database.Database, id: string, title: string) =>
    db
      .prepare(
        `INSERT INTO planning_work_items (id, project_id, title, status, priority, origin, created_at, updated_at)
         VALUES (?, ?, ?, 'ready', 'medium', 'human', 1, 1)`
      )
      .run(id, PROJECT, title)

  const titleOf = (db: Database.Database, id: string): string | undefined =>
    (
      db.prepare('SELECT title FROM planning_work_items WHERE id = ?').get(id) as
        { title: string } | undefined
    )?.title

  const keysOf = (db: Database.Database) => ({
    projectKey: projectKeyFor(db, PROJECT)!,
    privateKey: identityKeys(db).privateKey
  })

  const reasonOf = async (call: () => Promise<unknown>): Promise<string> => {
    try {
      await call()
    } catch (error) {
      if (error instanceof SharingError) return error.reason
      throw error
    }
    throw new Error('expected a refusal')
  }

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-sync-sharing-'))
    folder = path.join(tempDir, 'shared')
    fs.mkdirSync(folder)
    dbA = await openPc('pc-a-')
    dbB = await openPc('pc-b-')
  })

  afterEach(() => {
    dbA.close()
    dbB.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('shares from A, joins from B, and changes travel both ways', async () => {
    insertItem(dbA, 'item-1', 'Paint hall')
    const invite = await shareProject(dbA, transport(), PROJECT, {
      folder,
      memberName: 'Ann',
      project: SETTINGS
    })
    expect(invite).toMatch(/^ostler-invite:1:[A-Za-z0-9_-]+$/)
    expect(inviteFor(dbA, PROJECT)).toBe(invite)
    expect(fs.existsSync(path.join(folder, 'share.json'))).toBe(true)

    const joined = await joinShare(dbB, transport(), invite, { folder, memberName: 'Ben' })
    expect(joined.projectId).toBe(PROJECT)
    expect(joined.project).toEqual(SETTINGS)
    expect(titleOf(dbB, 'item-1')).toBe('Paint hall')
    expect(dbB.prepare('SELECT name FROM sync_members ORDER BY name').all()).toEqual([
      { name: 'Ann' },
      { name: 'Ben' }
    ])

    dbB
      .prepare('UPDATE planning_work_items SET title = ? WHERE id = ?')
      .run('Paint the hall', 'item-1')
    await pushChanges(dbB, transport(), PROJECT, keysOf(dbB))

    const shareId = parseInvite(invite).shareId
    const refreshed = await refreshMembers(dbA, transport(), shareId, keysOf(dbA).projectKey)
    expect(refreshed).toEqual({ members: 2, problems: [] })
    const pulled = await pullChanges(dbA, transport(), PROJECT, keysOf(dbA))
    expect(pulled).toMatchObject({ files: 1, problems: [] })
    expect(titleOf(dbA, 'item-1')).toBe('Paint the hall')

    insertItem(dbA, 'item-2', 'Fix door')
    await pushChanges(dbA, transport(), PROJECT, keysOf(dbA))
    await pullChanges(dbB, transport(), PROJECT, keysOf(dbB))
    expect(titleOf(dbB, 'item-2')).toBe('Fix door')
  })

  it('refuses a bad invite, a different share folder, and sharing twice', async () => {
    const invite = await shareProject(dbA, transport(), PROJECT, {
      folder,
      memberName: 'Ann',
      project: SETTINGS
    })
    expect(
      await reasonOf(() => joinShare(dbB, transport(), 'hello', { folder, memberName: 'Ben' }))
    ).toBe('not-an-invite')
    expect(
      await reasonOf(() =>
        shareProject(dbA, transport(), PROJECT, { folder, memberName: 'Ann', project: SETTINGS })
      )
    ).toBe('already-shared')

    const otherFolder = path.join(tempDir, 'other')
    fs.mkdirSync(otherFolder)
    expect(
      await reasonOf(() =>
        joinShare(dbB, new FolderTransport(otherFolder), invite, {
          folder: otherFolder,
          memberName: 'Ben'
        })
      )
    ).toBe('not-a-share-folder')
    expect(dbB.prepare('SELECT COUNT(*) AS n FROM sync_shares').get()).toEqual({ n: 0 })
  })

  it('ignores a member file whose name does not match the member inside it', async () => {
    const invite = await shareProject(dbA, transport(), PROJECT, {
      folder,
      memberName: 'Ann',
      project: SETTINGS
    })
    fs.copyFileSync(
      path.join(folder, 'members', fs.readdirSync(path.join(folder, 'members'))[0]),
      path.join(folder, 'members', 'intruder.ostlermember')
    )
    const { shareId, projectKey } = parseInvite(invite)
    const refreshed = await refreshMembers(dbA, transport(), shareId, projectKey)
    expect(refreshed.members).toBe(1)
    expect(refreshed.problems).toEqual([
      { path: 'members/intruder.ostlermember', reason: 'mismatch' }
    ])
  })

  /** Writes a member file for `device` into the share folder, as an older or a newer build would. */
  const writeMemberFile = async (
    invite: string,
    device: IdentityKeys,
    payload: Record<string, unknown>
  ): Promise<string> => {
    const { shareId, projectKey } = parseInvite(invite)
    const memberId = randomUUID()
    const bytes = sealEnvelope(
      MEMBER_FILE,
      { formatVersion: 1, shareId, memberId, publicKey: device.publicKey },
      { joinedAt: 5, ...payload },
      { projectKey, keyGeneration: 0, privateKey: device.privateKey }
    )
    await transport().writeOnce(`members/${memberId}.ostlermember`, bytes)
    return memberId
  }

  it('keeps a device whose certificate is from another device key as its own person, and reports it', async () => {
    const invite = await shareProject(dbA, transport(), PROJECT, {
      folder,
      memberName: 'Ann',
      project: SETTINGS
    })
    const device = newIdentityKeys()
    const person = newIdentityKeys()
    const otherDevice = newIdentityKeys()
    const certificate = certifyDevice(person, {
      publicKey: otherDevice.publicKey,
      boxPublicKey: 'box',
      name: 'Ben'
    })
    const memberId = await writeMemberFile(invite, device, {
      name: 'Ben',
      boxPublicKey: 'box',
      personPublicKey: person.publicKey,
      certificate
    })

    const { shareId, projectKey } = parseInvite(invite)
    const refreshed = await refreshMembers(dbA, transport(), shareId, projectKey)
    expect(refreshed.problems).toEqual([
      { path: `members/${memberId}.ostlermember`, reason: 'bad-certificate' }
    ])
    expect(
      dbA
        .prepare('SELECT person_public_key, certificate, me FROM sync_members WHERE member_id = ?')
        .get(memberId)
    ).toEqual({ person_public_key: device.publicKey, certificate: null, me: null })
  })

  it('lets a member file from before person keys join as its own person, with no problem', async () => {
    const invite = await shareProject(dbA, transport(), PROJECT, {
      folder,
      memberName: 'Ann',
      project: SETTINGS
    })
    const device = newIdentityKeys()
    const memberId = await writeMemberFile(invite, device, { name: 'Ben', boxPublicKey: 'box' })

    const { shareId, projectKey } = parseInvite(invite)
    expect(await refreshMembers(dbA, transport(), shareId, projectKey)).toEqual({
      members: 2,
      problems: []
    })
    expect(
      dbA
        .prepare('SELECT person_public_key, certificate, me FROM sync_members WHERE member_id = ?')
        .get(memberId)
    ).toEqual({ person_public_key: device.publicKey, certificate: null, me: null })
  })
})
