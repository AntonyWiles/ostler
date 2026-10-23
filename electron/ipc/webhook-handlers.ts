import {
  IPC_CHANNELS,
  type AddWebhookInput,
  type UpdateWebhookInput,
  type WatchedProject
} from '@shared/ostler-api'
import type { WebhookService } from '../services/webhook-service'
import { handleIpc } from './handle-ipc'

/**
 * Telling the team (integrations phase 4): Project settings › Sharing ›
 * Tell the team. The address comes in to add or replace a webhook and is
 * never sent back; the project must be one Ostler knows.
 */
export function registerWebhookHandlers(
  webhooks: WebhookService,
  getProject: (projectId: string) => WatchedProject
): void {
  handleIpc(IPC_CHANNELS.LIST_WEBHOOKS, (_event, projectId: string) =>
    webhooks.list(getProject(projectId).id)
  )
  handleIpc(IPC_CHANNELS.ADD_WEBHOOK, (_event, input: AddWebhookInput) =>
    webhooks.add({ ...input, projectId: getProject(input?.projectId).id })
  )
  handleIpc(IPC_CHANNELS.UPDATE_WEBHOOK, (_event, id: string, input: UpdateWebhookInput) =>
    webhooks.update(id, input)
  )
  handleIpc(IPC_CHANNELS.REMOVE_WEBHOOK, (_event, id: string) => webhooks.remove(id))
  handleIpc(IPC_CHANNELS.TEST_WEBHOOK, (_event, id: string) => webhooks.test(id))
}
