import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchFilter } from './useSearchFilter'
import type {
  AIDecisionApproval,
  AIDecisionDraft,
  AIPlanningDraft,
  AIProjectBrief,
  AIWorkItemImprovement,
  HarnessProjectState,
  HarnessSession,
  HarnessSessionDiff,
  PlanningDecision,
  PlanningAggregateMetrics,
  PlanningBoardPreset,
  PlanningGoal,
  PlanningGoalStatus,
  PlanningMilestone,
  PlanningMilestoneStatus,
  PlanningPriority,
  PlanningWipLimits,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  PlanningStatusTransition
} from '@shared/nexus-api'

export const COLUMNS: { status: PlanningWorkItemStatus; label: string; hint: string }[] = [
  { status: 'backlog', label: 'Backlog', hint: 'Ideas and unrefined work' },
  { status: 'ready', label: 'Ready', hint: 'Clear enough to start' },
  { status: 'active', label: 'Active', hint: 'Work currently underway' },
  { status: 'blocked', label: 'Blocked', hint: 'Waiting on a decision or dependency' },
  { status: 'review', label: 'Review', hint: 'Awaiting human verification' },
  { status: 'done', label: 'Done', hint: 'Completed outcomes' }
]

export type CreateMode = 'goal' | 'milestone' | 'work-item' | 'decision' | null

export function diffLineClass(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---')) return 'meta'
  if (line.startsWith('+')) return 'addition'
  if (line.startsWith('-')) return 'deletion'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('diff --git') || line.startsWith('index ')) return 'meta'
  return 'context'
}

