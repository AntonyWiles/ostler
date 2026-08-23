import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type {
  AIPlanningDraft,
  AIProjectBrief,
  AIWorkItemImprovement,
  HarnessProjectState,
  HarnessSession,
  HarnessSessionDiff,
  PlanningGoal,
  PlanningGoalStatus,
  PlanningMilestone,
  PlanningMilestoneStatus,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'
import { useNexus } from '../context/NexusContext'
import './PlanningView.css'

const COLUMNS: { status: PlanningWorkItemStatus; label: string; hint: string }[] = [
  { status: 'backlog', label: 'Backlog', hint: 'Ideas and unrefined work' },
  { status: 'ready', label: 'Ready', hint: 'Clear enough to start' },
  { status: 'active', label: 'Active', hint: 'Work currently underway' },
  { status: 'blocked', label: 'Blocked', hint: 'Waiting on a decision or dependency' },
  { status: 'review', label: 'Review', hint: 'Awaiting human verification' },
  { status: 'done', label: 'Done', hint: 'Completed outcomes' }
]

type CreateMode = 'goal' | 'milestone' | 'work-item' | null

function diffLineClass(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---')) return 'meta'
  if (line.startsWith('+')) return 'addition'
  if (line.startsWith('-')) return 'deletion'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('diff --git') || line.startsWith('index ')) return 'meta'
  return 'context'
}

