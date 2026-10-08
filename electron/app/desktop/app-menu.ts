import type { MenuItemConstructorOptions } from 'electron'
import { BRAND } from '@shared/brand'
import { SHORTCUTS, menuAccelerator, type ShortcutId } from '@shared/shortcuts'
import type { AppCommand, MenuContext, ThemeSetting } from '@shared/nexus-api'

/**
 * The application menu (P8.2), built from the shared shortcut table so a key
 * shown beside an item is the key that works. `buildMenuTemplate` is pure:
 * items carry the `AppCommand` they send instead of a click handler, and
 * `toElectronTemplate` wires the clicks. The title bar's menu button pops up
 * this same menu.
 *
 * Keys from the shortcut table are shown, not registered: the renderer's one
 * keyboard handler handles them (see src/shared/shortcuts.ts). The roles
 * (Edit, zoom, full screen, and Reload and DevTools in development) keep their
 * own keys.
 */

export type MenuTemplateItem = Omit<MenuItemConstructorOptions, 'click' | 'submenu'> & {
  command?: AppCommand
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

/** A role that keeps its own behaviour, with the table's key where the table has one. */
function roleItem(
  role: NonNullable<MenuItemConstructorOptions['role']>,
  label: string,
  id?: ShortcutId
): MenuTemplateItem {
  const accelerator = id ? menuAccelerator(keysOf(id)) : null
  return { role, label, ...(accelerator ? { accelerator } : {}) }
}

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
      roleItem('zoomIn', 'Zoom in', 'zoom-in'),
      roleItem('zoomOut', 'Zoom out', 'zoom-out'),
      roleItem('resetZoom', 'Reset zoom', 'zoom-reset'),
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

/** Wires each item's command to `send`, for `Menu.buildFromTemplate`. */
export function toElectronTemplate(
  items: MenuTemplateItem[],
  send: (command: AppCommand) => void
): MenuItemConstructorOptions[] {
  return items.map(({ command, submenu, ...item }) => ({
    ...item,
    ...(command ? { click: () => send(command) } : {}),
    ...(submenu ? { submenu: toElectronTemplate(submenu, send) } : {})
  }))
}
