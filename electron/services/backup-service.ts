import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as path from 'path'
import type { BackupEntry, BackupManifest, BackupReason, BackupSettings } from '@shared/nexus-api'
import { AI_STORAGE_DIRECTORIES } from './ai-storage-service'
import { LATEST_SCHEMA_VERSION, backupTimestamp, readSchemaVersion } from './database/migrations'

/**
 * Backups of the Nexus data folder, and restoring one.
 *
 * A backup is `<dataDir>/backups/<timestamp>-<reason>/` holding `nexus.db`
 * (written with SQLite's online backup, so it is consistent while the app
 * runs), `config.json`, `library/`, the AI storage folders and a
 * `manifest.json`. `harness/` is never included: agent workspaces and the
 * control repository can be very large, and they are rebuilt from Git.
 *
 * Restoring while `nexus.db` is open would corrupt it, so `scheduleRestore`
 * only records the request and relaunches; `applyPendingRestore` does the
 * work at the next start-up, before the config or the database is opened.
 */

export const BACKUPS_FOLDER = 'backups'
export const RESTORE_PENDING_FILE = 'restore-pending.json'
/** How often the running app checks whether a scheduled backup is due. */
export const BACKUP_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
/** Pre-migration backups kept; older ones are deleted. */
export const PRE_MIGRATION_BACKUPS_KEPT = 5

const DATABASE_FILE = 'nexus.db'
const CONFIG_FILE = 'config.json'
const LIBRARY_FOLDER = 'library'
const AI_FOLDER = 'ai'
const MANIFEST_FILE = 'manifest.json'
const HARNESS_EXCLUDED = 'harness/'
const BACKUP_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/

export function backupsDirectory(dataDir: string): string {
  return path.join(dataDir, BACKUPS_FOLDER)
}

/** Copies a file or folder. Swappable in tests to fail part-way. */
export type CopyOperation = (source: string, target: string) => Promise<void>

const defaultCopy: CopyOperation = (source, target) =>
  fs.promises.cp(source, target, { recursive: true, errorOnExist: false, force: true })

function bytesIn(target: string): number {
  if (!fs.existsSync(target)) return 0
  const stat = fs.statSync(target)
  if (!stat.isDirectory()) return stat.size
  return fs.readdirSync(target).reduce((total, name) => total + bytesIn(path.join(target, name)), 0)
}

function readConfigVersion(configPath: string): number | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { configVersion?: unknown }
    return typeof parsed.configVersion === 'number' ? parsed.configVersion : 0
  } catch {
    return null
  }
}

function readManifest(folder: string): BackupManifest | null {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(folder, MANIFEST_FILE), 'utf-8')
    ) as BackupManifest
    if (manifest.format !== 'nexus-backup' || typeof manifest.schemaVersion !== 'number') {
      return null
    }
    return manifest
  } catch {
    return null
  }
}

function toEntry(id: string, manifest: BackupManifest): BackupEntry {
  const { database, config, library, ai } = manifest.bytes
  return {
    id,
    reason: manifest.reason,
    createdAt: manifest.createdAt,
    sizeBytes: database + config + library + ai,
    appVersion: manifest.appVersion,
    schemaVersion: manifest.schemaVersion,
    restoreBlockedReason:
      manifest.schemaVersion > LATEST_SCHEMA_VERSION ? 'Written by a newer version of Nexus.' : null
  }
}

/** Every readable backup, newest first. Folders without a valid manifest are skipped. */
export function listBackups(dataDir: string): BackupEntry[] {
  const root = backupsDirectory(dataDir)
  if (!fs.existsSync(root)) return []
  const entries: BackupEntry[] = []
  for (const dirent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dirent.isDirectory() || !BACKUP_ID.test(dirent.name)) continue
    const manifest = readManifest(path.join(root, dirent.name))
    if (manifest) entries.push(toEntry(dirent.name, manifest))
  }
  return entries.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
}

/** Resolves a backup id to its folder, refusing anything that is not a direct child. */
function backupFolder(dataDir: string, id: string): string {
  if (typeof id !== 'string' || !BACKUP_ID.test(id)) throw new Error('Invalid backup id')
  const folder = path.join(backupsDirectory(dataDir), id)
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
    throw new Error('Backup not found')
  }
  return folder
}

