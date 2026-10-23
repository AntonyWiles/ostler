/**
 * A change file is one batch of project changes written to the shared folder
 * for other PCs to read. It is encrypted with the project key, so the folder's
 * sync provider only ever sees ciphertext, and signed with the writing
 * member's identity key, so every PC can tell who wrote it and that it wasn't
 * changed. The layout and the decode order are in
 * `docs/plans/integrations/shared-folder-sync.md`.
 */

import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify
} from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'

/** One change to one row. `stamp` is a clock stamp from src/shared/sync/clock.ts (a string). */
export interface SyncChange {
  table: string
  /** The row's primary key as a JSON array, as undo history writes it. */
  rowKey: string
  op: 'upsert' | 'delete'
  /** Changed columns and their new values; empty for a delete. */
  columns: Record<string, unknown>
  stamp: string
  actor: { kind: string; personId?: string }
}

export interface ChangeBatch {
  formatVersion: 1
  shareId: string
  deviceId: string
  memberId: string
  /** 1, 2, 3 … per device; the file's name in the share folder. */
  sequence: number
  changes: SyncChange[]
}

export interface IdentityKeys {
  /** Ed25519 public key, SPKI DER, base64. */
  publicKey: string
  /** Ed25519 private key, PKCS8 DER, base64. Kept encrypted by the caller; never logged. */
  privateKey: string
}

export type ChangeFileErrorReason =
  | 'not-a-change-file'
  | 'unsupported-version'
  | 'truncated'
  | 'too-large'
  | 'unknown-member'
  | 'bad-signature'
  | 'cannot-decrypt'

export class ChangeFileError extends Error {
  constructor(readonly reason: ChangeFileErrorReason) {
    // Only the reason: never key material or file contents.
    super(`Change file refused: ${reason}`)
    this.name = 'ChangeFileError'
  }
}

export const MAX_CHANGE_FILE_BYTES = 64 * 1024 * 1024

const MAGIC = Buffer.from('OSTLERCH', 'ascii')
const FORMAT_VERSION = 1
/** Magic (8), format version (1) and header length (4). */
const PREFIX_BYTES = 13
const IV_BYTES = 12
const TAG_BYTES = 16
const SIGNATURE_BYTES = 64
const PROJECT_KEY_BYTES = 32

interface ChangeHeader {
  shareId: string
  deviceId: string
  memberId: string
  sequence: number
}

function refuse(reason: ChangeFileErrorReason): never {
  throw new ChangeFileError(reason)
}

export function newProjectKey(): Buffer {
  return randomBytes(PROJECT_KEY_BYTES)
}

export function newIdentityKeys(): IdentityKeys {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  }
}

export function encodeChangeFile(
  batch: ChangeBatch,
  keys: { projectKey: Buffer; privateKey: string }
): Buffer {
  if (batch.formatVersion !== FORMAT_VERSION) {
    throw new RangeError('Change batch format version must be 1')
  }
  if (!Number.isInteger(batch.sequence) || batch.sequence < 1) {
    throw new RangeError('Change batch sequence must be a positive integer')
  }
  if (keys.projectKey.length !== PROJECT_KEY_BYTES) {
    throw new RangeError('Project key must be 32 bytes')
  }

  const header = Buffer.from(
    JSON.stringify({
      formatVersion: FORMAT_VERSION,
      shareId: batch.shareId,
      deviceId: batch.deviceId,
      memberId: batch.memberId,
      sequence: batch.sequence
    }),
    'utf8'
  )
  const headerLength = Buffer.alloc(4)
  headerLength.writeUInt32BE(header.length)
  const prefix = Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION]), headerLength, header])

  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', keys.projectKey, iv)
  cipher.setAAD(prefix)
  const plain = gzipSync(Buffer.from(JSON.stringify(batch.changes), 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  const unsigned = Buffer.concat([prefix, iv, tag, ciphertext])

  let identity
  try {
    identity = createPrivateKey({
      key: Buffer.from(keys.privateKey, 'base64'),
      format: 'der',
      type: 'pkcs8'
    })
  } catch {
    throw new Error('Identity private key is not a usable Ed25519 key')
  }
  return Buffer.concat([unsigned, sign(null, unsigned, identity)])
}

export function decodeChangeFile(
  bytes: Buffer,
  keys: { projectKey: Buffer; publicKeyFor(memberId: string): string | null }
): ChangeBatch {
  if (bytes.length > MAX_CHANGE_FILE_BYTES) refuse('too-large')
  if (bytes.length < PREFIX_BYTES || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) {
    refuse('not-a-change-file')
  }
  if (bytes[MAGIC.length] !== FORMAT_VERSION) refuse('unsupported-version')

  const headerLength = bytes.readUInt32BE(MAGIC.length + 1)
  const headerEnd = PREFIX_BYTES + headerLength
  const ivEnd = headerEnd + IV_BYTES
  const ciphertextStart = ivEnd + TAG_BYTES
  if (ciphertextStart + SIGNATURE_BYTES > bytes.length) refuse('truncated')

  const header = parseHeader(bytes.subarray(PREFIX_BYTES, headerEnd))

  let publicKey: string | null
  try {
    publicKey = keys.publicKeyFor(header.memberId)
  } catch {
    refuse('unknown-member')
  }
  if (!publicKey) refuse('unknown-member')

  const signedEnd = bytes.length - SIGNATURE_BYTES
  let signatureValid: boolean
  try {
    const identity = createPublicKey({
      key: Buffer.from(publicKey, 'base64'),
      format: 'der',
      type: 'spki'
    })
    signatureValid = verify(null, bytes.subarray(0, signedEnd), identity, bytes.subarray(signedEnd))
  } catch {
    refuse('bad-signature')
  }
  if (!signatureValid) refuse('bad-signature')

  let plain: Buffer
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      keys.projectKey,
      bytes.subarray(headerEnd, ivEnd)
    )
    decipher.setAAD(bytes.subarray(0, headerEnd))
    decipher.setAuthTag(bytes.subarray(ivEnd, ciphertextStart))
    plain = Buffer.concat([
      decipher.update(bytes.subarray(ciphertextStart, signedEnd)),
      decipher.final()
    ])
  } catch {
    refuse('cannot-decrypt')
  }

  let changes: unknown
  try {
    changes = JSON.parse(
      gunzipSync(plain, { maxOutputLength: 4 * MAX_CHANGE_FILE_BYTES }).toString('utf8')
    )
  } catch {
    refuse('not-a-change-file')
  }
  if (!Array.isArray(changes)) refuse('not-a-change-file')

  return {
    formatVersion: FORMAT_VERSION,
    shareId: header.shareId,
    deviceId: header.deviceId,
    memberId: header.memberId,
    sequence: header.sequence,
    changes: changes as SyncChange[]
  }
}

function parseHeader(raw: Buffer): ChangeHeader {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.toString('utf8'))
  } catch {
    refuse('not-a-change-file')
  }
  if (typeof parsed !== 'object' || parsed === null) refuse('not-a-change-file')
  const header = parsed as Record<string, unknown>
  if (
    header.formatVersion !== FORMAT_VERSION ||
    typeof header.shareId !== 'string' ||
    typeof header.deviceId !== 'string' ||
    typeof header.memberId !== 'string' ||
    typeof header.sequence !== 'number' ||
    !Number.isInteger(header.sequence) ||
    header.sequence < 1
  ) {
    refuse('not-a-change-file')
  }
  return {
    shareId: header.shareId,
    deviceId: header.deviceId,
    memberId: header.memberId,
    sequence: header.sequence
  }
}
