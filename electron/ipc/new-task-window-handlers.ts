import { IPC_CHANNELS } from '@shared/ostler-api'
import { handleIpc } from './handle-ipc'

/** What the New task window channels need: the windows. */
export interface NewTaskWindowHandlerDependencies {
  open(projectId: unknown, draft: unknown): boolean
  takeOutgoing(sender: unknown): unknown
  giveBack(sender: unknown, draft: unknown): void
  takeReturned(projectId: unknown): unknown
}

/**
 * New task in its own window: move a draft out to a window, take it there, hand it back to the
 * main window, and take it back. Ids and the draft size are checked in main.
 */
export function registerNewTaskWindowHandlers(deps: NewTaskWindowHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.NEW_TASK_WINDOW_OPEN, (_event, projectId: unknown, draft: unknown) => {
    // Not opened: a window for the project was already open and came forward instead.
    return { opened: deps.open(projectId, draft) }
  })
  handleIpc(IPC_CHANNELS.NEW_TASK_WINDOW_TAKE, (event) => deps.takeOutgoing(event.sender))
  handleIpc(IPC_CHANNELS.NEW_TASK_WINDOW_RETURN, (event, draft: unknown) => {
    deps.giveBack(event.sender, draft)
  })
  handleIpc(IPC_CHANNELS.NEW_TASK_WINDOW_TAKE_RETURNED, (_event, projectId: unknown) =>
    deps.takeReturned(projectId)
  )
}