/** Throws unless the backup has a manifest this build can restore. */
function requireRestorable(
  dataDir: string,
  id: string
): { folder: string; manifest: BackupManifest } {
  const folder = backupFolder(dataDir, id)
  const manifest = readManifest(folder)
  if (!manifest) throw new Error('This backup has no readable manifest and cannot be restored.')
  if (manifest.schemaVersion > LATEST_SCHEMA_VERSION) {
    throw new Error(
      'This backup was written by a newer version of Nexus. Install that version or newer to restore it.'
    )
  }
  if (manifest.bytes.database > 0 && !fs.existsSync(path.join(folder, DATABASE_FILE))) {
    throw new Error('This backup is missing its database file.')
  }
  return { folder, manifest }
}

/**
 * Writes one backup of the data folder. The folder is assembled under a
 * hidden temporary name and renamed when complete, so a failed backup never
 * shows up in the list.
 */
export async function writeBackup(
  dataDir: string,
  reason: Exclude<BackupReason, 'pre-migration'>,
  appVersion: string
): Promise<BackupEntry> {
  const root = backupsDirectory(dataDir)
  fs.mkdirSync(root, { recursive: true })
  const createdAt = Date.now()
  let id = `${backupTimestamp(new Date(createdAt))}-${reason}`
  for (let n = 2; fs.existsSync(path.join(root, id)); n += 1) {
    id = `${backupTimestamp(new Date(createdAt))}-${reason}-${n}`
  }
  const staging = path.join(root, `.${id}.tmp`)
  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(staging, { recursive: true })

  try {
    const excludes = [HARNESS_EXCLUDED]
    let schemaVersion = 0
    const databasePath = path.join(dataDir, DATABASE_FILE)
    if (fs.existsSync(databasePath)) {
      const db = new Database(databasePath, { readonly: true, fileMustExist: true })
      try {
        schemaVersion = readSchemaVersion(db)
        await db.backup(path.join(staging, DATABASE_FILE))
      } finally {
        db.close()
      }
    }

    const configPath = path.join(dataDir, CONFIG_FILE)
    const configVersion = fs.existsSync(configPath) ? readConfigVersion(configPath) : null
    if (fs.existsSync(configPath)) {
      fs.copyFileSync(configPath, path.join(staging, CONFIG_FILE))
    }

    const library = path.join(dataDir, LIBRARY_FOLDER)
    if (fs.existsSync(library)) await defaultCopy(library, path.join(staging, LIBRARY_FOLDER))

    for (const name of AI_STORAGE_DIRECTORIES) {
      const source = path.join(dataDir, AI_FOLDER, name)
      if (fs.existsSync(source)) await defaultCopy(source, path.join(staging, AI_FOLDER, name))
    }

    const manifest: BackupManifest = {
      format: 'nexus-backup',
      formatVersion: 1,
      appVersion,
      schemaVersion,
      configVersion,
      reason,
      createdAt,
      bytes: {
        database: bytesIn(path.join(staging, DATABASE_FILE)),
        config: bytesIn(path.join(staging, CONFIG_FILE)),
        library: bytesIn(path.join(staging, LIBRARY_FOLDER)),
        ai: bytesIn(path.join(staging, AI_FOLDER))
      },
      excludes
    }
    fs.writeFileSync(path.join(staging, MANIFEST_FILE), JSON.stringify(manifest, null, 2), 'utf-8')
    fs.renameSync(staging, path.join(root, id))
    return toEntry(id, manifest)
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw error
  }
}

/**
 * Deletes automatic backups past their limits: the newest `keep` scheduled
 * backups and the newest five pre-migration backups (database folders and
 * config copies alike) stay. Manual and pre-restore backups are never
 * deleted here.
 */
