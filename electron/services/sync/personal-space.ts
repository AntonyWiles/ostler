/**
 * The personal space: one person's devices keep their personal data in one share, and a
 * new device joins it with a six-digit code (docs/plans/people-and-devices/overview.md,
 * D13 one personal share, D16 pairing, D20 removing a device).
 *
 * The space is a folder `<root>/Ostler/` that a synced provider keeps in step:
 *   Personal/                  the personal share (share.json, members/, changes/, snapshots/ …)
 *   devices/requests/<id>.ostlerrequest   a new device asks to join; signed by the device, not encrypted
 *   devices/<id>.ostlerdevice  the device certificate, signed by the person key (sync-keys.ts)
 *   devices/<id>.ostlerkeys    the person key and the personal share's keys, wrapped to the device's box key
 *   devices/<id>.ostlerrevoked a removal, signed by the person key
 * `<id>` is the first 32 hex digits of SHA-256 of the device's identity public key, so a
 * device has one name in the folder and no state is needed to find its own files.
 *
 * Pairing: the new device (B) writes a request. Both PCs show the same six-digit code,
 * computed from the device key and the person key. The PC that is already paired (A) allows
 * it: A writes the certificate and the keys file, which also carries A's Me person. B reads
 * them, checks them, takes that Me as its own (so the person has one Me id on every device,
 * overview section 2), and joins the personal share as a new member. Removing a device (D20) removes its member from the
 * personal share and from each project share it is in, then writes the revocation.
 *
 * Plan sections: prompt 09 of docs/plans/people-and-devices. Folder access goes through a
 * `FolderTransport`; keys stay in the main process (sealed with sync-keys).
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  verify
} from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type Database from 'better-sqlite3'
import { newDeviceId } from '@shared/sync/clock'
import { quote, tableShape } from '../change-history/recorder'
import { withSyncApplying } from './capture'
import { newProjectKey, type IdentityKeys } from './change-file'
import { openFolderTransport, SyncTransportError, type SyncTransport } from './folder-transport'
import { isDriveLocation } from './drive-transport'
import { unwrapWithBoxKey, wrapForBoxKey, refreshKeys, removeMember } from './rotation'
import {
  joinPlace,
  readShareFile,
  refreshMembers,
  SHARE_FORMAT_VERSION,
  writeMember,
  type Invite,
  type MePerson
} from './sharing'
import type { FinderFs } from './share-folder-finder'
import { loadSnapshot, readSnapshotFile, snapshotsNewestFirst, writeSnapshot } from './snapshots'
import { PERSON_COLUMN } from './records'
import { PERSONAL_PROJECT_ID, PERSONAL_TABLES, SYNCED_TABLES } from './synced-tables'
import {
  boxKeys,
  certifyDevice,
  deviceIdOf,
  identityKeys,
  keyGenerationOf,
  personKeys,
  projectKeyring,
  storePersonKeys,
  storeProjectKey,
  thisDeviceCertificate,
  verifyDeviceCertificate,
  type DeviceCertificate
} from './sync-keys'

/** The folder of the personal space, under the root the person picks. */
export const SPACE_FOLDER = 'Ostler'
/** The personal share's folder inside the space. */
export const PERSONAL_FOLDER = 'Personal'
/** The folder for pairing and revocation files, next to the personal share. */
export const DEVICES_FOLDER = 'devices'

const REQUEST_MAGIC = Buffer.from('OSTLERDR', 'ascii')
const REQUEST_VERSION = 1
const REQUEST_PATTERN = /^requests\/([0-9a-f]{32})\.ostlerrequest$/
const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/
const DEVICE_NAME_MAX_LENGTH = 100
const ED25519_SIGNATURE_BYTES = 64

export class PersonalSpaceError extends Error {
  constructor(
    readonly reason:
      | 'already-personal'
      | 'no-personal-space'
      | 'wrong-folder'
      | 'bad-name'
      | 'no-such-request'
      | 'no-such-device'
      | 'this-device'
      | 'bad-keys'
      | 'no-key'
  ) {
    super(`Personal space refused: ${reason}`)
    this.name = 'PersonalSpaceError'
  }
}