export function usePlanningWorkspace(projectId: string, navigate: (path: string) => void) {
  const [agentPlanGoal, setAgentPlanGoal] = useState<PlanningGoal | null>(null)
  const openAgentPlanWizard = (goal: PlanningGoal) => setAgentPlanGoal(goal)
  const closeAgentPlanWizard = () => setAgentPlanGoal(null)
  const [goals, setGoals] = useState<PlanningGoal[]>([])
  const [milestones, setMilestones] = useState<PlanningMilestone[]>([])
  const [workItems, setWorkItems] = useState<PlanningWorkItem[]>([])
  const [projectMetrics, setProjectMetrics] = useState<PlanningAggregateMetrics | null>(null)
  const [statusTransitions, setStatusTransitions] = useState<
    Map<string, PlanningStatusTransition[]>
  >(new Map())
  const [decisions, setDecisions] = useState<PlanningDecision[]>([])
  const [wipLimits, setWipLimits] = useState<PlanningWipLimits>({})
  const [boardPresets, setBoardPresets] = useState<PlanningBoardPreset[]>([])
  const [selectedBoardPresetId, setSelectedBoardPresetId] = useState('')
  const [harnessState, setHarnessState] = useState<HarnessProjectState | null>(null)
  const [sessionDiff, setSessionDiff] = useState<HarnessSessionDiff | null>(null)
  const [sessionDiffLoading, setSessionDiffLoading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createMode, setCreateMode] = useState<CreateMode>(null)
  const [selectedWorkItemId, setSelectedWorkItemId] = useState<string | null>(null)
  const [aiDraft, setAiDraft] = useState<AIPlanningDraft | null>(null)
  const [aiGoalTitle, setAiGoalTitle] = useState('')
  const [selectedSuggestions, setSelectedSuggestions] = useState<number[]>([])
  const [aiDecisionDraft, setAiDecisionDraft] = useState<AIDecisionDraft | null>(null)
  const [workspaceView, setWorkspaceView] = useState<
    'today' | 'board' | 'milestones' | 'decisions' | 'portfolio'
  >('today')
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)
  const [briefTab, setBriefTab] = useState<'overview' | 'recommendations'>('overview')
  const [briefActionNotes, setBriefActionNotes] = useState<Record<string, string>>({})
  const [briefCreationDraft, setBriefCreationDraft] = useState<{
    actionId: string
    type: 'goal' | 'milestone'
  } | null>(null)
  const [draggingWorkItemId, setDraggingWorkItemId] = useState<string | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<PlanningWorkItemStatus | null>(null)
  const [dragOverLaneId, setDragOverLaneId] = useState<string | null>(null)
  const [boardGroupBy, setBoardGroupBy] = useState<
    'none' | 'milestone' | 'goal' | 'origin'
  >('none')
  const [boardSortBy, setBoardSortBy] = useState<
    'manual' | 'priority' | 'targetDate' | 'title' | 'created'
  >('manual')
  const [boardSortDir, setBoardSortDir] = useState<'asc' | 'desc'>('asc')
  const [boardHideDone, setBoardHideDone] = useState(false)
  const [collapsedLaneIds, setCollapsedLaneIds] = useState<string[]>([])
  const toggleLaneCollapsed = (laneId: string) =>
    setCollapsedLaneIds((current) =>
      current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]
    )
  const [pendingMilestoneMove, setPendingMilestoneMove] = useState<{
    item: PlanningWorkItem
    targetMilestoneId: string | null
    targetStatus: PlanningWorkItemStatus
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
      const result = await window.nexusAPI.createPlanningBoardPreset(projectId, {
        name,
        criteria: { query: boardQuery, priority: boardPriority, milestoneId: boardMilestoneId }
      })
      if (!result.ok) throw new Error(result.error)
      setBoardPresets((current) => [result.value, ...current])
      setSelectedBoardPresetId(result.value.id)
    } catch (presetError) {
      setError(presetError instanceof Error ? presetError.message : 'Failed to save board preset')
    } finally {
      setBusy(false)
    }
  }
  const renameBoardPreset = async (presetId: string, name: string) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningBoardPreset(presetId, { name })
      if (!result.ok) throw new Error(result.error)
      setBoardPresets((current) =>
        current.map((preset) => (preset.id === result.value.id ? result.value : preset))
      )
    } catch (presetError) {
      setError(presetError instanceof Error ? presetError.message : 'Failed to rename board preset')
    } finally {
      setBusy(false)
    }
  }
  const deleteBoardPreset = async (presetId: string) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.deletePlanningBoardPreset(presetId)
      if (!result.ok) throw new Error(result.error)
      setBoardPresets((current) => current.filter((preset) => preset.id !== presetId))
      if (selectedBoardPresetId === presetId) setSelectedBoardPresetId('')
    } catch (presetError) {
      setError(presetError instanceof Error ? presetError.message : 'Failed to delete board preset')
    } finally {
      setBusy(false)
    }
  }
  const [aiWorkItemDraft, setAiWorkItemDraft] = useState<AIWorkItemImprovement | null>(null)
  const [aiImproveBusy, setAiImproveBusy] = useState(false)
  const [handoffCopied, setHandoffCopied] = useState(false)
  const [workItemMenu, setWorkItemMenu] = useState<{
    itemId: string
    x: number
    y: number
  } | null>(null)

  const [goalTitle, setGoalTitle] = useState('')
  const [goalOutcome, setGoalOutcome] = useState('')
  const [milestoneName, setMilestoneName] = useState('')
  const [milestoneOutcome, setMilestoneOutcome] = useState('')
  const [milestoneGoalId, setMilestoneGoalId] = useState('')
  const [milestoneTargetDate, setMilestoneTargetDate] = useState('')
  const [itemTitle, setItemTitle] = useState('')
  const [itemDescription, setItemDescription] = useState('')
  const [itemStatus, setItemStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [itemPriority, setItemPriority] = useState<PlanningPriority>('medium')
  const [itemMilestoneId, setItemMilestoneId] = useState('')
  const [itemLabels, setItemLabels] = useState('')
  const [itemCriteria, setItemCriteria] = useState('')
  const [itemAutoQueue, setItemAutoQueue] = useState(false)

  const [decisionTitle, setDecisionTitle] = useState('')
  const [decisionContext, setDecisionContext] = useState('')
  const [decisionBody, setDecisionBody] = useState('')
  const [decisionAlternatives, setDecisionAlternatives] = useState('')
  const [decisionConsequences, setDecisionConsequences] = useState('')
  const [decisionDate, setDecisionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [decisionLinkedWorkItemIds, setDecisionLinkedWorkItemIds] = useState<string[]>([])

  const [editingDecision, setEditingDecision] = useState<PlanningDecision | null>(null)
  const [editDecisionTitle, setEditDecisionTitle] = useState('')
  const [editDecisionContext, setEditDecisionContext] = useState('')
  const [editDecisionBody, setEditDecisionBody] = useState('')
  const [editDecisionAlternatives, setEditDecisionAlternatives] = useState('')
  const [editDecisionConsequences, setEditDecisionConsequences] = useState('')
  const [editDecisionDate, setEditDecisionDate] = useState('')
  const [editDecisionLinkedWorkItemIds, setEditDecisionLinkedWorkItemIds] = useState<string[]>([])

  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editStatus, setEditStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [editPriority, setEditPriority] = useState<PlanningPriority>('medium')
  const [editMilestoneId, setEditMilestoneId] = useState('')
  const [editTargetDate, setEditTargetDate] = useState('')
  const [editLabels, setEditLabels] = useState('')
  const [editCriteria, setEditCriteria] = useState('')
  const [editDependencyIds, setEditDependencyIds] = useState<string[]>([])
  const [editAutoQueue, setEditAutoQueue] = useState(false)
  const [editSubtaskPhaseNumber, setEditSubtaskPhaseNumber] = useState<number | null>(null)
  const [editSubtaskPhaseName, setEditSubtaskPhaseName] = useState('')

  const loadPlanning = useCallback(async () => {
    if (!projectId) {
      setGoals([])
      setMilestones([])
      setWorkItems([])
      setStatusTransitions(new Map())
      setProjectMetrics(null)
      setDecisions([])
      setWipLimits({})
      setBoardPresets([])
      setSelectedBoardPresetId('')
      setHarnessState(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [
        goalResult,
        milestoneResult,
        workItemResult,
        decisionResult,
        wipLimitResult,
        boardPresetResult,
        harnessResult
      ] = await Promise.all([
        window.nexusAPI.getPlanningGoals(projectId),
        window.nexusAPI.getPlanningMilestones(projectId),
        window.nexusAPI.getPlanningWorkItems(projectId),
        window.nexusAPI.getPlanningDecisions(projectId),
        window.nexusAPI.getPlanningWipLimits(projectId),
        window.nexusAPI.getPlanningBoardPresets(projectId),
        window.nexusAPI.getHarnessState(projectId)
      ])
      if (!goalResult.ok) throw new Error(goalResult.error)
      if (!milestoneResult.ok) throw new Error(milestoneResult.error)
      if (!workItemResult.ok) throw new Error(workItemResult.error)
      if (!decisionResult.ok) throw new Error(decisionResult.error)
      setGoals(goalResult.value)
      setMilestones(milestoneResult.value)
      setWorkItems(workItemResult.value)
      const transitionEntries = await Promise.all(
        workItemResult.value.map(async (item) => {
          const result = await window.nexusAPI.getPlanningStatusTransitions(item.id)
          return [item.id, result.ok ? result.value : []] as const
        })
      )
      setStatusTransitions(new Map(transitionEntries))
      if (typeof window.nexusAPI.getPlanningProjectMetrics === 'function') {
        const metricsResult = await window.nexusAPI.getPlanningProjectMetrics(projectId)
        setProjectMetrics(metricsResult.ok ? metricsResult.value : null)
      }
      setDecisions(decisionResult.value)
      setBoardPresets(boardPresetResult.ok ? boardPresetResult.value : [])
      setWipLimits(wipLimitResult.ok ? wipLimitResult.value : {})
      setHarnessState(harnessResult.ok ? harnessResult.value : null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load planning data')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    void loadPlanning()
    const interval = setInterval(() => void loadPlanning(), 15000)
    return () => clearInterval(interval)
  }, [loadPlanning])

  useEffect(() => {
    setSelectedWorkItemId(null)
    setAiDraft(null)
    setProjectBrief(null)
    setAiWorkItemDraft(null)
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    void window.nexusAPI.getAIProjectBrief(projectId).then((result) => {
      if (!result.ok || !result.value) return
      setProjectBrief(result.value)
      setBriefActionNotes(
        Object.fromEntries(
          result.value.nextActions.map((action) => [action.id, action.reviewNotes])
        )
      )
    })
  }, [projectId])

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId === projectId && update.field === 'harness') {
          setHarnessState(update.data as HarnessProjectState)
        }
      }),
    [projectId]
  )

  useEffect(() => {
    if (!workItemMenu) return
    const close = () => setWorkItemMenu(null)
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [workItemMenu])

  const milestoneNames = useMemo(
    () => new Map(milestones.map((milestone) => [milestone.id, milestone.name])),
    [milestones]
  )

  const goalNames = useMemo(
    () => new Map(goals.map((goal) => [goal.id, goal.title])),
    [goals]
  )

  /** A milestone's goalId, looked up by milestone id — null if unlinked or the milestone itself is missing. */
  const goalIdByMilestoneId = useMemo(
    () => new Map(milestones.map((milestone) => [milestone.id, milestone.goalId])),
    [milestones]
  )

  const goalIdForItem = useCallback(
    (item: PlanningWorkItem): string | null =>
      (item.milestoneId && goalIdByMilestoneId.get(item.milestoneId)) || null,
    [goalIdByMilestoneId]
  )

  const workItemsById = useMemo(
    () => new Map(workItems.map((item) => [item.id, item])),
    [workItems]
  )

  const executionLabel = (item: PlanningWorkItem): string | null => {
    if (!item.linkedHarnessTaskId) return null
    const task = harnessState?.taskQueue.find(
      (candidate) => candidate.id === item.linkedHarnessTaskId
    )
    if (!task) return 'Preparing queue'
    if (task.status === 'cancelled') return 'Cancelled — Ready to requeue'
    if (task.status === 'pending') return task.reservedBy ? 'Agent starting' : 'Queued'
    if (task.status === 'claimed') return 'Agent active'
    const awaitingReview = harnessState?.reviewSessions.some(
      (session) => session.id === task.claimedBy
    )
    return awaitingReview ? 'Awaiting merge' : 'Completed'
  }

  const projectedStatus = (item: PlanningWorkItem): PlanningWorkItemStatus => {
    if (!item.linkedHarnessTaskId) return item.status
    const task = harnessState?.taskQueue.find(
      (candidate) => candidate.id === item.linkedHarnessTaskId
    )
    if (!task || task.status === 'pending' || task.status === 'cancelled') return 'ready'
    if (task.status === 'claimed') return 'active'
    const awaitingReview = harnessState?.reviewSessions.some(
      (session) => session.id === task.claimedBy
    )
    return awaitingReview ? 'review' : 'done'
  }

  const PRIORITY_SORT_ORDER: Record<PlanningPriority, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3
  }

  const sortWorkItems = (items: PlanningWorkItem[]): PlanningWorkItem[] => {
    if (boardSortBy === 'manual') return items
    const dir = boardSortDir === 'asc' ? 1 : -1
    return [...items].sort((a, b) => {
      switch (boardSortBy) {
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

  const filteredWorkItems = sortWorkItems(
    workItems.filter((item) => {
      const query = boardQuery.trim().toLowerCase()
      const matchesQuery =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query) ||
        item.labels.some((label) => label.toLowerCase().includes(query))
      const matchesPriority = boardPriority === 'all' || item.priority === boardPriority
      const matchesMilestone =
        boardMilestoneId === 'all' ||
        (boardMilestoneId === 'none' ? !item.milestoneId : item.milestoneId === boardMilestoneId)
      const matchesGoal =
        boardGoalId === 'all' ||
        (boardGoalId === 'none' ? !goalIdForItem(item) : goalIdForItem(item) === boardGoalId)
      const matchesVisibility = !boardHideDone || projectedStatus(item) !== 'done'
      return matchesQuery && matchesPriority && matchesMilestone && matchesGoal && matchesVisibility
    })
  )

  const itemsByStatus = new Map(
    COLUMNS.map((column) => [
      column.status,
      filteredWorkItems.filter((item) => projectedStatus(item) === column.status)
    ])
  )

  const dependenciesComplete = (item: PlanningWorkItem) =>
    item.dependencyIds.every((dependencyId) => {
      const dependency = workItemsById.get(dependencyId)
      return dependency ? projectedStatus(dependency) === 'done' : false
    })

  const resetCreateForm = () => {
    setGoalTitle('')
    setGoalOutcome('')
    setMilestoneName('')
    setMilestoneOutcome('')
    setMilestoneGoalId('')
    setMilestoneTargetDate('')
    setItemTitle('')
    setItemDescription('')
    setItemStatus('backlog')
    setItemPriority('medium')
    setItemMilestoneId('')
    setItemLabels('')
    setItemCriteria('')
    setItemAutoQueue(false)
    setDecisionTitle('')
    setDecisionContext('')
    setDecisionBody('')
    setDecisionAlternatives('')
    setDecisionConsequences('')
    setDecisionDate(new Date().toISOString().slice(0, 10))
    setDecisionLinkedWorkItemIds([])
  }

  const closeCreate = () => {
    setCreateMode(null)
    setBriefCreationDraft(null)
    resetCreateForm()
  }

  const openWorkItemCreate = (status: PlanningWorkItemStatus = 'backlog', milestoneId = '') => {
    setItemStatus(status)
    setItemMilestoneId(milestoneId)
    setCreateMode('work-item')
  }

  const openDecisionCreate = (linkedWorkItemId?: string) => {
    resetCreateForm()
    if (linkedWorkItemId) {
      setDecisionLinkedWorkItemIds([linkedWorkItemId])
    }
    setCreateMode('decision')
  }

  const openWorkItem = (item: PlanningWorkItem) => {
    setError(null)
    setSelectedWorkItemId(item.id)
    setEditTitle(item.title)
    setEditDescription(item.description)
    setEditStatus(projectedStatus(item))
    setEditPriority(item.priority)
    setEditMilestoneId(item.milestoneId ?? '')
    setEditTargetDate(item.targetDate ?? '')
    setEditLabels(item.labels.join(', '))
    setEditCriteria(item.acceptanceCriteria.join('\n'))
    setEditDependencyIds(item.dependencyIds)
    setEditAutoQueue(item.autoQueue)
    setEditSubtaskPhaseNumber(item.subtaskPhaseNumber)
    setEditSubtaskPhaseName(item.subtaskPhaseName)
    setAiWorkItemDraft(null)
  }

  const closeWorkItem = () => {
    // Closing must never be blocked by an in-flight action (e.g. an AI improve
    // call, which can take a long time): the drawer becoming unclosable read as
    // the whole app freezing. Any async result that lands after close is still
    // applied to state harmlessly by its own handler.
    setSelectedWorkItemId(null)
    setAiWorkItemDraft(null)
  }

  const selectedWorkItem = workItems.find((item) => item.id === selectedWorkItemId) ?? null

  const improveWorkItem = async () => {
    if (!selectedWorkItem) return
    setAiImproveBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.improvePlanningWorkItem(
        selectedWorkItem.projectId,
        selectedWorkItem.id
      )
      if (!result.ok) throw new Error(result.error)
      setAiWorkItemDraft(result.value)
    } catch (improvementError) {
      setError(
        improvementError instanceof Error ? improvementError.message : 'Failed to improve work item'
      )
    } finally {
      setAiImproveBusy(false)
    }
  }

  const improveSpecificWorkItem = async (item: PlanningWorkItem) => {
    openWorkItem(item)
    setAiImproveBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.improvePlanningWorkItem(item.projectId, item.id)
      if (!result.ok) throw new Error(result.error)
      setAiWorkItemDraft(result.value)
    } catch (improvementError) {
      setError(
        improvementError instanceof Error
          ? improvementError.message
          : 'Failed to improve the work item'
      )
    } finally {
      setAiImproveBusy(false)
    }
  }

  const applyWorkItemImprovement = () => {
    if (!aiWorkItemDraft) return
    setEditTitle(aiWorkItemDraft.title)
    setEditDescription(aiWorkItemDraft.description)
    setEditPriority(aiWorkItemDraft.priority)
    setEditCriteria(aiWorkItemDraft.acceptanceCriteria.join('\n'))
    setAiWorkItemDraft(null)
  }

  const createPlanningRecord = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!projectId || !createMode) return
    setBusy(true)
    setError(null)
    try {
      if (createMode === 'goal') {
        const result = await window.nexusAPI.createPlanningGoal(projectId, {
          title: goalTitle,
          outcome: goalOutcome
        })
        if (!result.ok) throw new Error(result.error)
        if (briefCreationDraft?.type === 'goal') {
          const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
            projectId,
            briefCreationDraft.actionId,
            'goal',
            result.value.id
          )
          if (!briefResult.ok) throw new Error(briefResult.error)
          setProjectBrief(briefResult.value)
        }
      } else if (createMode === 'milestone') {
        const result = await window.nexusAPI.createPlanningMilestone(projectId, {
          name: milestoneName,
          outcome: milestoneOutcome,
          goalId: milestoneGoalId || null,
          targetDate: milestoneTargetDate || null
        })
        if (!result.ok) throw new Error(result.error)
        if (briefCreationDraft?.type === 'milestone') {
          const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
            projectId,
            briefCreationDraft.actionId,
            'milestone',
            result.value.id
          )
          if (!briefResult.ok) throw new Error(briefResult.error)
          setProjectBrief(briefResult.value)
        }
      } else if (createMode === 'decision') {
        const result = await window.nexusAPI.createPlanningDecision(projectId, {
          title: decisionTitle,
          context: decisionContext,
          decision: decisionBody,
          alternativesConsidered: decisionAlternatives,
          consequences: decisionConsequences,
          date: decisionDate || undefined,
          linkedWorkItemIds: decisionLinkedWorkItemIds
        })
        if (!result.ok) throw new Error(result.error)
      } else {
        const result = await window.nexusAPI.createPlanningWorkItem(projectId, {
          title: itemTitle,
          description: itemDescription,
          status: itemStatus,
          milestoneId: itemMilestoneId || null,
          priority: itemPriority,
          labels: itemLabels
            .split(',')
            .map((label) => label.trim())
            .filter(Boolean),
          acceptanceCriteria: itemCriteria
            .split('\n')
            .map((criterion) => criterion.trim())
            .filter(Boolean),
          autoQueue: itemAutoQueue
        })
        if (!result.ok) throw new Error(result.error)
      }
      closeCreate()
      await loadPlanning()
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : 'Failed to create planning record'
      )
    } finally {
      setBusy(false)
    }
  }

  const moveWorkItem = async (item: PlanningWorkItem, status: PlanningWorkItemStatus) => {
    if (item.status === status) return
    setBusy(true)
    setError(null)
    const previous = item.status
    setWorkItems((current) =>
      current.map((candidate) => (candidate.id === item.id ? { ...candidate, status } : candidate))
    )
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { status })
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) =>
        current.map((candidate) => (candidate.id === item.id ? result.value : candidate))
      )
    } catch (moveError) {
      setWorkItems((current) =>
        current.map((candidate) =>
          candidate.id === item.id ? { ...candidate, status: previous } : candidate
        )
      )
      setError(moveError instanceof Error ? moveError.message : 'Failed to move work item')
    } finally {
      setBusy(false)
    }
  }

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
    if (!item || item.linkedHarnessTaskId) return

    if (boardGroupBy === 'milestone' && targetMilestoneId !== undefined) {
      const sourceMilestoneId = item.milestoneId ?? null
      if (sourceMilestoneId !== targetMilestoneId) {
        setPendingMilestoneMove({
          item,
          targetMilestoneId,
          targetStatus: status
        })
        return
      }
    }

    void moveWorkItem(item, status)
  }

  const confirmMilestoneMove = async () => {
    if (!pendingMilestoneMove) return
    const { item, targetMilestoneId, targetStatus } = pendingMilestoneMove
    setBusy(true)
    setError(null)
    const previousStatus = item.status
    const previousMilestoneId = item.milestoneId
    setWorkItems((current) =>
      current.map((candidate) =>
        candidate.id === item.id
          ? { ...candidate, milestoneId: targetMilestoneId, status: targetStatus }
          : candidate
      )
    )
    setPendingMilestoneMove(null)
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(item.id, {
        milestoneId: targetMilestoneId,
        status: targetStatus
      })
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) =>
        current.map((candidate) => (candidate.id === item.id ? result.value : candidate))
      )
    } catch (moveError) {
      setWorkItems((current) =>
        current.map((candidate) =>
          candidate.id === item.id
            ? { ...candidate, milestoneId: previousMilestoneId, status: previousStatus }
            : candidate
        )
      )
      setError(moveError instanceof Error ? moveError.message : 'Failed to move work item')
    } finally {
      setBusy(false)
    }
  }

  const cancelMilestoneMove = () => {
    setPendingMilestoneMove(null)
  }

  const bulkUpdateWorkItems = async (
    itemIds: string[],
    updates:
      | { milestoneId?: string | null; priority?: PlanningPriority; labels?: string[] }
      | ((item: PlanningWorkItem) => {
          milestoneId?: string | null
          priority?: PlanningPriority
          labels?: string[]
        })
  ) => {
    if (itemIds.length === 0) return
    setBusy(true)
    setError(null)
    const succeeded: string[] = []
    const failed: string[] = []
    for (const itemId of itemIds) {
      const item = workItems.find((candidate) => candidate.id === itemId)
      if (!item) {
        failed.push(itemId)
        continue
      }
      const result = await window.nexusAPI.updatePlanningWorkItem(
        itemId,
        typeof updates === 'function' ? updates(item) : updates
      )
      if (result.ok) {
        succeeded.push(item.title)
        setWorkItems((current) =>
          current.map((candidate) => (candidate.id === itemId ? result.value : candidate))
        )
      } else {
        failed.push(`${item.title}: ${result.error}`)
      }
    }
    if (failed.length > 0) {
      setError(
        `Bulk update: ${succeeded.length} succeeded; ${failed.length} failed — ${failed.join('; ')}`
      )
    }
    setBusy(false)
  }

  const saveWorkItem = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedWorkItemId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(selectedWorkItemId, {
        title: editTitle,
        description: editDescription,
        status: workItems.find((item) => item.id === selectedWorkItemId)?.linkedHarnessTaskId
          ? undefined
          : editStatus,
        priority: editPriority,
        milestoneId: editMilestoneId || null,
        targetDate: editTargetDate || null,
        labels: editLabels
          .split(',')
          .map((label) => label.trim())
          .filter(Boolean),
        acceptanceCriteria: editCriteria
          .split('\n')
          .map((criterion) => criterion.trim())
          .filter(Boolean),
        dependencyIds: editDependencyIds,
        autoQueue: editAutoQueue,
        ...(selectedWorkItem?.parentWorkItemId
          ? {
              subtaskPhaseNumber: editSubtaskPhaseNumber,
              subtaskPhaseName: editSubtaskPhaseName
            }
          : {})
      })
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) =>
        current.map((item) => (item.id === result.value.id ? result.value : item))
      )
      setSelectedWorkItemId(null)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save work item')
    } finally {
      setBusy(false)
    }
  }

  /**
   * Creates a new child work item under `parent`, in the given (1-based)
   * subtask phase. Enabling subtasks on a plain task is nothing more than
   * calling this once — there is no separate "enable" flag to flip first.
   */
  const createSubtask = async (
    parent: PlanningWorkItem,
    title: string,
    subtaskPhaseNumber: number,
    subtaskPhaseName: string
  ): Promise<PlanningWorkItem | null> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.createPlanningWorkItem(parent.projectId, {
        title,
        parentWorkItemId: parent.id,
        subtaskPhaseNumber,
        subtaskPhaseName
      })
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) => [result.value, ...current])
      return result.value
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to add subtask')
      return null
    } finally {
      setBusy(false)
    }
  }

  const queueWorkItem = async (item: PlanningWorkItem) => {
    // This button is already an explicit human queue action. Using a native
    // confirm dialog made it appear unresponsive when that popup failed to
    // surface on Windows.
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.queuePlanningWorkItem(item.projectId, item.id)
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) =>
        current.map((candidate) =>
          candidate.id === result.value.workItem.id ? result.value.workItem : candidate
        )
      )
      const harnessResult = await window.nexusAPI.getHarnessState(item.projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    } catch (queueError) {
      setError(queueError instanceof Error ? queueError.message : 'Failed to queue work item')
    } finally {
      setBusy(false)
    }
  }

  const deleteWorkItem = async (item: PlanningWorkItem) => {
    if (item.linkedHarnessTaskId) {
      setError('Linked agent work cannot be deleted; cancel its execution handoff first.')
      return
    }
    if (!confirm(`Delete "${item.title}"?\n\nThis removes the planning record permanently.`)) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.deletePlanningWorkItem(item.id)
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) => current.filter((candidate) => candidate.id !== item.id))
      if (selectedWorkItemId === item.id) closeWorkItem()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete work item')
    } finally {
      setBusy(false)
    }
  }

  const assignWorkItemMilestone = async (item: PlanningWorkItem, milestoneId: string | null) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { milestoneId })
      if (!result.ok) throw new Error(result.error)
      setWorkItems((current) =>
        current.map((candidate) => (candidate.id === result.value.id ? result.value : candidate))
      )
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : 'Failed to assign milestone')
    } finally {
      setBusy(false)
    }
  }

  const setGoalStatus = async (goal: PlanningGoal, status: PlanningGoalStatus) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningGoal(goal.id, { status })
      if (!result.ok) throw new Error(result.error)
      setGoals((current) =>
        current.map((candidate) => (candidate.id === goal.id ? result.value : candidate))
      )
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Failed to update goal')
    } finally {
      setBusy(false)
    }
  }

  const breakDownGoal = async (goal: PlanningGoal) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.breakDownPlanningGoal(goal.projectId, goal.id)
      if (!result.ok) throw new Error(result.error)
      setAiGoalTitle(goal.title)
      setAiDraft(result.value)
      setSelectedSuggestions(result.value.suggestions.map((_, index) => index))
    } catch (breakdownError) {
      setError(
        breakdownError instanceof Error ? breakdownError.message : 'Failed to break down goal'
      )
    } finally {
      setBusy(false)
    }
  }

  const closeAiDraft = () => {
    if (!busy) {
      setAiDraft(null)
      setSelectedSuggestions([])
    }
  }

  const addAiSuggestions = async () => {
    if (!aiDraft || selectedSuggestions.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.approveAIPlanningDraft(
        aiDraft.projectId,
        aiDraft.goalId,
        selectedSuggestions.map((suggestionIndex) => {
          const suggestion = aiDraft.suggestions[suggestionIndex]
          return {
            suggestionIndex,
            title: suggestion.title,
            description: suggestion.description,
            priority: suggestion.priority,
            acceptanceCriteria: suggestion.acceptanceCriteria
          }
        })
      )
      if (!result.ok) throw new Error(result.error)
      setAiDraft(null)
      setSelectedSuggestions([])
      await loadPlanning()
    } catch (approvalError) {
      setError(
        approvalError instanceof Error ? approvalError.message : 'Failed to add AI suggestions'
      )
    } finally {
      setBusy(false)
    }
  }

  const updateAiSuggestion = (
    index: number,
    update: Partial<AIPlanningDraft['suggestions'][number]>
  ) => {
    setAiDraft((current) =>
      current
        ? {
            ...current,
            suggestions: current.suggestions.map((suggestion, suggestionIndex) =>
              suggestionIndex === index ? { ...suggestion, ...update } : suggestion
            )
          }
        : current
    )
  }

  const generateProjectBrief = async () => {
    if (!projectId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.generateAIProjectBrief(projectId)
      if (!result.ok) throw new Error(result.error)
      setProjectBrief(result.value)
      setBriefTab('overview')
      setBriefActionNotes(
        Object.fromEntries(
          result.value.nextActions.map((action) => [action.id, action.reviewNotes])
        )
      )
    } catch (briefError) {
      setError(
        briefError instanceof Error ? briefError.message : 'Failed to generate project brief'
      )
    } finally {
      setBusy(false)
    }
  }

  const reviewBriefAction = async (
    action: AIProjectBrief['nextActions'][number],
    reviewStatus: 'approved' | 'rejected'
  ) => {
    if (!projectId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.reviewAIProjectBriefAction(
        projectId,
        action.id,
        reviewStatus,
        briefActionNotes[action.id] ?? action.reviewNotes
      )
      if (!result.ok) throw new Error(result.error)
      setProjectBrief(result.value)
    } catch (reviewError) {
      setError(
        reviewError instanceof Error ? reviewError.message : 'Failed to save recommendation review'
      )
    } finally {
      setBusy(false)
    }
  }

  const regenerateBriefAction = async (action: AIProjectBrief['nextActions'][number]) => {
    if (!projectId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.regenerateAIProjectBriefAction(
        projectId,
        action.id,
        briefActionNotes[action.id] ?? action.reviewNotes
      )
      if (!result.ok) throw new Error(result.error)
      setProjectBrief(result.value)
    } catch (regenerateError) {
      setError(
        regenerateError instanceof Error
          ? regenerateError.message
          : 'Failed to regenerate recommendation'
      )
    } finally {
      setBusy(false)
    }
  }

  const createFromBriefAction = async (
    action: AIProjectBrief['nextActions'][number],
    type: 'goal' | 'milestone' | 'work-item'
  ) => {
    if (!projectId || action.reviewStatus !== 'approved' || action.creation) return
    if (type === 'goal') {
      setGoalTitle(action.title)
      setGoalOutcome(action.rationale)
      setBriefCreationDraft({ actionId: action.id, type: 'goal' })
      setCreateMode('goal')
      return
    }
    if (type === 'milestone') {
      setMilestoneName(action.title)
      setMilestoneOutcome(action.rationale)
      setBriefCreationDraft({ actionId: action.id, type: 'milestone' })
      setCreateMode('milestone')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const createResult = await window.nexusAPI.createPlanningWorkItem(projectId, {
        title: action.title,
        description: action.rationale,
        status: 'ready',
        priority: 'high',
        labels: ['ai-brief'],
        acceptanceCriteria: action.evidence
      })
      if (!createResult.ok) throw new Error(createResult.error)
      const queueResult = await window.nexusAPI.queuePlanningWorkItem(
        projectId,
        createResult.value.id
      )
      if (!queueResult.ok) throw new Error(queueResult.error)
      const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
        projectId,
        action.id,
        'work-item',
        queueResult.value.workItem.id
      )
      if (!briefResult.ok) throw new Error(briefResult.error)
      setProjectBrief(briefResult.value)
      const harnessResult = await window.nexusAPI.getHarnessState(projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
      await loadPlanning()
      setWorkItems((current) => [
        ...current.filter((item) => item.id !== queueResult.value.workItem.id),
        queueResult.value.workItem
      ])
      openWorkItem(queueResult.value.workItem)
      setWorkspaceView('board')
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to create agent task')
    } finally {
      setBusy(false)
    }
  }

  const undoBriefActionCreation = async (action: AIProjectBrief['nextActions'][number]) => {
    if (!projectId || !action.creation) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.undoAIProjectBriefActionCreation(projectId, action.id)
      if (!result.ok) throw new Error(result.error)
      setProjectBrief(result.value)
      await loadPlanning()
      const harnessResult = await window.nexusAPI.getHarnessState(projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    } catch (undoError) {
      setError(undoError instanceof Error ? undoError.message : 'Failed to undo created item')
    } finally {
      setBusy(false)
    }
  }

  const setMilestoneStatus = async (
    milestone: PlanningMilestone,
    status: PlanningMilestoneStatus
  ) => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningMilestone(milestone.id, { status })
      if (!result.ok) throw new Error(result.error)
      setMilestones((current) =>
        current.map((candidate) => (candidate.id === milestone.id ? result.value : candidate))
      )
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Failed to update milestone')
    } finally {
      setBusy(false)
    }
  }

  const openDecisionEdit = (decision: PlanningDecision) => {
    setError(null)
    setEditingDecision(decision)
    setEditDecisionTitle(decision.title)
    setEditDecisionContext(decision.context)
    setEditDecisionBody(decision.decision)
    setEditDecisionAlternatives(decision.alternativesConsidered)
    setEditDecisionConsequences(decision.consequences)
    setEditDecisionDate(decision.date)
    setEditDecisionLinkedWorkItemIds(decision.linkedWorkItemIds)
  }

  const closeDecisionEdit = () => {
    if (!busy) {
      setEditingDecision(null)
    }
  }

  const saveDecisionEdit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!editingDecision) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.updatePlanningDecision(editingDecision.id, {
        title: editDecisionTitle,
        context: editDecisionContext,
        decision: editDecisionBody,
        alternativesConsidered: editDecisionAlternatives,
        consequences: editDecisionConsequences,
        date: editDecisionDate || undefined,
        linkedWorkItemIds: editDecisionLinkedWorkItemIds
      })
      if (!result.ok) throw new Error(result.error)
      setDecisions((current) => current.map((d) => (d.id === result.value.id ? result.value : d)))
      setEditingDecision(null)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save decision')
    } finally {
      setBusy(false)
    }
  }

  const deleteDecisionRecord = async (decision: PlanningDecision) => {
    if (!confirm(`Delete decision "${decision.title}"?\n\nThis removes the record permanently.`)) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.deletePlanningDecision(decision.id)
      if (!result.ok) throw new Error(result.error)
      setDecisions((current) => current.filter((d) => d.id !== decision.id))
      if (editingDecision?.id === decision.id) setEditingDecision(null)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete decision')
    } finally {
      setBusy(false)
    }
  }

  const draftAIDecision = async (workItemId?: string) => {
    if (!projectId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.draftAIDecision(projectId, workItemId)
      if (!result.ok) throw new Error(result.error)
      setAiDecisionDraft(result.value)
    } catch (draftError) {
      setError(
        draftError instanceof Error ? draftError.message : 'Failed to draft decision with AI'
      )
    } finally {
      setBusy(false)
    }
  }

  const approveAIDecision = async (approval: AIDecisionApproval) => {
    if (!projectId || !aiDecisionDraft) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.approveAIDecision(
        projectId,
        aiDecisionDraft.draftId,
        approval
      )
      if (!result.ok) throw new Error(result.error)
      setDecisions((current) => [result.value, ...current.filter((d) => d.id !== result.value.id)])
      setAiDecisionDraft(null)
    } catch (approveError) {
      setError(
        approveError instanceof Error ? approveError.message : 'Failed to approve AI decision draft'
      )
    } finally {
      setBusy(false)
    }
  }

  const closeAiDecisionDraft = () => {
    if (!busy) setAiDecisionDraft(null)
  }

  const selectedHarnessTask = selectedWorkItem?.linkedHarnessTaskId
    ? (harnessState?.taskQueue.find((task) => task.id === selectedWorkItem.linkedHarnessTaskId) ??
      null)
    : null
  const selectedHarnessSession: HarnessSession | null = selectedHarnessTask?.claimedBy
    ? ([...(harnessState?.reviewSessions ?? []), ...(harnessState?.activeSessions ?? [])].find(
        (session) => session.id === selectedHarnessTask.claimedBy
      ) ?? null)
    : null

  useEffect(() => {
    if (!selectedHarnessSession || !projectId) {
      setSessionDiff(null)
      setSessionDiffLoading(false)
      return
    }
    let cancelled = false
    setSessionDiff(null)
    const loadDiff = async () => {
      setSessionDiffLoading(true)
      const result = await window.nexusAPI.getHarnessSessionDiff(
        projectId,
        selectedHarnessSession.id
      )
      if (!cancelled) {
        if (result.ok) setSessionDiff(result.value)
        else setError(result.error || 'Failed to load session diff')
        setSessionDiffLoading(false)
      }
    }
    void loadDiff()
    const interval = window.setInterval(() => void loadDiff(), 7500)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [projectId, selectedHarnessSession?.id])

  const mergeSelectedSession = async () => {
    if (!selectedHarnessSession?.workspace || !projectId) return
    const { branchName, baseBranch } = selectedHarnessSession.workspace
    if (
      !confirm(
        `Merge "${branchName}" into "${baseBranch}"? This brings the agent's committed work into the real project.`
      )
    )
      return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.mergeHarnessSessionWorkspace(
        projectId,
        selectedHarnessSession.id
      )
      if (!result.ok) throw new Error(result.error)
      await loadPlanning()
    } catch (mergeError) {
      setError(
        mergeError instanceof Error ? mergeError.message : 'Failed to merge session workspace'
      )
    } finally {
      setBusy(false)
    }
  }

  const discardSelectedSession = async () => {
    if (!selectedHarnessSession?.workspace || !projectId) return
    const changes = sessionDiff
      ? sessionDiff.filesChanged === 0
        ? `No changes relative to ${sessionDiff.baseBranch} will be lost.`
        : `${sessionDiff.filesChanged} changed ${sessionDiff.filesChanged === 1 ? 'file' : 'files'} will be permanently discarded.`
      : 'Review the code preview before discarding if you need to keep any session changes.'
    if (
      !confirm(
        `Discard completed workspace for "${selectedHarnessSession.title}"?\n\n${changes}\n\nThis removes only this isolated branch and workspace.`
      )
    )
      return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.discardHarnessSessionWorkspace(
        projectId,
        selectedHarnessSession.id
      )
      if (!result.ok) throw new Error(result.error)
      await loadPlanning()
    } catch (discardError) {
      setError(
        discardError instanceof Error ? discardError.message : 'Failed to discard session workspace'
      )
    } finally {
      setBusy(false)
    }
  }

  const copyAgentHandoff = async (item: PlanningWorkItem) => {
    setError(null)
    const result = await window.nexusAPI.getPlanningAgentHandoff(item.projectId, item.id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    const copied = await window.nexusAPI.copyText(result.value)
    if (!copied.ok) {
      setError(copied.error)
      return
    }
    setHandoffCopied(true)
    setTimeout(() => setHandoffCopied(false), 2000)
  }

  const readyNow = workItems.filter(
    (item) =>
      projectedStatus(item) === 'ready' && !item.linkedHarnessTaskId && dependenciesComplete(item)
  )
  const blockedNow = workItems.filter((item) => projectedStatus(item) === 'blocked')
  const pendingQuestions =
    harnessState?.questions.filter((question) => question.status === 'pending') ?? []
  const reviewSessions = harnessState?.reviewSessions ?? []
  const activeNow = workItems.filter((item) => projectedStatus(item) === 'active')
  const openAgentAttention = () => navigate(`/project/${projectId}?tab=agents`)

  const setColumnWipLimit = useCallback(
    async (status: PlanningWorkItemStatus, limit: number | null) => {
      if (!projectId) return
      const result = await window.nexusAPI.setPlanningWipLimit(projectId, status, limit)
      if (result.ok) setWipLimits(result.value)
      else setError(result.error)
    },
    [projectId]
  )

  return {
    goals,
    milestones,
    workItems,
    statusTransitions,
    projectMetrics,
    wipLimits,
    boardPresets,
    selectedBoardPresetId,
    applyBoardPreset,
    saveBoardPreset,
    renameBoardPreset,
    deleteBoardPreset,
    setColumnWipLimit,
    harnessState,
    sessionDiff,
    sessionDiffLoading,
    loading,
    busy,
    error,
    setError,
    createMode,
    setCreateMode,
    selectedWorkItemId,
    aiDraft,
    aiGoalTitle,
    selectedSuggestions,
    setSelectedSuggestions,
    workspaceView,
    setWorkspaceView,
    projectBrief,
    briefTab,
    setBriefTab,
    briefActionNotes,
    setBriefActionNotes,
    draggingWorkItemId,
    setDraggingWorkItemId,
    dragOverStatus,
    setDragOverStatus,
    boardQuery,
    setBoardQuery,
    boardPriority,
    setBoardPriority,
    boardMilestoneId,
    setBoardMilestoneId,
    boardGoalId,
    setBoardGoalId,
    boardSortBy,
    setBoardSortBy,
    boardSortDir,
    setBoardSortDir,
    boardHideDone,
    setBoardHideDone,
    collapsedLaneIds,
    toggleLaneCollapsed,
    boardFiltersActive: boardFilter.isFiltered,
    clearBoardFilters: boardFilter.clearAll,
    aiWorkItemDraft,
    setAiWorkItemDraft,
    aiImproveBusy,
    handoffCopied,
    workItemMenu,
    setWorkItemMenu,

    goalTitle,
    setGoalTitle,
    goalOutcome,
    setGoalOutcome,
    milestoneName,
    setMilestoneName,
    milestoneOutcome,
    setMilestoneOutcome,
    milestoneGoalId,
    setMilestoneGoalId,
    milestoneTargetDate,
    setMilestoneTargetDate,
    itemTitle,
    setItemTitle,
    itemDescription,
    setItemDescription,
    itemStatus,
    setItemStatus,
    itemPriority,
    setItemPriority,
    itemMilestoneId,
    setItemMilestoneId,
    itemLabels,
    setItemLabels,
    itemCriteria,
    setItemCriteria,
    itemAutoQueue,
    setItemAutoQueue,

    editTitle,
    setEditTitle,
    editDescription,
    setEditDescription,
    editStatus,
    setEditStatus,
    editPriority,
    setEditPriority,
    editMilestoneId,
    setEditMilestoneId,
    editTargetDate,
    setEditTargetDate,
    editLabels,
    setEditLabels,
    editCriteria,
    setEditCriteria,
    editDependencyIds,
    setEditDependencyIds,
    editAutoQueue,
    setEditAutoQueue,
    editSubtaskPhaseNumber,
    setEditSubtaskPhaseNumber,
    editSubtaskPhaseName,
    setEditSubtaskPhaseName,
    createSubtask,

    milestoneNames,
    goalNames,
    goalIdForItem,
    workItemsById,
    executionLabel,
    projectedStatus,
    filteredWorkItems,
    itemsByStatus,
    dependenciesComplete,
    closeCreate,
    openWorkItemCreate,
    openWorkItem,
    closeWorkItem,
    selectedWorkItem,
    improveWorkItem,
    improveSpecificWorkItem,
    applyWorkItemImprovement,
    createPlanningRecord,
    moveWorkItem,
    dropWorkItem,
    boardGroupBy,
    setBoardGroupBy,
    dragOverLaneId,
    setDragOverLaneId,
    pendingMilestoneMove,
    setPendingMilestoneMove,
    confirmMilestoneMove,
    cancelMilestoneMove,
    bulkUpdateWorkItems,
    saveWorkItem,
    queueWorkItem,
    deleteWorkItem,
    assignWorkItemMilestone,
    setGoalStatus,
    breakDownGoal,
    closeAiDraft,
    addAiSuggestions,
    updateAiSuggestion,
    generateProjectBrief,
    reviewBriefAction,
    regenerateBriefAction,
    createFromBriefAction,
    undoBriefActionCreation,
    setMilestoneStatus,
    selectedHarnessTask,
    selectedHarnessSession,
    mergeSelectedSession,
    discardSelectedSession,
    copyAgentHandoff,
    readyNow,
    blockedNow,
    pendingQuestions,
    reviewSessions,
    activeNow,
    openAgentAttention,
    decisions,
    aiDecisionDraft,
    setAiDecisionDraft,
    decisionTitle,
    setDecisionTitle,
    decisionContext,
    setDecisionContext,
    decisionBody,
    setDecisionBody,
    decisionAlternatives,
    setDecisionAlternatives,
    decisionConsequences,
    setDecisionConsequences,
    decisionDate,
    setDecisionDate,
    decisionLinkedWorkItemIds,
    setDecisionLinkedWorkItemIds,
    editingDecision,
    setEditingDecision,
    editDecisionTitle,
    setEditDecisionTitle,
    editDecisionContext,
    setEditDecisionContext,
    editDecisionBody,
    setEditDecisionBody,
    editDecisionAlternatives,
    setEditDecisionAlternatives,
    editDecisionConsequences,
    setEditDecisionConsequences,
    editDecisionDate,
    setEditDecisionDate,
    editDecisionLinkedWorkItemIds,
    setEditDecisionLinkedWorkItemIds,
    openDecisionCreate,
    openDecisionEdit,
    closeDecisionEdit,
    saveDecisionEdit,
    deleteDecisionRecord,
    draftAIDecision,
    approveAIDecision,
    closeAiDecisionDraft,
    agentPlanGoal,
    openAgentPlanWizard,
    closeAgentPlanWizard,
    loadPlanning
  }
}

export type PlanningWorkspace = ReturnType<typeof usePlanningWorkspace>
