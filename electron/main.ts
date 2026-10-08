import { app, BrowserWindow, dialog } from 'electron'
import { join } from 'path'
import * as fs from 'fs'
import { BRAND } from '@shared/brand'
import { resolveDataDir } from './app/data-dir'
import {
  createWindow,
  focusWindow,
  recoverFromRendererCrash,
  registerRefocusHandler
} from './app/window'
import { appLog, initLogging, recordProcessFailures } from './app/logging'
import { denyWebPermissions } from './app/security'
import { initialAppearance, watchSystemAppearance } from './app/appearance'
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

// The data folder is resolved and pinned before anything else, because the
// single-instance lock below is keyed to it: a scratch instance with its own
// NEXUS_USER_DATA runs beside the owner's, and a second launch against the same
// folder bounces off the first. Locking before setPath would key every
// instance to the default folder.
const dataDir = resolveDataDir(process.env, app.getPath('appData'))
fs.mkdirSync(dataDir, { recursive: true })
app.setPath('userData', dataDir)
const isPrimaryInstance = app.requestSingleInstanceLock()

let services: AppServices | null = null
let mainWindow: BrowserWindow | null = null

/**
 * The argv of a second launch, after the first instance has focused itself.
 * Nothing uses it yet; deep links (P8.2) will.
 */
function onSecondInstance(argv: string[]): void {
  void argv
}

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
      appLog.info(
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

function openMainWindow(): void {
  if (!services) return
  mainWindow = createWindow(initialAppearance(services.configStore.get().ui))
  services.attachWindow(mainWindow)
}

if (!isPrimaryInstance) {
  // Another instance owns this data folder; it focuses itself on 'second-instance'.
  app.quit()
} else {
  initLogging(dataDir)
  recordProcessFailures(app, recoverFromRendererCrash)
  app.on('second-instance', (_event, argv) => {
    if (mainWindow && !mainWindow.isDestroyed()) focusWindow(mainWindow)
    onSecondInstance(argv)
  })
  app.whenReady().then(startApp)
  app.on('window-all-closed', () => {
    void (services?.stop() ?? Promise.resolve()).finally(() => {
      if (process.platform !== 'darwin') {
        app.quit()
      }
    })
  })
}

async function startApp(): Promise<void> {
  const databasePath = join(dataDir, 'nexus.db')
  // Before the config or any service opens a file in the data folder.
  if (!(await prepareDataFolder(databasePath))) {
    app.exit(1)
    return
  }

  denyWebPermissions()
  services = await createAppServices(dataDir)
  installLibraryProtocol(services.getProject, services.libraryService)
  services.registerHandlers()
  registerRefocusHandler()
  watchSystemAppearance()
  openMainWindow()
  services.start()

  if (isSmokeTest) {
    console.log('NEXUS_READY')
    setTimeout(() => app.quit(), 100)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow()
    }
  })
}
