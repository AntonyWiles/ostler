import type { TimelineZoom } from '../../../ui/timeline-scale'

/**
 * The Timeline view's own settings per project: zoom, grouping and the
 * collapsed groups. A per-viewer convenience in localStorage, stored like
 * the Calendar's (`calendar-settings.ts`), all projects under one key.
 */

export type TimelineGroupBy = 'milestone' | 'assignee' | 'none'

export interface TimelineViewSettings {
  zoom: TimelineZoom
  groupBy: TimelineGroupBy
  /** Group keys (`timeline-rows.ts`) that are collapsed. */
  collapsed: string[]
}

/** What is stored under `TIMELINE_SETTINGS_KEY`. */
export interface StoredTimelineSettings {
  version: 1
  projects: Record<string, TimelineViewSettings>
}

export const TIMELINE_SETTINGS_KEY = 'nexus.viewSettings.timeline'

export function defaultTimelineSettings(): TimelineViewSettings {
  return { zoom: 'month', groupBy: 'milestone', collapsed: [] }
}

/** Settings as stored, made safe: anything unknown falls back to the default. */
export function normalizeTimelineSettings(value: unknown): TimelineViewSettings {
  const fallback = defaultTimelineSettings()
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<Record<keyof TimelineViewSettings, unknown>>
  return {
    zoom:
      raw.zoom === 'week' || raw.zoom === 'month' || raw.zoom === 'quarter'
        ? raw.zoom
        : fallback.zoom,
    groupBy:
      raw.groupBy === 'milestone' || raw.groupBy === 'assignee' || raw.groupBy === 'none'
        ? raw.groupBy
        : fallback.groupBy,
    collapsed: Array.isArray(raw.collapsed)
      ? raw.collapsed.filter((key): key is string => typeof key === 'string').slice(0, 500)
      : fallback.collapsed
  }
}

function readStore(): StoredTimelineSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(TIMELINE_SETTINGS_KEY) ?? 'null') as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as StoredTimelineSettings).version === 1 &&
      typeof (parsed as StoredTimelineSettings).projects === 'object'
    )
      return parsed as StoredTimelineSettings
  } catch {
    // Unreadable or unavailable: start from the defaults.
  }
  return { version: 1, projects: {} }
}

export function readTimelineSettings(projectId: string): TimelineViewSettings {
  return normalizeTimelineSettings(readStore().projects[projectId])
}

export function writeTimelineSettings(projectId: string, settings: TimelineViewSettings): void {
  try {
    const store = readStore()
    store.projects[projectId] = settings
    localStorage.setItem(TIMELINE_SETTINGS_KEY, JSON.stringify(store))
  } catch {
    // ignore -- a convenience, as readTimelineSettings says
  }
}
