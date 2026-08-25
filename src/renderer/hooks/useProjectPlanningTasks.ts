import React, { useState } from 'react'
import {
  AINextTasksDraft,
  HarnessProjectState,
  HarnessSession,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  WatchedProject
} from '@shared/nexus-api'
import { NextTaskReviewItem } from '../views/project-detail/types'

interface UseProjectPlanningTasksParams {
  id: string | undefined
  project: WatchedProject | null
  planningWorkItems: PlanningWorkItem[]
  setPlanningWorkItems: React.Dispatch<React.SetStateAction<PlanningWorkItem[]>>
  harnessState: HarnessProjectState | null
  setHarnessState: React.Dispatch<React.SetStateAction<HarnessProjectState | null>>
  reviewSessions: HarnessSession[]
  loadProjectData: () => Promise<void>
}

export function useProjectPlanningTasks({
  id,
  planningWorkItems,
  setPlanningWorkItems,
  harnessState,
  setHarnessState,
  reviewSessions,
  loadProjectData
}: UseProjectPlanningTasksParams) {
  const [planningTaskBusy, setPlanningTaskBusy] = useState(false)
  const [planningTaskError, setPlanningTaskError] = useState<string | null>(null)
  const [planningTaskNotice, setPlanningTaskNotice] = useState<string | null>(null)
  const [selectedPlanningTaskId, setSelectedPlanningTaskId] = useState<string | null>(null)
  const [planningTaskEditTitle, setPlanningTaskEditTitle] = useState('')
  const [planningTaskEditDescription, setPlanningTaskEditDescription] = useState('')
  const [planningTaskEditStatus, setPlanningTaskEditStatus] =
    useState<PlanningWorkItemStatus>('backlog')
  const [planningTaskEditPriority, setPlanningTaskEditPriority] =
    useState<PlanningPriority>('medium')
  const [planningTaskEditMilestoneId, setPlanningTaskEditMilestoneId] = useState('')
  const [planningTaskEditCriteria, setPlanningTaskEditCriteria] = useState('')
  const [planningTaskEditAutoQueue, setPlanningTaskEditAutoQueue] = useState(false)

  const [nextTasksDraft, setNextTasksDraft] = useState<AINextTasksDraft | null>(null)
  const [nextTaskReviews, setNextTaskReviews] = useState<NextTaskReviewItem[]>([])
  const [nextTasksBusy, setNextTasksBusy] = useState(false)
  const [nextTasksError, setNextTasksError] = useState<string | null>(null)

  const selectedPlanningTask =
    planningWorkItems.find((task) => task.id === selectedPlanningTaskId) ?? null

  const openPlanningTask = (task: PlanningWorkItem) => {
    setSelectedPlanningTaskId(task.id)
    setPlanningTaskEditTitle(task.title)
    setPlanningTaskEditDescription(task.description)
    setPlanningTaskEditStatus(task.status)
    setPlanningTaskEditPriority(task.priority)
    setPlanningTaskEditMilestoneId(task.milestoneId ?? '')
    setPlanningTaskEditCriteria(task.acceptanceCriteria.join('\n'))
    setPlanningTaskEditAutoQueue(task.autoQueue)
    setPlanningTaskError(null)
  }

  const closePlanningTask = () => {
    setSelectedPlanningTaskId(null)
    setPlanningTaskError(null)
  }

  const updatePlanningTask = async (
    task: PlanningWorkItem,
    updates: Parameters<typeof window.nexusAPI.updatePlanningWorkItem>[1]
  ) => {
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    try {
      const result = await window.nexusAPI.updatePlanningWorkItem(task.id, updates)
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) =>
        current.map((candidate) => (candidate.id === result.value.id ? result.value : candidate))
      )
      return result.value
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to update task')
      return null
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const savePlanningTask = async () => {
    const task = planningWorkItems.find((candidate) => candidate.id === selectedPlanningTaskId)
    if (!task) return
    const saved = await updatePlanningTask(task, {
      title: planningTaskEditTitle,
      description: planningTaskEditDescription,
      status: task.linkedHarnessTaskId ? undefined : planningTaskEditStatus,
      priority: planningTaskEditPriority,
      milestoneId: planningTaskEditMilestoneId || null,
      acceptanceCriteria: planningTaskEditCriteria
        .split('\n')
        .map((criterion) => criterion.trim())
        .filter(Boolean),
      autoQueue: planningTaskEditAutoQueue
    })
    if (saved) setSelectedPlanningTaskId(null)
  }

  const queuePlanningTask = async (task: PlanningWorkItem) => {
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    setPlanningTaskNotice(null)
    try {
      const result = await window.nexusAPI.queuePlanningWorkItem(task.projectId, task.id)
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) =>
        current.map((candidate) =>
          candidate.id === result.value.workItem.id ? result.value.workItem : candidate
        )
      )
      const harnessResult = await window.nexusAPI.getHarnessState(task.projectId)
      if (harnessResult.ok) setHarnessState(harnessResult.value)
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to queue task')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const copyPlanningTaskHandoff = async (task: PlanningWorkItem) => {
    const result = await window.nexusAPI.getPlanningAgentHandoff(task.projectId, task.id)
    if (!result.ok) {
      setPlanningTaskError(result.error)
      return
    }
    const copied = await window.nexusAPI.copyText(result.value)
    if (!copied.ok) setPlanningTaskError(copied.error)
  }

  const deletePlanningTask = async (task: PlanningWorkItem) => {
    if (!confirm(`Delete "${task.title}"?\n\nThis permanently removes the planning record.`)) return
    setPlanningTaskBusy(true)
    setPlanningTaskError(null)
    try {
      const result = await window.nexusAPI.deletePlanningWorkItem(task.id)
      if (!result.ok) throw new Error(result.error)
      setPlanningWorkItems((current) => current.filter((item) => item.id !== task.id))
      if (selectedPlanningTaskId === task.id) setSelectedPlanningTaskId(null)
    } catch (error) {
      setPlanningTaskError(error instanceof Error ? error.message : 'Failed to delete task')
    } finally {
      setPlanningTaskBusy(false)
    }
  }

  const projectedPlanningTaskStatus = (task: PlanningWorkItem): PlanningWorkItemStatus => {
    if (!task.linkedHarnessTaskId) return task.status
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    if (!harnessTask || harnessTask.status === 'pending' || harnessTask.status === 'cancelled')
      return 'ready'
    if (harnessTask.status === 'claimed') return 'active'
    return reviewSessions.some((session) => session.id === harnessTask.claimedBy)
      ? 'review'
      : 'done'
  }

  const canDeletePlanningTask = (task: PlanningWorkItem): boolean => {
    if (!task.linkedHarnessTaskId) return true
    const linked = harnessState?.taskQueue.find((item) => item.id === task.linkedHarnessTaskId)
    return !linked || linked.status === 'cancelled'
  }

  const hasAvailableHandoff = (task: PlanningWorkItem): boolean => {
    if (!task.linkedHarnessTaskId) return false
    const harnessTask = harnessState?.taskQueue.find(
      (candidate) => candidate.id === task.linkedHarnessTaskId
    )
    return (
      !!harnessTask &&
      harnessTask.status === 'pending' &&
      !harnessTask.reservedBy &&
      !harnessTask.claimedBy
    )
  }

  const updateNextTaskReview = (suggestionIndex: number, updates: Partial<NextTaskReviewItem>) => {
    setNextTaskReviews((current) =>
      current.map((item) =>
        item.suggestionIndex === suggestionIndex ? { ...item, ...updates } : item
      )
    )
  }

  const closeNextTasksDraft = () => {
    setNextTasksDraft(null)
    setNextTaskReviews([])
    setNextTasksError(null)
  }

  const generateNextTasks = async () => {
    if (!id) return
    setNextTasksBusy(true)
    setNextTasksError(null)
    try {
      const result = await window.nexusAPI.generateAINextTasks(id)
      if (!result.ok) throw new Error(result.error)
      setNextTasksDraft(result.value)
      setNextTaskReviews(
        result.value.suggestions.map((suggestion, suggestionIndex) => ({
          suggestionIndex,
          included: true,
          title: suggestion.title,
          description: suggestion.description,
          priority: suggestion.priority,
          acceptanceCriteria: suggestion.acceptanceCriteria.join('\n'),
          milestoneId: '',
          status: 'backlog'
        }))
      )
    } catch (error) {
      setNextTasksError(
        error instanceof Error ? error.message : 'Failed to generate the next five tasks'
      )
    } finally {
      setNextTasksBusy(false)
    }
  }

  const approveNextTasks = async () => {
    if (!id || !nextTasksDraft) return
    const selected = nextTaskReviews.filter((item) => item.included)
    if (selected.length === 0) {
      setNextTasksError('Select at least one task to approve.')
      return
    }
    setNextTasksBusy(true)
    setNextTasksError(null)
    try {
      const result = await window.nexusAPI.approveAINextTasks(
        id,
        nextTasksDraft.draftId,
        selected.map((item) => ({
          suggestionIndex: item.suggestionIndex,
          title: item.title,
          description: item.description,
          priority: item.priority,
          acceptanceCriteria: item.acceptanceCriteria
            .split('\n')
            .map((criterion) => criterion.trim())
            .filter(Boolean),
          milestoneId: item.milestoneId || null,
          status: item.status
        }))
      )
      if (!result.ok) throw new Error(result.error)
      await loadProjectData()
      setNextTasksDraft(null)
      setNextTaskReviews([])
    } catch (error) {
      setNextTasksError(
        error instanceof Error ? error.message : 'Failed to approve the selected tasks'
      )
    } finally {
      setNextTasksBusy(false)
    }
  }

  return {
    planningTaskBusy,
    setPlanningTaskBusy,
    planningTaskError,
    setPlanningTaskError,
    planningTaskNotice,
    setPlanningTaskNotice,
    selectedPlanningTask,
    planningTaskEditTitle,
    setPlanningTaskEditTitle,
    planningTaskEditDescription,
    setPlanningTaskEditDescription,
    planningTaskEditStatus,
    setPlanningTaskEditStatus,
    planningTaskEditPriority,
    setPlanningTaskEditPriority,
    planningTaskEditMilestoneId,
    setPlanningTaskEditMilestoneId,
    planningTaskEditCriteria,
    setPlanningTaskEditCriteria,
    planningTaskEditAutoQueue,
    setPlanningTaskEditAutoQueue,
    nextTasksDraft,
    setNextTasksDraft,
    nextTaskReviews,
    setNextTaskReviews,
    nextTasksBusy,
    setNextTasksBusy,
    nextTasksError,
    setNextTasksError,
    openPlanningTask,
    closePlanningTask,
    savePlanningTask,
    updatePlanningTask,
    queuePlanningTask,
    copyPlanningTaskHandoff,
    deletePlanningTask,
    projectedPlanningTaskStatus,
    canDeletePlanningTask,
    hasAvailableHandoff,
    updateNextTaskReview,
    closeNextTasksDraft,
    generateNextTasks,
    approveNextTasks
  }
}
