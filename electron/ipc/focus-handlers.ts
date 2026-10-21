import { IPC_CHANNELS } from '@shared/ostler-api'
import type { WatchedProject } from '@shared/ostler-api'
import { Refusal } from '@shared/refusal'
import type { FocusService } from '../services/focus-service'
import { handleIpc } from './handle-ipc'

export interface FocusHandlerDependencies {
  focus: FocusService
  getProject(projectId: string): WatchedProject
}

/**
 * Focus (N3.5): every change goes through `FocusService`, whose change
 * listener tells the window and the tray, so these handlers do not notify.
 */
export function registerFocusHandlers(deps: FocusHandlerDependencies): void {
  const { focus, getProject } = deps
  handleIpc(IPC_CHANNELS.GET_FOCUS, () => focus.get())
  handleIpc(
    IPC_CHANNELS.START_FOCUS,
    (_event, projectId: string, workItemId: string, minutes: unknown) =>
      focus.start(getProject(projectId).id, workItemId, minutes)
  )
  handleIpc(IPC_CHANNELS.STOP_FOCUS, () => focus.stop())
  handleIpc(IPC_CHANNELS.CHOOSE_FOCUS_END, (_event, choice: unknown) => {
    if (choice !== 'break' && choice !== 'keep' && choice !== 'stop')
      throw new Refusal('Choose break, keep or stop')
    return focus.choose(choice)
  })
}
