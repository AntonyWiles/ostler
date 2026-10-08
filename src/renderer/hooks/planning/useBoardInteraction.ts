import { useCallback, useMemo, useState } from 'react'
import type { PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import {
  groupByProjectedStatus,
  sortWorkItems,
  type BoardSortBy,
  type BoardSortDir
} from '@shared/planning/board'
import { applyTaskFilters, useTaskView } from '../useTaskFilters'
import type { TaskViewSpec } from '../task-view-spec'
import { usePeople } from '../../context/PeopleContext'
import { COLUMNS } from './columns'
import type { PlanningRunner } from './usePlanningRunner'
import type { PlanningRecords } from './usePlanningRecords'
import type { PlanningSelectors } from './usePlanningSelectors'
import type { WorkItemActions } from './useWorkItemActions'

/**
 * Everything the Board does with the pointer and its toolbar: drag and drop,
 * filters, grouping, sorting, lane collapse, saved views and
 * WIP limits, and the filtered, sorted columns that result. Depends on the
 * runner, records, selectors and work item actions (a drop is a move).
 */
export function useBoardInteraction(
  projectId: string,
  runner: PlanningRunner,
  records: PlanningRecords,
  selectors: PlanningSelectors,
  actions: WorkItemActions
) {
  const { setError } = runner
  const { workItems, commentCounts } = records
  const { setWipLimits } = records.internal
  const { projectedStatus, goalIdForItem } = selectors
  const people = usePeople()
  const [draggingWorkItemId, setDraggingWorkItemId] = useState<string | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<PlanningWorkItemStatus | null>(null)
  const [dragOverLaneId, setDragOverLaneId] = useState<string | null>(null)
  const [collapsedLaneIds, setCollapsedLaneIds] = useState<string[]>([])
  const [pendingMilestoneMove, setPendingMilestoneMove] = useState<{
    item: PlanningWorkItem
    targetMilestoneId: string | null
    targetStatus: PlanningWorkItemStatus
  } | null>(null)
  // The same view state, filters and rule as every task view (`useTaskView`).
  const boardView = useTaskView(projectId, 'board', BOARD_VIEW_SPEC)
  const { groupBy: boardGroupBy, sortBy: boardSortBy, sortDir: boardSortDir } = boardView.options
  const setBoardGroupBy = (groupBy: BoardGroupBy) => boardView.setOptions({ groupBy })
  const setBoardSortBy = (sortBy: BoardSortBy) => boardView.setOptions({ sortBy })
  const setBoardSortDir = (sortDir: BoardSortDir) => boardView.setOptions({ sortDir })

  const toggleLaneCollapsed = (laneId: string) =>
    setCollapsedLaneIds((current) =>
      current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]
    )

  const setColumnWipLimit = useCallback(
    async (status: PlanningWorkItemStatus, limit: number | null) => {
      if (!projectId) return
      const result = await window.nexusAPI.setPlanningWipLimit(projectId, status, limit)
      if (result.ok) setWipLimits(result.value)
      else setError(result.error)
    },
    [projectId]
  )

  // Memoised (P9.1): a drag over a column re-renders the workspace on every
  // move, and filtering and sorting thousands of tasks each time was most of
  // the cost. The column arrays also stay the same, so cards can skip renders.
  const meId = people.me?.id ?? null
  const { filter: boardFilter, query: boardQuery, hideDone: boardHideDone } = boardView
  const filteredWorkItems = useMemo(
    () =>
      sortWorkItems(
        applyTaskFilters(
          workItems,
          { filter: boardFilter, query: boardQuery, hideDone: boardHideDone },
          { projectedStatus, goalIdForItem, commentCounts, meId }
        ),
        boardSortBy,
        boardSortDir
      ),
    [
      workItems,
      boardFilter,
      boardQuery,
      boardHideDone,
      projectedStatus,
      goalIdForItem,
      commentCounts,
      meId,
      boardSortBy,
      boardSortDir
    ]
  )

  const itemsByStatus = useMemo(
    () =>
      groupByProjectedStatus(
        filteredWorkItems,
        COLUMNS.map((column) => column.status),
        projectedStatus
      ),
    [filteredWorkItems, projectedStatus]
  )

  const dropWorkItem = (
    status: PlanningWorkItemStatus,
    targetMilestoneId?: string | null,
    draggedId?: string
  ) => {
    const itemId = draggedId || draggingWorkItemId
    const item = workItems.find((candidate) => candidate.id === itemId)
    setDraggingWorkItemId(null)
    setDragOverStatus(null)
    setDragOverLaneId(null)
    if (!item) return
    // A linked item's move is a harness action, not a milestone edit.
    if (item.linkedHarnessTaskId) {
      void actions.internal.moveLinkedWorkItem(item, status)
      return
    }

    if (boardGroupBy === 'milestone' && targetMilestoneId !== undefined) {
      const sourceMilestoneId = item.milestoneId ?? null
      if (sourceMilestoneId !== targetMilestoneId) {
        setPendingMilestoneMove({ item, targetMilestoneId, targetStatus: status })
        return
      }
    }

    void actions.moveWorkItem(item, status)
  }

  const confirmMilestoneMove = async () => {
    if (!pendingMilestoneMove) return
    const { item, targetMilestoneId, targetStatus } = pendingMilestoneMove
    await actions.internal.moveWorkItemToMilestone(item, targetMilestoneId, targetStatus, () =>
      setPendingMilestoneMove(null)
    )
  }

  const cancelMilestoneMove = () => {
    setPendingMilestoneMove(null)
  }

  return {
    boardView,
    setColumnWipLimit,
    draggingWorkItemId,
    setDraggingWorkItemId,
    dragOverStatus,
    setDragOverStatus,
    dragOverLaneId,
    setDragOverLaneId,
    dropWorkItem,
    pendingMilestoneMove,
    setPendingMilestoneMove,
    confirmMilestoneMove,
    cancelMilestoneMove,
    boardGroupBy,
    setBoardGroupBy,
    boardSortBy,
    setBoardSortBy,
    boardSortDir,
    setBoardSortDir,
    boardHideDone: boardView.hideDone,
    setBoardHideDone: boardView.setHideDone,
    collapsedLaneIds,
    toggleLaneCollapsed,
    boardFiltersActive: boardView.isFiltered,
    clearBoardFilters: boardView.clear,
    filteredWorkItems,
    itemsByStatus
  }
}

export type BoardGroupBy = 'none' | 'milestone' | 'goal' | 'origin' | 'assignee'

/** The Board's own options in its saved views: grouping and sort. */
export interface BoardViewOptions {
  groupBy: BoardGroupBy
  sortBy: BoardSortBy
  sortDir: BoardSortDir
}

const BOARD_GROUPS: readonly BoardGroupBy[] = ['none', 'milestone', 'goal', 'origin', 'assignee']
const BOARD_SORTS: readonly BoardSortBy[] = ['manual', 'priority', 'targetDate', 'title', 'created']

export const BOARD_VIEW_SPEC: TaskViewSpec<BoardViewOptions> = {
  normalize: (raw) => {
    const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    return {
      groupBy: BOARD_GROUPS.includes(value.groupBy as BoardGroupBy)
        ? (value.groupBy as BoardGroupBy)
        : 'none',
      sortBy: BOARD_SORTS.includes(value.sortBy as BoardSortBy)
        ? (value.sortBy as BoardSortBy)
        : 'manual',
      sortDir: value.sortDir === 'desc' ? 'desc' : 'asc'
    }
  }
}
