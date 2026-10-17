import { BrowserWindow, Notification, type BrowserWindowConstructorOptions } from 'electron'
import {
  encodeAppearanceArgument,
  encodeLocaleArgument,
  type InitialAppearance
} from '@shared/nexus-api'
import { join } from 'path'
import { BRAND } from '@shared/brand'
import { loadWindowState, trackWindowState } from '../window-state'
import { windowBackground } from './appearance'
import { currentLocale } from './locale'
import { t } from '@shared/i18n'

const isDev = process.env.NODE_ENV === 'development' || !!process.env['ELECTRON_RENDERER_URL']

/**
 * A Nexus started by Playwright or another driver (it passes a remote-debugging
 * port, or NEXUS_OFF_SCREEN=1) keeps its windows left of every display and never
 * takes the focus, so tests and agents never get in the person's way.
 * NEXUS_ON_SCREEN=1 shows them anyway.
 */
export const offScreen =
  process.env['NEXUS_ON_SCREEN'] !== '1' &&
  (process.env['NEXUS_OFF_SCREEN'] === '1' ||
    process.argv.some((arg) => arg.startsWith('--remote-debugging-port')))

/** Moves `win` left of all displays and shows it without focus. */
export function showOffScreen(win: BrowserWindow): void {
  // Required lazily: `screen` is only usable once the app is ready.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { screen } = require('electron') as typeof import('electron')
  const left = Math.min(...screen.getAllDisplays().map((display) => display.bounds.x))
  win.setPosition(left - win.getBounds().width - 200, 0)
  win.showInactive()
}

export interface WindowOptions {
  /** The title bar and icon (P8.2, `DesktopIntegration.windowOptions`). */
  chrome?: Partial<BrowserWindowConstructorOptions>
  /** Stay hidden in the tray: a start at sign-in with background mode on. */
  hidden?: boolean
}

/**
 * Opens the main window in `appearance`: its background matches the theme, and
 * the preload hands the appearance to the page before it renders, so starting
 * in light never flashes dark.
 */
export function createWindow(
  appearance: InitialAppearance,
  options: WindowOptions = {}
): BrowserWindow {
  const minSize = { width: 900, height: 600 }
  const saved = loadWindowState(minSize)
  const win = new BrowserWindow({
    ...saved.bounds,
    minWidth: minSize.width,
    minHeight: minSize.height,
    title: BRAND.fullName,
    titleBarStyle: 'default',
    ...options.chrome,
    backgroundColor: windowBackground(appearance),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      additionalArguments: [
        encodeAppearanceArgument(appearance),
        encodeLocaleArgument(currentLocale())
      ],
      // Prevents Chromium's internal focus state from desyncing while the
      // window is backgrounded, which otherwise leaves native controls
      // (e.g. <select> dropdowns) unresponsive to clicks until the window
      // receives a real OS focus event (such as Alt-Tab).
      backgroundThrottling: false
    }
  })

  // A window driven by tests or agents stays silent too: no focus chime (N3.5).
  if (offScreen) win.webContents.setAudioMuted(true)

  // Show when ready to prevent flash
  trackWindowState(win)
  win.on('ready-to-show', () => {
    if (options.hidden) return
    if (offScreen) return showOffScreen(win)
    if (saved.maximized) win.maximize()
    win.show()
    win.focus()
  })

  // Resync Chromium's focus state whenever the OS hands focus back to the
  // window, so native popups (e.g. <select>) respond immediately instead of
  // requiring an Alt-Tab to "wake up".
  win.on('focus', () => {
    if (offScreen) return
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

/** Brings a window back to the front, restoring it first if it was minimised. */
export function focusWindow(win: BrowserWindow): void {
  if (offScreen) return showOffScreen(win)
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
      body: t('desktop:window.hitProblemReloadedWindow')
    }).show()
  }
}
