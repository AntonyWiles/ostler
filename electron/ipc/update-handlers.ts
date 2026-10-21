import { IPC_CHANNELS, type RestartToUpdateMode } from '@shared/ostler-api'
import type { UpdateService } from '../services/update-service'
import { handleIpc } from './handle-ipc'

const RESTART_MODES: readonly RestartToUpdateMode[] = ['now', 'when-agents-finish']

/** Updates (P10.1): Settings › About, the update toast and the Inbox item. */
export function registerUpdateHandlers(updateService: UpdateService): void {
  handleIpc(IPC_CHANNELS.GET_UPDATE_STATE, () => updateService.state())
  handleIpc(IPC_CHANNELS.CHECK_FOR_UPDATES, () => updateService.check())
  handleIpc(IPC_CHANNELS.DOWNLOAD_UPDATE, () => updateService.download())
  handleIpc(IPC_CHANNELS.RESTART_TO_UPDATE, (_event, mode: unknown) => {
    if (!RESTART_MODES.includes(mode as RestartToUpdateMode)) {
      throw new Error('Restart now, or when agents finish')
    }
    return updateService.restart(mode as RestartToUpdateMode)
  })
}
