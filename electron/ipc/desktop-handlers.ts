import { IPC_CHANNELS, normalizeMenuContext } from '@shared/nexus-api'
import type { DesktopIntegration } from '../app/desktop/desktop'
import type { EditFlusher } from '../app/desktop/edit-flush'
import { handleIpc } from './handle-ipc'

/**
 * Windows integration (P8.2): the renderer says where the person is (the
 * menu's Go list and deep links follow it), pops up the application menu from
 * the title bar, and asks which title bar its window has.
 */
export function registerDesktopHandlers(desktop: DesktopIntegration): void {
  handleIpc(IPC_CHANNELS.SET_MENU_CONTEXT, (_event, context: unknown) => {
    desktop.setMenuContext(normalizeMenuContext(context))
  })
  handleIpc(IPC_CHANNELS.POPUP_APP_MENU, (_event, position: unknown) => {
    const { x, y } = (position ?? {}) as { x?: unknown; y?: unknown }
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x + y)) {
      throw new Error('Pop the menu up at a point in the window')
    }
    desktop.popupMenu(x, y)
  })
  handleIpc(IPC_CHANNELS.GET_WINDOW_CHROME, () => ({
    customTitleBar: desktop.usesCustomTitleBar
  }))
}

/** The window's answer when it has saved its edits on quit (R1.5). */
export function registerEditFlushHandler(flusher: EditFlusher): void {
  handleIpc(IPC_CHANNELS.EDITS_FLUSHED, (_event, requestId: unknown) => {
    flusher.acknowledge(requestId)
  })
}
