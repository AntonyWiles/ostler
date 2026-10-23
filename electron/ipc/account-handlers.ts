import {
  IPC_CHANNELS,
  type AccountAppInput,
  type AccountCapability,
  type AccountProvider,
  type ConnectAccountInput
} from '@shared/ostler-api'
import type { ConnectedAccountsService } from '../services/accounts/connected-accounts-service'
import { handleIpc } from './handle-ipc'

/**
 * Connected accounts (docs/plans/integrations/overview.md, phase 0): Settings ›
 * Connections › Accounts. Signing in happens in the system browser, started
 * from main; tokens and passwords stay in main. A CalDAV password comes in
 * once, to connect, and is never sent back.
 */
export function registerAccountHandlers(accounts: ConnectedAccountsService): void {
  handleIpc(IPC_CHANNELS.LIST_ACCOUNTS, () => accounts.list())
  handleIpc(IPC_CHANNELS.LIST_ACCOUNT_PROVIDERS, () => accounts.providers())
  handleIpc(IPC_CHANNELS.CONNECT_ACCOUNT, (_event, input: ConnectAccountInput) =>
    accounts.connect(input)
  )
  handleIpc(
    IPC_CHANNELS.ADD_ACCOUNT_CAPABILITIES,
    (_event, id: string, capabilities: AccountCapability[]) =>
      accounts.addCapabilities(id, Array.isArray(capabilities) ? capabilities : [])
  )
  handleIpc(IPC_CHANNELS.DISCONNECT_ACCOUNT, (_event, id: string) => accounts.disconnect(id))
  handleIpc(IPC_CHANNELS.SET_ACCOUNT_APP, (_event, input: AccountAppInput) =>
    accounts.setApp(input)
  )
  handleIpc(IPC_CHANNELS.REMOVE_ACCOUNT_APP, (_event, provider: AccountProvider) =>
    accounts.removeApp(provider)
  )
}
