import { isListGroupBy, type ListGroupBy } from '@shared/planning/list'
import type { SortKey } from '../../../ui'

/**
 * The List view's own settings per project: which columns show, in what
 * order and how wide, the sort and the grouping. A per-viewer convenience in
 * localStorage, all projects under one key for the view. P5.7 turns these
 * into saved views: the shape is versioned so it can be read and migrated.
 */

export const LIST_COLUMN_IDS = [
  'title',
  'status',
  'priority',
  'assignee',
  'start',
  'due',
  'estimate',
  'milestone',
  'labels',
  'checklist',
  'comments',
  'updated',
  'created'
] as const

export type ListColumnId = (typeof LIST_COLUMN_IDS)[number]

const DEFAULT_VISIBLE: readonly ListColumnId[] = ['title', 'status', 'assignee', 'due']

export interface ListColumnSetting {
  id: ListColumnId
  visible: boolean
  /** In px; null for the column's own width. */
  width: number | null
}

export interface ListViewSettings {
  /** Every column, in display order, shown or not. */
  columns: ListColumnSetting[]
  sort: SortKey[]
  groupBy: ListGroupBy
}

/** What is stored under `LIST_SETTINGS_KEY`. */
export interface StoredListSettings {
  version: 1
  projects: Record<string, ListViewSettings>
}

export const LIST_SETTINGS_KEY = 'nexus.viewSettings.list'

export function defaultListSettings(): ListViewSettings {
  return {
    columns: LIST_COLUMN_IDS.map((id) => ({
      id,
      visible: DEFAULT_VISIBLE.includes(id),
      width: null
    })),
    sort: [],
    groupBy: 'none'
  }
}

function isColumnId(value: unknown): value is ListColumnId {
  return (LIST_COLUMN_IDS as readonly unknown[]).includes(value)
}

/**
 * Settings as stored, made safe: unknown columns dropped, missing ones added
 * at the end (shown if they show by default), the title always shown, and
 * sort keys only for known columns.
 */
export function normalizeListSettings(value: unknown): ListViewSettings {
  const fallback = defaultListSettings()
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<Record<keyof ListViewSettings, unknown>>
  const seen = new Set<ListColumnId>()
  const columns: ListColumnSetting[] = []
  for (const entry of Array.isArray(raw.columns) ? raw.columns : []) {
    const column = entry as Partial<ListColumnSetting>
    if (!isColumnId(column?.id) || seen.has(column.id)) continue
    seen.add(column.id)
    const width =
      typeof column.width === 'number' && Number.isFinite(column.width) && column.width > 0
        ? Math.round(column.width)
        : null
    columns.push({ id: column.id, visible: column.id === 'title' || !!column.visible, width })
  }
  for (const column of fallback.columns) if (!seen.has(column.id)) columns.push(column)
  const sort = (Array.isArray(raw.sort) ? raw.sort : []).filter(
    (key): key is SortKey =>
      !!key &&
      isColumnId((key as SortKey).columnId) &&
      ((key as SortKey).direction === 'asc' || (key as SortKey).direction === 'desc')
  )
  return {
    columns,
    sort: sort.map(({ columnId, direction }) => ({ columnId, direction })),
    groupBy: isListGroupBy(raw.groupBy) ? raw.groupBy : fallback.groupBy
  }
}

function readStore(): StoredListSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIST_SETTINGS_KEY) ?? 'null') as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as StoredListSettings).version === 1 &&
      typeof (parsed as StoredListSettings).projects === 'object'
    )
      return parsed as StoredListSettings
  } catch {
    // Unreadable or unavailable: start from the defaults.
  }
  return { version: 1, projects: {} }
}

export function readListSettings(projectId: string): ListViewSettings {
  return normalizeListSettings(readStore().projects[projectId])
}

export function writeListSettings(projectId: string, settings: ListViewSettings): void {
  try {
    const store = readStore()
    store.projects[projectId] = settings
    localStorage.setItem(LIST_SETTINGS_KEY, JSON.stringify(store))
  } catch {
    // ignore -- a convenience, as readListSettings says
  }
}
