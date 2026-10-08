import { useEffect, useRef } from 'react'
import { isTypingTarget } from '../utils/dom'

/**
 * The shortcut table (information-architecture.md, "Keyboard shortcuts") as
 * data. Handlers, menus, tooltips and (later) the `?` overlay read it; P8.2
 * moves it to src/shared so the main-process menu reads it too.
 */
export interface ShortcutDefinition {
  id: string
  /** As `Kbd` shows it: "Ctrl+K", "G then H". */
  keys: string
  label: string
  /** The package that builds it, for entries not handled yet. */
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
    allowInText: true,
    allowInDialog: true
  },
  {
    id: 'new-task',
    keys: 'Ctrl+N',
    label: 'Quick add, in the current project if there is one',
    allowInText: true
  },
  {
    id: 'quick-add',
    keys: 'Ctrl+Shift+N',
    label: 'Quick add from anywhere',
    allowInText: true
  },
  { id: 'settings', keys: 'Ctrl+,', label: 'Settings', allowInText: true },
  { id: 'sidebar', keys: 'Ctrl+B', label: 'Collapse or expand the sidebar' },
  { id: 'project-view', keys: 'Ctrl+1–9', label: 'Project views, in order' },
  { id: 'go-home', keys: 'G then H', label: 'Go to Home' },
  { id: 'go-inbox', keys: 'G then I', label: 'Go to Inbox' },
  { id: 'focus-search', keys: '/', label: "Focus the view's search or filter" },
  { id: 'shortcut-help', keys: '?', label: 'Shortcut overlay', since: 'P8.2' },
  { id: 'next-task', keys: 'J', label: 'Move between tasks' },
  { id: 'open-task', keys: 'Enter', label: 'Open the focused task' },
  { id: 'select-task', keys: 'X', label: 'Select or deselect the focused task' },
  { id: 'edit-title', keys: 'E', label: 'Edit the title inline' },
  { id: 'delete-task', keys: 'Delete', label: 'Move to the recycle bin' },
  { id: 'calendar-today', keys: 'T', label: 'Go to today (Calendar, Timeline)' },
  {
    id: 'move-task-date',
    keys: 'Alt+Arrow keys',
    label:
      'Move the focused task a day (Left, Right) or a week (Up, Down) (Calendar); a day (Timeline)'
  },
  {
    id: 'move-task-due',
    keys: 'Alt+Shift+Left or Right',
    label: "Move the focused task's due date a day (Timeline)"
  },
  {
    id: 'move-task-start',
    keys: 'Alt+Ctrl+Left or Right',
    label: "Move the focused task's start date a day (Timeline)"
  },
  { id: 'undo', keys: 'Ctrl+Z', label: 'Undo the last action, while its toast is shown' },
  { id: 'escape', keys: 'Esc', label: 'Close the top layer, then clear the selection' },
  { id: 'zoom-in', keys: 'Ctrl+=', label: 'Zoom in', since: 'P9.2' },
  { id: 'zoom-out', keys: 'Ctrl+-', label: 'Zoom out', since: 'P9.2' },
  { id: 'zoom-reset', keys: 'Ctrl+0', label: 'Reset zoom', since: 'P9.2' }
] as const satisfies readonly ShortcutDefinition[]

export type ShortcutId = (typeof SHORTCUTS)[number]['id']

export function shortcut(id: ShortcutId): ShortcutDefinition {
  return SHORTCUTS.find((entry) => entry.id === id)!
}

/** The keys of the n-th project tab (0-based): Ctrl+1 … Ctrl+9, none after. */
export function projectViewKeys(index: number): string | undefined {
  return index >= 0 && index < 9 ? `Ctrl+${index + 1}` : undefined
}

/** A shortcut handler. `project-view` receives the tab index (0-based). */
export type ShortcutHandler = (index: number) => void
export type ShortcutHandlers = Partial<Record<ShortcutId, ShortcutHandler>>

/** How long the second key of a "G then H" sequence may take. */
export const SEQUENCE_TIMEOUT_MS = 1000

interface Chord {
  ctrl: boolean
  shift: boolean
  alt: boolean
  key: string
}

function parseChord(keys: string): Chord {
  const parts = keys.split(/\+(?!$)/)
  const key = parts[parts.length - 1]
  return {
    ctrl: parts.includes('Ctrl'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    key: key === 'Esc' ? 'escape' : key.toLowerCase()
  }
}

function matchesChord(event: KeyboardEvent, chord: Chord): boolean {
  const ctrl = event.ctrlKey || event.metaKey
  if (ctrl !== chord.ctrl || event.altKey !== chord.alt) return false
  // Shift is part of how some keys are typed ("?"), so only a letter chord
  // insists on it either way.
  if (/^[a-z]$/.test(chord.key) && event.shiftKey !== chord.shift) return false
  return event.key.toLowerCase() === chord.key
}

/** Whether a dialog (or the palette, which is one) is open. */
function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
}

/**
 * What a key press means: a shortcut and its argument, or a sequence started.
 * Pure apart from the `pending` first key it is given, so it is testable.
 */
export function resolveShortcut(
  event: KeyboardEvent,
  pending: string | null
): { id: ShortcutId; index: number } | { pending: string } | null {
  for (const entry of SHORTCUTS as readonly ShortcutDefinition[]) {
    if (entry.since) continue
    const sequence = /^(\S+) then (\S+)$/.exec(entry.keys)
    if (sequence) {
      if (event.ctrlKey || event.metaKey || event.altKey) continue
      const [first, second] = [sequence[1].toLowerCase(), sequence[2].toLowerCase()]
      if (pending === first && event.key.toLowerCase() === second)
        return { id: entry.id as ShortcutId, index: 0 }
      continue
    }
    const range = /^Ctrl\+1–9$/.exec(entry.keys)
    if (range) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) continue
      const digit = Number(event.key)
      if (Number.isInteger(digit) && digit >= 1 && digit <= 9)
        return { id: entry.id as ShortcutId, index: digit - 1 }
      continue
    }
    if (matchesChord(event, parseChord(entry.keys))) return { id: entry.id as ShortcutId, index: 0 }
  }
  // A bare letter that starts a sequence.
  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    const key = event.key.toLowerCase()
    const starts = (SHORTCUTS as readonly ShortcutDefinition[]).some(
      (entry) => !entry.since && new RegExp(`^${key} then `, 'i').test(entry.keys)
    )
    if (/^[a-z]$/.test(key) && starts) return { pending: key }
  }
  return null
}

/**
 * The one keyboard handler for the shortcut table. Each caller passes the
 * handlers it owns (the shell: palette, settings, sidebar, Home; a project
 * workspace: new task and its views). Shortcuts are ignored while typing and
 * while a dialog is open, unless their entry allows it.
 */
export function useShortcuts(handlers: ShortcutHandlers): void {
  const latest = useRef(handlers)
  latest.current = handlers

  useEffect(() => {
    let pending: { key: string; at: number } | null = null
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      const live = pending && Date.now() - pending.at <= SEQUENCE_TIMEOUT_MS ? pending.key : null
      const result = resolveShortcut(event, live)
      pending = null
      if (!result) return
      const typing = isTypingTarget(event.target)
      const inDialog = dialogOpen()
      if ('pending' in result) {
        if (!typing && !inDialog) pending = { key: result.pending, at: Date.now() }
        return
      }
      const handler = latest.current[result.id]
      if (!handler) return
      const entry = shortcut(result.id)
      if (typing && !entry.allowInText) return
      if (inDialog && !entry.allowInDialog) return
      event.preventDefault()
      handler(result.index)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
