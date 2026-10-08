import { useCallback, useEffect, useState } from 'react'
import type { PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import {
  groupByProjectedStatus,
  sortWorkItems,
  type BoardSortBy,
  type BoardSortDir
} from '@shared/planning/board'
import { applyTaskFilters, useTaskFilters } from '../useTaskFilters'
import { unwrapResult } from '../../utils/unwrap-result'
import { COLUMNS } from './columns'
import type { PlanningRunner } from './usePlanningRunner'
import type { PlanningRecords } from './usePlanningRecords'
import type { PlanningSelectors } from './usePlanningSelectors'
import type { WorkItemActions } from './useWorkItemActions'

/**
 * Everything the Board does with the pointer and its toolbar: drag and drop,
 * filters, grouping, sorting, lane collapse, saved presets and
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
  const { setBusy } = runner.internal
  const { workItems, boardPresets } = records
  const { setBoardPresets, setWipLimits } = records.internal
  const { projectedStatus, goalIdForItem } = selectors

  const [selectedBoardPresetId, setSelectedBoardPresetId] = useState('')
  const [draggingWorkItemId, setDraggingWorkItemId] = useState<string | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<PlanningWorkItemStatus | null>(null)
  const [dragOverLaneId, setDragOverLaneId] = useState<string | null>(null)
  const [boardGroupBy, setBoardGroupBy] = useState<
    'none' | 'milestone' | 'goal' | 'origin' | 'assignee'
  >('none')
  const [boardSortBy, setBoardSortBy] = useState<BoardSortBy>('manual')
  const [boardSortDir, setBoardSortDir] = useState<BoardSortDir>('asc')
  const [collapsedLaneIds, setCollapsedLaneIds] = useState<string[]>([])
  const [pendingMilestoneMove, setPendingMilestoneMove] = useState<{
    item: PlanningWorkItem
    targetMilestoneId: string | null
    targetStatus: PlanningWorkItemStatus
  } | null>(null)
  // The same filters, hook and rule as every task view (`useTaskFilters`).
  const boardFilter = useTaskFilters(projectId, 'board')
  const boardQuery = boardFilter.query
  const setBoardQuery = boardFilter.setQuery
  const boardPriority = boardFilter.priority
  const setBoardPriority = boardFilter.setPriority
  const boardMilestoneId = boardFilter.milestoneId
  const setBoardMilestoneId = boardFilter.setMilestoneId
  const boardGoalId = boardFilter.goalId
  const setBoardGoalId = boardFilter.setGoalId
  /** A person id, `all`, or `none` for unassigned work. */
  const boardAssigneeId = boardFilter.assigneeId
  const setBoardAssigneeId = boardFilter.setAssigneeId
  const boardHideDone = boardFilter.hideDone
  const setBoardHideDone = boardFilter.setHideDone

  // A workspace with no project has no presets to have selected.
  useEffect(() => {
    if (!projectId) setSelectedBoardPresetId('')
  }, [projectId])

  const toggleLaneCollapsed = (laneId: string) =>
    setCollapsedLaneIds((current) =>
      current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]
    )

  const applyBoardPreset = (presetId: string) => {
    const preset = boardPresets.find((candidate) => candidate.id === presetId)
    setSelectedBoardPresetId(presetId)
    if (preset) {
      boardFilter.replace({
        query: preset.criteria.query,
        priority: preset.criteria.priority,
        milestoneId: preset.criteria.milestoneId,
        goalId: 'all',
        assigneeId: 'all'
      })
    }
  }

  /** The presets' own busy/error handling: no busy subject, as before the split. */
  const runPreset = async (fallback: string, action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  const saveBoardPreset = async (name: string) => {
    if (!projectId) return
    await runPreset("Couldn't save board preset. Try again.", async () => {
      const preset = unwrapResult(
        await window.nexusAPI.createPlanningBoardPreset(projectId, {
          name,
          criteria: { query: boardQuery, priority: boardPriority, milestoneId: boardMilestoneId }
        })
      )
      setBoardPresets((current) => [preset, ...current])
      setSelectedBoardPresetId(preset.id)
    })
  }

  const renameBoardPreset = (presetId: string, name: string) =>
    runPreset("Couldn't rename board preset. Try again.", async () => {
      const preset = unwrapResult(
        await window.nexusAPI.updatePlanningBoardPreset(presetId, { name })
      )
      setBoardPresets((current) =>
        current.map((candidate) => (candidate.id === preset.id ? preset : candidate))
      )
    })

  const deleteBoardPreset = (presetId: string) =>
    runPreset("Couldn't delete board preset. Try again.", async () => {
      unwrapResult(await window.nexusAPI.deletePlanningBoardPreset(presetId))
      setBoardPresets((current) => current.filter((preset) => preset.id !== presetId))
      if (selectedBoardPresetId === presetId) setSelectedBoardPresetId('')
    })

  const setColumnWipLimit = useCallback(
    async (status: PlanningWorkItemStatus, limit: number | null) => {
      if (!projectId) return
      const result = await window.nexusAPI.setPlanningWipLimit(projectId, status, limit)
      if (result.ok) setWipLimits(result.value)
      else setError(result.error)
    },
    [projectId]
  )

  const filteredWorkItems = sortWorkItems(
    applyTaskFilters(workItems, boardFilter, projectedStatus, goalIdForItem),
    boardSortBy,
    boardSortDir
  )

  const itemsByStatus = groupByProjectedStatus(
    filteredWorkItems,
    COLUMNS.map((column) => column.status),
    projectedStatus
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
    selectedBoardPresetId,
    applyBoardPreset,
    saveBoardPreset,
    renameBoardPreset,
    deleteBoardPreset,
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
    boardHideDone,
    setBoardHideDone,
    collapsedLaneIds,
    toggleLaneCollapsed,
    boardQuery,
    setBoardQuery,
    boardPriority,
    setBoardPriority,
    boardMilestoneId,
    setBoardMilestoneId,
    boardGoalId,
    setBoardGoalId,
    boardAssigneeId,
    setBoardAssigneeId,
    boardFiltersActive: boardFilter.isFiltered,
    clearBoardFilters: boardFilter.clear,
    filteredWorkItems,
    itemsByStatus
  }
}
