import type { MenuItemConstructorOptions } from 'electron'
import { BRAND } from '@shared/brand'
import { SHORTCUTS, menuAccelerator, type ShortcutId } from '@shared/shortcuts'
import type { AppCommand, MenuContext, ThemeSetting } from '@shared/nexus-api'
import type { ZoomStep } from '@shared/zoom'

/**
 * The application menu (P8.2), built from the shared shortcut table so a key
 * shown beside an item is the key that works. `buildMenuTemplate` is pure:
 * items carry the `AppCommand` they send instead of a click handler, and
 * `toElectronTemplate` wires the clicks. The title bar's menu button pops up
 * this same menu.
 *
 * Keys from the shortcut table are shown, not registered: the renderer's one
 * keyboard handler handles them (see src/shared/shortcuts.ts). The roles
 * (Edit, full screen, and Reload and DevTools in development) keep their own
 * keys. Zoom is main's own (P9.2): its items register their keys and carry a
 * `zoom` step, which main applies and saves as `ui.zoom`.
 */

export type MenuTemplateItem = Omit<MenuItemConstructorOptions, 'click' | 'submenu'> & {
  command?: AppCommand
  /** A zoom item: main changes the page zoom itself. */
  zoom?: ZoomStep
  submenu?: MenuTemplateItem[]
}

export interface MenuTemplateOptions {
  context: MenuContext
  theme: ThemeSetting
  /** Reload and DevTools appear only in development. */
  isDev: boolean
}

function keysOf(id: ShortcutId): string {
  return SHORTCUTS.find((entry) => entry.id === id)?.keys ?? ''
}

/** A menu item that runs a shortcut's handler, showing its key without registering it. */
function shortcutItem(id: ShortcutId, label: string): MenuTemplateItem {
  const accelerator = menuAccelerator(keysOf(id))
  return {
    label,
    command: { kind: 'shortcut', id },
    ...(accelerator ? { accelerator, registerAccelerator: false } : {})
  }
}

/** A zoom item, with the table's key registered: nothing else handles zoom keys. */
function zoomItem(zoom: ZoomStep, label: string, id: ShortcutId): MenuTemplateItem {
  const accelerator = menuAccelerator(keysOf(id))
  return { label, zoom, ...(accelerator ? { accelerator } : {}) }
}

/**
 * The same steps on the other keys people press for them: Ctrl++ (Shift and
 * =) and the number pad. Hidden, so the menu shows one key per item.
 */
const ZOOM_ALTERNATIVES: MenuTemplateItem[] = [
  { label: 'Zoom in', zoom: 'in', accelerator: 'CmdOrCtrl+Plus', visible: false },
  { label: 'Zoom in', zoom: 'in', accelerator: 'CmdOrCtrl+numadd', visible: false },
  { label: 'Zoom out', zoom: 'out', accelerator: 'CmdOrCtrl+numsub', visible: false },
  { label: 'Reset zoom', zoom: 'reset', accelerator: 'CmdOrCtrl+num0', visible: false }
]

const separator: MenuTemplateItem = { type: 'separator' }

const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

export function buildMenuTemplate({
  context,
  theme,
  isDev
}: MenuTemplateOptions): MenuTemplateItem[] {
  const inProject = context.project !== null
  const file: MenuTemplateItem = {
    label: '&File',
    submenu: [
      shortcutItem('new-task', 'New task'),
      shortcutItem('quick-add', 'Quick add'),
      { label: 'New project…', command: { kind: 'new-project' } },
      separator,
      { label: 'Import…', command: { kind: 'import' } },
      { label: 'Export…', command: { kind: 'export' }, enabled: inProject },
      { label: 'Print…', command: { kind: 'print' }, enabled: context.printable },
      separator,
      shortcutItem('settings', 'Settings'),
      separator,
      { role: 'quit', label: 'Exit' }
    ]
  }
  const edit: MenuTemplateItem = {
    label: '&Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      separator,
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'delete' },
      separator,
      { role: 'selectAll' }
    ]
  }
  const view: MenuTemplateItem = {
    label: '&View',
    submenu: [
      shortcutItem('go-home', 'Home'),
      shortcutItem('go-inbox', 'Inbox'),
      shortcutItem('sidebar', 'Toggle sidebar'),
      separator,
      {
        label: 'Theme',
        submenu: THEMES.map((choice) => ({
          label: choice.label,
          type: 'radio' as const,
          checked: theme === choice.value,
          command: { kind: 'theme' as const, theme: choice.value }
        }))
      },
      separator,
      zoomItem('in', 'Zoom in', 'zoom-in'),
      zoomItem('out', 'Zoom out', 'zoom-out'),
      zoomItem('reset', 'Reset zoom', 'zoom-reset'),
      ...ZOOM_ALTERNATIVES,
      separator,
      { role: 'togglefullscreen', label: 'Full screen' },
      ...(isDev
        ? [
            separator,
            { role: 'reload' as const, label: 'Reload' },
            { role: 'toggleDevTools' as const, label: 'Developer tools' }
          ]
        : [])
    ]
  }
  const go: MenuTemplateItem = {
    label: '&Go',
    submenu: [
      shortcutItem('palette', 'Search…'),
      separator,
      ...(inProject
        ? context.views.map((entry) => {
            const accelerator = entry.keys ? menuAccelerator(entry.keys) : null
            return {
              label: entry.label,
              command: { kind: 'open-view' as const, view: entry.id },
              ...(accelerator ? { accelerator, registerAccelerator: false } : {})
            }
          })
        : [{ label: 'Open a project to go to its views', enabled: false }])
    ]
  }
  const help: MenuTemplateItem = {
    label: '&Help',
    submenu: [
      { label: 'User guide', command: { kind: 'user-guide' } },
      shortcutItem('shortcut-help', 'Keyboard shortcuts'),
      { label: "What's new", command: { kind: 'whats-new' } },
      separator,
      { label: 'Report a problem…', command: { kind: 'report-problem' } },
      { label: 'Copy diagnostics', command: { kind: 'copy-diagnostics' } },
      separator,
      { label: `About ${BRAND.name}`, command: { kind: 'about' } }
    ]
  }
  return [file, edit, view, go, help]
}

/** Wires each item's command to `send`, and each zoom item to `zoom`, for `Menu.buildFromTemplate`. */
export function toElectronTemplate(
  items: MenuTemplateItem[],
  send: (command: AppCommand) => void,
  zoom: (step: ZoomStep) => void = () => {}
): MenuItemConstructorOptions[] {
  return items.map(({ command, zoom: step, submenu, ...item }) => ({
    ...item,
    ...(command ? { click: () => send(command) } : {}),
    ...(step ? { click: () => zoom(step) } : {}),
    ...(submenu ? { submenu: toElectronTemplate(submenu, send, zoom) } : {})
  }))
}