/** A device asking to join, as listed to the PC that is already paired. */
export interface PendingRequest {
  deviceId: string
  deviceName: string
  /** The six-digit code both PCs show. */
  code: string
}

/** A device of this person, as the settings show it. */
export interface PersonalDevice {
  deviceId: string
  name: string
  isThisDevice: boolean
  revoked: boolean
}

interface PersonalShareRow {
  share_id: string
  member_id: string
  folder: string
}

interface RequestBody {
  devicePublicKey: string
  deviceBoxPublicKey: string
  deviceName: string
  createdAt: number
}

/**
 * Opens the transport for a place: a folder on this PC or a Drive place (the service passes its
 * own; without one, a place is a folder).
 */
export type OpenTransport = (place: string) => SyncTransport

/**
 * The folder that holds `Personal/` and `devices/` for a space. In Google Drive the root already
 * is Ostler's own folder, so it is the space itself.
 */
export function spaceFolderUnder(root: string): string {
  return isDriveLocation(root) ? root : path.join(root, SPACE_FOLDER)
}

/**
 * The space folder (`…/Ostler`) that holds a personal share, found under the synced roots:
 * a breadth-first search like the one that finds a joined project's folder
 * (share-folder-finder.ts). Null when there is none. Synchronous: it only lists folders.
 */
