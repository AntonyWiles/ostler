import { useEffect, useRef, useState } from 'react'
import { useOptionalSearchParams } from './useOptionalSearchParams'
import type {
  PlanningWorkItem,
  PlanningWorkItemStatus,
  SavedView,
  SavedViewConfig,
  SavedViewType
} from '@shared/nexus-api'
import {
  EMPTY_TASK_FILTER,
  effectiveFilter,
  matchesFilter,
  normalizeTaskFilter,
  parseTaskFilter,
  type TaskFilter,
  type TaskFilterContext
} from '@shared/task-filter'
import { todayIsoDate } from '@shared/dates'
import { unwrapResult } from '../utils/unwrap-result'
import { useToast } from '../ui'
import type { TaskViewSpec } from './task-view-spec'
import { t } from '@shared/i18n'

/**
 * A task view's state (P5.7): its filter, the search box, Hide done and its
 * own options (sort, grouping, columns, zoom…), and the saved views it can
 * switch between. The Board, List, Calendar and Timeline all hold their
 * state here, so there is one place for it: the project's default saved view
 * for that view type, kept as the person changes it. A named saved view is
 * changed only by "Update".
 *
 * Before P5.7 the List, Calendar and Timeline kept their options in
 * localStorage; the first load moves a project's entry into its default view
 * (`legacyKey`) and removes it.
 */

/** Where a view's Hide done lives inside its options. */
const HIDE_DONE = 'hideDone'

export type { TaskViewSpec } from './task-view-spec'

export interface TaskView<O extends object> {
  filter: TaskFilter
  setFilter: (filter: TaskFilter) => void
  query: string
  setQuery: (query: string) => void
  hideDone: boolean
  setHideDone: (hideDone: boolean) => void
  /** A filter condition or search text is set (Hide done is a view option). */
  isFiltered: boolean
  /** Clears the filter and the search; Hide done stays. */
  clear: () => void
  options: O
  setOptions: (patch: Partial<O>) => void
  /** The named saved views of this view type, in order. */
  views: SavedView[]
  /** The named view showing, or null for the default view. */
  activeView: SavedView | null
  /** The named view showing differs from what was saved. */
  isChanged: boolean
  loaded: boolean
  selectView: (viewId: string | null) => void
  saveAs: (name: string) => Promise<void>
  updateActive: () => Promise<void>
  rename: (viewId: string, name: string) => Promise<void>
  remove: (viewId: string) => Promise<void>
  /** Makes what is showing what this view opens with in the project. */
  setAsDefault: () => Promise<void>
}

interface Working<O> {
  filter: TaskFilter
  query: string
  hideDone: boolean
  options: O
}

function fromConfig<O extends object>(
  config: SavedViewConfig | undefined,
  normalize: (raw: unknown) => O
): Working<O> {
  const options = (config?.options ?? {}) as Record<string, unknown>
  return {
    filter: normalizeTaskFilter(config?.filter ?? EMPTY_TASK_FILTER),
    query: typeof config?.query === 'string' ? config.query : '',
    hideDone: options[HIDE_DONE] === true,
    options: normalize(options)
  }
}

function toConfig<O extends object>(working: Working<O>, keepQuery: boolean): SavedViewConfig {
  return {
    filter: working.filter,
    query: keepQuery ? working.query : '',
    options: { ...(working.options as Record<string, unknown>), [HIDE_DONE]: working.hideDone }
  }
}

const same = (a: SavedViewConfig, b: SavedViewConfig) => JSON.stringify(a) === JSON.stringify(b)

/** Takes a project's pre-P5.7 settings out of localStorage, once. */
function takeLegacy(key: string | undefined, projectId: string): unknown {
  if (!key) return undefined
  try {
    const store = JSON.parse(localStorage.getItem(key) ?? 'null') as {
      version?: number
      projects?: Record<string, unknown>
    } | null
    const entry = store?.projects?.[projectId]
    if (entry === undefined || !store?.projects) return undefined
    delete store.projects[projectId]
    if (Object.keys(store.projects).length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(store))
    return entry
  } catch {
    return undefined
  }
}