export function applyRetention(dataDir: string, keepScheduled: number): string[] {
  const root = backupsDirectory(dataDir)
  const removed: string[] = []
  const backups = listBackups(dataDir)
  const drop = (reason: BackupReason, keep: number) => {
    for (const entry of backups.filter((backup) => backup.reason === reason).slice(keep)) {
      fs.rmSync(path.join(root, entry.id), { recursive: true, force: true })
      removed.push(entry.id)
    }
  }
  drop('scheduled', Math.max(1, keepScheduled))
  drop('pre-migration', PRE_MIGRATION_BACKUPS_KEPT)

  if (fs.existsSync(root)) {
    // Staging folders a quit or crash left behind (never the one being written:
    // backups are made one at a time, and retention runs after each).
    for (const name of fs.readdirSync(root).filter((entry) => /^\..+\.tmp$/.test(entry))) {
      fs.rmSync(path.join(root, name), { recursive: true, force: true })
    }
    // Config copies sort by their timestamp suffix; names differ only in it and the versions.
    const stamp = (name: string) => name.slice(-'20261008-101500-123.json'.length)
    const configCopies = fs
      .readdirSync(root)
      .filter((name) => /^pre-migration-config-v\d+-v\d+-[\d-]+\.json$/.test(name))
      .sort((a, b) => stamp(b).localeCompare(stamp(a)))
    for (const name of configCopies.slice(PRE_MIGRATION_BACKUPS_KEPT)) {
      fs.rmSync(path.join(root, name), { force: true })
      removed.push(name)
    }
  }
  return removed
}

function restorePendingPath(dataDir: string): string {
  return path.join(dataDir, RESTORE_PENDING_FILE)
}

/** Replaces the live data with what `folder` holds. Parts the backup excludes are left alone. */
async function putBackupInPlace(
  dataDir: string,
  folder: string,
  manifest: BackupManifest,
  copy: CopyOperation
): Promise<void> {
  const covers = (part: string) => !manifest.excludes.includes(part)

  if (covers(DATABASE_FILE)) {
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(path.join(dataDir, `${DATABASE_FILE}${suffix}`), { force: true })
    }
    if (fs.existsSync(path.join(folder, DATABASE_FILE))) {
      await copy(path.join(folder, DATABASE_FILE), path.join(dataDir, DATABASE_FILE))
    }
  }
  if (covers(CONFIG_FILE) && fs.existsSync(path.join(folder, CONFIG_FILE))) {
    await copy(path.join(folder, CONFIG_FILE), path.join(dataDir, CONFIG_FILE))
  }
  if (covers(`${LIBRARY_FOLDER}/`)) {
    fs.rmSync(path.join(dataDir, LIBRARY_FOLDER), { recursive: true, force: true })
    if (fs.existsSync(path.join(folder, LIBRARY_FOLDER))) {
      await copy(path.join(folder, LIBRARY_FOLDER), path.join(dataDir, LIBRARY_FOLDER))
    }
  }
  if (covers(`${AI_FOLDER}/`)) {
    for (const name of AI_STORAGE_DIRECTORIES) {
      const live = path.join(dataDir, AI_FOLDER, name)
      fs.rmSync(live, { recursive: true, force: true })
      const saved = path.join(folder, AI_FOLDER, name)
      if (fs.existsSync(saved)) await copy(saved, live)
    }
  }
}

export interface RestoreOutcome {
  restoredBackupId: string
  preRestoreBackupId: string
}

/** A pending restore failed; the data was put back as it was. */
export class RestoreFailedError extends Error {
  constructor(
    message: string,
    readonly preRestoreBackupId: string | null
  ) {
    super(message)
    this.name = 'RestoreFailedError'
  }
}

/**
 * Runs at start-up, before the config or the database is opened. If a restore
 * was scheduled, saves the current state as a `pre-restore` backup, removes
 * `nexus.db` with its WAL and SHM files, and copies the backup into place.
 * Migrations then bring an older backup up to date. If anything fails, the
 * pre-restore backup is put back and a `RestoreFailedError` is thrown for the
 * caller to show. The pending request is removed either way, so a failing
 * restore cannot loop.
 */
