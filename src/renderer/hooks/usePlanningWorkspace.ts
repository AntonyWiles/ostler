import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { assertResult } from '../utils/unwrap-result'
import {
  projectWorkItemStatus,
  sessionOwnsTask,
  workItemDeletionBlocker
} from '@shared/work-item-status'
import { usePlanningData } from './planning/usePlanningData'
import { usePlanningBoard } from './planning/usePlanningBoard'
import { usePlanningAi } from './planning/usePlanningAi'
import { usePlanningMutations } from './planning/usePlanningMutations'
import { useHarnessWorkspaceActions } from './planning/useHarnessWorkspaceActions'
import type {
  AIDecisionApproval,
  AIPlanningDraft,
  AIProjectBrief,
  HarnessProjectState,
  HarnessSession,
  HarnessTaskRejection,
  PlanningDecision,
  PlanningGoal,
  PlanningGoalStatus,
  PlanningMilestone,
  PlanningMilestoneStatus,
  PlanningPriority,
  ProjectAutoDispatchConfig,
  PlanningWorkItem,
  PlanningWorkItemStatus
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

export { sessionOwnsTask }

export function usePlanningWorkspace(projectId: string, navigate: (path: string) => void) {
  const {
    goals,
    setGoals,
    milestones,
    setMilestones,
    workItems,
    setWorkItems,
    projectMetrics,
    setProjectMetrics,
    lastStatusChangeAt,
    setLastStatusChangeAt,
    decisions,
    setDecisions,
    wipLimits,
    setWipLimits,
    boardPresets,
    setBoardPresets
  } = usePlanningData()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createMode, setCreateMode] = useState<CreateMode>(null)
  const [selectedWorkItemId, setSelectedWorkItemId] = useState<string | null>(null)
  // Which session's transcript is open. Held here rather than in PlanningView
  // so a board card, the toolbar and the harness dialog can all raise the same
  // window without threading a callback through the board.
  const [transcriptSessionId, setTranscriptSessionId] = useState<string | null>(null)
  /** Session whose workspace review the board has opened, if any. */
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null)
  /**
   * This project's auto-dispatch settings, surfaced in the planning toolbar.
   * Buried in project settings, the single control that decides whether queued
   * work starts by itself was invisible from the board where the queue lives --
   * so an accepted review just sat there and the next task never started.
   */
  const [autoDispatch, setAutoDispatchConfig] = useState<ProjectAutoDispatchConfig | null>(null)
  const [workspaceView, setWorkspaceView] = useState<
    'today' | 'board' | 'milestones' | 'decisions' | 'portfolio' | 'archive' | 'bin'
  >('today')
  const ai = usePlanningAi()
  const harness = useHarnessWorkspaceActions()
  const mutations = usePlanningMutations()
  const board = usePlanningBoard({ projectId, boardPresets, setBoardPresets, setBusy, setError })
  const {
    agentPlanGoal,
    setAgentPlanGoal,
    agentPlanSourceIds,
    setAgentPlanSourceIds,
    aiDraft,
    setAiDraft,
    aiGoalTitle,
    setAiGoalTitle,
    selectedSuggestions,
    setSelectedSuggestions,
    aiDecisionDraft,
    setAiDecisionDraft,
    projectBrief,
    setProjectBrief,
    briefTab,
    setBriefTab,
    briefActionNotes,
    setBriefActionNotes,
    briefCreationDraft,
    setBriefCreationDraft,
    aiWorkItemDraft,
    setAiWorkItemDraft,
    aiImproveBusy,
    setAiImproveBusy
  } = ai
  const {
    harnessState,
    setHarnessState,
    sessionDiff,
    setSessionDiff,
    sessionDiffLoading,
    setSessionDiffLoading,
    handoffCopiedId,
    setHandoffCopiedId,
    openBlockers,
    setOpenBlockers
  } = harness
  const {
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
    boardFiltersActive,
    clearBoardFilters
  } = board
  const {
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
    setEditSubtaskPhaseName
  } = mutations

  /**
   * Which record the running mutation is acting on, when it acts on one.
   * `busy` is workspace-wide, and the board and the goal list render the same
   * control once per record, so reading `busy` alone made every card say
   * "Starting..." because one of them was.
   */
  const [busySubject, setBusySubject] = useState<string | null>(null)

  /**
   * The shape every mutating action on this workspace shares: raise a busy
   * flag, clear the last error, run the call, and turn any failure into text
   * the board can show -- `fallback` when the failure carries no message of
   * its own. `onFailure` runs before that message is shown, for the actions
   * that update the board optimistically and have to roll it back; `subject`
   * names the record being acted on, for controls rendered once per record.
   *
   * Returns the action's value, or undefined when it threw, so a caller that
   * reports success to its own caller can end with `?? false` / `?? null`.
   */
  const runWith =
    (setFlag: (value: boolean) => void, tracksSubject = false) =>
    async <T>(
      fallback: string,
      action: () => Promise<T>,
      options: { onFailure?: () => void; subject?: string } = {}
    ): Promise<T | undefined> => {
      setFlag(true)
      if (tracksSubject) setBusySubject(options.subject ?? null)
      setError(null)
      try {
        return await action()
      } catch (actionError) {
        options.onFailure?.()
        setError(actionError instanceof Error ? actionError.message : fallback)
        return undefined
      } finally {
        setFlag(false)
        // Only the runner that owns `busy` owns the subject, so a long-running
        // improve call finishing cannot clear the label off a card that a
        // different action is still working on.
        if (tracksSubject) setBusySubject(null)
      }
    }
  const runBusy = runWith(setBusy, true)
  /** The AI "improve" calls run long, so they spin a flag of their own. */
  const runImproving = runWith(setAiImproveBusy)
  const [redraftSourceIds, setRedraftSourceIds] = useState<string[] | null>(null)
  /**
   * An applied re-draft's library changes, held until the work item is saved:
   * the sources to re-link at their current revisions and the proposed
   * attachments the human left ticked. Cancel or close discards them, so a
   * task never claims to be up to date with a brief it wasn't rewritten from.
   */
  const [pendingLibraryChanges, setPendingLibraryChanges] = useState<{
    workItemId: string
    sourceIds: string[]
    attachmentIds: string[]
  } | null>(null)

  /**
   * True only for the record this mutation was started from. Controls rendered
   * once per card or per goal ask this instead of `busy`, so the one the user
   * actually clicked is the one that reports progress.
   */
  const isBusyOn = (id: string): boolean => busy && busySubject === id

  /** `sourceIds` are library items chosen up front; Always items are added by the wizard. */
  const openAgentPlanWizard = (goal: PlanningGoal, sourceIds: string[] = []) => {
    setAgentPlanSourceIds(sourceIds)
    setAgentPlanGoal(goal)
  }
  const closeAgentPlanWizard = () => {
    setAgentPlanGoal(null)
    setAgentPlanSourceIds([])
  }

  /**
   * Which project the newest load was started for, and whether one is already
   * running. `loadPlanning` writes about ten pieces of state at the end, and
   * without these a slow load for a project the user has since navigated away
   * from would land on top of the one they are actually looking at.
   */
  const loadEpoch = useRef(0)
  const inFlightProjectId = useRef<string | null>(null)
  const loadedProjectId = useRef<string | null>(null)

  const loadPlanning = useCallback(async () => {
    if (!projectId) {
      setGoals([])
      setMilestones([])
      setWorkItems([])
      setLastStatusChangeAt(new Map())
      setProjectMetrics(null)
      setDecisions([])
      setWipLimits({})
      setBoardPresets([])
      setSelectedBoardPresetId('')
      setHarnessState(null)
      setOpenBlockers([])
      return
    }
    // Skip only a duplicate load of the same project: switching projects must
    // always start a fresh load, and the epoch below retires the old one.
    if (inFlightProjectId.current === projectId) return
    inFlightProjectId.current = projectId
    loadEpoch.current += 1
    const epoch = loadEpoch.current
    const isCurrent = (): boolean => epoch === loadEpoch.current
    // Only the first load of a project is "loading". The board hides its empty
    // column placeholders while loading, so flagging every background poll made
    // empty columns blink out and back every few seconds.
    if (loadedProjectId.current !== projectId) setLoading(true)
    setError(null)
    try {
      const [
        goalResult,
        milestoneResult,
        workItemResult,
        decisionResult,
        wipLimitResult,
        boardPresetResult,
        harnessResult,
        blockerResult
      ] = await Promise.all([
        window.nexusAPI.getPlanningGoals(projectId),
        window.nexusAPI.getPlanningMilestones(projectId),
        window.nexusAPI.getPlanningWorkItems(projectId),
        window.nexusAPI.getPlanningDecisions(projectId),
        window.nexusAPI.getPlanningWipLimits(projectId),
        window.nexusAPI.getPlanningBoardPresets(projectId),
        window.nexusAPI.getHarnessState(projectId),
        window.nexusAPI.listOpenBlockers(projectId)
      ])
      assertResult(goalResult)
      assertResult(milestoneResult)
      assertResult(workItemResult)
      assertResult(decisionResult)
      if (!isCurrent()) return
      setGoals(goalResult.value)
      setMilestones(milestoneResult.value)
      setWorkItems(workItemResult.value)
      // One call for the whole project. This used to be a request per work
      // item, every fifteen seconds, to read one timestamp from each.
      const changesResult = await window.nexusAPI.getPlanningLatestStatusChanges(projectId)
      if (!isCurrent()) return
      setLastStatusChangeAt(
        changesResult.ok
          ? new Map(Object.entries(changesResult.value).map(([id, at]) => [id, Number(at)]))
          : new Map()
      )
      if (typeof window.nexusAPI.getPlanningProjectMetrics === 'function') {
        const metricsResult = await window.nexusAPI.getPlanningProjectMetrics(projectId)
        if (!isCurrent()) return
        setProjectMetrics(metricsResult.ok ? metricsResult.value : null)
      }
      setDecisions(decisionResult.value)
      setBoardPresets(boardPresetResult.ok ? boardPresetResult.value : [])
      setWipLimits(wipLimitResult.ok ? wipLimitResult.value : {})
      setHarnessState(harnessResult.ok ? harnessResult.value : null)
      setOpenBlockers(blockerResult.ok ? blockerResult.value : [])
      loadedProjectId.current = projectId
    } catch (loadError) {
      if (isCurrent()) {
        setError(loadError instanceof Error ? loadError.message : 'Failed to load planning data')
      }
    } finally {
      // A load that has already been superseded must not clear the flag out
      // from under the one that replaced it.
      if (isCurrent()) {
        inFlightProjectId.current = null
        setLoading(false)
      }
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

  // Read inside the push listener without resubscribing on every change.
  const knownWorkItemIds = useRef(new Set<string>())
  knownWorkItemIds.current = new Set(workItems.map((item) => item.id))
  const loadPlanningRef = useRef(loadPlanning)
  loadPlanningRef.current = loadPlanning

  useEffect(
    () =>
      window.nexusAPI.onProjectStateChange((update) => {
        if (update.projectId === projectId && update.field === 'harness') {
          const state = update.data as HarnessProjectState
          setHarnessState(state)
          // A task queued from outside this view (the automation API, another
          // window) arrives with a work item the Board has not loaded yet;
          // without this its card only appeared after a manual refresh.
          const unseen = state.taskQueue.some(
            (task) =>
              (task.status === 'pending' || task.status === 'claimed') &&
              task.planningWorkItemId &&
              !knownWorkItemIds.current.has(task.planningWorkItemId)
          )
          if (unseen) void loadPlanningRef.current()
        }
        // Housekeeping archived or purged items in the background.
        if (update.projectId === projectId && update.field === 'planning') {
          void loadPlanningRef.current()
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

  const goalNames = useMemo(() => new Map(goals.map((goal) => [goal.id, goal.title])), [goals])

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
    if (task.status === 'pending')
      return task.hold
        ? 'Held — no agent will take it'
        : task.reservedBy
          ? 'Agent starting'
          : 'Queued'
    if (task.status === 'claimed') return 'Agent active'
    const awaitingReview = harnessState?.reviewSessions.some((session) =>
      sessionOwnsTask(session, task)
    )
    return awaitingReview ? 'Awaiting merge' : 'Completed'
  }

  const projectedStatus = (item: PlanningWorkItem): PlanningWorkItemStatus =>
    projectWorkItemStatus(item, harnessState)

  /** Why the item cannot be deleted right now (same rule the main process enforces), or null. */
  const deletionBlocker = (item: PlanningWorkItem): string | null =>
    workItemDeletionBlocker(item, harnessState)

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

  const dependenciesComplete = (item: PlanningWorkItem) => unmetDependencies(item).length === 0

  /** The one rule behind both the card's Queue button and the bulk queue action. */
  const isQueueable = (item: PlanningWorkItem): boolean =>
    projectedStatus(item) === 'ready' && !item.linkedHarnessTaskId && dependenciesComplete(item)

  /**
   * The dependencies still standing between this item and being startable.
   * Board cards report the count and name them on hover, rather than the old
   * "3 dependencies" -- which never said whether any of them were outstanding.
   */
  const unmetDependencies = (item: PlanningWorkItem): PlanningWorkItem[] =>
    item.dependencyIds
      .map((dependencyId) => workItemsById.get(dependencyId))
      .filter(
        (dependency): dependency is PlanningWorkItem =>
          dependency !== undefined && projectedStatus(dependency) !== 'done'
      )

  // The board's changed-source marker: one query per project, refreshed on
  // every library change (an edit, or a re-draft re-linking its sources).
  const [changedSourceWorkItemIds, setChangedSourceWorkItemIds] = useState<Set<string>>(
    () => new Set()
  )
  // Beside it, the "N attached" chip: agent attachment counts, same refresh.
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!projectId) return
    let active = true
    const load = () => {
      void window.nexusAPI.listWorkItemsWithChangedSources(projectId).then((result) => {
        if (active && result.ok) setChangedSourceWorkItemIds(new Set(result.value))
      })
      void window.nexusAPI.countWorkItemAttachments(projectId).then((result) => {
        if (active && result.ok) setAttachmentCounts(result.value)
      })
    }
    load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((update) => {
      if (update.projectId === projectId && update.field === 'library') load()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [projectId])

  const openBlockersByWorkItem = new Map<string, number>()
  for (const blocker of openBlockers) {
    openBlockersByWorkItem.set(
      blocker.workItemId,
      (openBlockersByWorkItem.get(blocker.workItemId) ?? 0) + 1
    )
  }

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
    setPendingLibraryChanges(null)
  }

  const closeWorkItem = () => {
    // Closing must never be blocked by an in-flight action (e.g. an AI improve
    // call, which can take a long time): the drawer becoming unclosable read as
    // the whole app freezing. Any async result that lands after close is still
    // applied to state harmlessly by its own handler.
    setSelectedWorkItemId(null)
    setAiWorkItemDraft(null)
    setPendingLibraryChanges(null)
  }

  const selectedWorkItem = workItems.find((item) => item.id === selectedWorkItemId) ?? null

  /**
   * `sourceIds` is the drawer's "Re-draft with AI": the work item's library
   * sources are read at their current revisions, and applying the draft
   * re-links them at those revisions.
   */
  const improveWorkItem = async (sourceIds?: string[]) => {
    if (!selectedWorkItem) return
    await runImproving('Failed to improve work item', async () => {
      const result = await window.nexusAPI.improvePlanningWorkItem(
        selectedWorkItem.projectId,
        selectedWorkItem.id,
        sourceIds
      )
      assertResult(result)
      setRedraftSourceIds(sourceIds && sourceIds.length > 0 ? sourceIds : null)
      setAiWorkItemDraft(result.value)
    })
  }

  const improveSpecificWorkItem = async (item: PlanningWorkItem) => {
    openWorkItem(item)
    await runImproving('Failed to improve the work item', async () => {
      const result = await window.nexusAPI.improvePlanningWorkItem(item.projectId, item.id)
      assertResult(result)
      setRedraftSourceIds(null)
      setAiWorkItemDraft(result.value)
    })
  }

  /** `attachmentIds` are the draft's proposed attachments the human left ticked. */
  const applyWorkItemImprovement = (attachmentIds: string[] = []) => {
    if (!aiWorkItemDraft) return
    setEditTitle(aiWorkItemDraft.title)
    setEditDescription(aiWorkItemDraft.description)
    setEditPriority(aiWorkItemDraft.priority)
    setEditCriteria(aiWorkItemDraft.acceptanceCriteria.join('\n'))
    // A re-draft from changed sources was written from their current
    // revisions, so saving it brings the links up to those revisions. Both the
    // re-links and the attachments wait for the save.
    const read = new Set((aiWorkItemDraft.sources ?? []).map((source) => source.libraryItemId))
    const sourceIds = (redraftSourceIds ?? []).filter((itemId) => read.has(itemId))
    setPendingLibraryChanges((current) => {
      const workItemId = aiWorkItemDraft.workItemId
      const base = current?.workItemId === workItemId ? current : null
      return {
        workItemId,
        sourceIds: [...new Set([...(base?.sourceIds ?? []), ...sourceIds])],
        attachmentIds: [...new Set([...(base?.attachmentIds ?? []), ...attachmentIds])]
      }
    })
    setRedraftSourceIds(null)
    setAiWorkItemDraft(null)
  }

  const createPlanningRecord = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!projectId || !createMode) return
    await runBusy('Failed to create planning record', async () => {
      if (createMode === 'goal') {
        const result = await window.nexusAPI.createPlanningGoal(projectId, {
          title: goalTitle,
          outcome: goalOutcome
        })
        assertResult(result)
        if (briefCreationDraft?.type === 'goal') {
          const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
            projectId,
            briefCreationDraft.actionId,
            'goal',
            result.value.id
          )
          assertResult(briefResult)
          setProjectBrief(briefResult.value)
        }
      } else if (createMode === 'milestone') {
        const result = await window.nexusAPI.createPlanningMilestone(projectId, {
          name: milestoneName,
          outcome: milestoneOutcome,
          goalId: milestoneGoalId || null,
          targetDate: milestoneTargetDate || null
        })
        assertResult(result)
        if (briefCreationDraft?.type === 'milestone') {
          const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
            projectId,
            briefCreationDraft.actionId,
            'milestone',
            result.value.id
          )
          assertResult(briefResult)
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
        assertResult(result)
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
        assertResult(result)
      }
      closeCreate()
      await loadPlanning()
    })
  }

  /**
   * Moving a card that already has a queue entry. The board must never claim a
   * state the harness contradicts, so these moves change the harness rather
   * than the stored status: Blocked holds the queue entry, moving back out
   * releases it. Anything with an agent actually running says what to do first
   * instead of quietly lying about it.
   *
   * Returns true when it handled the move.
   */
  const moveLinkedWorkItem = async (
    item: PlanningWorkItem,
    status: PlanningWorkItemStatus
  ): Promise<boolean> => {
    const task = harnessTaskFor(item)
    if (!item.linkedHarnessTaskId || !projectId) return false
    if (!task) return true
    const current = projectedStatus(item)
    if (current === status) return true

    if (task.status === 'claimed') {
      setError(
        status === 'blocked'
          ? `An agent is working on "${item.title}". Stop the agent from its session first, then block it.`
          : `An agent is working on "${item.title}". Stop or finish the session before moving it.`
      )
      return true
    }
    if (task.status === 'complete') {
      setError(
        current === 'review'
          ? `"${item.title}" is finished and waiting on your accept or discard. Decide that first — discarding returns it to the queue.`
          : `"${item.title}" is already done. Move it back to Ready or Backlog to pick it up again.`
      )
      return true
    }

    // Pending: hold and release are exactly Blocked and un-Blocked.
    if (status === 'blocked' || current === 'blocked') {
      await runBusy(
        status === 'blocked' ? 'Failed to hold this queued task' : 'Failed to release this task',
        async () => {
          const result = await window.nexusAPI.setHarnessTaskHold(
            projectId,
            task.id,
            status === 'blocked'
          )
          assertResult(result)
          const harnessResult = await window.nexusAPI.getHarnessState(projectId)
          if (harnessResult.ok) setHarnessState(harnessResult.value)
        },
        { subject: item.id }
      )
      return true
    }

    setError(
      `"${item.title}" is queued for an agent. Block it to hold it, or cancel it from the queue to move it freely.`
    )
    return true
  }

  const moveWorkItem = async (item: PlanningWorkItem, status: PlanningWorkItemStatus) => {
    if (item.linkedHarnessTaskId) {
      await moveLinkedWorkItem(item, status)
      return
    }
    if (item.status === status) return
    const previous = item.status
    await runBusy(
      'Failed to move work item',
      async () => {
        setWorkItems((current) =>
          current.map((candidate) =>
            candidate.id === item.id ? { ...candidate, status } : candidate
          )
        )
        const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { status })
        assertResult(result)
        setWorkItems((current) =>
          current.map((candidate) => (candidate.id === item.id ? result.value : candidate))
        )
      },
      {
        subject: item.id,
        onFailure: () =>
          setWorkItems((current) =>
            current.map((candidate) =>
              candidate.id === item.id ? { ...candidate, status: previous } : candidate
            )
          )
      }
    )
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
    if (!item) return
    // A linked item's move is a harness action, not a milestone edit.
    if (item.linkedHarnessTaskId) {
      void moveLinkedWorkItem(item, status)
      return
    }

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
    const previousStatus = item.status
    const previousMilestoneId = item.milestoneId
    await runBusy(
      'Failed to move work item',
      async () => {
        setWorkItems((current) =>
          current.map((candidate) =>
            candidate.id === item.id
              ? { ...candidate, milestoneId: targetMilestoneId, status: targetStatus }
              : candidate
          )
        )
        setPendingMilestoneMove(null)
        const result = await window.nexusAPI.updatePlanningWorkItem(item.id, {
          milestoneId: targetMilestoneId,
          status: targetStatus
        })
        assertResult(result)
        setWorkItems((current) =>
          current.map((candidate) => (candidate.id === item.id ? result.value : candidate))
        )
      },
      {
        subject: item.id,
        onFailure: () =>
          setWorkItems((current) =>
            current.map((candidate) =>
              candidate.id === item.id
                ? { ...candidate, milestoneId: previousMilestoneId, status: previousStatus }
                : candidate
            )
          )
      }
    )
  }

  const cancelMilestoneMove = () => {
    setPendingMilestoneMove(null)
  }

  const bulkUpdateWorkItems = async (
    itemIds: string[],
    updates:
      | {
          milestoneId?: string | null
          priority?: PlanningPriority
          labels?: string[]
          status?: PlanningWorkItemStatus
        }
      | ((item: PlanningWorkItem) => {
          milestoneId?: string | null
          priority?: PlanningPriority
          labels?: string[]
        })
  ) => {
    if (itemIds.length === 0) return
    await runBusy('Failed to update the selected work items', async () => {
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
    })
  }

  const saveWorkItem = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedWorkItemId) return
    await runBusy('Failed to save work item', async () => {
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
      assertResult(result)
      setWorkItems((current) =>
        current.map((item) => (item.id === result.value.id ? result.value : item))
      )
      const errors: string[] = []
      if (pendingLibraryChanges?.workItemId === selectedWorkItemId) {
        const { projectId: itemProjectId } = result.value
        for (const itemId of pendingLibraryChanges.sourceIds) {
          const linked = await window.nexusAPI.addWorkItemSource(
            itemProjectId,
            selectedWorkItemId,
            itemId
          )
          if (!linked.ok) errors.push(linked.error)
        }
        for (const itemId of pendingLibraryChanges.attachmentIds) {
          const attached = await window.nexusAPI.attachToWorkItem(
            itemProjectId,
            selectedWorkItemId,
            itemId,
            'nexus-ai'
          )
          if (!attached.ok) errors.push(attached.error)
        }
      }
      setPendingLibraryChanges(null)
      setSelectedWorkItemId(null)
      if (errors.length > 0) throw new Error(`Saved, but: ${errors.join('; ')}`)
    })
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
  ): Promise<PlanningWorkItem | null> =>
    (await runBusy('Failed to add subtask', async () => {
      const result = await window.nexusAPI.createPlanningWorkItem(parent.projectId, {
        title,
        parentWorkItemId: parent.id,
        subtaskPhaseNumber,
        subtaskPhaseName
      })
      assertResult(result)
      setWorkItems((current) => [result.value, ...current])
      return result.value
    })) ?? null

  const queueWorkItem = async (item: PlanningWorkItem) => {
    // This button is already an explicit human queue action. Using a native
    // confirm dialog made it appear unresponsive when that popup failed to
    // surface on Windows.
    await runBusy(
      'Failed to queue work item',
      async () => {
        const result = await window.nexusAPI.queuePlanningWorkItem(item.projectId, item.id)
        assertResult(result)
        setWorkItems((current) =>
          current.map((candidate) =>
            candidate.id === result.value.workItem.id ? result.value.workItem : candidate
          )
        )
        const harnessResult = await window.nexusAPI.getHarnessState(item.projectId)
        if (harnessResult.ok) setHarnessState(harnessResult.value)
      },
      { subject: item.id }
    )
  }

  /**
   * Queues a whole selection in one call. The main process orders the work
   * dependencies-first and reports what it skipped, so a partial result is
   * stated rather than looking like nothing happened.
   */
  const queueWorkItems = async (workItemIds: string[]) => {
    if (workItemIds.length === 0 || !projectId) return null
    return (
      (await runBusy('Failed to queue work items', async () => {
        const result = await window.nexusAPI.queuePlanningWorkItems(projectId, workItemIds)
        assertResult(result)
        const queuedById = new Map(
          result.value.queued.map((handoff) => [handoff.workItem.id, handoff.workItem])
        )
        setWorkItems((current) =>
          current.map((candidate) => queuedById.get(candidate.id) ?? candidate)
        )
        const harnessResult = await window.nexusAPI.getHarnessState(projectId)
        if (harnessResult.ok) setHarnessState(harnessResult.value)
        if (result.value.skipped.length > 0) {
          const [first] = result.value.skipped
          setError(
            result.value.skipped.length === 1
              ? `Skipped "${first.title}": ${first.reason}`
              : `Queued ${result.value.queued.length}. Skipped ${result.value.skipped.length}, starting with "${first.title}": ${first.reason}`
          )
        }
        return result.value
      })) ?? null
    )
  }

  const deleteWorkItem = async (item: PlanningWorkItem) => {
    const blocker = deletionBlocker(item)
    if (blocker) {
      setError(blocker)
      return
    }
    // No confirm(): deleting only moves the item to the recycle bin, where it
    // can be restored for 30 days.
    await runBusy('Failed to delete work item', async () => {
      const result = await window.nexusAPI.deletePlanningWorkItem(item.id)
      assertResult(result)
      setWorkItems((current) => current.filter((candidate) => candidate.id !== item.id))
      if (selectedWorkItemId === item.id) closeWorkItem()
    })
  }

  /** Same gate as delete: finished work only. The item leaves the Board for the archive. */
  const archiveWorkItem = async (item: PlanningWorkItem) => {
    const blocker = deletionBlocker(item)
    if (blocker) {
      setError(blocker.replace('deleted', 'archived'))
      return
    }
    await runBusy('Failed to archive work item', async () => {
      const result = await window.nexusAPI.archivePlanningWorkItem(item.id)
      assertResult(result)
      setWorkItems((current) => current.filter((candidate) => candidate.id !== item.id))
      if (selectedWorkItemId === item.id) closeWorkItem()
    })
  }

  const assignWorkItemMilestone = async (item: PlanningWorkItem, milestoneId: string | null) => {
    await runBusy('Failed to assign milestone', async () => {
      const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { milestoneId })
      assertResult(result)
      setWorkItems((current) =>
        current.map((candidate) => (candidate.id === result.value.id ? result.value : candidate))
      )
    })
  }

  const setGoalStatus = async (goal: PlanningGoal, status: PlanningGoalStatus) => {
    await runBusy('Failed to update goal', async () => {
      const result = await window.nexusAPI.updatePlanningGoal(goal.id, { status })
      assertResult(result)
      setGoals((current) =>
        current.map((candidate) => (candidate.id === goal.id ? result.value : candidate))
      )
    })
  }

  const editGoalDetails = async (
    goal: PlanningGoal,
    updates: { title: string; outcome: string }
  ) => {
    const title = updates.title.trim()
    if (!title) {
      setError('A goal needs a title.')
      return false
    }
    return (
      (await runBusy('Failed to update goal', async () => {
        const result = await window.nexusAPI.updatePlanningGoal(goal.id, {
          title,
          outcome: updates.outcome.trim()
        })
        assertResult(result)
        setGoals((current) =>
          current.map((candidate) => (candidate.id === goal.id ? result.value : candidate))
        )
        return true
      })) ?? false
    )
  }

  const deleteGoal = async (goal: PlanningGoal) =>
    (await runBusy('Failed to delete goal', async () => {
      const result = await window.nexusAPI.deletePlanningGoal(goal.id)
      assertResult(result)
      setGoals((current) => current.filter((candidate) => candidate.id !== goal.id))
      return true
    })) ?? false

  const breakDownGoal = async (goal: PlanningGoal) => {
    await runBusy(
      'Failed to break down goal',
      async () => {
        const result = await window.nexusAPI.breakDownPlanningGoal(goal.projectId, goal.id)
        assertResult(result)
        setAiGoalTitle(goal.title)
        setAiDraft(result.value)
        setSelectedSuggestions(result.value.suggestions.map((_, index) => index))
      },
      { subject: goal.id }
    )
  }

  const closeAiDraft = () => {
    if (!busy) {
      setAiDraft(null)
      setSelectedSuggestions([])
    }
  }

  /** `attachments`: per suggestion index, the proposed attachments the human left ticked. */
  const addAiSuggestions = async (attachments: Record<number, string[]> = {}) => {
    if (!aiDraft || selectedSuggestions.length === 0) return
    await runBusy('Failed to add AI suggestions', async () => {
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
            acceptanceCriteria: suggestion.acceptanceCriteria,
            attachments: attachments[suggestionIndex] ?? suggestion.attachments ?? []
          }
        })
      )
      assertResult(result)
      setAiDraft(null)
      setSelectedSuggestions([])
      await loadPlanning()
    })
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
    await runBusy('Failed to generate project brief', async () => {
      const result = await window.nexusAPI.generateAIProjectBrief(projectId)
      assertResult(result)
      setProjectBrief(result.value)
      setBriefTab('overview')
      setBriefActionNotes(
        Object.fromEntries(
          result.value.nextActions.map((action) => [action.id, action.reviewNotes])
        )
      )
    })
  }

  const reviewBriefAction = async (
    action: AIProjectBrief['nextActions'][number],
    reviewStatus: 'approved' | 'rejected'
  ) => {
    if (!projectId) return
    await runBusy('Failed to save recommendation review', async () => {
      const result = await window.nexusAPI.reviewAIProjectBriefAction(
        projectId,
        action.id,
        reviewStatus,
        briefActionNotes[action.id] ?? action.reviewNotes
      )
      assertResult(result)
      setProjectBrief(result.value)
    })
  }

  const regenerateBriefAction = async (action: AIProjectBrief['nextActions'][number]) => {
    if (!projectId) return
    await runBusy('Failed to regenerate recommendation', async () => {
      const result = await window.nexusAPI.regenerateAIProjectBriefAction(
        projectId,
        action.id,
        briefActionNotes[action.id] ?? action.reviewNotes
      )
      assertResult(result)
      setProjectBrief(result.value)
    })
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
    await runBusy('Failed to create agent task', async () => {
      const createResult = await window.nexusAPI.createPlanningWorkItem(projectId, {
        title: action.title,
        description: action.rationale,
        status: 'ready',
        priority: 'high',
        labels: ['ai-brief'],
        acceptanceCriteria: action.evidence
      })
      assertResult(createResult)
      const queueResult = await window.nexusAPI.queuePlanningWorkItem(
        projectId,
        createResult.value.id
      )
      assertResult(queueResult)
      const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
        projectId,
        action.id,
        'work-item',
        queueResult.value.workItem.id
      )
      assertResult(briefResult)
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
    })
  }

  const undoBriefActionCreation = async (action: AIProjectBrief['nextActions'][number]) => {
    if (!projectId || !action.creation) return
    await runBusy('Failed to undo created item', async () => {
      const result = await window.nexusAPI.undoAIProjectBriefActionCreation(projectId, action.id)
      assertResult(result)
      setProjectBrief(result.value)
      await loadPlanning()
      const harnessResult = await window.nexusAPI.getHarnessState(projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    })
  }

  const editMilestoneDetails = async (
    milestone: PlanningMilestone,
    updates: { name: string; outcome: string }
  ) => {
    const name = updates.name.trim()
    if (!name) {
      setError('A milestone needs a name.')
      return false
    }
    return (
      (await runBusy('Failed to update milestone', async () => {
        const result = await window.nexusAPI.updatePlanningMilestone(milestone.id, {
          name,
          outcome: updates.outcome.trim()
        })
        assertResult(result)
        setMilestones((current) =>
          current.map((candidate) => (candidate.id === milestone.id ? result.value : candidate))
        )
        return true
      })) ?? false
    )
  }

  const deleteMilestone = async (milestone: PlanningMilestone) =>
    (await runBusy('Failed to delete milestone', async () => {
      const result = await window.nexusAPI.deletePlanningMilestone(milestone.id)
      assertResult(result)
      setMilestones((current) => current.filter((candidate) => candidate.id !== milestone.id))
      return true
    })) ?? false

  const setMilestoneStatus = async (
    milestone: PlanningMilestone,
    status: PlanningMilestoneStatus
  ) => {
    await runBusy('Failed to update milestone', async () => {
      const result = await window.nexusAPI.updatePlanningMilestone(milestone.id, { status })
      assertResult(result)
      setMilestones((current) =>
        current.map((candidate) => (candidate.id === milestone.id ? result.value : candidate))
      )
    })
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
    await runBusy('Failed to save decision', async () => {
      const result = await window.nexusAPI.updatePlanningDecision(editingDecision.id, {
        title: editDecisionTitle,
        context: editDecisionContext,
        decision: editDecisionBody,
        alternativesConsidered: editDecisionAlternatives,
        consequences: editDecisionConsequences,
        date: editDecisionDate || undefined,
        linkedWorkItemIds: editDecisionLinkedWorkItemIds
      })
      assertResult(result)
      setDecisions((current) => current.map((d) => (d.id === result.value.id ? result.value : d)))
      setEditingDecision(null)
    })
  }

  const deleteDecisionRecord = async (decision: PlanningDecision) => {
    if (!confirm(`Delete decision "${decision.title}"?\n\nThis removes the record permanently.`)) {
      return
    }
    await runBusy('Failed to delete decision', async () => {
      const result = await window.nexusAPI.deletePlanningDecision(decision.id)
      assertResult(result)
      setDecisions((current) => current.filter((d) => d.id !== decision.id))
      if (editingDecision?.id === decision.id) setEditingDecision(null)
    })
  }

  const draftAIDecision = async (workItemId?: string) => {
    if (!projectId) return
    await runBusy('Failed to draft decision with AI', async () => {
      const result = await window.nexusAPI.draftAIDecision(projectId, workItemId)
      assertResult(result)
      setAiDecisionDraft(result.value)
    })
  }

  const approveAIDecision = async (approval: AIDecisionApproval) => {
    if (!projectId || !aiDecisionDraft) return
    await runBusy('Failed to approve AI decision draft', async () => {
      const result = await window.nexusAPI.approveAIDecision(
        projectId,
        aiDecisionDraft.draftId,
        approval
      )
      assertResult(result)
      setDecisions((current) => [result.value, ...current.filter((d) => d.id !== result.value.id)])
      setAiDecisionDraft(null)
    })
  }

  const closeAiDecisionDraft = () => {
    if (!busy) setAiDecisionDraft(null)
  }

  const selectedHarnessTask = selectedWorkItem?.linkedHarnessTaskId
    ? (harnessState?.taskQueue.find((task) => task.id === selectedWorkItem.linkedHarnessTaskId) ??
      null)
    : null
  const selectedHarnessSession: HarnessSession | null = selectedHarnessTask
    ? ([...(harnessState?.reviewSessions ?? []), ...(harnessState?.activeSessions ?? [])].find(
        (session) => sessionOwnsTask(session, selectedHarnessTask)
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

  useEffect(() => {
    if (!projectId) {
      setAutoDispatchConfig(null)
      return
    }
    void window.nexusAPI.getProjectAutoDispatchConfig(projectId).then((result) => {
      if (result.ok) setAutoDispatchConfig(result.value)
    })
  }, [projectId])

  /**
   * Turns the automatic dispatcher on or off for this project. Enabling it also
   * gives it a concurrency of at least one -- a dispatcher allowed zero
   * sessions is "enabled" and still starts nothing, which reads as broken.
   */
  const setAutoDispatchEnabled = async (enabled: boolean) => {
    if (!projectId) return
    await runBusy('Failed to update auto-dispatch', async () => {
      const result = await window.nexusAPI.updateProjectAutoDispatchConfig(projectId, {
        enabled,
        maxConcurrentEmbeddedSessions: enabled
          ? Math.max(1, autoDispatch?.maxConcurrentEmbeddedSessions ?? 1)
          : 0
      })
      assertResult(result)
      setAutoDispatchConfig(result.value)
      // Re-reading harness state gives the dispatcher its cue immediately
      // rather than at the next poll tick.
      const harnessResult = await window.nexusAPI.getHarnessState(projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    })
  }

  /**
   * How many embedded agents this project may run at once. Capped at the four
   * workspace slots a project has: allowing more only produces sessions that
   * cannot get a workspace.
   */
  const setAutoDispatchConcurrency = async (maxConcurrentEmbeddedSessions: number) => {
    if (!projectId) return
    const capped = Math.max(1, Math.min(4, Math.floor(maxConcurrentEmbeddedSessions)))
    await runBusy('Failed to update agent concurrency', async () => {
      const result = await window.nexusAPI.updateProjectAutoDispatchConfig(projectId, {
        maxConcurrentEmbeddedSessions: capped
      })
      assertResult(result)
      setAutoDispatchConfig(result.value)
      const harnessResult = await window.nexusAPI.getHarnessState(projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    })
  }

  /** Queue Ready work automatically, so nothing waits on a human pressing Queue. */
  const setAutoQueueReadyWork = async (enabled: boolean) => {
    if (!projectId) return
    await runBusy('Failed to update auto-queue', async () => {
      const result = await window.nexusAPI.updateProjectAutoDispatchConfig(projectId, {
        autoQueueReadyWork: enabled
      })
      assertResult(result)
      setAutoDispatchConfig(result.value)
    })
  }

  const mergeSelectedSession = async () => {
    if (!selectedHarnessSession?.workspace || !projectId) return
    // No native confirm: this button sits directly under the full diff, so the
    // click is already the informed decision -- and a `confirm()` that fails to
    // surface on Windows made Accept look like it did nothing at all, which is
    // exactly how work got stranded in Review.
    await runBusy('Failed to merge session workspace', async () => {
      const result = await window.nexusAPI.mergeHarnessSessionWorkspace(
        projectId,
        selectedHarnessSession.id
      )
      assertResult(result)
      await loadPlanning()
    })
  }

  const commitSelectedSession = async (message: string) => {
    if (!selectedHarnessSession?.workspace || !projectId) return false
    return (
      (await runBusy('Failed to commit session workspace changes', async () => {
        const result = await window.nexusAPI.commitHarnessSessionWorkspace(
          projectId,
          selectedHarnessSession.id,
          message
        )
        assertResult(result)
        const diffResult = await window.nexusAPI.getHarnessSessionDiff(
          projectId,
          selectedHarnessSession.id
        )
        if (diffResult.ok) setSessionDiff(diffResult.value)
        else
          setError(
            diffResult.error || 'Changes were committed, but the workspace review could not refresh'
          )
        return true
      })) ?? false
    )
  }

  /**
   * Sends an agent's finished work back with a reason and a decision about the
   * task. Unlike discard, the reason is recorded on the task, so whoever picks
   * the work up next -- agent or human -- is told what was wrong with the last
   * attempt instead of repeating it.
   */
  const rejectSelectedSession = async (
    reason: string,
    disposition: HarnessTaskRejection['disposition']
  ) => {
    if (!selectedHarnessSession?.workspace || !projectId) return
    await runBusy('Failed to reject session workspace', async () => {
      const result = await window.nexusAPI.rejectHarnessSessionWorkspace(
        projectId,
        selectedHarnessSession.id,
        reason,
        disposition
      )
      assertResult(result)
      await loadPlanning()
    })
  }

  /**
   * Destructive, so the caller confirms it in the UI (a two-step button)
   * rather than through a native `confirm()` -- the popup that does not always
   * surface on Windows, leaving the click looking inert.
   */
  const discardSelectedSession = async () => {
    if (!selectedHarnessSession?.workspace || !projectId) return
    await runBusy('Failed to discard session workspace', async () => {
      const result = await window.nexusAPI.discardHarnessSessionWorkspace(
        projectId,
        selectedHarnessSession.id
      )
      assertResult(result)
      await loadPlanning()
    })
  }

  /**
   * One pending reset at a time. Two copies in quick succession used to leave
   * the first item's timer running, so it cleared the second item's tick early.
   */
  const handoffCopyTimer = useRef<number | null>(null)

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
    setHandoffCopiedId(item.id)
    if (handoffCopyTimer.current !== null) window.clearTimeout(handoffCopyTimer.current)
    handoffCopyTimer.current = window.setTimeout(() => setHandoffCopiedId(null), 2000)
  }

  /**
   * Everything a human could hand to an agent right now. Unmet dependencies no
   * longer hide work here: the queue is the waiting room, so queued work with
   * open dependencies releases itself when they finish. Filtering it out meant
   * coming back to the board later to start work by hand -- the one thing the
   * queue exists to avoid. Each row says what it is still waiting on instead.
   */
  const readyNow = workItems.filter(
    (item) => projectedStatus(item) === 'ready' && !item.linkedHarnessTaskId
  )
  const blockedNow = workItems.filter((item) => projectedStatus(item) === 'blocked')
  const pendingQuestions =
    harnessState?.questions.filter((question) => question.status === 'pending') ?? []
  const reviewSessions = harnessState?.reviewSessions ?? []
  const activeNow = workItems.filter((item) => projectedStatus(item) === 'active')
  /**
   * Tasks an agent could claim right now, in queue order. Mirrors the harness
   * dialog so the board and the dialog agree on what is next.
   */
  const runnableHarnessTasks =
    harnessState?.taskQueue.filter(
      (task) =>
        task.status === 'pending' && !task.reservedBy && !task.hold && !task.waitingOnDependencies
    ) ?? []
  /**
   * Queued but not yet runnable: waiting on dependencies rather than on a
   * person. These need no action, so they are counted apart from the queue
   * proper and never offered a Start button.
   */
  const waitingHarnessTasks =
    harnessState?.taskQueue.filter(
      (task) => task.status === 'pending' && (task.waitingOnDependencies ?? 0) > 0
    ) ?? []
  const workspaceCapacity = harnessState?.workspaceCapacity ?? { used: 0, maximum: 4 }
  const workspaceSlotsFull = workspaceCapacity.used >= workspaceCapacity.maximum

  /**
   * At-a-glance execution state for the Planning toolbar.
   *
   * `running` counts claimed tasks, not active sessions: a session can be open
   * without holding a task (an idle or orphaned workspace), and counting those
   * as "running" made the toolbar disagree with the harness dialog's
   * "In progress" tile. Sessions are reported separately in the tooltip.
   */
  const queueSummary = {
    running: harnessState?.taskQueue.filter((task) => task.status === 'claimed').length ?? 0,
    starting:
      harnessState?.taskQueue.filter((task) => task.status === 'pending' && task.reservedBy)
        .length ?? 0,
    queued: runnableHarnessTasks.length,
    waiting: waitingHarnessTasks.length,
    review: harnessState?.reviewSessions.length ?? 0,
    sessions: harnessState?.activeSessions.length ?? 0,
    capacity: workspaceCapacity
  }

  const harnessTaskFor = (item: PlanningWorkItem) =>
    harnessState?.taskQueue.find((task) => task.id === item.linkedHarnessTaskId) ?? null

  /**
   * Every open session, newest first. Embedded ones carry the full picture --
   * Nexus runs the process and records each tool call -- while an external
   * agent's transcript holds whatever it posted over the harness API. Both are
   * worth opening; excluding external sessions left the toolbar saying
   * "1 running" with nothing to look at.
   */
  const watchableSessions = (harnessState?.activeSessions ?? [])
    .slice()
    .sort((left, right) => right.lastUpdate.localeCompare(left.lastUpdate))

  /**
   * The session working this item right now, whether it has already claimed the
   * task or is still connecting. Board cards use it to offer the transcript for
   * work that is genuinely underway.
   */
  /**
   * The finished session holding this item in Review. The board needs it to
   * offer the merge/accept decision on the card itself: a card parked in
   * Review with no visible action is indistinguishable from a stuck one, and
   * everything depending on it stays blocked until someone decides.
   */
  const reviewSessionForItem = (item: PlanningWorkItem): HarnessSession | null => {
    const task = harnessTaskFor(item)
    if (!task) return null
    return (
      (harnessState?.reviewSessions ?? []).find((session) => sessionOwnsTask(session, task)) ?? null
    )
  }

  /** Work that cannot move until this item is finished and accepted. */
  const dependentsWaitingOn = (item: PlanningWorkItem): PlanningWorkItem[] =>
    workItems.filter((candidate) =>
      unmetDependencies(candidate).some((dependency) => dependency.id === item.id)
    )

  /** The unmet dependencies of this item that are themselves sitting in Review. */
  const unmetDependenciesInReview = (item: PlanningWorkItem): PlanningWorkItem[] =>
    unmetDependencies(item).filter((dependency) => projectedStatus(dependency) === 'review')

  const sessionForWorkItem = (item: PlanningWorkItem): HarnessSession | null => {
    const task = harnessTaskFor(item)
    if (!task) return null
    return (
      (harnessState?.activeSessions ?? []).find((session) => sessionOwnsTask(session, task)) ?? null
    )
  }

  /** 0 when this item is next to run, -1 when it is not waiting in the queue. */
  const queuePositionOf = (item: PlanningWorkItem) =>
    item.linkedHarnessTaskId
      ? runnableHarnessTasks.findIndex((task) => task.id === item.linkedHarnessTaskId)
      : -1

  /**
   * Dependencies still holding a queued task back. The card says so instead of
   * showing a queue position, because there is nothing for the reader to do:
   * the queue releases it once the work ahead lands.
   */
  const queueWaitOf = (item: PlanningWorkItem): number =>
    waitingHarnessTasks.find((task) => task.id === item.linkedHarnessTaskId)
      ?.waitingOnDependencies ?? 0

  /**
   * The harness only starts the task at the front of the queue, and only when a
   * workspace slot is free. Both rules are enforced here so the board offers
   * Start exactly when the dialog would.
   */
  const canStartAgent = (item: PlanningWorkItem) =>
    queuePositionOf(item) === 0 && !workspaceSlotsFull && !busy

  const startWorkItemAgent = async (item: PlanningWorkItem) => {
    const task = harnessTaskFor(item)
    if (!task || !canStartAgent(item)) return
    await runBusy(
      'Failed to start the agent',
      async () => {
        const result = await window.nexusAPI.startHarnessEmbeddedSession(projectId, task.id)
        if (!result.ok) setError(result.error)
        else await loadPlanning()
      },
      { subject: item.id }
    )
  }

  /**
   * Where to send someone who needs to act on an agent workspace but has no
   * work item to open. This pointed at `?tab=agents`, a tab that does not
   * exist -- the URL fell through to Code, which shows a file tree and no
   * session controls at all. Overview is the real destination: its drift
   * table lists every workspace Nexus manages, with each one's branch and
   * whether it has uncommitted changes.
   */
  const openAgentAttention = () => navigate(`/project/${projectId}?tab=overview`)

  /**
   * Opens the drawer for the work item a review session belongs to, so a
   * workspace can be merged or discarded without leaving Planning. Falls back
   * to the project view only when no work item claims the session.
   */
  const openSessionWorkItem = (session: HarnessSession) => {
    const task = harnessState?.taskQueue.find((candidate) => sessionOwnsTask(session, candidate))
    const item = task
      ? workItems.find((candidate) => candidate.linkedHarnessTaskId === task.id)
      : undefined
    if (item) openWorkItem(item)
    else openAgentAttention()
  }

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
    projectId,
    goals,
    milestones,
    workItems,
    lastStatusChangeAt,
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
    boardFiltersActive,
    clearBoardFilters,
    aiWorkItemDraft,
    setAiWorkItemDraft,
    aiImproveBusy,
    changedSourceWorkItemIds,
    attachmentCounts,
    handoffCopiedId,
    isBusyOn,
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
    deletionBlocker,
    archiveWorkItem,
    filteredWorkItems,
    itemsByStatus,
    dependenciesComplete,
    unmetDependencies,
    openBlockersByWorkItem,
    closeCreate,
    openWorkItemCreate,
    openWorkItem,
    closeWorkItem,
    selectedWorkItem,
    improveWorkItem,
    improveSpecificWorkItem,
    applyWorkItemImprovement,
    pendingLibraryChanges,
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
    queueWorkItems,
    isQueueable,
    deleteWorkItem,
    assignWorkItemMilestone,
    setGoalStatus,
    editGoalDetails,
    deleteGoal,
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
    editMilestoneDetails,
    deleteMilestone,
    selectedHarnessTask,
    selectedHarnessSession,
    mergeSelectedSession,
    rejectSelectedSession,
    commitSelectedSession,
    discardSelectedSession,
    copyAgentHandoff,
    readyNow,
    blockedNow,
    pendingQuestions,
    reviewSessions,
    activeNow,
    openAgentAttention,
    queueSummary,
    watchableSessions,
    sessionForWorkItem,
    transcriptSessionId,
    reviewSessionId,
    setReviewSessionId,
    autoDispatch,
    setAutoDispatchEnabled,
    setAutoDispatchConcurrency,
    setAutoQueueReadyWork,
    reviewSessionForItem,
    dependentsWaitingOn,
    unmetDependenciesInReview,
    setTranscriptSessionId,
    runnableHarnessTasks,
    workspaceSlotsFull,
    harnessTaskFor,
    queuePositionOf,
    queueWaitOf,
    canStartAgent,
    startWorkItemAgent,
    openSessionWorkItem,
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
    agentPlanSourceIds,
    openAgentPlanWizard,
    closeAgentPlanWizard,
    loadPlanning
  }
}

export type PlanningWorkspace = ReturnType<typeof usePlanningWorkspace>
