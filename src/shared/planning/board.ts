import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '../nexus-api'

export type BoardSortBy = 'manual' | 'priority' | 'targetDate' | 'title' | 'created'
export type BoardSortDir = 'asc' | 'desc'

const PRIORITY_SORT_ORDER: Record<PlanningPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3
}

/** Board order. `manual` keeps the order the items arrived in; undated items sort last either way. */
export function sortWorkItems(
  items: PlanningWorkItem[],
  sortBy: BoardSortBy,
  sortDir: BoardSortDir
): PlanningWorkItem[] {
  if (sortBy === 'manual') return items
  const dir = sortDir === 'asc' ? 1 : -1
  return [...items].sort((a, b) => {
    switch (sortBy) {
      case 'priority':
        return (PRIORITY_SORT_ORDER[a.priority] - PRIORITY_SORT_ORDER[b.priority]) * dir
      case 'targetDate': {
        if (!a.targetDate && !b.targetDate) return 0
        if (!a.targetDate) return 1
        if (!b.targetDate) return -1
        return a.targetDate.localeCompare(b.targetDate) * dir
      }
      case 'title':
        return a.title.localeCompare(b.title) * dir
      case 'created':
        return (a.createdAt - b.createdAt) * dir
      default:
        return 0
    }
  })
}

/**
 * Where a dragged card lands among a column's cards, for the drop line: the
 * Board shows work in this sort, and a move makes the card the most recently
 * updated, which is how `manual` (the database's order) and every tie break.
 * Null when the card is already in this column.
 */
export function dropIndex(
  columnItems: PlanningWorkItem[],
  dragged: PlanningWorkItem,
  sortBy: BoardSortBy,
  sortDir: BoardSortDir
): number | null {
  if (columnItems.some((item) => item.id === dragged.id)) return null
  if (sortBy === 'manual') return 0
  return sortWorkItems([dragged, ...columnItems], sortBy, sortDir).indexOf(dragged)
}

export interface BoardFilter {
  query: string
  priority: PlanningPriority | 'all'
  /** A milestone id, `all`, or `none` for unlinked work. */
  milestoneId: string
  /** A goal id, `all`, or `none` for work under no goal. */
  goalId: string
  /** A person id, `all`, or `none` for unassigned work. Optional: older callers leave it out. */
  assigneeId?: string
  hideDone: boolean
}

/**
 * Whether an item passes the Board's filters. The query matches the title,
 * description and labels; Hide done uses the projected column, so finished
 * agent work hides even while its stored status lags.
 */
export function matchesBoardFilter(
  item: PlanningWorkItem,
  filter: BoardFilter,
  projectedStatus: (item: PlanningWorkItem) => PlanningWorkItemStatus,
  goalIdForItem: (item: PlanningWorkItem) => string | null
): boolean {
  const query = filter.query.trim().toLowerCase()
  const matchesQuery =
    !query ||
    item.title.toLowerCase().includes(query) ||
    item.description.toLowerCase().includes(query) ||
    item.labels.some((label) => label.toLowerCase().includes(query))
  const matchesPriority = filter.priority === 'all' || item.priority === filter.priority
  const matchesMilestone =
    filter.milestoneId === 'all' ||
    (filter.milestoneId === 'none' ? !item.milestoneId : item.milestoneId === filter.milestoneId)
  const matchesGoal =
    filter.goalId === 'all' ||
    (filter.goalId === 'none' ? !goalIdForItem(item) : goalIdForItem(item) === filter.goalId)
  const assignee = filter.assigneeId ?? 'all'
  const matchesAssignee =
    assignee === 'all' || (assignee === 'none' ? !item.assigneeId : item.assigneeId === assignee)
  const matchesVisibility = !filter.hideDone || projectedStatus(item) !== 'done'
  return (
    matchesQuery &&
    matchesPriority &&
    matchesMilestone &&
    matchesGoal &&
    matchesAssignee &&
    matchesVisibility
  )
}

/** Items per Board column, in the given order, keyed by every status in `statuses`. */
export function groupByProjectedStatus(
  items: PlanningWorkItem[],
  statuses: PlanningWorkItemStatus[],
  projectedStatus: (item: PlanningWorkItem) => PlanningWorkItemStatus
): Map<PlanningWorkItemStatus, PlanningWorkItem[]> {
  return new Map(
    statuses.map((status) => [status, items.filter((item) => projectedStatus(item) === status)])
  )
}

/**
 * Today's three lists. "Ready now" is everything a human could hand to an
 * agent: unmet dependencies no longer hide work here, because the queue is the
 * waiting room and releases queued work when its dependencies finish. Each row
 * says what it is still waiting on instead.
 */
export function todayLists(
  items: PlanningWorkItem[],
  projectedStatus: (item: PlanningWorkItem) => PlanningWorkItemStatus
): { readyNow: PlanningWorkItem[]; activeNow: PlanningWorkItem[]; blockedNow: PlanningWorkItem[] } {
  return {
    readyNow: items.filter(
      (item) => projectedStatus(item) === 'ready' && !item.linkedHarnessTaskId
    ),
    activeNow: items.filter((item) => projectedStatus(item) === 'active'),
    blockedNow: items.filter((item) => projectedStatus(item) === 'blocked')
  }
}