export function useTaskView<O extends object>(
  projectId: string,
  viewType: SavedViewType,
  spec: TaskViewSpec<O>
): TaskView<O> {
  const { toastUndo } = useToast()
  const [params, setParams] = useOptionalSearchParams()
  const requested = params.get('view')
  const owner = `${projectId}:${viewType}`
  const specRef = useRef(spec)
  specRef.current = spec
  const blank = () => fromConfig(undefined, specRef.current.normalize)

  const [state, setState] = useState(() => ({
    owner,
    loaded: false,
    touched: false,
    views: [] as SavedView[],
    defaultConfig: null as SavedViewConfig | null,
    activeId: null as string | null,
    working: blank()
  }))
  // Another project or view: start again (state adjusted during render).
  if (state.owner !== owner)
    setState({
      owner,
      loaded: false,
      touched: false,
      views: [],
      defaultConfig: null,
      activeId: null,
      working: blank()
    })
  const current = state.owner === owner ? state : { ...state, loaded: false, working: blank() }

  const lastWritten = useRef<string | null>(null)

  // Load the default view and the saved views.
  useEffect(() => {
    lastWritten.current = null
    if (!projectId) return
    let cancelled = false
    void (async () => {
      try {
        const [defaultView, all] = await Promise.all([
          window.nexusAPI.getDefaultSavedView(projectId, viewType).then(unwrapResult),
          window.nexusAPI.listSavedViews(projectId).then(unwrapResult)
        ])
        let defaultConfig = defaultView?.config ?? null
        if (!defaultConfig) {
          const legacy = takeLegacy(specRef.current.legacyKey, projectId)
          if (legacy !== undefined) {
            const options = specRef.current.normalize(legacy) as Record<string, unknown>
            const saved = await window.nexusAPI
              .setDefaultSavedView(projectId, viewType, {
                filter: EMPTY_TASK_FILTER,
                query: '',
                options
              })
              .then(unwrapResult)
            defaultConfig = saved.config
          }
        }
        if (cancelled) return
        setState((previous) =>
          previous.owner !== owner
            ? previous
            : {
                ...previous,
                loaded: true,
                views: all.filter((view) => view.viewType === viewType && !view.isDefault),
                defaultConfig,
                activeId: null,
                // A change made while loading wins over what was stored.
                working: previous.touched
                  ? previous.working
                  : fromConfig(defaultConfig ?? undefined, specRef.current.normalize)
              }
        )
      } catch (error) {
        console.error('Could not load saved views:', error)
        if (!cancelled)
          setState((previous) =>
            previous.owner !== owner ? previous : { ...previous, loaded: true }
          )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [owner, projectId, viewType])

  // Open a view named in the address (the command palette's "Open view").
  useEffect(() => {
    if (!requested || !current.loaded) return
    const view = current.views.find((candidate) => candidate.id === requested)
    if (view)
      setState((previous) => ({
        ...previous,
        activeId: view.id,
        working: fromConfig(view.config, specRef.current.normalize)
      }))
    const next = new URLSearchParams(params)
    next.delete('view')
    setParams(next, { replace: true })
  }, [requested, current.loaded, current.views, params, setParams])

  // Open with a filter named in the address (a live list's "and 12 more",
  // N4.4c): its filter and search, read as untrusted input, on top of the
  // default view's options. The default view keeps them, as if typed.
  const requestedFilter = params.get('filter')
  useEffect(() => {
    if (requestedFilter === null || !current.loaded) return
    let filter: TaskFilter | null = null
    try {
      filter = parseTaskFilter(JSON.parse(requestedFilter))
    } catch {
      filter = null
    }
    const query = (params.get('q') ?? '').slice(0, 200)
    if (filter) {
      const chosen = filter
      change((working) => ({ ...working, filter: chosen, query, hideDone: false }))
      setState((previous) => ({ ...previous, activeId: null }))
    }
    const next = new URLSearchParams(params)
    next.delete('filter')
    next.delete('q')
    setParams(next, { replace: true })
  }, [requestedFilter, current.loaded, params, setParams])

  // The default view keeps its state as it changes, written at once: a
  // write is one row, and nothing is lost when the window closes.
  const persistDefault = (working: Working<O>) => {
    const config = toConfig(working, false)
    const text = JSON.stringify(config)
    if (text === lastWritten.current) return
    lastWritten.current = text
    void window.nexusAPI
      .setDefaultSavedView(projectId, viewType, config)
      .then(unwrapResult)
      .catch((error) => console.error('Could not keep the view settings:', error))
  }

  const change = (patch: (working: Working<O>) => Working<O>, persist = true) =>
    setState((previous) => {
      if (previous.owner !== owner) return previous
      const working = patch(previous.working)
      if (persist && previous.loaded && previous.activeId === null) {
        persistDefault(working)
        return { ...previous, touched: true, working, defaultConfig: toConfig(working, false) }
      }
      return { ...previous, touched: true, working }
    })

  const { working } = current
  const activeView = current.views.find((view) => view.id === current.activeId) ?? null
  // Compared as this view reads them, so options it fills in are not a change.
  const isChanged =
    activeView !== null &&
    !same(
      toConfig(working, true),
      toConfig(fromConfig(activeView.config, specRef.current.normalize), true)
    )

  const replaceView = (view: SavedView) =>
    setState((previous) => ({
      ...previous,
      views: previous.views.some((candidate) => candidate.id === view.id)
        ? previous.views.map((candidate) => (candidate.id === view.id ? view : candidate))
        : [...previous.views, view].sort((a, b) => a.position - b.position)
    }))

  return {
    filter: working.filter,
    setFilter: (filter) => change((value) => ({ ...value, filter })),
    query: working.query,
    // The search box is not kept in the default view; it is in a saved one.
    setQuery: (query) => change((value) => ({ ...value, query }), false),
    hideDone: working.hideDone,
    setHideDone: (hideDone) => change((value) => ({ ...value, hideDone })),
    isFiltered: working.query.trim() !== '' || working.filter.conditions.length > 0,
    clear: () => change((value) => ({ ...value, query: '', filter: EMPTY_TASK_FILTER })),
    options: working.options,
    setOptions: (patch) =>
      change((value) => ({ ...value, options: { ...value.options, ...patch } })),
    views: current.views,
    activeView,
    isChanged,
    loaded: current.loaded,
    selectView: (viewId) => {
      setState((previous) => {
        const view = previous.views.find((candidate) => candidate.id === viewId)
        return view
          ? {
              ...previous,
              activeId: view.id,
              working: fromConfig(view.config, specRef.current.normalize)
            }
          : {
              ...previous,
              activeId: null,
              working: fromConfig(previous.defaultConfig ?? undefined, specRef.current.normalize)
            }
      })
    },
    saveAs: async (name) => {
      const view = unwrapResult(
        await window.nexusAPI.createSavedView(projectId, {
          name,
          viewType,
          config: toConfig(working, true)
        })
      )
      replaceView(view)
      setState((previous) => ({ ...previous, activeId: view.id }))
    },
    updateActive: async () => {
      if (!activeView) return
      replaceView(
        unwrapResult(
          await window.nexusAPI.updateSavedView(activeView.id, { config: toConfig(working, true) })
        )
      )
    },
    rename: async (viewId, name) => {
      replaceView(unwrapResult(await window.nexusAPI.updateSavedView(viewId, { name })))
    },
    remove: async (viewId) => {
      const deleted = unwrapResult(await window.nexusAPI.deleteSavedView(viewId))
      setState((previous) => ({
        ...previous,
        views: previous.views.filter((view) => view.id !== viewId),
        activeId: previous.activeId === viewId ? null : previous.activeId,
        working:
          previous.activeId === viewId
            ? fromConfig(previous.defaultConfig ?? undefined, specRef.current.normalize)
            : previous.working
      }))
      toastUndo(t('tasks:useTaskFilters.deletedView', { deletedName: deleted.name }), async () => {
        replaceView(unwrapResult(await window.nexusAPI.restoreSavedView(deleted)))
      })
    },
    setAsDefault: async () => {
      // The default view's one rule: no search text, and the last write noted
      // so a later change back to an earlier state is still written.
      const config = toConfig(working, false)
      lastWritten.current = JSON.stringify(config)
      const saved = unwrapResult(
        await window.nexusAPI.setDefaultSavedView(projectId, viewType, config)
      )
      setState((previous) => ({ ...previous, defaultConfig: saved.config }))
    }
  }
}

/** What a view's tasks are filtered with: the view's records, as `matchesFilter` needs them. */
export interface TaskFilterSources {
  projectedStatus: (item: PlanningWorkItem) => PlanningWorkItemStatus
  goalIdForItem: (item: PlanningWorkItem) => string | null
  commentCounts?: Record<string, number>
  meId: string | null
  /** The project's current iteration (R6.1), or null. */
  currentIterationId?: string | null
}

export function taskFilterContext(sources: TaskFilterSources): TaskFilterContext {
  return {
    today: todayIsoDate(),
    meId: sources.meId,
    projectedStatus: (task) => sources.projectedStatus(task as PlanningWorkItem),
    goalIdForTask: (task) => sources.goalIdForItem(task as PlanningWorkItem),
    commentCount: (task) => sources.commentCounts?.[task.id] ?? 0,
    currentIterationId: sources.currentIterationId ?? null
  }
}

/**
 * The tasks a view shows: its filter, its search text and Hide done, all
 * through the one `matchesFilter`, so every view and the automation API agree
 * on what a filter means.
 */
export function applyTaskFilters(
  items: readonly PlanningWorkItem[],
  view: Pick<TaskView<object>, 'filter' | 'query' | 'hideDone'>,
  sources: TaskFilterSources
): PlanningWorkItem[] {
  const context = taskFilterContext(sources)
  const filter = effectiveFilter(view.filter)
  const query = view.query.trim()
  const extra: TaskFilter = {
    match: 'all',
    conditions: [
      ...(query ? [{ field: 'text' as const, op: 'contains' as const, value: query }] : []),
      ...(view.hideDone
        ? [{ field: 'status' as const, op: 'isNot' as const, value: ['done'] }]
        : [])
    ]
  }
  return items.filter(
    (item) => matchesFilter(item, filter, context) && matchesFilter(item, extra, context)
  )
}
