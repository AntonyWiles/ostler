import * as path from 'path'
import { migrateNexusDatabase } from '../../electron/services/database/migrations'

/**
 * Creates `<dir>/<fileName>` at the latest schema version through the same
 * runner start-up uses, and returns its path. Services under test open it
 * exactly as they open the real file.
 */
export async function createMigratedDatabase(dir: string, fileName = 'nexus.db'): Promise<string> {
  const dbPath = path.join(dir, fileName)
  await migrateNexusDatabase(dbPath, {
    backupDir: path.join(dir, 'backups'),
    appVersion: 'test'
  })
  return dbPath
}
