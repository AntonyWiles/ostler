import { IPC_CHANNELS } from '@shared/ostler-api'
import type { ChangeHistoryClear, ChangeHistoryQuery } from '@shared/ostler-api'
import type { ChangeHistoryService } from '../services/change-history/history-service'
import { handleIpc } from './handle-ipc'

/**
 * Undo history: the person's own changes, step by step. Undo and redo run as
 * IPC calls like any other, so each is recorded as a step of its own.
 */
export function registerChangeHistoryHandlers({
  changeHistory
}: {
  changeHistory: ChangeHistoryService
}): void {
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_LIST, async (_event, query?: ChangeHistoryQuery) =>
    changeHistory.list(query ?? {})
  )
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_DETAILS, async (_event, entryId: string) =>
    changeHistory.details(String(entryId))
  )
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_HEAD, async () => changeHistory.head())
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_STATS, async () => changeHistory.stats())
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_UNDO, async (_event, entryId: string) =>
    changeHistory.undo(String(entryId))
  )
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_REDO, async (_event, entryId: string) =>
    changeHistory.redo(String(entryId))
  )
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_UNDO_LATEST, async () => changeHistory.undoLatest())
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_REDO_LATEST, async () => changeHistory.redoLatest())
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_DELETE, async (_event, entryId: string) =>
    changeHistory.delete(String(entryId))
  )
  handleIpc(IPC_CHANNELS.CHANGE_HISTORY_CLEAR, async (_event, options?: ChangeHistoryClear) =>
    changeHistory.clear({
      olderThan: typeof options?.olderThan === 'number' ? options.olderThan : undefined,
      projectId: typeof options?.projectId === 'string' ? options.projectId : undefined
    })
  )
}
