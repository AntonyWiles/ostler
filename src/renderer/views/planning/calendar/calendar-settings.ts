import type { CalendarMode } from '../../../ui'

/**
 * The Calendar view's own settings per project: month or week, and whether
 * the Unscheduled panel is open. A per-viewer convenience in localStorage,
 * stored like the List's (`list-settings.ts`), all projects under one key.
 */

export interface CalendarViewSettings {
  mode: CalendarMode
  unscheduledOpen: boolean
}

/** What is stored under `CALENDAR_SETTINGS_KEY`. */
export interface StoredCalendarSettings {
  version: 1
  projects: Record<string, CalendarViewSettings>
}

export const CALENDAR_SETTINGS_KEY = 'nexus.viewSettings.calendar'

export function defaultCalendarSettings(): CalendarViewSettings {
  return { mode: 'month', unscheduledOpen: false }
}

/** Settings as stored, made safe: anything unknown falls back to the default. */
export function normalizeCalendarSettings(value: unknown): CalendarViewSettings {
  const fallback = defaultCalendarSettings()
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<Record<keyof CalendarViewSettings, unknown>>
  return {
    mode: raw.mode === 'week' || raw.mode === 'month' ? raw.mode : fallback.mode,
    unscheduledOpen:
      typeof raw.unscheduledOpen === 'boolean' ? raw.unscheduledOpen : fallback.unscheduledOpen
  }
}

function readStore(): StoredCalendarSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(CALENDAR_SETTINGS_KEY) ?? 'null') as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as StoredCalendarSettings).version === 1 &&
      typeof (parsed as StoredCalendarSettings).projects === 'object'
    )
      return parsed as StoredCalendarSettings
  } catch {
    // Unreadable or unavailable: start from the defaults.
  }
  return { version: 1, projects: {} }
}

export function readCalendarSettings(projectId: string): CalendarViewSettings {
  return normalizeCalendarSettings(readStore().projects[projectId])
}

export function writeCalendarSettings(projectId: string, settings: CalendarViewSettings): void {
  try {
    const store = readStore()
    store.projects[projectId] = settings
    localStorage.setItem(CALENDAR_SETTINGS_KEY, JSON.stringify(store))
  } catch {
    // ignore -- a convenience, as readCalendarSettings says
  }
}
