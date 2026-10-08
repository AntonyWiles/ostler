import { app, BrowserWindow, dialog } from 'electron'
import { join } from 'path'
import * as fs from 'fs'
import { BRAND } from '@shared/brand'
import { resolveDataDir } from './app/data-dir'
import { createWindow, registerRefocusHandler } from './app/window'
import { installLibraryProtocol, registerLibraryScheme } from './app/library-protocol'
import { createAppServices, type AppServices } from './app/services'
import {
  DatabaseTooNewError,
  MigrationBackupError,
  migrateNexusDatabase
} from './services/database/migrations'
import { applyPendingRestore, backupsDirectory } from './services/backup-service'

// ─── Globals ────────────────────────────────────────────────────────────────

const isSmokeTest = process.env['NEXUS_SMOKE_TEST'] === '1'

// Required for Windows to route Notification API toasts to this app instead of
// silently dropping them (unpackaged/dev builds have no shortcut-derived AUMID).
if (process.platform === 'win32') {
  app.setAppUserModelId(BRAND.appUserModelId)
}

// Initialize paths and services only after Electron is ready. This avoids
// touching app-managed paths while the Electron package is still booting.
let dataDir = ''
let services: AppServices | null = null

// ─── App Lifecycle ──────────────────────────────────────────────────────────

registerLibraryScheme()

/**
 * Gets the data folder ready before anything opens it, in this order: apply a
 * restore the user scheduled (nothing may hold `nexus.db` open while it is
 * replaced), then migrate `nexus.db`. Returns false, after telling the user,
 * when Nexus must not start: the database is from a newer build, or it could
 * not be backed up or migrated. A failed restore has already been rolled back,
 * so it is reported and start-up continues.
 */
async function prepareDataFolder(databasePath: string): Promise<boolean> {
  try {
    await applyPendingRestore(dataDir, app.getVersion())
  } catch (error) {
    dialog.showErrorBox('Restore failed', error instanceof Error ? error.message : String(error))
  }

  try {
    const result = await migrateNexusDatabase(databasePath, {
      backupDir: backupsDirectory(dataDir),
      appVersion: app.getVersion()
    })
    if (result.from !== result.to) {
      console.log(
        `Database updated from version ${result.from} to ${result.to}` +
          (result.backupPath ? `; the previous copy is at ${result.backupPath}` : '')
      )
    }
    return true
  } catch (error) {
    if (error instanceof DatabaseTooNewError) {
      dialog.showErrorBox(
        `${BRAND.name} cannot open this data`,
        `This data was written by a newer version of ${BRAND.name}. Install that version or newer.`
      )
    } else if (error instanceof MigrationBackupError) {
      dialog.showErrorBox(
        `${BRAND.name} could not back up your data`,
        `Your data needs an update, and ${BRAND.name} backs it up first. That backup failed, so nothing was changed.

${error.message}`
      )
    } else {
      dialog.showErrorBox(
        `${BRAND.name} could not update your data`,
        `The update was rolled back, so your data is as it was.

${error instanceof Error ? error.message : String(error)}`
      )
    }
    return false
  }
}

app.whenReady().then(async () => {
  dataDir = resolveDataDir(process.env, app.getPath('appData'))
  fs.mkdirSync(dataDir, { recursive: true })
  app.setPath('userData', dataDir)

  const databasePath = join(dataDir, 'nexus.db')
  // Before the config or any service opens a file in the data folder.
  if (!(await prepareDataFolder(databasePath))) {
    app.exit(1)
    return
  }

  services = await createAppServices(dataDir)
  installLibraryProtocol(services.getProject, services.libraryService)
  services.registerHandlers()
  registerRefocusHandler()
  services.attachWindow(createWindow())
  services.start()

  if (isSmokeTest) {
    console.log('NEXUS_READY')
    setTimeout(() => app.quit(), 100)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      services?.attachWindow(createWindow())
    }
  })
})

app.on('window-all-closed', () => {
  void (services?.stop() ?? Promise.resolve()).finally(() => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
})