export function PlanningView() {
  const { projects } = useNexus()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [projectId, setProjectId] = useState(() => searchParams.get('project') ?? '')
  const [goals, setGoals] = useState<PlanningGoal[]>([])
  const [milestones, setMilestones] = useState<PlanningMilestone[]>([])
  const [workItems, setWorkItems] = useState<PlanningWorkItem[]>([])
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
  const [workspaceView, setWorkspaceView] = useState<'today' | 'board' | 'milestones'>('today')
  const [projectBrief, setProjectBrief] = useState<AIProjectBrief | null>(null)
  const [briefTab, setBriefTab] = useState<'overview' | 'recommendations'>('overview')
  const [briefActionNotes, setBriefActionNotes] = useState<Record<string, string>>({})
  const [draggingWorkItemId, setDraggingWorkItemId] = useState<string | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<PlanningWorkItemStatus | null>(null)
  const [boardQuery, setBoardQuery] = useState('')
  const [boardPriority, setBoardPriority] = useState<PlanningPriority | 'all'>('all')
  const [boardMilestoneId, setBoardMilestoneId] = useState('all')
  const [aiWorkItemDraft, setAiWorkItemDraft] = useState<AIWorkItemImprovement | null>(null)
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

  useEffect(() => {
    if (!projectId && projects.length > 0) setProjectId(projects[0].id)
    if (projectId && !projects.some((project) => project.id === projectId)) {
      setProjectId(projects[0]?.id ?? '')
    }
  }, [projectId, projects])

  const loadPlanning = useCallback(async () => {
    if (!projectId) {
      setGoals([])
      setMilestones([])
      setWorkItems([])
      setHarnessState(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [goalResult, milestoneResult, workItemResult, harnessResult] = await Promise.all([
        window.nexusAPI.getPlanningGoals(projectId),
        window.nexusAPI.getPlanningMilestones(projectId),
        window.nexusAPI.getPlanningWorkItems(projectId),
        window.nexusAPI.getHarnessState(projectId)
      ])
      if (!goalResult.ok) throw new Error(goalResult.error)
      if (!milestoneResult.ok) throw new Error(milestoneResult.error)
      if (!workItemResult.ok) throw new Error(workItemResult.error)
      setGoals(goalResult.value)
      setMilestones(milestoneResult.value)
      setWorkItems(workItemResult.value)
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

  const filteredWorkItems = workItems.filter((item) => {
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
    return matchesQuery && matchesPriority && matchesMilestone
  })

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
  }

  const closeCreate = () => {
    setCreateMode(null)
    resetCreateForm()
  }

  const openWorkItemCreate = (status: PlanningWorkItemStatus = 'backlog', milestoneId = '') => {
    setItemStatus(status)
    setItemMilestoneId(milestoneId)
    setCreateMode('work-item')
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
    setAiWorkItemDraft(null)
  }

  const closeWorkItem = () => {
    if (!busy) {
      setSelectedWorkItemId(null)
      setAiWorkItemDraft(null)
    }
  }

  const improveWorkItem = async () => {
    if (!selectedWorkItem) return
    setBusy(true)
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
      setBusy(false)
    }
  }

  const improveSpecificWorkItem = async (item: PlanningWorkItem) => {
    openWorkItem(item)
    setBusy(true)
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
      setBusy(false)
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
      } else if (createMode === 'milestone') {
        const result = await window.nexusAPI.createPlanningMilestone(projectId, {
          name: milestoneName,
          outcome: milestoneOutcome,
          goalId: milestoneGoalId || null,
          targetDate: milestoneTargetDate || null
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

  const dropWorkItem = (status: PlanningWorkItemStatus) => {
    const item = workItems.find((candidate) => candidate.id === draggingWorkItemId)
    setDraggingWorkItemId(null)
    setDragOverStatus(null)
    if (!item || item.linkedHarnessTaskId) return
    void moveWorkItem(item, status)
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
        autoQueue: editAutoQueue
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

  const queueWorkItem = async (item: PlanningWorkItem) => {
    const confirmed = confirm(
      `Queue "${item.title}" for an agent?\n\nThis creates one harness task from the saved planning scope. It does not launch an agent or merge any work.`
    )
    if (!confirmed) return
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
    if (!projectId || action.reviewStatus !== 'approved') return
    if (type === 'goal') {
      setGoalTitle(action.title)
      setGoalOutcome(action.rationale)
      setCreateMode('goal')
      return
    }
    if (type === 'milestone') {
      setMilestoneName(action.title)
      setMilestoneOutcome(action.rationale)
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

  const selectedWorkItem = workItems.find((item) => item.id === selectedWorkItemId) ?? null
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

  const selectedProject = projects.find((project) => project.id === projectId)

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

  return (
    <div className="nexus-planning-view">
      <header className="nexus-planning-header">
        <div>
          <span className="nexus-planning-eyebrow">PROJECT MANAGEMENT</span>
          <h1>Planning</h1>
          <p>Shape outcomes into agent-ready work while keeping execution human-controlled.</p>
        </div>
        {projects.length > 0 && (
          <label className="nexus-planning-project-picker">
            <span>Project</span>
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {projects.length === 0 ? (
        <section className="nexus-planning-empty">
          <div className="nexus-planning-empty-mark">◇</div>
          <h2>Add a project to begin planning</h2>
          <p>Planning records are scoped to watched projects and stored in Nexus user data.</p>
        </section>
      ) : (
        <>
          <section className="nexus-planning-command-bar" aria-label="Planning actions">
            <div className="nexus-planning-context">
              <span
                className="nexus-planning-project-dot"
                style={{ background: selectedProject?.color }}
              />
              <div>
                <strong>{selectedProject?.name}</strong>
                <span>
                  {workItems.length} work items across {milestones.length} milestones
                </span>
              </div>
            </div>
            <div className="nexus-planning-actions">
              <button className="btn btn-secondary" onClick={() => setCreateMode('goal')}>
                New goal
              </button>
              <button className="btn btn-secondary" onClick={() => setCreateMode('milestone')}>
                New milestone
              </button>
              <button className="btn btn-primary" onClick={() => openWorkItemCreate()}>
                + New work item
              </button>
            </div>
          </section>

          <section className="nexus-planning-summary" aria-label="Planning summary">
            <div>
              <span>Goals</span>
              <strong>{goals.filter((goal) => goal.status === 'active').length}</strong>
            </div>
            <div>
              <span>Ready</span>
              <strong>{itemsByStatus.get('ready')?.length ?? 0}</strong>
            </div>
            <div>
              <span>In progress</span>
              <strong>{itemsByStatus.get('active')?.length ?? 0}</strong>
            </div>
            <div>
              <span>Needs attention</span>
              <strong>
                {(itemsByStatus.get('blocked')?.length ?? 0) +
                  (itemsByStatus.get('review')?.length ?? 0)}
              </strong>
            </div>
          </section>

          {workspaceView !== 'milestones' && (goals.length > 0 || milestones.length > 0) && (
            <section className="nexus-planning-structure" aria-label="Goals and milestones">
              <div className="nexus-planning-structure-panel">
                <header>
                  <div>
                    <span className="nexus-planning-eyebrow">OUTCOMES</span>
                    <h2>Goals</h2>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => setCreateMode('goal')}>
                    + Add
                  </button>
                </header>
                <div className="nexus-planning-structure-list">
                  {goals.map((goal) => (
                    <article key={goal.id}>
                      <div>
                        <strong>{goal.title}</strong>
                        {goal.outcome && <p>{goal.outcome}</p>}
                      </div>
                      <div className="nexus-planning-goal-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void breakDownGoal(goal)}
                        >
                          {busy ? 'Working…' : 'Break down with AI'}
                        </button>
                        <select
                          aria-label={`Goal status ${goal.title}`}
                          value={goal.status}
                          disabled={busy}
                          onChange={(event) =>
                            void setGoalStatus(goal, event.target.value as PlanningGoalStatus)
                          }
                        >
                          <option value="active">Active</option>
                          <option value="achieved">Achieved</option>
                          <option value="archived">Archived</option>
                        </select>
                      </div>
                    </article>
                  ))}
                  {goals.length === 0 && (
                    <p className="nexus-planning-structure-empty">No goals yet.</p>
                  )}
                </div>
              </div>
              <div className="nexus-planning-structure-panel">
                <header>
                  <div>
                    <span className="nexus-planning-eyebrow">DELIVERY</span>
                    <h2>Milestones</h2>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCreateMode('milestone')}
                  >
                    + Add
                  </button>
                </header>
                <div className="nexus-planning-structure-list">
                  {milestones.map((milestone) => (
                    <article key={milestone.id}>
                      <div>
                        <strong>{milestone.name}</strong>
                        <p>
                          {milestone.targetDate
                            ? `Target ${milestone.targetDate}`
                            : 'No target date'}
                          {milestone.goalId
                            ? ` · ${goals.find((goal) => goal.id === milestone.goalId)?.title ?? 'Goal'}`
                            : ''}
                        </p>
                      </div>
                      <select
                        aria-label={`Milestone status ${milestone.name}`}
                        value={milestone.status}
                        disabled={busy}
                        onChange={(event) =>
                          void setMilestoneStatus(
                            milestone,
                            event.target.value as PlanningMilestoneStatus
                          )
                        }
                      >
                        <option value="planned">Planned</option>
                        <option value="active">Active</option>
                        <option value="complete">Complete</option>
                        <option value="archived">Archived</option>
                      </select>
                    </article>
                  ))}
                  {milestones.length === 0 && (
                    <p className="nexus-planning-structure-empty">No milestones yet.</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {error && (
            <div className="nexus-planning-error" role="alert">
              {error}
            </div>
          )}

          <div className="nexus-planning-view-switcher" role="tablist" aria-label="Planning view">
            <button
              role="tab"
              aria-selected={workspaceView === 'today'}
              className={workspaceView === 'today' ? 'active' : ''}
              onClick={() => setWorkspaceView('today')}
            >
              Today
            </button>
            <button
              role="tab"
              aria-selected={workspaceView === 'board'}
              className={workspaceView === 'board' ? 'active' : ''}
              onClick={() => setWorkspaceView('board')}
            >
              Board
            </button>
            <button
              role="tab"
              aria-selected={workspaceView === 'milestones'}
              className={workspaceView === 'milestones' ? 'active' : ''}
              onClick={() => setWorkspaceView('milestones')}
            >
              Milestones
            </button>
          </div>

          {workspaceView === 'today' ? (
            <section className="nexus-planning-today" aria-label="Today coordinator view">
              <div className="nexus-planning-today-grid">
                <article className="nexus-planning-focus nexus-planning-focus--attention">
                  <header>
                    <div>
                      <span className="nexus-planning-eyebrow">HUMAN ATTENTION</span>
                      <h2>Needs a decision</h2>
                    </div>
                    <strong>
                      {blockedNow.length + pendingQuestions.length + reviewSessions.length}
                    </strong>
                  </header>
                  <div className="nexus-planning-focus-list">
                    {blockedNow.map((item) => (
                      <button key={item.id} onClick={() => openWorkItem(item)}>
                        <span className="nexus-planning-focus-signal nexus-planning-focus-signal--blocked" />
                        <span>
                          <strong>{item.title}</strong>
                          <small>Blocked planning work</small>
                        </span>
                      </button>
                    ))}
                    {pendingQuestions.map((question) => (
                      <button key={question.id} type="button" onClick={openAgentAttention}>
                        <span className="nexus-planning-focus-signal nexus-planning-focus-signal--question" />
                        <span>
                          <strong>{question.question}</strong>
                          <small>Answer agent question →</small>
                        </span>
                      </button>
                    ))}
                    {reviewSessions.map((session) => (
                      <button key={session.id} type="button" onClick={openAgentAttention}>
                        <span className="nexus-planning-focus-signal nexus-planning-focus-signal--review" />
                        <span>
                          <strong>{session.title}</strong>
                          <small>Review workspace: merge or discard →</small>
                        </span>
                      </button>
                    ))}
                    {blockedNow.length + pendingQuestions.length + reviewSessions.length === 0 && (
                      <p>No blockers, questions, or agent workspaces need attention.</p>
                    )}
                  </div>
                </article>

                <article className="nexus-planning-focus nexus-planning-focus--ready">
                  <header>
                    <div>
                      <span className="nexus-planning-eyebrow">EXECUTION READY</span>
                      <h2>Ready to run</h2>
                    </div>
                    <strong>{readyNow.length}</strong>
                  </header>
                  <div className="nexus-planning-focus-list">
                    {readyNow.map((item) => (
                      <button key={item.id} onClick={() => openWorkItem(item)}>
                        <span className="nexus-planning-focus-signal nexus-planning-focus-signal--ready" />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.priority} priority · dependencies clear</small>
                        </span>
                      </button>
                    ))}
                    {readyNow.length === 0 && <p>No unblocked work is ready to queue.</p>}
                  </div>
                </article>

                <article className="nexus-planning-focus nexus-planning-focus--active">
                  <header>
                    <div>
                      <span className="nexus-planning-eyebrow">IN MOTION</span>
                      <h2>Active work</h2>
                    </div>
                    <strong>{activeNow.length}</strong>
                  </header>
                  <div className="nexus-planning-focus-list">
                    {activeNow.map((item) => (
                      <button key={item.id} onClick={() => openWorkItem(item)}>
                        <span className="nexus-planning-focus-signal nexus-planning-focus-signal--active" />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{executionLabel(item) ?? 'In progress'}</small>
                        </span>
                      </button>
                    ))}
                    {activeNow.length === 0 && <p>No planning work is currently active.</p>}
                  </div>
                </article>
              </div>

              <article className="nexus-planning-brief">
                <header>
                  <div>
                    <span className="nexus-planning-eyebrow">NEXUS AI</span>
                    <h2>Project brief</h2>
                    <p>Planning and harness evidence distilled into risks and next actions.</p>
                  </div>
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void generateProjectBrief()}
                  >
                    {busy ? 'Generating…' : projectBrief ? 'Refresh brief' : 'Generate brief'}
                  </button>
                </header>
                {projectBrief ? (
                  <div className="nexus-planning-brief-content">
                    <div
                      className="nexus-planning-brief-tabs"
                      role="tablist"
                      aria-label="Project brief sections"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={briefTab === 'overview'}
                        className={briefTab === 'overview' ? 'active' : ''}
                        onClick={() => setBriefTab('overview')}
                      >
                        Overview
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={briefTab === 'recommendations'}
                        className={briefTab === 'recommendations' ? 'active' : ''}
                        onClick={() => setBriefTab('recommendations')}
                      >
                        Action items <span>{projectBrief.nextActions.length}</span>
                      </button>
                    </div>
                    {briefTab === 'overview' && (
                      <>
                        <div
                          className={`nexus-planning-brief-health nexus-planning-brief-health--${projectBrief.health}`}
                        >
                          {projectBrief.health.replace('-', ' ')}
                        </div>
                        <h3>{projectBrief.headline}</h3>
                        <p>{projectBrief.summary}</p>
                        <div className="nexus-planning-brief-columns">
                          <div className="nexus-planning-brief-overview-actions">
                            <h4>Action items</h4>
                            <p>
                              {projectBrief.nextActions.length} AI recommendations are ready for
                              review.
                            </p>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => setBriefTab('recommendations')}
                            >
                              Review action items
                            </button>
                            {projectBrief.nextActions.map((action, index) => (
                              <article key={`${action.title}-${index}`}>
                                <strong>
                                  {index + 1}. {action.title}
                                </strong>
                                <p>{action.rationale}</p>
                                {action.evidence.length > 0 && (
                                  <small>{action.evidence.join(' · ')}</small>
                                )}
                              </article>
                            ))}
                          </div>
                          <div>
                            <h4>Risks and caveats</h4>
                            <ul>
                              {projectBrief.risks.map((risk) => (
                                <li key={risk}>{risk}</li>
                              ))}
                              {projectBrief.warnings.map((warning) => (
                                <li key={warning}>{warning}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </>
                    )}
                    {briefTab === 'recommendations' && (
                      <div className="nexus-planning-brief-actions-panel">
                        <p className="nexus-planning-brief-actions-intro">
                          Review each recommendation independently. Approve one before creating a
                          planning record from it.
                        </p>
                        {projectBrief.nextActions.map((action, index) => (
                          <article
                            className="nexus-planning-brief-action"
                            key={action.id || `${action.title}-${index}`}
                          >
                            <header>
                              <div>
                                <span className="nexus-planning-eyebrow">ACTION {index + 1}</span>
                                <h4>{action.title}</h4>
                              </div>
                              <span
                                className={`nexus-planning-brief-action-status nexus-planning-brief-action-status--${action.reviewStatus || 'pending'}`}
                              >
                                {action.reviewStatus || 'pending'}
                              </span>
                            </header>
                            <p>{action.rationale}</p>
                            {action.evidence.length > 0 && (
                              <small>Evidence: {action.evidence.join(' · ')}</small>
                            )}
                            <label>
                              Notes for Nexus AI
                              <textarea
                                value={briefActionNotes[action.id] ?? action.reviewNotes ?? ''}
                                onChange={(event) =>
                                  setBriefActionNotes((current) => ({
                                    ...current,
                                    [action.id]: event.target.value
                                  }))
                                }
                                placeholder="Add constraints or feedback before regenerating"
                                rows={2}
                              />
                            </label>
                            <div className="nexus-planning-brief-review-actions">
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busy}
                                onClick={() => void reviewBriefAction(action, 'approved')}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                disabled={busy}
                                onClick={() => void reviewBriefAction(action, 'rejected')}
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                disabled={busy}
                                onClick={() => void regenerateBriefAction(action)}
                              >
                                ↻ Regenerate
                              </button>
                            </div>
                            <div
                              className="nexus-planning-brief-create-actions"
                              aria-label={`Create planning record from ${action.title}`}
                            >
                              <span>Create as</span>
                              <button
                                type="button"
                                title="Create a goal"
                                disabled={busy || action.reviewStatus !== 'approved'}
                                onClick={() => void createFromBriefAction(action, 'goal')}
                              >
                                ◎ Goal
                              </button>
                              <button
                                type="button"
                                title="Create a milestone"
                                disabled={busy || action.reviewStatus !== 'approved'}
                                onClick={() => void createFromBriefAction(action, 'milestone')}
                              >
                                ◇ Milestone
                              </button>
                              <button
                                type="button"
                                title="Create and queue a task, then show its agent prompt"
                                disabled={busy || action.reviewStatus !== 'approved'}
                                onClick={() => void createFromBriefAction(action, 'work-item')}
                              >
                                ▣ Task + prompt
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                    <footer>
                      {projectBrief.provider} · {projectBrief.model} ·{' '}
                      {new Date(projectBrief.generatedAt).toLocaleString()}
                    </footer>
                  </div>
                ) : (
                  <div className="nexus-planning-brief-empty">
                    Generate an evidence-bounded status brief. Nexus AI cannot queue work or control
                    agents.
                  </div>
                )}
              </article>
            </section>
          ) : workspaceView === 'milestones' ? (
            <section className="nexus-planning-milestones-view" aria-label="Milestone portfolio">
              <header>
                <div>
                  <span className="nexus-planning-eyebrow">DELIVERY OUTCOMES</span>
                  <h2>Milestone portfolio</h2>
                  <p>Progress is derived from linked work; risk flags are deterministic.</p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setCreateMode('milestone')}
                >
                  + New milestone
                </button>
              </header>
              <div className="nexus-planning-milestone-grid">
                {milestones.map((milestone) => {
                  const linkedItems = workItems.filter((item) => item.milestoneId === milestone.id)
                  const doneItems = linkedItems.filter((item) => projectedStatus(item) === 'done')
                  const blockedItems = linkedItems.filter(
                    (item) => projectedStatus(item) === 'blocked'
                  )
                  const activeItems = linkedItems.filter(
                    (item) => projectedStatus(item) === 'active'
                  )
                  const progress =
                    linkedItems.length === 0
                      ? 0
                      : Math.round((doneItems.length / linkedItems.length) * 100)
                  const overdue =
                    milestone.targetDate !== null &&
                    milestone.status !== 'complete' &&
                    milestone.status !== 'archived' &&
                    milestone.targetDate < new Date().toISOString().slice(0, 10)
                  const risk = overdue
                    ? 'Overdue'
                    : blockedItems.length > 0
                      ? `${blockedItems.length} blocked`
                      : linkedItems.length === 0
                        ? 'No linked work'
                        : 'On track'
                  return (
                    <article className="nexus-planning-milestone-card" key={milestone.id}>
                      <header>
                        <div>
                          <span
                            className={`nexus-planning-milestone-risk nexus-planning-milestone-risk--${overdue || blockedItems.length > 0 ? 'risk' : risk === 'On track' ? 'healthy' : 'empty'}`}
                          >
                            {risk}
                          </span>
                          <h3>{milestone.name}</h3>
                        </div>
                        <select
                          aria-label={`Milestone portfolio status ${milestone.name}`}
                          value={milestone.status}
                          disabled={busy}
                          onChange={(event) =>
                            void setMilestoneStatus(
                              milestone,
                              event.target.value as PlanningMilestoneStatus
                            )
                          }
                        >
                          <option value="planned">Planned</option>
                          <option value="active">Active</option>
                          <option value="complete">Complete</option>
                          <option value="archived">Archived</option>
                        </select>
                      </header>
                      {milestone.outcome && <p>{milestone.outcome}</p>}
                      <div className="nexus-planning-milestone-progress-label">
                        <span>
                          {doneItems.length} of {linkedItems.length} complete
                        </span>
                        <strong>{progress}%</strong>
                      </div>
                      <div className="nexus-planning-milestone-progress">
                        <span style={{ width: `${progress}%` }} />
                      </div>
                      <div className="nexus-planning-milestone-metrics">
                        <span>
                          <strong>{activeItems.length}</strong> active
                        </span>
                        <span>
                          <strong>{blockedItems.length}</strong> blocked
                        </span>
                        <span>
                          <strong>{linkedItems.length}</strong> total
                        </span>
                      </div>
                      {milestone.targetDate && (
                        <div className="nexus-planning-milestone-target">
                          Target {milestone.targetDate}
                        </div>
                      )}
                      <div className="nexus-planning-milestone-work">
                        {linkedItems.map((item) => (
                          <button key={item.id} type="button" onClick={() => openWorkItem(item)}>
                            <span>{item.title}</span>
                            <small>
                              {
                                COLUMNS.find((column) => column.status === projectedStatus(item))
                                  ?.label
                              }
                            </small>
                          </button>
                        ))}
                        {linkedItems.length === 0 && (
                          <button
                            type="button"
                            onClick={() => openWorkItemCreate('backlog', milestone.id)}
                          >
                            + Add the first linked work item
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
                {milestones.length === 0 && (
                  <div className="nexus-planning-milestones-empty">
                    <h3>No milestones yet</h3>
                    <p>Create an outcome and link work to start measuring delivery progress.</p>
                    <button className="btn btn-primary" onClick={() => setCreateMode('milestone')}>
                      Create milestone
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <>
              <div className="nexus-planning-board-toolbar" aria-label="Board filters">
                <label className="nexus-planning-board-search">
                  <span>Search work</span>
                  <input
                    value={boardQuery}
                    onChange={(event) => setBoardQuery(event.target.value)}
                    placeholder="Title, description, or label"
                  />
                </label>
                <label>
                  <span>Priority</span>
                  <select
                    value={boardPriority}
                    onChange={(event) =>
                      setBoardPriority(event.target.value as PlanningPriority | 'all')
                    }
                  >
                    <option value="all">All priorities</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </label>
                <label>
                  <span>Milestone</span>
                  <select
                    value={boardMilestoneId}
                    onChange={(event) => setBoardMilestoneId(event.target.value)}
                  >
                    <option value="all">All milestones</option>
                    <option value="none">No milestone</option>
                    {milestones.map((milestone) => (
                      <option key={milestone.id} value={milestone.id}>
                        {milestone.name}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="nexus-planning-board-result-count">
                  {filteredWorkItems.length} of {workItems.length} items
                </span>
                {(boardQuery || boardPriority !== 'all' || boardMilestoneId !== 'all') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setBoardQuery('')
                      setBoardPriority('all')
                      setBoardMilestoneId('all')
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <section
                className="nexus-planning-board"
                aria-label="Planning board"
                aria-busy={loading}
              >
                {COLUMNS.map((column) => {
                  const items = itemsByStatus.get(column.status) ?? []
                  return (
                    <div
                      className={`nexus-planning-column nexus-planning-column--${column.status}${dragOverStatus === column.status ? ' nexus-planning-column--drag-over' : ''}`}
                      key={column.status}
                      onDragOver={(event) => {
                        if (!draggingWorkItemId) return
                        event.preventDefault()
                        event.dataTransfer.dropEffect = 'move'
                        setDragOverStatus(column.status)
                      }}
                      onDragLeave={() => {
                        if (dragOverStatus === column.status) setDragOverStatus(null)
                      }}
                      onDrop={(event) => {
                        event.preventDefault()
                        dropWorkItem(column.status)
                      }}
                    >
                      <header>
                        <div>
                          <h2>{column.label}</h2>
                          <div className="nexus-planning-column-controls">
                            <span>{items.length}</span>
                            <button
                              type="button"
                              aria-label={`Add work to ${column.label}`}
                              title={`Add work to ${column.label}`}
                              onClick={() => openWorkItemCreate(column.status)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                        <p>{column.hint}</p>
                      </header>
                      <div className="nexus-planning-column-items">
                        {items.map((item) => (
                          <article
                            className={`nexus-planning-card${draggingWorkItemId === item.id ? ' nexus-planning-card--dragging' : ''}`}
                            key={item.id}
                            draggable={!busy && item.linkedHarnessTaskId === null}
                            onContextMenu={(event) => {
                              event.preventDefault()
                              setWorkItemMenu({
                                itemId: item.id,
                                x: event.clientX,
                                y: event.clientY
                              })
                            }}
                            onDragStart={(event) => {
                              setDraggingWorkItemId(item.id)
                              event.dataTransfer.effectAllowed = 'move'
                              event.dataTransfer.setData('text/plain', item.id)
                            }}
                            onDragEnd={() => {
                              setDraggingWorkItemId(null)
                              setDragOverStatus(null)
                            }}
                          >
                            <div className="nexus-planning-card-meta">
                              <span
                                className={`nexus-planning-priority nexus-planning-priority--${item.priority}`}
                              >
                                {item.priority}
                              </span>
                              {item.milestoneId && (
                                <span>{milestoneNames.get(item.milestoneId) ?? 'Milestone'}</span>
                              )}
                              <div className="nexus-planning-card-glyphs">
                                {projectedStatus(item) !== 'done' && !item.linkedHarnessTaskId && (
                                  <button
                                    title="Mark done"
                                    aria-label={`Mark ${item.title} done`}
                                    onClick={() => void moveWorkItem(item, 'done')}
                                  >
                                    ✓
                                  </button>
                                )}
                                <button
                                  title="Edit with AI"
                                  aria-label={`Edit ${item.title} with AI`}
                                  onClick={() => void improveSpecificWorkItem(item)}
                                >
                                  ✦
                                </button>
                                <button
                                  title="More actions"
                                  aria-label={`More actions for ${item.title}`}
                                  onClick={(event) => {
                                    const rect = event.currentTarget.getBoundingClientRect()
                                    setWorkItemMenu({
                                      itemId: item.id,
                                      x: rect.right,
                                      y: rect.bottom
                                    })
                                  }}
                                >
                                  ⋯
                                </button>
                                {!item.linkedHarnessTaskId && (
                                  <button
                                    className="danger"
                                    title="Delete"
                                    aria-label={`Delete ${item.title}`}
                                    onClick={() => void deleteWorkItem(item)}
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            </div>
                            <h3>
                              <button type="button" onClick={() => openWorkItem(item)}>
                                {item.title}
                              </button>
                            </h3>
                            {executionLabel(item) && (
                              <div className="nexus-planning-execution-state">
                                <span /> {executionLabel(item)}
                              </div>
                            )}
                            {item.autoQueue && (
                              <div className="nexus-auto-queue-badge">↻ Auto-continue</div>
                            )}
                            {item.description && <p>{item.description}</p>}
                            {(item.targetDate || item.dependencyIds.length > 0) && (
                              <div className="nexus-planning-card-signals">
                                {item.targetDate && <span>Due {item.targetDate}</span>}
                                {item.dependencyIds.length > 0 && (
                                  <span>
                                    {item.dependencyIds.length}{' '}
                                    {item.dependencyIds.length === 1
                                      ? 'dependency'
                                      : 'dependencies'}
                                  </span>
                                )}
                              </div>
                            )}
                            {item.labels.length > 0 && (
                              <div className="nexus-planning-labels">
                                {item.labels.map((label) => (
                                  <span key={label}>{label}</span>
                                ))}
                              </div>
                            )}
                            <label className="nexus-planning-move">
                              <span>Move to</span>
                              <select
                                aria-label={`Move ${item.title}`}
                                value={projectedStatus(item)}
                                disabled={busy || item.linkedHarnessTaskId !== null}
                                onChange={(event) =>
                                  void moveWorkItem(
                                    item,
                                    event.target.value as PlanningWorkItemStatus
                                  )
                                }
                              >
                                {COLUMNS.map((option) => (
                                  <option key={option.status} value={option.status}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="nexus-planning-card-actions">
                              <button
                                type="button"
                                className="nexus-planning-edit-button"
                                aria-label={`Edit ${item.title}`}
                                onClick={() => openWorkItem(item)}
                              >
                                Open details
                              </button>
                              {item.status === 'ready' && !item.linkedHarnessTaskId && (
                                <button
                                  type="button"
                                  className="nexus-planning-queue-button"
                                  disabled={busy || !dependenciesComplete(item)}
                                  title={
                                    dependenciesComplete(item)
                                      ? 'Create one linked harness task'
                                      : 'Complete dependencies before queuing'
                                  }
                                  onClick={() => void queueWorkItem(item)}
                                >
                                  Queue for agent
                                </button>
                              )}
                            </div>
                          </article>
                        ))}
                        {!loading && items.length === 0 && (
                          <div className="nexus-planning-column-empty">No work here</div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </section>
            </>
          )}
        </>
      )}

      {workItemMenu &&
        (() => {
          const item = workItemsById.get(workItemMenu.itemId)
          if (!item) return null
          return (
            <div
              className="nexus-planning-context-menu"
              role="menu"
              style={{
                left: Math.min(workItemMenu.x, window.innerWidth - 260),
                top: Math.min(workItemMenu.y, window.innerHeight - 420)
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                role="menuitem"
                onClick={() => {
                  setWorkItemMenu(null)
                  openWorkItem(item)
                }}
              >
                Edit details
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setWorkItemMenu(null)
                  void improveSpecificWorkItem(item)
                }}
              >
                ✦ Edit with AI
              </button>
              <div className="nexus-planning-context-label">Move to</div>
              <div className="nexus-planning-context-grid">
                {COLUMNS.map((column) => (
                  <button
                    key={column.status}
                    disabled={
                      busy ||
                      item.linkedHarnessTaskId !== null ||
                      projectedStatus(item) === column.status
                    }
                    onClick={() => {
                      setWorkItemMenu(null)
                      void moveWorkItem(item, column.status)
                    }}
                  >
                    {column.label}
                  </button>
                ))}
              </div>
              <div className="nexus-planning-context-label">Add to milestone</div>
              <button
                disabled={busy}
                onClick={() => {
                  setWorkItemMenu(null)
                  void assignWorkItemMilestone(item, null)
                }}
              >
                No milestone
              </button>
              {milestones.map((milestone) => (
                <button
                  key={milestone.id}
                  disabled={busy || item.milestoneId === milestone.id}
                  onClick={() => {
                    setWorkItemMenu(null)
                    void assignWorkItemMilestone(item, milestone.id)
                  }}
                >
                  {milestone.name}
                </button>
              ))}
              <div className="nexus-planning-context-separator" />
              <button
                className="danger"
                role="menuitem"
                disabled={busy || item.linkedHarnessTaskId !== null}
                onClick={() => {
                  setWorkItemMenu(null)
                  void deleteWorkItem(item)
                }}
              >
                × Delete task
              </button>
            </div>
          )
        })()}

      {createMode && (
        <div
          className="nexus-planning-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) closeCreate()
          }}
        >
          <section
            className="nexus-planning-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-create-title"
          >
            <header>
              <div>
                <span className="nexus-planning-eyebrow">{selectedProject?.name}</span>
                <h2 id="planning-create-title">
                  {createMode === 'goal'
                    ? 'New goal'
                    : createMode === 'milestone'
                      ? 'New milestone'
                      : 'New work item'}
                </h2>
              </div>
              <button aria-label="Close" onClick={closeCreate} disabled={busy}>
                ×
              </button>
            </header>
            <form onSubmit={(event) => void createPlanningRecord(event)}>
              {createMode === 'goal' && (
                <>
                  <label>
                    Goal title
                    <input
                      autoFocus
                      value={goalTitle}
                      onChange={(event) => setGoalTitle(event.target.value)}
                      placeholder="What outcome are we pursuing?"
                      required
                    />
                  </label>
                  <label>
                    Outcome
                    <textarea
                      value={goalOutcome}
                      onChange={(event) => setGoalOutcome(event.target.value)}
                      placeholder="Describe what success changes"
                      rows={4}
                    />
                  </label>
                </>
              )}
              {createMode === 'milestone' && (
                <>
                  <label>
                    Milestone name
                    <input
                      autoFocus
                      value={milestoneName}
                      onChange={(event) => setMilestoneName(event.target.value)}
                      placeholder="A meaningful delivery point"
                      required
                    />
                  </label>
                  <label>
                    Outcome
                    <textarea
                      value={milestoneOutcome}
                      onChange={(event) => setMilestoneOutcome(event.target.value)}
                      rows={3}
                    />
                  </label>
                  <div className="nexus-planning-form-row">
                    <label>
                      Goal
                      <select
                        value={milestoneGoalId}
                        onChange={(event) => setMilestoneGoalId(event.target.value)}
                      >
                        <option value="">No goal</option>
                        {goals.map((goal) => (
                          <option key={goal.id} value={goal.id}>
                            {goal.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Target date
                      <input
                        type="date"
                        value={milestoneTargetDate}
                        onChange={(event) => setMilestoneTargetDate(event.target.value)}
                      />
                    </label>
                  </div>
                </>
              )}
              {createMode === 'work-item' && (
                <>
                  <label>
                    Title
                    <input
                      autoFocus
                      value={itemTitle}
                      onChange={(event) => setItemTitle(event.target.value)}
                      placeholder="A bounded piece of work"
                      required
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      value={itemDescription}
                      onChange={(event) => setItemDescription(event.target.value)}
                      placeholder="Scope, context, and constraints"
                      rows={4}
                    />
                  </label>
                  <div className="nexus-planning-form-row">
                    <label>
                      Status
                      <select
                        value={itemStatus}
                        onChange={(event) =>
                          setItemStatus(event.target.value as PlanningWorkItemStatus)
                        }
                      >
                        {COLUMNS.map((column) => (
                          <option key={column.status} value={column.status}>
                            {column.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Priority
                      <select
                        value={itemPriority}
                        onChange={(event) =>
                          setItemPriority(event.target.value as PlanningPriority)
                        }
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Milestone
                    <select
                      value={itemMilestoneId}
                      onChange={(event) => setItemMilestoneId(event.target.value)}
                    >
                      <option value="">No milestone</option>
                      {milestones.map((milestone) => (
                        <option key={milestone.id} value={milestone.id}>
                          {milestone.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Labels
                    <input
                      value={itemLabels}
                      onChange={(event) => setItemLabels(event.target.value)}
                      placeholder="frontend, release, documentation"
                    />
                  </label>
                  <label>
                    Acceptance criteria
                    <textarea
                      value={itemCriteria}
                      onChange={(event) => setItemCriteria(event.target.value)}
                      placeholder="One observable condition per line"
                      rows={4}
                    />
                  </label>
                  <label className="nexus-auto-queue-toggle">
                    <input
                      type="checkbox"
                      checked={itemAutoQueue}
                      onChange={(event) => setItemAutoQueue(event.target.checked)}
                    />
                    <span>
                      <strong>Auto-continue queue</strong>
                      <small>
                        After this is queued, an agent finishing another task may receive it
                        immediately using the same session and token.
                      </small>
                    </span>
                  </label>
                </>
              )}
              <footer>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={closeCreate}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Create'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {aiDraft && (
        <div
          className="nexus-planning-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAiDraft()
          }}
        >
          <section
            className="nexus-planning-modal nexus-planning-ai-review"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-ai-title"
          >
            <header>
              <div>
                <span className="nexus-planning-eyebrow">AI PLANNING DRAFT</span>
                <h2 id="planning-ai-title">Break down “{aiGoalTitle}”</h2>
              </div>
              <button aria-label="Close AI draft" onClick={closeAiDraft} disabled={busy}>
                ×
              </button>
            </header>
            <div className="nexus-planning-ai-review-body">
              {error && (
                <div className="nexus-planning-error" role="alert">
                  {error}
                </div>
              )}
              <p className="nexus-planning-ai-summary">{aiDraft.summary}</p>
              <div className="nexus-planning-ai-notice">
                Review the suggestions below. Only selected items are added to the backlog; nothing
                is queued for an agent.
              </div>
              {(aiDraft.assumptions.length > 0 || aiDraft.warnings.length > 0) && (
                <div className="nexus-planning-ai-caveats">
                  {aiDraft.assumptions.map((assumption) => (
                    <span key={`assumption-${assumption}`}>Assumption: {assumption}</span>
                  ))}
                  {aiDraft.warnings.map((warning) => (
                    <span key={`warning-${warning}`}>Warning: {warning}</span>
                  ))}
                </div>
              )}
              <div className="nexus-planning-ai-suggestions">
                {aiDraft.suggestions.map((suggestion, index) => (
                  <label key={`${suggestion.title}-${index}`}>
                    <input
                      type="checkbox"
                      checked={selectedSuggestions.includes(index)}
                      disabled={busy}
                      onChange={(event) =>
                        setSelectedSuggestions((current) =>
                          event.target.checked
                            ? [...current, index]
                            : current.filter((value) => value !== index)
                        )
                      }
                    />
                    <span>
                      <span className="nexus-planning-ai-suggestion-heading">
                        <input
                          aria-label={`Suggestion ${index + 1} title`}
                          value={suggestion.title}
                          disabled={busy}
                          onChange={(event) =>
                            updateAiSuggestion(index, { title: event.target.value })
                          }
                        />
                        <select
                          aria-label={`Suggestion ${index + 1} priority`}
                          value={suggestion.priority}
                          disabled={busy}
                          onChange={(event) =>
                            updateAiSuggestion(index, {
                              priority: event.target.value as PlanningPriority
                            })
                          }
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </select>
                      </span>
                      <textarea
                        aria-label={`Suggestion ${index + 1} description`}
                        value={suggestion.description}
                        disabled={busy}
                        rows={3}
                        onChange={(event) =>
                          updateAiSuggestion(index, { description: event.target.value })
                        }
                      />
                      <textarea
                        aria-label={`Suggestion ${index + 1} acceptance criteria`}
                        value={suggestion.acceptanceCriteria.join('\n')}
                        disabled={busy}
                        rows={2}
                        placeholder="One acceptance criterion per line"
                        onChange={(event) =>
                          updateAiSuggestion(index, {
                            acceptanceCriteria: event.target.value.split('\n')
                          })
                        }
                      />
                      {suggestion.rationale && <small>{suggestion.rationale}</small>}
                      {suggestion.evidence.length > 0 && (
                        <small>Evidence: {suggestion.evidence.join(' · ')}</small>
                      )}
                    </span>
                  </label>
                ))}
                {aiDraft.suggestions.length === 0 && (
                  <div className="nexus-planning-dependencies-empty">
                    The AI did not suggest any additional work for this goal.
                  </div>
                )}
              </div>
            </div>
            <footer>
              <span className="nexus-planning-ai-model">
                {aiDraft.provider} · {aiDraft.model} · schema v{aiDraft.schemaVersion}
              </span>
              <button className="btn btn-secondary" onClick={closeAiDraft} disabled={busy}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => void addAiSuggestions()}
                disabled={busy || selectedSuggestions.length === 0}
              >
                {busy ? 'Adding…' : `Add ${selectedSuggestions.length} to backlog`}
              </button>
            </footer>
          </section>
        </div>
      )}

      {selectedWorkItem && (
        <div
          className="nexus-planning-drawer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeWorkItem()
          }}
        >
          <aside
            className="nexus-planning-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-work-item-title"
          >
            <header>
              <div>
                <span className="nexus-planning-eyebrow">WORK ITEM</span>
                <h2 id="planning-work-item-title">Edit details</h2>
              </div>
              <button aria-label="Close details" onClick={closeWorkItem} disabled={busy}>
                ×
              </button>
            </header>
            <form onSubmit={(event) => void saveWorkItem(event)}>
              {error && (
                <div className="nexus-planning-error" role="alert">
                  {error}
                </div>
              )}
              <div className="nexus-planning-ai-improve-action">
                <div>
                  <strong>Scope assistant</strong>
                  <span>Draft clearer scope and observable acceptance criteria.</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => void improveWorkItem()}
                >
                  {busy ? 'Improving…' : 'Improve with AI'}
                </button>
              </div>
              {selectedWorkItem.linkedHarnessTaskId &&
                harnessState?.taskQueue.some(
                  (task) =>
                    task.id === selectedWorkItem.linkedHarnessTaskId &&
                    task.status === 'pending' &&
                    !task.reservedBy &&
                    !task.claimedBy
                ) && (
                  <div className="nexus-planning-agent-handoff">
                    <div>
                      <strong>External agent handoff</strong>
                      <span>
                        Copies the saved task scope, harness URL, and token as one paste-ready
                        instruction.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void copyAgentHandoff(selectedWorkItem)}
                    >
                      {handoffCopied ? 'Copied' : 'Copy prompt + token'}
                    </button>
                  </div>
                )}
              {selectedHarnessSession?.workspace && (
                <section
                  className="nexus-planning-git-review"
                  aria-label="Git changes and merge options"
                >
                  <header>
                    <div>
                      <span className="nexus-planning-eyebrow">GIT REVIEW</span>
                      <h3>Agent workspace changes</h3>
                      <p>
                        {selectedHarnessSession.status === 'done'
                          ? 'Review the branch before choosing how to resolve it.'
                          : 'Live preview refreshes while the agent works.'}
                      </p>
                    </div>
                    <span
                      className={`nexus-planning-session-status ${selectedHarnessSession.status}`}
                    >
                      <i /> {selectedHarnessSession.status === 'done' ? 'Ready to merge' : 'Live'}
                    </span>
                  </header>
                  {sessionDiffLoading && !sessionDiff ? (
                    <p className="nexus-planning-git-loading">Loading code changes…</p>
                  ) : sessionDiff ? (
                    <>
                      <div className="nexus-planning-diff-summary">
                        <span>
                          <strong>{sessionDiff.filesChanged}</strong> file
                          {sessionDiff.filesChanged === 1 ? '' : 's'}
                        </span>
                        <span className="addition">+{sessionDiff.insertions}</span>
                        <span className="deletion">-{sessionDiff.deletions}</span>
                        <code>
                          {sessionDiff.branchName} → {sessionDiff.baseBranch}
                        </code>
                      </div>
                      {sessionDiff.patch ? (
                        <pre
                          className="nexus-planning-code-preview"
                          aria-label="Changed code preview"
                        >
                          <code>
                            {sessionDiff.patch.split('\n').map((line, index) => (
                              <span className={diffLineClass(line)} key={`${index}-${line}`}>
                                {line || ' '}
                                {'\n'}
                              </span>
                            ))}
                          </code>
                        </pre>
                      ) : (
                        <p className="nexus-planning-git-loading">
                          No committed changes relative to {sessionDiff.baseBranch}.
                        </p>
                      )}
                      {sessionDiff.patchTruncated && (
                        <p className="nexus-planning-diff-truncated">
                          Preview limited to the first 200 KB of the patch.
                        </p>
                      )}
                    </>
                  ) : null}
                  <div className="nexus-planning-merge-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      title={`git merge --no-ff ${selectedHarnessSession.workspace.branchName} into ${selectedHarnessSession.workspace.baseBranch}`}
                      onClick={() => void mergeSelectedSession()}
                    >
                      Merge to {selectedHarnessSession.workspace.baseBranch}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary nexus-planning-discard-button"
                      disabled={busy}
                      onClick={() => void discardSelectedSession()}
                    >
                      Discard workspace
                    </button>
                  </div>
                </section>
              )}
              {aiWorkItemDraft && (
                <section
                  className="nexus-planning-ai-improvement"
                  aria-label="AI improvement draft"
                >
                  <header>
                    <div>
                      <span className="nexus-planning-eyebrow">REVIEW BEFORE APPLYING</span>
                      <h3>{aiWorkItemDraft.title}</h3>
                    </div>
                    <span
                      className={`nexus-planning-priority nexus-planning-priority--${aiWorkItemDraft.priority}`}
                    >
                      {aiWorkItemDraft.priority}
                    </span>
                  </header>
                  <p>{aiWorkItemDraft.description}</p>
                  {aiWorkItemDraft.acceptanceCriteria.length > 0 && (
                    <ul>
                      {aiWorkItemDraft.acceptanceCriteria.map((criterion) => (
                        <li key={criterion}>{criterion}</li>
                      ))}
                    </ul>
                  )}
                  <small>{aiWorkItemDraft.rationale}</small>
                  {[...aiWorkItemDraft.assumptions, ...aiWorkItemDraft.warnings].map((caveat) => (
                    <small key={caveat}>{caveat}</small>
                  ))}
                  <footer>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setAiWorkItemDraft(null)}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={applyWorkItemImprovement}
                    >
                      Apply to editor
                    </button>
                  </footer>
                </section>
              )}
              <label>
                Title
                <input
                  autoFocus
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  required
                />
              </label>
              <label>
                Description
                <textarea
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.target.value)}
                  rows={5}
                />
              </label>
              <div className="nexus-planning-form-row">
                <label>
                  Status
                  <select
                    value={editStatus}
                    disabled={selectedWorkItem.linkedHarnessTaskId !== null}
                    onChange={(event) =>
                      setEditStatus(event.target.value as PlanningWorkItemStatus)
                    }
                  >
                    {COLUMNS.map((column) => (
                      <option key={column.status} value={column.status}>
                        {column.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    value={editPriority}
                    onChange={(event) => setEditPriority(event.target.value as PlanningPriority)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
              </div>
              <div className="nexus-planning-form-row">
                <label>
                  Milestone
                  <select
                    value={editMilestoneId}
                    onChange={(event) => setEditMilestoneId(event.target.value)}
                  >
                    <option value="">No milestone</option>
                    {milestones.map((milestone) => (
                      <option key={milestone.id} value={milestone.id}>
                        {milestone.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Target date
                  <input
                    type="date"
                    value={editTargetDate}
                    onChange={(event) => setEditTargetDate(event.target.value)}
                  />
                </label>
              </div>
              <label>
                Labels
                <input
                  value={editLabels}
                  onChange={(event) => setEditLabels(event.target.value)}
                  placeholder="frontend, release, documentation"
                />
              </label>
              <label>
                Acceptance criteria
                <textarea
                  value={editCriteria}
                  onChange={(event) => setEditCriteria(event.target.value)}
                  placeholder="One observable condition per line"
                  rows={5}
                />
              </label>
              <label className="nexus-auto-queue-toggle">
                <input
                  type="checkbox"
                  checked={editAutoQueue}
                  disabled={selectedWorkItem.linkedHarnessTaskId !== null}
                  onChange={(event) => setEditAutoQueue(event.target.checked)}
                />
                <span>
                  <strong>Auto-continue queue</strong>
                  <small>Eligible for same-agent continuation after it is explicitly queued.</small>
                </span>
              </label>
              <fieldset className="nexus-planning-dependencies">
                <legend>Dependencies</legend>
                <p>Select work that must be completed before this item.</p>
                <div>
                  {workItems
                    .filter((item) => item.id !== selectedWorkItem.id)
                    .map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={editDependencyIds.includes(item.id)}
                          onChange={(event) =>
                            setEditDependencyIds((current) =>
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id)
                            )
                          }
                        />
                        <span>
                          <strong>{item.title}</strong>
                          <small>
                            {COLUMNS.find((column) => column.status === item.status)?.label}
                          </small>
                        </span>
                      </label>
                    ))}
                  {workItems.length === 1 && (
                    <div className="nexus-planning-dependencies-empty">
                      Add another work item to define a dependency.
                    </div>
                  )}
                </div>
              </fieldset>
              <footer>
                <span>Created {new Date(selectedWorkItem.createdAt).toLocaleDateString()}</span>
                <div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={closeWorkItem}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </footer>
            </form>
          </aside>
        </div>
      )}
    </div>
  )
}
