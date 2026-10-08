// ─── Backups ────────────────────────────────────────────────────────────────

/**
 * Why a backup exists. Only `scheduled` and `pre-migration` backups are ever
 * deleted automatically (retention); `manual` and `pre-restore` stay until the
 * user deletes them.
 */
export type BackupReason = 'manual' | 'scheduled' | 'pre-restore' | 'pre-migration'

/** `manifest.json` inside every backup folder. */
export interface BackupManifest {
  format: 'nexus-backup'
  formatVersion: 1
  appVersion: string
  /** `PRAGMA user_version` of the saved `nexus.db`. */
  schemaVersion: number
  /** `configVersion` of the saved `config.json`, or null when no config was saved. */
  configVersion: number | null
  reason: BackupReason
  /** Epoch milliseconds. */
  createdAt: number
  bytes: { database: number; config: number; library: number; ai: number }
  /** Parts of the data folder this backup deliberately does not hold. */
  excludes: string[]
}

/** One backup as Settings lists it. */
export interface BackupEntry {
  /** The folder name under `<dataDir>/backups/`. */
  id: string
  reason: BackupReason
  createdAt: number
  sizeBytes: number
  appVersion: string
  schemaVersion: number
  /** Null when the backup can be restored; otherwise why not. */
  restoreBlockedReason: string | null
}

export interface BackupSettings {
  enabled: boolean
  /** A scheduled backup is made when the newest backup is older than this. */
  intervalHours: number
  /** Scheduled backups kept; older ones are deleted. */
  keep: number
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  enabled: true,
  intervalHours: 24,
  keep: 7
}

/** Clamps stored or user-entered backup settings to values the scheduler accepts. */
export function normalizeBackupSettings(
  value: Partial<BackupSettings> | undefined
): BackupSettings {
  const whole = (input: unknown, fallback: number, min: number, max: number): number => {
    const number = Math.floor(Number(input))
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
  }
  return {
    enabled: typeof value?.enabled === 'boolean' ? value.enabled : DEFAULT_BACKUP_SETTINGS.enabled,
    intervalHours: whole(value?.intervalHours, DEFAULT_BACKUP_SETTINGS.intervalHours, 1, 24 * 30),
    keep: whole(value?.keep, DEFAULT_BACKUP_SETTINGS.keep, 1, 100)
  }
}
