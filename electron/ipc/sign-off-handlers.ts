import { IPC_CHANNELS, type RequestSignOffInput, type SignOffItem } from '@shared/ostler-api'
import type { SignOffService } from '../services/sign-off-service'
import { handleIpc } from './handle-ipc'

export interface SignOffHandlerDependencies {
  signOffService: SignOffService
  notifyPlanningChanged: (projectId: string) => void
}

/** Sign-offs (prompt 16): the role and approver checks are in `SignOffService`, in the main process. */
export function registerSignOffHandlers({
  signOffService,
  notifyPlanningChanged
}: SignOffHandlerDependencies) {
  handleIpc(IPC_CHANNELS.LIST_SIGN_OFFS_FOR_ITEM, async (_event, item: SignOffItem) =>
    signOffService.forItem(item)
  )
  handleIpc(IPC_CHANNELS.REQUEST_SIGN_OFF, async (_event, input: RequestSignOffInput) => {
    const created = signOffService.request(input)
    notifyPlanningChanged(created.projectId)
    return created
  })
  handleIpc(IPC_CHANNELS.APPROVE_SIGN_OFF, async (_event, id: string) => {
    const answered = signOffService.approve(id)
    notifyPlanningChanged(answered.projectId)
    return answered
  })
  handleIpc(IPC_CHANNELS.SEND_BACK_SIGN_OFF, async (_event, id: string, note: string) => {
    const answered = signOffService.sendBack(id, note)
    notifyPlanningChanged(answered.projectId)
    return answered
  })
  handleIpc(IPC_CHANNELS.CANCEL_SIGN_OFF, async (_event, id: string) => {
    signOffService.cancel(id)
  })
  handleIpc(IPC_CHANNELS.LIST_SIGN_OFFS_FOR_PROJECT, async (_event, projectId: string) =>
    signOffService.forProject(projectId)
  )
  handleIpc(IPC_CHANNELS.LIST_SIGN_OFFS_WAITING_FOR_ME, async () => signOffService.waitingForMe())
}