export function findPersonalSpace(
  roots: readonly string[],
  fsImpl: FinderFs = fs,
  limits = { maxDepth: 5, maxFolders: 5000 }
): string | null {
  const queue = roots.map((folder) => ({ folder, depth: 0 }))
  for (let index = 0; index < queue.length && index < limits.maxFolders; index++) {
    const { folder, depth } = queue[index]
    if (
      path.basename(folder) === SPACE_FOLDER &&
      fsImpl.existsSync(path.join(folder, PERSONAL_FOLDER, 'share.json'))
    ) {
      return folder
    }
    if (depth >= limits.maxDepth) continue
    let entries: fs.Dirent[]
    try {
      entries = fsImpl.readdirSync(folder, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (entry.name.startsWith('.') || entry.name.startsWith('$')) continue
      queue.push({ folder: path.join(folder, entry.name), depth: depth + 1 })
    }
  }
  return null
}

/** What a folder the person chose holds: a personal space, one made by a newer Ostler, or none. */
export type SpaceInFolder = { kind: 'found'; folder: string } | { kind: 'newer' } | { kind: 'none' }

/**
 * The personal space in a folder the person chose: the space's own folder (whatever it is called),
 * its `Personal` folder, or a folder it is somewhere below. A space whose `share.json` has a
 * newer format version is `newer`, so the person is asked to update rather than told it's missing.
 */
export function personalSpaceIn(chosen: string, fsImpl: FinderFs = fs): SpaceInFolder {
  const holds = (folder: string) =>
    fsImpl.existsSync(path.join(folder, PERSONAL_FOLDER, 'share.json'))
  let space: string | null
  if (holds(chosen)) space = chosen
  else if (path.basename(chosen) === PERSONAL_FOLDER && holds(path.dirname(chosen))) {
    space = path.dirname(chosen)
  } else space = findPersonalSpace([chosen], fsImpl)
  if (!space) return { kind: 'none' }
  try {
    const text = fsImpl.readFileSync(path.join(space, PERSONAL_FOLDER, 'share.json'), 'utf8')
    const { formatVersion } = JSON.parse(text) as { formatVersion?: unknown }
    if (typeof formatVersion === 'number' && formatVersion > SHARE_FORMAT_VERSION) {
      return { kind: 'newer' }
    }
  } catch {
    // Not readable yet (still syncing): pairing reads it again and reports what it finds.
  }
  return { kind: 'found', folder: space }
}

/**
 * Makes this PC's personal share in `root`: a new person key if there is none, the share
 * with its key, this PC's member file and a first snapshot. Returns the space folder.
 */
export async function createPersonalSpace(
  db: Database.Database,
  root: string,
  deviceName: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<string> {
  if (personalShareOf(db)) throw new PersonalSpaceError('already-personal')
  const name = checkedName(deviceName)
  const space = spaceFolderUnder(root)
  const personal = joinPlace(space, PERSONAL_FOLDER)
  const transport = openTransport(personal)
  if ((await transport.list('')).includes('share.json')) {
    throw new PersonalSpaceError('wrong-folder')
  }

  const identity = identityKeys(db)
  personKeys(db)
  const shareId = randomUUID()
  const memberId = randomUUID()
  const projectKey = newProjectKey()
  db.transaction(() => {
    db.prepare(
      `INSERT INTO sync_shares (project_id, share_id, folder, member_id, device_id, format_version, created_at, kind)
       VALUES (@projectId, @shareId, @folder, @memberId, @deviceId, @formatVersion, @createdAt, 'personal')`
    ).run({
      projectId: PERSONAL_PROJECT_ID,
      shareId,
      folder: personal,
      memberId,
      deviceId: newDeviceId(),
      formatVersion: SHARE_FORMAT_VERSION,
      createdAt: Date.now()
    })
    storeProjectKey(db, PERSONAL_PROJECT_ID, projectKey, 0)
  })()
  await transport.writeOnce(
    'share.json',
    Buffer.from(
      JSON.stringify({
        formatVersion: SHARE_FORMAT_VERSION,
        shareId,
        projectId: PERSONAL_PROJECT_ID
      }),
      'utf8'
    )
  )
  const invite: Invite = {
    shareId,
    projectId: PERSONAL_PROJECT_ID,
    projectKey,
    generation: 0,
    previousKeys: []
  }
  await writeMember(db, transport, invite, memberId, name, null)
  await writeSnapshot(db, transport, PERSONAL_PROJECT_ID, {
    projectKey,
    privateKey: identity.privateKey
  })
  // This device's own certificate: a PC that joins reads the person key from it (pairingCodeInSpace).
  await writeIfMissing(
    devicesFolder(space, openTransport),
    `${pairingDeviceId(identity.publicKey)}.ostlerdevice`,
    Buffer.from(JSON.stringify(thisDeviceCertificate(db, name)), 'utf8')
  )
  return space
}

/**
 * The six-digit code for a pairing: SHA-256 of the device's public key and the person's,
 * the first 20 bits as a number, taken modulo 10^6 and zero-padded to six digits. Both PCs
 * compute it from the same two keys, so the person can check it matches on both screens.
 */
export function pairingCode(devicePublicKey: string, personPublicKey: string): string {
  const digest = createHash('sha256')
    .update(Buffer.from(devicePublicKey, 'base64'))
    .update(Buffer.from(personPublicKey, 'base64'))
    .digest()
  const twentyBits = (digest[0] << 12) | (digest[1] << 4) | (digest[2] >> 4)
  return String(twentyBits % 1_000_000).padStart(6, '0')
}

/** The `<id>` of a device's files: the first 32 hex digits of SHA-256 of its identity public key. */
export const pairingDeviceId = deviceIdOf

/**
 * Asks to join the personal share from the space in `spaceFolder` (B's side). Writes the
 * request, signed by the device key and not encrypted. Returns the device id it is filed
 * under. Writing it again is harmless.
 */
export async function requestPairing(
  db: Database.Database,
  spaceFolder: string,
  deviceName: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<string> {
  if (personalShareOf(db)) throw new PersonalSpaceError('already-personal')
  const name = checkedName(deviceName)
  const identity = identityKeys(db)
  const body: RequestBody = {
    devicePublicKey: identity.publicKey,
    deviceBoxPublicKey: boxKeys(db).publicKey,
    deviceName: name,
    createdAt: Date.now()
  }
  const deviceId = pairingDeviceId(identity.publicKey)
  await writeIfMissing(
    devicesFolder(spaceFolder, openTransport),
    `requests/${deviceId}.ostlerrequest`,
    signedRequest(Buffer.from(JSON.stringify(body), 'utf8'), identity)
  )
  return deviceId
}

/**
 * The code a joining PC shows for its own request. It takes the person key from a
 * certificate already in the space (any device of the person wrote one) and checks it, so it
 * matches the code the paired PC shows. Null when the space holds no valid certificate yet.
 */
export async function pairingCodeInSpace(
  db: Database.Database,
  spaceFolder: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<string | null> {
  const devices = devicesFolder(spaceFolder, openTransport)
  for (const relativePath of await devices.list('')) {
    if (!relativePath.endsWith('.ostlerdevice')) continue
    const certificate = await readCertificateFile(devices, relativePath)
    if (certificate) {
      return pairingCode(identityKeys(db).publicKey, certificate.personPublicKey)
    }
  }
  return null
}

/**
 * The requests this PC (already paired) has not answered yet, with their codes. A request
 * that already has a certificate is not listed, and one whose signature or file name does
 * not check is ignored.
 */
export async function pendingRequests(
  db: Database.Database,
  spaceFolder: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<PendingRequest[]> {
  const devices = devicesFolder(spaceFolder, openTransport)
  const person = personKeys(db).publicKey
  const pending: PendingRequest[] = []
  for (const relativePath of await devices.list('requests')) {
    const match = REQUEST_PATTERN.exec(relativePath)
    if (!match) continue
    const request = await readRequest(devices, match[1])
    if (!request) continue
    if (await isCertified(devices, match[1])) continue
    pending.push({
      deviceId: match[1],
      deviceName: request.deviceName,
      code: pairingCode(request.devicePublicKey, person)
    })
  }
  return pending
}

/**
 * Allows a requesting device (A's side): writes its certificate, then the keys file wrapped
 * to its box key. Writing either again is harmless, so a retry finishes a half-done allow.
 */
export async function allowDevice(
  db: Database.Database,
  spaceFolder: string,
  deviceId: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<void> {
  const personal = personalShareOf(db)
  if (!personal) throw new PersonalSpaceError('no-personal-space')
  const devices = devicesFolder(spaceFolder, openTransport)
  const request = DEVICE_ID_PATTERN.test(deviceId) ? await readRequest(devices, deviceId) : null
  if (!request) throw new PersonalSpaceError('no-such-request')

  const person = personKeys(db)
  const certificate = certifyDevice(person, {
    publicKey: request.devicePublicKey,
    boxPublicKey: request.deviceBoxPublicKey,
    name: request.deviceName
  })
  await writeIfMissing(
    devices,
    `${deviceId}.ostlerdevice`,
    Buffer.from(JSON.stringify(certificate), 'utf8')
  )

  const generation = keyGenerationOf(db, PERSONAL_PROJECT_ID)
  const keyring = projectKeyring(db, PERSONAL_PROJECT_ID)
  const projectKeys: string[] = []
  for (let older = 0; older <= generation; older++) {
    const key = keyring(older)
    if (!key) throw new PersonalSpaceError('no-key')
    projectKeys.push(key.toString('base64'))
  }
  const me = db
    .prepare('SELECT id AS personId, name, initials, color FROM people WHERE is_me = 1')
    .get() as MePerson | undefined
  const payload: KeysPayload = {
    personPrivateKey: person.privateKey,
    personPublicKey: person.publicKey,
    shareId: personal.share_id,
    generation,
    projectKeys,
    me: me ?? null
  }
  const wrapped = wrapForBoxKey(
    Buffer.from(JSON.stringify(payload), 'utf8'),
    request.deviceBoxPublicKey,
    pairingContext(deviceId)
  )
  await writeIfMissing(devices, `${deviceId}.ostlerkeys`, wrapped)
}

/**
 * B's side, once A has allowed it: reads its keys file, checks it against the certificate
 * from the person's key, stores the person key as paired, joins the personal share as a new
 * member and loads its newest snapshot. Returns `'waiting'` until the keys file is there.
 */
export async function completePairing(
  db: Database.Database,
  spaceFolder: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<'waiting' | 'paired'> {
  if (personalShareOf(db)) return 'paired'
  const identity = identityKeys(db)
  const box = boxKeys(db)
  const deviceId = pairingDeviceId(identity.publicKey)
  const devices = devicesFolder(spaceFolder, openTransport)
  const wrapped = await readOrNull(devices, `${deviceId}.ostlerkeys`)
  if (!wrapped) return 'waiting'

  const certificate = await readCertificate(devices, deviceId)
  if (
    !certificate ||
    certificate.devicePublicKey !== identity.publicKey ||
    certificate.deviceBoxPublicKey !== box.publicKey
  ) {
    throw new PersonalSpaceError('bad-keys')
  }
  const opened = unwrapWithBoxKey(wrapped, box.privateKey, pairingContext(deviceId))
  const payload = opened ? parseKeysPayload(opened) : null
  if (!payload || payload.personPublicKey !== certificate.personPublicKey) {
    throw new PersonalSpaceError('bad-keys')
  }

  const personFolder = joinPlace(spaceFolder, PERSONAL_FOLDER)
  const personalTransport = openTransport(personFolder)
  // The share file must be the one the keys were made for.
  const share = await readShareFile(personalTransport).catch(() => null)
  if (!share || share.shareId !== payload.shareId || share.projectId !== PERSONAL_PROJECT_ID) {
    throw new PersonalSpaceError('wrong-folder')
  }

  const memberId = randomUUID()
  const keys = payload.projectKeys.map((key) => Buffer.from(key, 'base64'))
  db.transaction(() => {
    storePersonKeys(
      db,
      { publicKey: payload.personPublicKey, privateKey: payload.personPrivateKey },
      'paired'
    )
    // Rotations are read from the first one, so a removal made before this PC joined is known.
    db.prepare(
      `INSERT INTO sync_shares (project_id, share_id, folder, member_id, device_id, format_version, created_at, kind)
       VALUES (@projectId, @shareId, @folder, @memberId, @deviceId, @formatVersion, @createdAt, 'personal')`
    ).run({
      projectId: PERSONAL_PROJECT_ID,
      shareId: payload.shareId,
      folder: personFolder,
      memberId,
      deviceId: newDeviceId(),
      formatVersion: SHARE_FORMAT_VERSION,
      createdAt: Date.now()
    })
    keys.forEach((key, generation) => storeProjectKey(db, PERSONAL_PROJECT_ID, key, generation))
  })()

  const invite: Invite = {
    shareId: payload.shareId,
    projectId: PERSONAL_PROJECT_ID,
    projectKey: keys[keys.length - 1],
    generation: payload.generation,
    previousKeys: keys.slice(0, -1)
  }
  // Before any member file is written, so each one this device writes names the person's one Me.
  if (payload.me) adoptMe(db, payload.me)
  await writeMember(db, personalTransport, invite, memberId, certificate.deviceName, null)
  await refreshKeys(db, personalTransport, PERSONAL_PROJECT_ID)
  const keyring = projectKeyring(db, PERSONAL_PROJECT_ID)
  await refreshMembers(db, personalTransport, payload.shareId, keyring)
  for (const snapshotPath of await snapshotsNewestFirst(personalTransport)) {
    try {
      const snapshot = await readSnapshotFile(
        db,
        personalTransport,
        payload.shareId,
        snapshotPath,
        keyring
      )
      loadSnapshot(db, PERSONAL_PROJECT_ID, snapshot)
      break
    } catch {
      continue
    }
  }
  return 'paired'
}

/**
 * Removes one of this person's devices (D20): its member goes from the personal share and
 * from every project share it is in, then the revocation is written, signed by the person
 * key. `openTransport` opens a project share's folder (the service passes its own).
 */
export async function removeDevice(
  db: Database.Database,
  spaceFolder: string,
  deviceId: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<void> {
  const personal = personalShareOf(db)
  if (!personal) throw new PersonalSpaceError('no-personal-space')
  if (!DEVICE_ID_PATTERN.test(deviceId)) throw new PersonalSpaceError('no-such-device')
  const devices = devicesFolder(spaceFolder, openTransport)
  const certificate = await readCertificate(devices, deviceId)
  const person = personKeys(db)
  if (!certificate || certificate.personPublicKey !== person.publicKey) {
    throw new PersonalSpaceError('no-such-device')
  }
  if (certificate.devicePublicKey === identityKeys(db).publicKey) {
    throw new PersonalSpaceError('this-device')
  }

  const memberships = db
    .prepare(
      `SELECT s.project_id, s.folder, s.kind, m.member_id
       FROM sync_members m JOIN sync_shares s ON s.share_id = m.share_id
       WHERE m.public_key = @devicePublicKey AND m.removed_at IS NULL`
    )
    .all({ devicePublicKey: certificate.devicePublicKey }) as {
    project_id: string
    folder: string
    kind: 'project' | 'personal'
    member_id: string
  }[]
  for (const row of memberships) {
    await removeMember(db, openTransport(row.folder), row.project_id, row.member_id)
  }

  const revocation = {
    v: 1,
    deviceId,
    devicePublicKey: certificate.devicePublicKey,
    revokedAt: Date.now()
  }
  await writeIfMissing(devices, `${deviceId}.ostlerrevoked`, signedJson(revocation, person))
}

/**
 * Marks as removed every personal member whose device a revocation file names (signed by
 * this person's key). Runs on each pull of the personal share; a revocation for a device
 * this PC can't check is ignored.
 */
export async function applyRevocations(
  db: Database.Database,
  spaceFolder: string,
  openTransport: OpenTransport = openFolderTransport
): Promise<number> {
  const personal = personalShareOf(db)
  if (!personal) return 0
  const devices = devicesFolder(spaceFolder, openTransport)
  const person = personKeys(db).publicKey
  let applied = 0
  for (const relativePath of await devices.list('')) {
    if (!relativePath.endsWith('.ostlerrevoked')) continue
    let body: { devicePublicKey?: unknown }
    try {
      body = openSignedJson(await devices.read(relativePath), person)
    } catch {
      continue
    }
    if (typeof body.devicePublicKey !== 'string') continue
    applied += db
      .prepare(
        `UPDATE sync_members SET removed_at = @now
         WHERE share_id = @shareId AND public_key = @devicePublicKey AND removed_at IS NULL`
      )
      .run({
        now: Date.now(),
        shareId: personal.share_id,
        devicePublicKey: body.devicePublicKey
      }).changes
  }
  return applied
}

/**
 * This person's devices as the personal share knows them: each with its id, its name, whether
 * it is this PC, and whether it has been removed. Reads the database only.
 */
export function devicesOf(db: Database.Database): PersonalDevice[] {
  const rows = db
    .prepare(
      `SELECT m.member_id, m.name, m.public_key, m.removed_at, s.member_id AS this_member
       FROM sync_members m JOIN sync_shares s ON s.share_id = m.share_id
       WHERE s.kind = 'personal' ORDER BY m.joined_at, m.name`
    )
    .all() as {
    member_id: string
    name: string
    public_key: string
    removed_at: number | null
    this_member: string
  }[]
  return rows.map((row) => ({
    deviceId: pairingDeviceId(row.public_key),
    name: row.name,
    isThisDevice: row.member_id === row.this_member,
    revoked: row.removed_at !== null
  }))
}

// ─── Helpers ────────────────────────────────────────────────────────────

function personalShareOf(db: Database.Database): PersonalShareRow | null {
  return (
    (db
      .prepare(
        `SELECT share_id, member_id, folder FROM sync_shares
         WHERE project_id = @projectId AND kind = 'personal'`
      )
      .get({ projectId: PERSONAL_PROJECT_ID }) as PersonalShareRow | undefined) ?? null
  )
}

function devicesFolder(spaceFolder: string, openTransport: OpenTransport): SyncTransport {
  return openTransport(joinPlace(spaceFolder, DEVICES_FOLDER))
}

function pairingContext(deviceId: string): string {
  return `ostler-pairing:${deviceId}`
}

function checkedName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > DEVICE_NAME_MAX_LENGTH) throw new PersonalSpaceError('bad-name')
  return trimmed
}

/** A request file: magic, version, length, the JSON body, then the device key's signature over all of it. */
function signedRequest(body: Buffer, identity: IdentityKeys): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  const unsigned = Buffer.concat([REQUEST_MAGIC, Buffer.from([REQUEST_VERSION]), length, body])
  return Buffer.concat([unsigned, sign(null, unsigned, privateKeyOf(identity.privateKey))])
}

/** The body of a request whose signature checks against the device key it names; else null. */
async function readRequest(devices: SyncTransport, deviceId: string): Promise<RequestBody | null> {
  const bytes = await readOrNull(devices, `requests/${deviceId}.ostlerrequest`)
  if (!bytes || bytes.length < REQUEST_MAGIC.length + 5 + ED25519_SIGNATURE_BYTES) return null
  try {
    if (!bytes.subarray(0, REQUEST_MAGIC.length).equals(REQUEST_MAGIC)) return null
    if (bytes[REQUEST_MAGIC.length] !== REQUEST_VERSION) return null
    const bodyEnd = REQUEST_MAGIC.length + 5 + bytes.readUInt32BE(REQUEST_MAGIC.length + 1)
    if (bodyEnd + ED25519_SIGNATURE_BYTES !== bytes.length) return null
    const body = JSON.parse(
      bytes.subarray(REQUEST_MAGIC.length + 5, bodyEnd).toString('utf8')
    ) as Partial<RequestBody>
    if (
      typeof body.devicePublicKey !== 'string' ||
      typeof body.deviceBoxPublicKey !== 'string' ||
      typeof body.deviceName !== 'string' ||
      body.deviceName.length > DEVICE_NAME_MAX_LENGTH ||
      typeof body.createdAt !== 'number'
    ) {
      return null
    }
    if (pairingDeviceId(body.devicePublicKey) !== deviceId) return null
    const valid = verify(
      null,
      bytes.subarray(0, bodyEnd),
      publicKeyOf(body.devicePublicKey),
      bytes.subarray(bodyEnd)
    )
    return valid ? (body as RequestBody) : null
  } catch {
    return null
  }
}

async function isCertified(devices: SyncTransport, deviceId: string): Promise<boolean> {
  return (await readOrNull(devices, `${deviceId}.ostlerdevice`)) !== null
}

async function readCertificate(
  devices: SyncTransport,
  deviceId: string
): Promise<DeviceCertificate | null> {
  return readCertificateFile(devices, `${deviceId}.ostlerdevice`)
}

/** A certificate file, when it is a valid certificate (signed by its own person key); else null. */
async function readCertificateFile(
  devices: SyncTransport,
  relativePath: string
): Promise<DeviceCertificate | null> {
  const bytes = await readOrNull(devices, relativePath)
  if (!bytes) return null
  try {
    return verifyDeviceCertificate(JSON.parse(bytes.toString('utf8')))
  } catch {
    return null
  }
}

/**
 * Makes `me` this PC's Me person (F4 of the people-and-devices sign-off): adds its row if
 * missing, points every person column of the synced and personal tables from the old Me
 * to it, and archives the old Me. The rewrites are captured, so the person's other devices
 * and the people they share with see the one Me; rows of a project where this PC is a
 * Viewer are rewritten here only (its guard refuses them as local edits). A fresh device
 * has nothing to rewrite.
 */
function adoptMe(db: Database.Database, me: MePerson): void {
  const old = db.prepare('SELECT id FROM people WHERE is_me = 1').get() as
    { id: string } | undefined
  if (old?.id === me.personId) return
  const now = Date.now()
  db.transaction(() => {
    withSyncApplying(() => {
      db.prepare(
        `INSERT INTO people (id, name, initials, color, is_me, archived_at, created_at, updated_at)
         VALUES (@personId, @name, @initials, @color, 0, NULL, @now, @now)
         ON CONFLICT(id) DO NOTHING`
      ).run({ ...me, now })
    })
    if (old) {
      for (const [table, entry] of Object.entries(SYNCED_TABLES)) {
        const shape = tableShape(db, table)
        if (!shape) continue
        const project =
          'column' in entry.project
            ? quote(entry.project.column)
            : `(SELECT v.project_id FROM ${quote(entry.project.via.table)} AS v
                WHERE v.id = ${quote(table)}.${quote(entry.project.via.column)})`
        for (const column of shape.columns.filter((name) => PERSON_COLUMN.test(name))) {
          db.prepare(
            `UPDATE ${quote(table)} SET ${quote(column)} = @to
             WHERE ${quote(column)} = @from
               AND ${project} NOT IN (SELECT project_id FROM sync_shares WHERE my_role = 'viewer')`
          ).run({ from: old.id, to: me.personId })
          withSyncApplying(() =>
            db
              .prepare(
                `UPDATE ${quote(table)} SET ${quote(column)} = @to WHERE ${quote(column)} = @from`
              )
              .run({ from: old.id, to: me.personId })
          )
        }
      }
      for (const table of Object.keys(PERSONAL_TABLES)) {
        const shape = tableShape(db, table)
        if (!shape) continue
        for (const column of shape.columns.filter((name) => PERSON_COLUMN.test(name))) {
          db.prepare(
            `UPDATE ${quote(table)} SET ${quote(column)} = @to WHERE ${quote(column)} = @from`
          ).run({ from: old.id, to: me.personId })
        }
      }
    }
    // The Me row never travels (synced-tables.ts), so neither change is captured.
    withSyncApplying(() => {
      if (old) {
        db.prepare(
          'UPDATE people SET is_me = 0, archived_at = @now, updated_at = @now WHERE id = @id'
        ).run({ id: old.id, now })
      }
      db.prepare('UPDATE people SET is_me = 1, archived_at = NULL WHERE id = @id').run({
        id: me.personId
      })
    })
  })()
}

/** What A puts in a device's keys file, before it is wrapped to the device's box key. */
interface KeysPayload {
  personPrivateKey: string
  personPublicKey: string
  shareId: string
  /** The personal share's current key generation; `projectKeys` holds 0 to this. */
  generation: number
  projectKeys: string[]
  /** A's Me person, which B takes as its own; absent from a keys file made before 2026-10-25. */
  me?: MePerson | null
}

function parseKeysPayload(bytes: Buffer): KeysPayload | null {
  try {
    const value = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>
    if (
      typeof value.personPrivateKey !== 'string' ||
      typeof value.personPublicKey !== 'string' ||
      typeof value.shareId !== 'string' ||
      typeof value.generation !== 'number' ||
      !Number.isSafeInteger(value.generation) ||
      value.generation < 0 ||
      !Array.isArray(value.projectKeys) ||
      value.projectKeys.length !== value.generation + 1 ||
      !value.projectKeys.every((key) => typeof key === 'string')
    ) {
      return null
    }
    const me = value.me as Record<string, unknown> | null | undefined
    const meFits =
      me === undefined ||
      me === null ||
      (typeof me === 'object' &&
        ['personId', 'name', 'initials', 'color'].every((field) => typeof me[field] === 'string'))
    if (!meFits) return null
    return value as unknown as KeysPayload
  } catch {
    return null
  }
}

/** A JSON body and its person-key signature, both base64, in one file. */
function signedJson(body: Record<string, unknown>, person: IdentityKeys): Buffer {
  const json = Buffer.from(JSON.stringify(body), 'utf8')
  const signature = sign(null, json, privateKeyOf(person.privateKey))
  return Buffer.from(
    JSON.stringify({ body: json.toString('base64'), signature: signature.toString('base64') }),
    'utf8'
  )
}

function openSignedJson(bytes: Buffer, personPublicKey: string): Record<string, unknown> {
  const { body, signature } = JSON.parse(bytes.toString('utf8')) as {
    body: string
    signature: string
  }
  const json = Buffer.from(body, 'base64')
  if (!verify(null, json, publicKeyOf(personPublicKey), Buffer.from(signature, 'base64'))) {
    throw new PersonalSpaceError('bad-keys')
  }
  return JSON.parse(json.toString('utf8')) as Record<string, unknown>
}

function privateKeyOf(base64: string) {
  return createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' })
}

function publicKeyOf(base64: string) {
  return createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' })
}

async function readOrNull(transport: SyncTransport, relativePath: string): Promise<Buffer | null> {
  try {
    return await transport.read(relativePath)
  } catch {
    return null
  }
}

/** Writes a file unless it is already there; a file already there is left as it is. */
async function writeIfMissing(
  transport: SyncTransport,
  relativePath: string,
  bytes: Buffer
): Promise<void> {
  try {
    await transport.writeOnce(relativePath, bytes)
  } catch (error) {
    if (!(error instanceof SyncTransportError && error.reason === 'exists')) throw error
  }
}
