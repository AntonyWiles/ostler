import { useState } from 'react'
import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { matchesBoardFilter } from '@shared/planning/board'

/** What a task view's toolbar filters by (the Board and the List alike). */
export interface TaskFilterCriteria {
  query: string
  priority: PlanningPriority | 'all'
  /** A milestone id, `all`, or `none` for unlinked work. */
  milestoneId: string
  /** A goal id, `all`, or `none` for work under no goal. */
  goalId: string
  /** A person id, `all`, or `none` for unassigned work. */
  assigneeId: string
  hideDone: boolean
}

export const DEFAULT_TASK_FILTERS: TaskFilterCriteria = {
  query: '',
  priority: 'all',
  milestoneId: 'all',
  goalId: 'all',
  assigneeId: 'all',
  hideDone: false
}

/** A view's filters, and what changes them. The toolbar fields read this shape. */
export interface TaskFilters extends TaskFilterCriteria {
  setQuery: (value: string) => void
  setPriority: (value: PlanningPriority | 'all') => void
  setMilestoneId: (value: string) => void
  setGoalId: (value: string) => void
  setAssigneeId: (value: string) => void
  setHideDone: (value: boolean) => void
  /** Any filter set apart from Hide done, which is a view option. */
  isFiltered: boolean
  /** Clears the filters; Hide done stays as it is. */
  clear: () => void
  /** Replaces the query and filters at once (a saved filter). */
  replace: (criteria: Omit<TaskFilterCriteria, 'hideDone'>) => void
}

/**
 * One rule for which tasks a view shows: the filtered tasks, through the
 * Board's own `matchesBoardFilter`, so the Board and the List can never
 * disagree about what a filter means.
 */
export function applyTaskFilters(
  items: readonly PlanningWorkItem[],
  criteria: TaskFilterCriteria,
  projectedStatus: (item: PlanningWorkItem) => PlanningWorkItemStatus,
  goalIdForItem: (item: PlanningWorkItem) => string | null
): PlanningWorkItem[] {
  return items.filter((item) => matchesBoardFilter(item, criteria, projectedStatus, goalIdForItem))
}

/**
 * The toolbar filters of one task view (`viewId`: `board`, `list`) in one
 * project. Each view keeps its own while it is open, and another project or
 * view starts unfiltered. P5.7's saved views key stored filters the same way.
 */
export function useTaskFilters(projectId: string, viewId: string): TaskFilters {
  const owner = `${projectId}:${viewId}`
  const [state, setState] = useState({ owner, criteria: DEFAULT_TASK_FILTERS })
  // Another project or view: start again (state adjusted during render).
  if (state.owner !== owner) setState({ owner, criteria: DEFAULT_TASK_FILTERS })
  const criteria = state.owner === owner ? state.criteria : DEFAULT_TASK_FILTERS

  const setCriteria = (next: (current: TaskFilterCriteria) => TaskFilterCriteria) =>
    setState((current) => ({ owner: current.owner, criteria: next(current.criteria) }))
  const set = (patch: Partial<TaskFilterCriteria>) =>
    setCriteria((current) => ({ ...current, ...patch }))

  const isFiltered =
    criteria.query.trim() !== '' ||
    criteria.priority !== 'all' ||
    criteria.milestoneId !== 'all' ||
    criteria.goalId !== 'all' ||
    criteria.assigneeId !== 'all'

  return {
    ...criteria,
    setQuery: (query) => set({ query }),
    setPriority: (priority) => set({ priority }),
    setMilestoneId: (milestoneId) => set({ milestoneId }),
    setGoalId: (goalId) => set({ goalId }),
    setAssigneeId: (assigneeId) => set({ assigneeId }),
    setHideDone: (hideDone) => set({ hideDone }),
    isFiltered,
    clear: () =>
      setCriteria((current) => ({ ...DEFAULT_TASK_FILTERS, hideDone: current.hideDone })),
    replace: (next) => setCriteria((current) => ({ ...next, hideDone: current.hideDone }))
  }
}
