import { BrowserWindow, ipcMain, Notification } from 'electron'
import { IPC_CHANNELS, encodeAppearanceArgument, type InitialAppearance } from '@shared/nexus-api'
import { join } from 'path'
import { BRAND } from '@shared/brand'
import { loadWindowState, trackWindowState } from '../window-state'
import { windowBackground } from './appearance'

const isDev = process.env.NODE_ENV === 'development' || !!process.env['ELECTRON_RENDERER_URL']

/**
 * Opens the main window in `appearance`: its background matches the theme, and
 * the preload hands the appearance to the page before it renders, so starting
 * in light never flashes dark.
 */
export function createWindow(appearance: InitialAppearance): BrowserWindow {
  const minSize = { width: 900, height: 600 }
  const saved = loadWindowState(minSize)
  const win = new BrowserWindow({
    ...saved.bounds,
    minWidth: minSize.width,
    minHeight: minSize.height,
    title: BRAND.fullName,
    titleBarStyle: 'default',
    backgroundColor: windowBackground(appearance),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      additionalArguments: [encodeAppearanceArgument(appearance)],
      // Prevents Chromium's internal focus state from desyncing while the
      // window is backgrounded, which otherwise leaves native controls
      // (e.g. <select> dropdowns) unresponsive to clicks until the window
      // receives a real OS focus event (such as Alt-Tab).
      backgroundThrottling: false
    }
  })

  // Show when ready to prevent flash
  trackWindowState(win)
  win.on('ready-to-show', () => {
    if (saved.maximized) win.maximize()
    win.show()
    win.focus()
  })

  // Resync Chromium's focus state whenever the OS hands focus back to the
  // window, so native popups (e.g. <select>) respond immediately instead of
  // requiring an Alt-Tab to "wake up".
  win.on('focus', () => {
    win.webContents.focus()
  })

  // Prevent new window creation
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' as const }))

  // Prevent navigation away from the app
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // Load the renderer
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

// Windows/Electron: after a native alert/confirm/prompt closes, the page
// keeps the window's focus in name only and ignores input until the window
// is re-activated -- why parts of Nexus "only worked after alt-tab". Cycling
// focus here is that re-activation, done for the user.
export function registerRefocusHandler(): void {
  ipcMain.on(IPC_CHANNELS.REFOCUS_WINDOW, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.isDestroyed()) return
    window.blur()
    window.focus()
    event.sender.focus()
  })
}

/** Brings a window back to the front, restoring it first if it was minimised. */
export function focusWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

const RECOVERY_WINDOW_MS = 60_000
const MAX_RECOVERIES_PER_WINDOW = 3
let recoveries: number[] = []

/**
 * Reloads a window whose renderer died and tells the user once that Nexus
 * recovered. A renderer that keeps dying is left alone after three reloads in
 * a minute, so a crash loop cannot spin forever.
 */
export function recoverFromRendererCrash(
  contents: Electron.WebContents,
  details: Electron.RenderProcessGoneDetails
): void {
  if (details.reason === 'clean-exit') return
  const win = BrowserWindow.fromWebContents(contents)
  if (!win || win.isDestroyed()) return
  const now = Date.now()
  recoveries = recoveries.filter((time) => now - time < RECOVERY_WINDOW_MS)
  if (recoveries.length >= MAX_RECOVERIES_PER_WINDOW) return
  recoveries.push(now)
  contents.reload()
  if (Notification.isSupported()) {
    new Notification({
      title: BRAND.name,
      body: `${BRAND.name} hit a problem and reloaded its window. Nothing you saved was lost.`
    }).show()
  }
}
