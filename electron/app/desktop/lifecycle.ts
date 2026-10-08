/**
 * When Nexus quits (P8.2). With background mode on, closing the window hides
 * it and everything keeps running: reminders fire, embedded agents carry on.
 * With it off, closing the window quits, as before. Either way the services
 * stop only on a real quit, before the app exits, in their existing order
 * (`stopServices` in services.ts), so a closed window never stops an
 * embedded agent mid-run.
 */

export interface QuitControllerDependencies {
  backgroundMode(): boolean
  /** Stops every service, in order. */
  stopServices(): Promise<void>
  /** Asks the app to quit (`app.quit`); called again once the services have stopped. */
  quit(): void
}

export interface QuitController {
  /** The window's `close`: hides instead when background mode is on. Returns true when it hid. */
  onWindowClose(event: { preventDefault(): void }, hide: () => void): boolean
  /** `window-all-closed`: quits, unless the window only hid. */
  onWindowAllClosed(): void
  /** `before-quit`: holds the quit until the services have stopped, once. */
  onBeforeQuit(event: { preventDefault(): void }): void
  /**
   * Marks a real quit before one starts: restart-to-update (P10.1) closes the
   * window first, which must not hide it to the tray instead.
   */
  beginQuit(): void
  /** A real quit is under way (Exit, the tray's Quit, Windows signing out). */
  readonly quitting: boolean
}

export function createQuitController(deps: QuitControllerDependencies): QuitController {
  let quitting = false
  let stopping: Promise<void> | null = null
  let stopped = false
  return {
    get quitting() {
      return quitting
    },
    beginQuit() {
      quitting = true
    },
    onWindowClose(event, hide) {
      if (quitting || !deps.backgroundMode()) return false
      event.preventDefault()
      hide()
      return true
    },
    onWindowAllClosed() {
      deps.quit()
    },
    onBeforeQuit(event) {
      quitting = true
      if (stopped) return
      event.preventDefault()
      if (stopping) return
      stopping = deps
        .stopServices()
        .catch((error) => console.error('Stopping services failed:', error))
        .finally(() => {
          stopped = true
          deps.quit()
        })
    }
  }
}
