import { clipboard, shell } from 'electron'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import { isWatchedProject } from '../paths'
import type { EventDatabase } from '../services/event-database'
import { handleIpc } from './handle-ipc'

export interface SystemHandlerDependencies {
  configStore: ConfigStore
  database: EventDatabase
}

/** Registers the small, service-independent operating-system IPC surface. */
export function registerSystemHandlers({ configStore, database }: SystemHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.OPEN_IN_EXPLORER, (_event, path: string) => {
    const projectPaths = configStore.getProjects().map((project) => project.path)
    if (!isWatchedProject(path, projectPaths)) {
      throw new Error('Path is not within a watched project')
    }
    shell.showItemInFolder(path)
  })

  handleIpc(IPC_CHANNELS.COPY_TEXT, (_event, text: string) => {
    if (typeof text !== 'string' || text.length > 250_000) {
      throw new Error('Clipboard text is invalid or too large')
    }
    clipboard.writeText(text)
  })

  handleIpc(IPC_CHANNELS.GET_DATABASE_STATS, () => database.getStats())

  handleIpc(IPC_CHANNELS.PRUNE_DATABASE, (_event, olderThanDays: number) =>
    database.prune(olderThanDays)
  )
}
