/**
 * The shortcut table (information-architecture.md, "Keyboard shortcuts") as
 * plain data, with no imports, so `scripts/generate-shortcuts-doc.cjs` can
 * read it to write the user guide's shortcuts page. The handlers, the `?`
 * overlay, menus and tooltips read it through `shortcuts.ts`. P8.2 moves it to
 * src/shared so the main-process menu reads it too.
 */

/** Where a shortcut works, in the order the overlay and the user guide list them. */
export const SHORTCUT_GROUPS = [
  { id: 'anywhere', label: 'Anywhere' },
  { id: 'project', label: 'In a project' },
  { id: 'tasks', label: 'Board and List' },
  { id: 'dates', label: 'Calendar and Timeline' },
  { id: 'library', label: 'Library' }
] as const

export type ShortcutGroupId = (typeof SHORTCUT_GROUPS)[number]['id']

export interface ShortcutDefinition {
  id: string
  /** As `Kbd` shows it: "Ctrl+K", "G then H". */
  keys: string
  label: string
  /** Where it works. */
  group: ShortcutGroupId
  /** The package that builds it, for entries not handled yet. Hidden from the overlay and the guide. */
  since?: string
  /** Also fires while focus is in a text field. */
  allowInText?: boolean
  /** Also fires while a dialog is open. */
  allowInDialog?: boolean
}

export const SHORTCUTS = [
  {
    id: 'palette',
    keys: 'Ctrl+K',
    label: 'Command palette and search',
    group: 'anywhere',
    allowInText: true,
    allowInDialog: true
  },
  {
    id: 'new-task',
    keys: 'Ctrl+N',
    label: 'Quick add, in the current project if there is one',
    group: 'anywhere',
    allowInText: true
  },
  {
    id: 'quick-add',
    keys: 'Ctrl+Shift+N',
    label: 'Quick add from anywhere',
    group: 'anywhere',
    allowInText: true
  },
  { id: 'settings', keys: 'Ctrl+,', label: 'Settings', group: 'anywhere', allowInText: true },
  { id: 'sidebar', keys: 'Ctrl+B', label: 'Collapse or expand the sidebar', group: 'anywhere' },
  { id: 'go-home', keys: 'G then H', label: 'Go to Home', group: 'anywhere' },
  { id: 'go-inbox', keys: 'G then I', label: 'Go to Inbox', group: 'anywhere' },
  {
    id: 'focus-search',
    keys: '/',
    label: "Focus the view's search or filter",
    group: 'anywhere'
  },
  { id: 'shortcut-help', keys: '?', label: 'Show keyboard shortcuts', group: 'anywhere' },
  {
    id: 'undo',
    keys: 'Ctrl+Z',
    label: 'Undo the last action, while its toast is shown',
    group: 'anywhere'
  },
  {
    id: 'escape',
    keys: 'Esc',
    label: 'Close the top layer, then clear the selection',
    group: 'anywhere'
  },
  { id: 'project-view', keys: 'Ctrl+1–9', label: 'Project views, in order', group: 'project' },
  { id: 'next-task', keys: 'J', label: 'Move between tasks', group: 'tasks' },
  { id: 'open-task', keys: 'Enter', label: 'Open the focused task', group: 'tasks' },
  { id: 'select-task', keys: 'X', label: 'Select or deselect the focused task', group: 'tasks' },
  { id: 'edit-title', keys: 'E', label: 'Edit the title inline', group: 'tasks' },
  { id: 'delete-task', keys: 'Delete', label: 'Move to the recycle bin', group: 'tasks' },
  { id: 'calendar-today', keys: 'T', label: 'Go to today', group: 'dates' },
  {
    id: 'move-task-date',
    keys: 'Alt+Arrow keys',
    label:
      'Move the focused task a day (Left, Right) or a week (Up, Down) (Calendar); a day (Timeline)',
    group: 'dates'
  },
  {
    id: 'move-task-due',
    keys: 'Alt+Shift+Left or Right',
    label: "Move the focused task's due date a day (Timeline)",
    group: 'dates'
  },
  {
    id: 'move-task-start',
    keys: 'Alt+Ctrl+Left or Right',
    label: "Move the focused task's start date a day (Timeline)",
    group: 'dates'
  },
  { id: 'library-search', keys: 'Ctrl+F', label: 'Search the Library', group: 'library' },
  { id: 'zoom-in', keys: 'Ctrl+=', label: 'Zoom in', group: 'anywhere', since: 'P9.2' },
  { id: 'zoom-out', keys: 'Ctrl+-', label: 'Zoom out', group: 'anywhere', since: 'P9.2' },
  { id: 'zoom-reset', keys: 'Ctrl+0', label: 'Reset zoom', group: 'anywhere', since: 'P9.2' }
] as const satisfies readonly ShortcutDefinition[]

export type ShortcutId = (typeof SHORTCUTS)[number]['id']

/** The shortcuts that work today, grouped by where, in table order. */
export function shortcutGroups(): {
  id: ShortcutGroupId
  label: string
  shortcuts: ShortcutDefinition[]
}[] {
  const live = (SHORTCUTS as readonly ShortcutDefinition[]).filter((entry) => !entry.since)
  return SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: live.filter((entry) => entry.group === group.id)
  })).filter((group) => group.shortcuts.length > 0)
}
