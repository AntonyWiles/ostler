import { AsyncLocalStorage } from 'node:async_hooks'
import type { BrowserWindow, WebContents } from 'electron'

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

// ─── Every Nexus window (N5.8a) ──────────────────────────────────────────────

/** The main window and every pop-out: the windows a change event reaches. */
const nexusWindows = new Set<BrowserWindow>()

/** Adds a window to the broadcast until it closes. */
export function registerNexusWindow(win: BrowserWindow): void {
  nexusWindows.add(win)
  win.on('closed', () => nexusWindows.delete(win))
}

/** The Nexus windows still open, the main window first. */
export function openNexusWindows(): BrowserWindow[] {
  return [...nexusWindows].filter((win) => !win.isDestroyed())
}

/**
 * Sends a change event to every Nexus window, so a pop-out shows a change made
 * anywhere at once. Replies meant for one window (an AI stream, a navigation
 * request) use `sendToWindow` instead.
 */
export function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of openNexusWindows()) sendToWindow(win, channel, payload)
}

// ─── The window that asked ───────────────────────────────────────────────────

const asking = new AsyncLocalStorage<WebContents>()

/**
 * Runs an IPC handler knowing which renderer asked (`handleIpc` wraps every
 * handler in it), across its awaits, so a dialog or a reply goes to that window.
 */
export function runAsking<T>(sender: WebContents | undefined, run: () => T): T {
  return sender ? asking.run(sender, run) : run()
}

/** The Nexus window whose IPC call is being handled, or null outside one. */
export function askingWindow(): BrowserWindow | null {
  const sender = asking.getStore()
  if (!sender) return null
  return openNexusWindows().find((win) => win.webContents === sender) ?? null
}
