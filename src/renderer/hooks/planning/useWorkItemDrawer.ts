import { useRepeatNotice } from './useRepeatNotice'
import React, { useEffect, useState } from 'react'
import { assertResult } from '../../utils/unwrap-result'
import { useAnnounce } from '../../ui'
import type {
  AIWorkItemImprovement,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from '@shared/nexus-api'
import type { PlanningRunner } from './usePlanningRunner'
import type { PlanningRecords } from './usePlanningRecords'
import type { PlanningSelectors } from './usePlanningSelectors'
import { t } from '@shared/i18n'

/** Trimmed, without blanks: what a list field saves as. */
const cleanList = (entries: string[]) => entries.map((entry) => entry.trim()).filter(Boolean)

const sameList = (left: string[], right: string[]) =>
  left.length === right.length && left.every((entry, index) => entry === right[index])

/**
 * The work item drawer: which item is open, its edit form, saving it, and the
 * AI "improve" and re-draft pass with the library changes a re-draft holds
 * until the save. Depends on the runner, records and selectors.
 */
export function useWorkItemDrawer(
  projectId: string,
  runner: PlanningRunner,
  records: PlanningRecords,
  selectors: PlanningSelectors
) {
  const { setError } = runner
  const { runWith, runBusy } = runner.internal
  const { workItems, loadPlanning } = records
  const { setWorkItems } = records.internal
  const noticeRepeat = useRepeatNotice(loadPlanning)
  const announce = useAnnounce()

  const [selectedWorkItemId, setSelectedWorkItemId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editStatus, setEditStatus] = useState<PlanningWorkItemStatus>('backlog')
  const [editPriority, setEditPriority] = useState<PlanningPriority>('medium')
  const [editMilestoneId, setEditMilestoneId] = useState('')
  const [editTargetDate, setEditTargetDate] = useState('')
  const [editStartDate, setEditStartDate] = useState('')
  const [editAssigneeId, setEditAssigneeId] = useState<string | null>(null)
  const [editEstimate, setEditEstimate] = useState<number | null>(null)
  const [editLabels, setEditLabels] = useState<string[]>([])
  /** The checklist, one row per entry. Blank rows are dropped on save. */
  const [editCriteria, setEditCriteria] = useState<string[]>([])
  const [editDependencyIds, setEditDependencyIds] = useState<string[]>([])
  const [editAutoQueue, setEditAutoQueue] = useState(false)
  const [editSubtaskPhaseNumber, setEditSubtaskPhaseNumber] = useState<number | null>(null)
  const [editSubtaskPhaseName, setEditSubtaskPhaseName] = useState('')
  const [aiWorkItemDraft, setAiWorkItemDraft] = useState<AIWorkItemImprovement | null>(null)
  const [aiImproveBusy, setAiImproveBusy] = useState(false)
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

  /** The AI "improve" calls run long, so they spin a flag of their own. */
  const runImproving = runWith(setAiImproveBusy)

  useEffect(() => {
    setSelectedWorkItemId(null)
    setAiWorkItemDraft(null)
  }, [projectId])

  const openWorkItem = (item: PlanningWorkItem) => {
    setError(null)
    setSelectedWorkItemId(item.id)
    setEditTitle(item.title)
    setEditDescription(item.description)
    setEditStatus(selectors.projectedStatus(item))
    setEditPriority(item.priority)
    setEditMilestoneId(item.milestoneId ?? '')
    setEditTargetDate(item.targetDate ?? '')
    setEditStartDate(item.startDate ?? '')
    setEditAssigneeId(item.assigneeId)
    setEditEstimate(item.estimate)
    setEditLabels(item.labels)
    setEditCriteria(item.acceptanceCriteria)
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
   * Whether the drawer holds anything a close would lose: an edited field, or
   * re-linked sources and attachments waiting for the save.
   */
  const isDirty =
    selectedWorkItem !== null &&
    (editTitle !== selectedWorkItem.title ||
      editDescription !== selectedWorkItem.description ||
      editStatus !== selectors.projectedStatus(selectedWorkItem) ||
      editPriority !== selectedWorkItem.priority ||
      editMilestoneId !== (selectedWorkItem.milestoneId ?? '') ||
      editTargetDate !== (selectedWorkItem.targetDate ?? '') ||
      editStartDate !== (selectedWorkItem.startDate ?? '') ||
      editAssigneeId !== selectedWorkItem.assigneeId ||
      editEstimate !== selectedWorkItem.estimate ||
      !sameList(cleanList(editLabels), selectedWorkItem.labels) ||
      !sameList(cleanList(editCriteria), selectedWorkItem.acceptanceCriteria) ||
      !sameList([...editDependencyIds].sort(), [...selectedWorkItem.dependencyIds].sort()) ||
      editAutoQueue !== selectedWorkItem.autoQueue ||
      (selectedWorkItem.parentWorkItemId !== null &&
        (editSubtaskPhaseNumber !== selectedWorkItem.subtaskPhaseNumber ||
          editSubtaskPhaseName !== selectedWorkItem.subtaskPhaseName)) ||
      pendingLibraryChanges?.workItemId === selectedWorkItem.id)

  /**
   * `sourceIds` is the drawer's "Re-draft with AI": the work item's library
   * sources are read at their current revisions, and applying the draft
   * re-links them at those revisions.
   */
  const improveWorkItem = async (sourceIds?: string[]) => {
    if (!selectedWorkItem) return
    await runImproving(t('tasks:useWorkItemDrawer.couldntImproveTaskTry'), async () => {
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
    await runImproving(t('tasks:useWorkItemDrawer.couldntImproveTaskTry2'), async () => {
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
    setEditCriteria(aiWorkItemDraft.acceptanceCriteria)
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

  const saveWorkItem = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedWorkItemId) return
    await runBusy(t('tasks:useWorkItemDrawer.couldntSaveTaskTry'), async () => {
      const result = await window.nexusAPI.updatePlanningWorkItem(selectedWorkItemId, {
        title: editTitle,
        description: editDescription,
        status: workItems.find((item) => item.id === selectedWorkItemId)?.linkedHarnessTaskId
          ? undefined
          : editStatus,
        priority: editPriority,
        milestoneId: editMilestoneId || null,
        targetDate: editTargetDate || null,
        startDate: editStartDate || null,
        assigneeId: editAssigneeId,
        estimate: editEstimate,
        labels: cleanList(editLabels),
        acceptanceCriteria: cleanList(editCriteria),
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
      noticeRepeat(result.value)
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
      // The drawer closes on save; say so, since nothing else on screen does.
      if (errors.length === 0)
        announce(t('tasks:useWorkItemDrawer.saved', { valueTitle: result.value.title }))
      if (errors.length > 0)
        throw new Error(t('tasks:useWorkItemDrawer.savedBut', { errors: errors.join('; ') }))
    })
  }

  /**
   * Ticks a saved checklist item straight away, apart from Save: a tick is a
   * fact about the work, not an edit to the task. Only the tick changes;
   * the task stays in its column.
   */
  const setChecklistItemChecked = async (criterionText: string, checked: boolean) => {
    if (!selectedWorkItemId) return
    const result = await window.nexusAPI.setPlanningChecklistItemChecked(
      selectedWorkItemId,
      criterionText,
      checked
    )
    if (!result.ok) {
      setError(result.error)
      return
    }
    setWorkItems((current) =>
      current.map((item) => (item.id === result.value.id ? result.value : item))
    )
  }

  return {
    selectedWorkItemId,
    selectedWorkItem,
    openWorkItem,
    closeWorkItem,
    isDirty,
    saveWorkItem,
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
    editStartDate,
    setEditStartDate,
    editAssigneeId,
    setEditAssigneeId,
    editEstimate,
    setEditEstimate,
    setChecklistItemChecked,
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
    aiWorkItemDraft,
    setAiWorkItemDraft,
    aiImproveBusy,
    improveWorkItem,
    improveSpecificWorkItem,
    applyWorkItemImprovement,
    pendingLibraryChanges
  }
}

export type WorkItemDrawer = ReturnType<typeof useWorkItemDrawer>
