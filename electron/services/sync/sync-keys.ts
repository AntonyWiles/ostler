/**
 * This PC's identity key pair and each shared project's key
 * (docs/plans/integrations/shared-folder-sync.md, "Encryption and signatures", S6e).
 *
 * The identity is one Ed25519 pair, made the first time it is asked for and
 * kept in `sync_identity`. Change files are signed with its private key, and
 * other members check them with its public key. A project key is the 32-byte
 * AES key every member of a share encrypts with, kept in
 * `sync_shares.project_key`. Private keys and project keys are stored sealed
 * with `sealSecret`; they are never logged and never sent to the renderer.
 */
import type Database from 'better-sqlite3'
import { openSecret, sealSecret } from '../../safe-storage'
import { newIdentityKeys, type IdentityKeys } from './change-file'

const PROJECT_KEY_BYTES = 32

/** This PC's identity key pair; made and stored sealed on the first call. */
export function identityKeys(db: Database.Database): IdentityKeys {
  const stored = readIdentity(db)
  if (stored) return stored
  const keys = newIdentityKeys()
  // OR IGNORE: if another connection made one first, that pair wins and is read back.
  db.prepare(
    `INSERT OR IGNORE INTO sync_identity (id, public_key, private_key, created_at)
     VALUES (1, @publicKey, @privateKey, @createdAt)`
  ).run({
    publicKey: keys.publicKey,
    privateKey: sealSecret(keys.privateKey),
    createdAt: Date.now()
  })
  return readIdentity(db) as IdentityKeys
}

function readIdentity(db: Database.Database): IdentityKeys | null {
  const row = db.prepare('SELECT public_key, private_key FROM sync_identity WHERE id = 1').get() as
    { public_key: string; private_key: string } | undefined
  return row ? { publicKey: row.public_key, privateKey: openSecret(row.private_key) } : null
}

/** The project's key, or null when the project isn't shared or has no key yet. */
export function projectKeyFor(db: Database.Database, projectId: string): Buffer | null {
  const row = db
    .prepare('SELECT project_key FROM sync_shares WHERE project_id = @projectId')
    .get({ projectId }) as { project_key: string | null } | undefined
  if (!row?.project_key) return null
  const key = Buffer.from(openSecret(row.project_key), 'base64')
  return key.length === PROJECT_KEY_BYTES ? key : null
}

/** Seals and stores a shared project's key. The project must already have a `sync_shares` row. */
export function storeProjectKey(db: Database.Database, projectId: string, key: Buffer): void {
  if (key.length !== PROJECT_KEY_BYTES) {
    throw new Error(`A project key must be ${PROJECT_KEY_BYTES} bytes.`)
  }
  const result = db
    .prepare('UPDATE sync_shares SET project_key = @sealed WHERE project_id = @projectId')
    .run({ sealed: sealSecret(key.toString('base64')), projectId })
  if (result.changes === 0) throw new Error('The project is not shared.')
}
