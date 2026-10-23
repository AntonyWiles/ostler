import { IPC_CHANNELS, type OrgPolicy, type SetSyncServerInput } from '@shared/ostler-api'
import { policySummary } from '../services/policy'
import type { SyncServerSettings } from '../services/sync/sync-server-settings'
import { handleIpc } from './handle-ipc'

/**
 * The organisation's policy and the sync server (docs/plans/integrations/overview.md,
 * phase 7). The renderer is told what the policy sets, never its client IDs;
 * a sync server's access key comes in once, to save, and is never sent back.
 */
export function registerPolicyHandlers({
  policy,
  syncServer
}: {
  policy(): OrgPolicy
  syncServer: SyncServerSettings | null
}): void {
  handleIpc(IPC_CHANNELS.GET_POLICY, () => policySummary(policy()))
  handleIpc(IPC_CHANNELS.GET_SYNC_SERVER, () => syncServer?.state() ?? null)
  handleIpc(IPC_CHANNELS.SET_SYNC_SERVER, (_event, input: SetSyncServerInput) => {
    if (!syncServer) return null
    return syncServer.set(input)
  })
  handleIpc(IPC_CHANNELS.CLEAR_SYNC_SERVER, () => syncServer?.clear() ?? null)
}
