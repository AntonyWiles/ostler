import { shell } from 'electron'
import * as fs from 'fs'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type { BackupService } from '../services/backup-service'
import { handleIpc } from './handle-ipc'

export interface BackupHandlerDependencies {
  backupService: BackupService
}

/**
 * Backups of the data folder. Ids arrive from the renderer and are checked by
 * BackupService (a plain folder name directly under `backups/`), so no path
 * from the renderer ever reaches the filesystem.
 */
export function registerBackupHandlers({ backupService }: BackupHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.LIST_BACKUPS, () => backupService.list())

  handleIpc(IPC_CHANNELS.CREATE_BACKUP, () => backupService.createBackup('manual'))

  handleIpc(IPC_CHANNELS.RESTORE_BACKUP, (_event, backupId: string) => {
    backupService.scheduleRestore(backupId)
  })

  handleIpc(IPC_CHANNELS.DELETE_BACKUP, (_event, backupId: string) => {
    backupService.deleteBackup(backupId)
  })

  handleIpc(IPC_CHANNELS.OPEN_BACKUPS_FOLDER, async () => {
    fs.mkdirSync(backupService.directory, { recursive: true })
    const error = await shell.openPath(backupService.directory)
    if (error) throw new Error(error)
  })
}
