import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newProjectKey } from '../../electron/services/sync/change-file'
import {
  identityKeys,
  projectKeyFor,
  storeProjectKey
} from '../../electron/services/sync/sync-keys'
import { createMigratedDatabase } from '../helpers/database'

// A stand-in for Windows encryption, switched on per test, so sealing can be seen.
const encryption = vi.hoisted(() => ({ available: false }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => encryption.available,
    encryptString: (value: string) => Buffer.from(`sealed:${value}`),
    decryptString: (value: Buffer) => value.toString().replace(/^sealed:/, '')
  }
}))

const SHARED = 'shared-project'

describe('sync keys', () => {
  let tempDir: string
  let db: Database.Database

  beforeEach(async () => {
    encryption.available = false
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-sync-keys-'))
    const dbPath = await createMigratedDatabase(tempDir)
    db = new Database(dbPath)
    db.prepare(
      `INSERT INTO sync_shares (project_id, share_id, folder, member_id, device_id, format_version, created_at)
       VALUES (?, 'share-1', 'x', 'm1', 'dev-a', 1, 1)`
    ).run(SHARED)
  })

  afterEach(() => {
    db.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const storedIdentity = () =>
    db.prepare('SELECT public_key, private_key FROM sync_identity').all() as {
      public_key: string
      private_key: string
    }[]

  it('makes the identity once and returns the same pair afterwards', () => {
    const first = identityKeys(db)
    const second = identityKeys(db)

    expect(second).toEqual(first)
    expect(first.publicKey).not.toBe(first.privateKey)
    expect(storedIdentity()).toHaveLength(1)
  })

  it('stores the private key sealed when encryption is available, and opens it again', () => {
    encryption.available = true
    const keys = identityKeys(db)

    const [row] = storedIdentity()
    expect(row.public_key).toBe(keys.publicKey)
    expect(row.private_key).not.toBe(keys.privateKey)
    expect(row.private_key).not.toContain(keys.privateKey)
    expect(identityKeys(db).privateKey).toBe(keys.privateKey)
  })

  it('round-trips a project key, sealed in sync_shares', () => {
    encryption.available = true
    const key = newProjectKey()
    storeProjectKey(db, SHARED, key)

    expect(projectKeyFor(db, SHARED)?.equals(key)).toBe(true)
    const stored = (
      db.prepare('SELECT project_key FROM sync_shares WHERE project_id = ?').get(SHARED) as {
        project_key: string
      }
    ).project_key
    expect(stored).not.toContain(key.toString('base64'))
  })

  it('round-trips a project key where Windows encryption is unavailable', () => {
    const key = newProjectKey()
    storeProjectKey(db, SHARED, key)
    expect(projectKeyFor(db, SHARED)?.equals(key)).toBe(true)
  })

  it('returns null for a project that is not shared or has no key yet', () => {
    expect(projectKeyFor(db, SHARED)).toBeNull()
    expect(projectKeyFor(db, 'other-project')).toBeNull()
  })

  it('refuses to store a key for an unshared project or of the wrong length', () => {
    expect(() => storeProjectKey(db, 'other-project', newProjectKey())).toThrow(/not shared/)
    expect(() => storeProjectKey(db, SHARED, Buffer.alloc(16))).toThrow(/32 bytes/)
    expect(projectKeyFor(db, SHARED)).toBeNull()
  })
})
