import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Result } from '@shared/nexus-api'

type IpcHandler<TArgs extends unknown[], TValue> = (
  event: IpcMainInvokeEvent,
  ...args: TArgs
) => TValue | Promise<TValue>

/**
 * Registers an IPC handler that always returns the Nexus Result contract.
 * Domain handlers can throw normally; raw exceptions never cross the bridge.
 */
export function handleIpc<TArgs extends unknown[], TValue>(
  channel: string,
  handler: IpcHandler<TArgs, TValue>
): void {
  ipcMain.handle(channel, async (event, ...args: TArgs): Promise<Result<TValue>> => {
    try {
      return { ok: true, value: await handler(event, ...args) }
    } catch (error) {
      return { ok: false, error: String(error) }
    }
  })
}
