import { clipboard, ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import { isWatchedProject } from '../paths'
import type { EventDatabase } from '../services/event-database'

export interface SystemHandlerDependencies {
  configStore: ConfigStore
  database: EventDatabase
}

/** Registers the small, service-independent operating-system IPC surface. */
export function registerSystemHandlers({ configStore, database }: SystemHandlerDependencies): void {
  ipcMain.handle(IPC_CHANNELS.OPEN_IN_EXPLORER, async (_event, path: string) => {
    try {
      const projectPaths = configStore.getProjects().map((project) => project.path)
      if (!isWatchedProject(path, projectPaths)) {
        throw new Error('Path is not within a watched project')
      }
      shell.showItemInFolder(path)
      return { ok: true, value: undefined }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.COPY_TEXT, async (_event, text: string) => {
    try {
      if (typeof text !== 'string' || text.length > 250_000) {
        throw new Error('Clipboard text is invalid or too large')
      }
      clipboard.writeText(text)
      return { ok: true, value: undefined }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_DATABASE_STATS, async () => {
    try {
      return { ok: true, value: database.getStats() }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PRUNE_DATABASE, async (_event, olderThanDays: number) => {
    try {
      return { ok: true, value: database.prune(olderThanDays) }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })
}
