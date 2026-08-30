import { useState, type Dispatch, type SetStateAction } from 'react'
import type {
  PlanningBoardPreset,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'
import { useSearchFilter } from '../useSearchFilter'
import { unwrapResult } from '../../utils/unwrap-result'

interface PlanningBoardOptions {
  projectId: string
  boardPresets: PlanningBoardPreset[]
  setBoardPresets: Dispatch<SetStateAction<PlanningBoardPreset[]>>
  setBusy: Dispatch<SetStateAction<boolean>>
  setError: Dispatch<SetStateAction<string | null>>
}

/** Owns board filters, presets, grouping, sorting, and drag/drop interaction state. */
export function usePlanningBoard({
  projectId,
  boardPresets,
  setBoardPresets,
  setBusy,
  setError
}: PlanningBoardOptions) {
  const [selectedBoardPresetId, setSelectedBoardPresetId] = useState('')
  const [draggingWorkItemId, setDraggingWorkItemId] = useState<string | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<PlanningWorkItemStatus | null>(null)
  const [dragOverLaneId, setDragOverLaneId] = useState<string | null>(null)
  const [boardGroupBy, setBoardGroupBy] = useState<'none' | 'milestone' | 'goal' | 'origin'>('none')
  const [boardSortBy, setBoardSortBy] = useState<
    'manual' | 'priority' | 'targetDate' | 'title' | 'created'
  >('manual')
  const [boardSortDir, setBoardSortDir] = useState<'asc' | 'desc'>('asc')
  const [boardHideDone, setBoardHideDone] = useState(false)
  const [collapsedLaneIds, setCollapsedLaneIds] = useState<string[]>([])
  const [pendingMilestoneMove, setPendingMilestoneMove] = useState<{
    item: PlanningWorkItem
    targetMilestoneId: string | null
    targetStatus: PlanningWorkItemStatus
  } | null>(null)
  const [workItemMenu, setWorkItemMenu] = useState<{
    itemId: string
    x: number
    y: number
  } | null>(null)
  const boardFilter = useSearchFilter({ priority: 'all', milestoneId: 'all', goalId: 'all' })
  const boardQuery = boardFilter.query
  const setBoardQuery = boardFilter.setQuery
  const boardPriority = boardFilter.filters.priority as PlanningPriority | 'all'
  const setBoardPriority = (value: PlanningPriority | 'all') =>
    boardFilter.setFilterValue('priority', value)
  const boardMilestoneId = boardFilter.filters.milestoneId
  const setBoardMilestoneId = (value: string) => boardFilter.setFilterValue('milestoneId', value)
  const boardGoalId = boardFilter.filters.goalId
  const setBoardGoalId = (value: string) => boardFilter.setFilterValue('goalId', value)

  const toggleLaneCollapsed = (laneId: string) =>
    setCollapsedLaneIds((current) =>
      current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]
    )

  const applyBoardPreset = (presetId: string) => {
    const preset = boardPresets.find((candidate) => candidate.id === presetId)
    setSelectedBoardPresetId(presetId)
    if (preset) {
      boardFilter.replaceAll(preset.criteria.query, {
        priority: preset.criteria.priority,
        milestoneId: preset.criteria.milestoneId,
        goalId: 'all'
      })
    }
  }

  const saveBoardPreset = async (name: string) => {
    if (!projectId) return
    setBusy(true)
    setError(null)
    try {
      const preset = unwrapResult(
        await window.nexusAPI.createPlanningBoardPreset(projectId, {
          name,
          criteria: { query: boardQuery, priority: boardPriority, milestoneId: boardMilestoneId }
        })
      )
      setBoardPresets((current) => [preset, ...current])
      setSelectedBoardPresetId(preset.id)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to save board preset')
    } finally {
      setBusy(false)
    }
  }

  const renameBoardPreset = async (presetId: string, name: string) => {
    setBusy(true)
    setError(null)
    try {
      const preset = unwrapResult(
        await window.nexusAPI.updatePlanningBoardPreset(presetId, { name })
      )
      setBoardPresets((current) =>
        current.map((candidate) => (candidate.id === preset.id ? preset : candidate))
      )
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to rename board preset')
    } finally {
      setBusy(false)
    }
  }

  const deleteBoardPreset = async (presetId: string) => {
    setBusy(true)
    setError(null)
    try {
      unwrapResult(await window.nexusAPI.deletePlanningBoardPreset(presetId))
      setBoardPresets((current) => current.filter((preset) => preset.id !== presetId))
      if (selectedBoardPresetId === presetId) setSelectedBoardPresetId('')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to delete board preset')
    } finally {
      setBusy(false)
    }
  }

  return {
    selectedBoardPresetId,
    setSelectedBoardPresetId,
    applyBoardPreset,
    saveBoardPreset,
    renameBoardPreset,
    deleteBoardPreset,
    draggingWorkItemId,
    setDraggingWorkItemId,
    dragOverStatus,
    setDragOverStatus,
    dragOverLaneId,
    setDragOverLaneId,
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
    pendingMilestoneMove,
    setPendingMilestoneMove,
    workItemMenu,
    setWorkItemMenu,
    boardQuery,
    setBoardQuery,
    boardPriority,
    setBoardPriority,
    boardMilestoneId,
    setBoardMilestoneId,
    boardGoalId,
    setBoardGoalId,
    boardFiltersActive: boardFilter.isFiltered,
    clearBoardFilters: boardFilter.clearAll
  }
}