export async function applyPendingRestore(
  dataDir: string,
  appVersion: string,
  copy: CopyOperation = defaultCopy
): Promise<RestoreOutcome | null> {
  const pendingPath = restorePendingPath(dataDir)
  if (!fs.existsSync(pendingPath)) return null

  let backupId: string
  let source: { folder: string; manifest: BackupManifest }
  try {
    backupId = (JSON.parse(fs.readFileSync(pendingPath, 'utf-8')) as { backupId: string }).backupId
    source = requireRestorable(dataDir, backupId)
  } catch (error) {
    fs.rmSync(pendingPath, { force: true })
    throw new RestoreFailedError(
      `The backup could not be restored: ${error instanceof Error ? error.message : String(error)}`,
      null
    )
  }

  let preRestore: BackupEntry
  try {
    preRestore = await writeBackup(dataDir, 'pre-restore', appVersion)
  } catch (error) {
    fs.rmSync(pendingPath, { force: true })
    throw new RestoreFailedError(
      `Nothing was restored, because the current data could not be saved first: ${
        error instanceof Error ? error.message : String(error)
      }`,
      null
    )
  }

  try {
    await putBackupInPlace(dataDir, source.folder, source.manifest, copy)
  } catch (error) {
    const saved = requireRestorable(dataDir, preRestore.id)
    await putBackupInPlace(dataDir, saved.folder, saved.manifest, defaultCopy)
    fs.rmSync(pendingPath, { force: true })
    throw new RestoreFailedError(
      `The backup could not be restored, so your data was put back as it was: ${
        error instanceof Error ? error.message : String(error)
      }`,
      preRestore.id
    )
  }
  fs.rmSync(pendingPath, { force: true })
  return { restoredBackupId: backupId, preRestoreBackupId: preRestore.id }
}

export interface BackupServiceOptions {
  dataDir: string
  appVersion: string
  getSettings(): BackupSettings
  /** Restarts the app so `applyPendingRestore` runs before anything opens the data. */
  relaunch(): void
  logError?(message: string, error: unknown): void
}

/** The running app's handle on backups: list, create, delete, restore and the schedule. */
export class BackupService {
  private timer: NodeJS.Timeout | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly options: BackupServiceOptions) {}

  get directory(): string {
    return backupsDirectory(this.options.dataDir)
  }

  list(): BackupEntry[] {
    return listBackups(this.options.dataDir)
  }

  /** One backup at a time; a second request waits for the first. */
  createBackup(reason: 'manual' | 'scheduled' | 'pre-restore'): Promise<BackupEntry> {
    const run = this.queue.then(async () => {
      const entry = await writeBackup(this.options.dataDir, reason, this.options.appVersion)
      this.applyRetention()
      return entry
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  deleteBackup(id: string): void {
    const folder = backupFolder(this.options.dataDir, id)
    fs.rmSync(folder, { recursive: true, force: true })
  }

  applyRetention(): string[] {
    return applyRetention(this.options.dataDir, this.options.getSettings().keep)
  }

  /**
   * Validates the backup, records the request in `restore-pending.json` and
   * relaunches. The restore itself happens at the next start-up.
   */
  scheduleRestore(id: string): void {
    requireRestorable(this.options.dataDir, id)
    fs.writeFileSync(
      restorePendingPath(this.options.dataDir),
      JSON.stringify({ backupId: id, requestedAt: Date.now() }, null, 2),
      'utf-8'
    )
    this.options.relaunch()
  }

  /** Makes a scheduled backup when automatic backups are on and the newest one is too old. */
  async runScheduledBackupIfDue(now = Date.now()): Promise<BackupEntry | null> {
    const settings = this.options.getSettings()
    if (!settings.enabled) return null
    const newest = this.list().find(
      (entry) => entry.reason === 'scheduled' || entry.reason === 'manual'
    )
    if (newest && now - newest.createdAt < settings.intervalHours * 60 * 60 * 1000) return null
    return this.createBackup('scheduled')
  }

  /** Checks once now and then every six hours while the app runs. */
  start(): void {
    this.stop()
    // Pre-migration backups made at this start-up are pruned here too.
    this.queue = this.queue
      .then(() => this.applyRetention())
      .catch((error) => (this.options.logError ?? console.error)('Backup retention failed:', error))
    const check = () => {
      this.runScheduledBackupIfDue().catch((error) =>
        (this.options.logError ?? console.error)('Scheduled backup failed:', error)
      )
    }
    check()
    this.timer = setInterval(check, BACKUP_CHECK_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
