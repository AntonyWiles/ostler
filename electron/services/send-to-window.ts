import type { BrowserWindow } from 'electron'

/**
 * Sends to a window's renderer, if it is still there. Services keep emitting
 * while the app quits, after the window or its web contents are destroyed, and
 * sending to either then throws "Object has been destroyed".
 */
export function sendToWindow(
  win: BrowserWindow | null | undefined,
  channel: string,
  payload: unknown
): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send(channel, payload)
}
