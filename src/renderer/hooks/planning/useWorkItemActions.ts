import { useRepeatNotice } from './useRepeatNotice'
import React from 'react'
import { assertResult } from '../../utils/unwrap-result'
import type {
  CreatePlanningWorkItemInput,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  UpdatePlanningWorkItemInput
} from '@shared/nexus-api'
import type { PlanningRunner } from './usePlanningRunner'
import type { PlanningRecords } from './usePlanningRecords'
import type { PlanningSelectors } from './usePlanningSelectors'
import type { WorkItemDrawer } from './useWorkItemDrawer'
import type { PlanningCreateForm } from './usePlanningCreateForm'
import type { PlanningAiDrafts } from './usePlanningAiDrafts'
import { useToast } from '../../ui'
import { parseIsoDate } from '@shared/dates'
import { previousTaskDateChange, type TaskDateChange } from '@shared/planning/timeline'

type BulkUpdate = {
  milestoneId?: string | null
  priority?: PlanningPriority
  labels?: string[]
  assigneeId?: string | null
  targetDate?: string | null
}

const splitList = (text: string, separator: string) =>
  text
    .split(separator)
    .map((entry) => entry.trim())
    .filter(Boolean)

/**
 * Changing planning records: creating any of them from the create form, and
 * moving, bulk-editing, deleting, archiving and re-assigning work items.
 * Depends on the runner, records, selectors, drawer, create form and AI
 * drafts (a goal or milestone created from a brief recommendation is recorded
 * against it).
 */
export function useWorkItemActions(
  projectId: string,
  runner: PlanningRunner,
  records: PlanningRecords,
  selectors: PlanningSelectors,
  drawer: WorkItemDrawer,
  createForm: PlanningCreateForm,
  aiDrafts: PlanningAiDrafts
) {
  const { setError } = runner
  const { toast, toastUndo } = useToast()
  const { runBusy } = runner.internal
  const { workItems, loadPlanning } = records
  const { setWorkItems, setHarnessState } = records.internal
  const { projectedStatus, harnessTaskFor, deletionBlocker } = selectors
  const noticeRepeat = useRepeatNotice(loadPlanning)

  const replaceItem = (updated: PlanningWorkItem) =>
    setWorkItems((current) =>
      current.map((candidate) => (candidate.id === updated.id ? updated : candidate))
    )
  /**
   * A status move updates the item, and the database lists the most recently
   * updated first: putting it at the front keeps the Board in the order the
   * next load shows, which is where the drop line said it would land.
   */
  const replaceAtFront = (updated: PlanningWorkItem) =>
    setWorkItems((current) => [
      updated,
      ...current.filter((candidate) => candidate.id !== updated.id)
    ])
  const patchItem = (itemId: string, patch: Partial<PlanningWorkItem>) =>
    setWorkItems((current) =>
      current.map((candidate) => (candidate.id === itemId ? { ...candidate, ...patch } : candidate))
    )

  const recordBriefCreation = async (type: 'goal' | 'milestone', createdId: string) => {
    const { briefCreationDraft } = createForm.internal
    if (briefCreationDraft?.type !== type) return
    const briefResult = await window.nexusAPI.recordAIProjectBriefActionCreation(
      projectId,
      briefCreationDraft.actionId,
      type,
      createdId
    )
    assertResult(briefResult)
    aiDrafts.internal.setProjectBrief(briefResult.value)
  }

  const createPlanningRecord = async (event: React.FormEvent) => {
    event.preventDefault()
    const { createMode } = createForm
    if (!projectId || !createMode) return
    await runBusy("Couldn't create it. Try again.", async () => {
      if (createMode === 'goal') {
        const result = await window.nexusAPI.createPlanningGoal(projectId, {
          title: createForm.goalTitle,
          outcome: createForm.goalOutcome
        })
        assertResult(result)
        await recordBriefCreation('goal', result.value.id)
      } else if (createMode === 'milestone') {
        const result = await window.nexusAPI.createPlanningMilestone(projectId, {
          name: createForm.milestoneName,
          outcome: createForm.milestoneOutcome,
          goalId: createForm.milestoneGoalId || null,
          targetDate: createForm.milestoneTargetDate || null
        })
        assertResult(result)
        await recordBriefCreation('milestone', result.value.id)
      } else if (createMode === 'decision') {
        const result = await window.nexusAPI.createPlanningDecision(projectId, {
          title: createForm.decisionTitle,
          context: createForm.decisionContext,
          decision: createForm.decisionBody,
          alternativesConsidered: createForm.decisionAlternatives,
          consequences: createForm.decisionConsequences,
          date: createForm.decisionDate || undefined,
          linkedWorkItemIds: createForm.decisionLinkedWorkItemIds
        })
        assertResult(result)
      } else {
        const result = await window.nexusAPI.createPlanningWorkItem(projectId, {
          title: createForm.itemTitle,
          description: createForm.itemDescription,
          status: createForm.itemStatus,
          milestoneId: createForm.itemMilestoneId || null,
          priority: createForm.itemPriority,
          labels: splitList(createForm.itemLabels, ','),
          acceptanceCriteria: splitList(createForm.itemCriteria, '\n'),
          autoQueue: createForm.itemAutoQueue
        })
        assertResult(result)
      }
      createForm.closeCreate()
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
          ? `An agent is working on "${item.title}". Stop the agent run first, then block it.`
          : `An agent is working on "${item.title}". Stop or finish the agent run before you move it.`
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
        status === 'blocked'
          ? "Couldn't hold this queued task. Try again."
          : "Couldn't release this task. Try again.",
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
      "Couldn't move task. Try again.",
      async () => {
        patchItem(item.id, { status })
        const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { status })
        assertResult(result)
        replaceAtFront(result.value)
        noticeRepeat(result.value)
      },
      { subject: item.id, onFailure: () => patchItem(item.id, { status: previous }) }
    )
  }

  /** Moves an item to another milestone and column together, rolling both back on failure. */
  const moveWorkItemToMilestone = async (
    item: PlanningWorkItem,
    targetMilestoneId: string | null,
    targetStatus: PlanningWorkItemStatus,
    beforeSave: () => void
  ) => {
    const previous = { milestoneId: item.milestoneId, status: item.status }
    await runBusy(
      "Couldn't move task. Try again.",
      async () => {
        patchItem(item.id, { milestoneId: targetMilestoneId, status: targetStatus })
        beforeSave()
        const result = await window.nexusAPI.updatePlanningWorkItem(item.id, {
          milestoneId: targetMilestoneId,
          status: targetStatus
        })
        assertResult(result)
        replaceItem(result.value)
        noticeRepeat(result.value)
      },
      { subject: item.id, onFailure: () => patchItem(item.id, previous) }
    )
  }

  const bulkUpdateWorkItems = async (
    itemIds: string[],
    updates:
      (BulkUpdate & { status?: PlanningWorkItemStatus }) | ((item: PlanningWorkItem) => BulkUpdate)
  ) => {
    if (itemIds.length === 0) return
    await runBusy("Couldn't update the selected tasks. Try again.", async () => {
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
          replaceItem(result.value)
          noticeRepeat(result.value)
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

  /**
   * One field changed in place (the List's cells): shown at once, saved with
   * one call through the same service as the drawer, so every rule (start
   * after due, unknown assignee, dependencies) still applies. A refused save
   * puts the old values back and says why in a toast. A queued task's status
   * moves through the queue, as on the Board. Returns whether it saved.
   */
  const updateWorkItemInline = async (
    item: PlanningWorkItem,
    patch: UpdatePlanningWorkItemInput
  ): Promise<boolean> => {
    if (patch.status !== undefined && item.linkedHarnessTaskId) {
      await moveLinkedWorkItem(item, patch.status)
      return true
    }
    const previous = Object.fromEntries(
      Object.keys(patch).map((key) => [key, item[key as keyof PlanningWorkItem]])
    ) as Partial<PlanningWorkItem>
    patchItem(item.id, patch as Partial<PlanningWorkItem>)
    const result = await window.nexusAPI.updatePlanningWorkItem(item.id, patch)
    if (result.ok) {
      replaceItem(result.value)
      noticeRepeat(result.value)
      return true
    }
    patchItem(item.id, previous)
    toast({ title: `Couldn't change "${item.title}"`, body: result.error, tone: 'danger' })
    return false
  }

  /**
   * A task's dates moved (the Calendar's and the Timeline's drags and Alt+arrow
   * keys): the same single update as an edit in place, so validation, activity
   * and the automation API's rules all apply, then an undo toast that puts the
   * old dates back. Returns whether it saved.
   */
  const rescheduleWorkItem = async (
    item: PlanningWorkItem,
    patch: TaskDateChange
  ): Promise<boolean> => {
    const previous = previousTaskDateChange(item, patch)
    const saved = await updateWorkItemInline(item, patch)
    if (!saved) return false
    const day = (date: string) =>
      parseIsoDate(date)?.toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      }) ?? date
    const message = patch.targetDate
      ? `"${item.title}" is now due ${day(patch.targetDate)}`
      : patch.startDate
        ? `"${item.title}" now starts ${day(patch.startDate)}`
        : `"${item.title}" has new dates`
    toastUndo(message, () => updateWorkItemInline({ ...item, ...patch }, previous))
    return true
  }

  /**
   * The List's quick-add row: a task with just a title and the group's
   * values. Returns the new task, or null when it was refused.
   */
  const quickAddWorkItem = async (
    input: CreatePlanningWorkItemInput
  ): Promise<PlanningWorkItem | null> => {
    if (!projectId) return null
    const result = await window.nexusAPI.createPlanningWorkItem(projectId, input)
    if (!result.ok) {
      toast({ title: "Couldn't add the task", body: result.error, tone: 'danger' })
      return null
    }
    setWorkItems((current) => [result.value, ...current])
    return result.value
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
    (await runBusy("Couldn't add subtask. Try again.", async () => {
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

  const removeFromBoard = (item: PlanningWorkItem) => {
    setWorkItems((current) => current.filter((candidate) => candidate.id !== item.id))
    if (drawer.selectedWorkItemId === item.id) drawer.closeWorkItem()
  }

  /** Undo for delete and archive: restores the item and puts it back on the Board. */
  const putBack = (
    failure: string,
    restore: () => ReturnType<typeof window.nexusAPI.restorePlanningWorkItem>
  ) =>
    runBusy(failure, async () => {
      const result = await restore()
      assertResult(result)
      const restored = result.value
      setWorkItems((current) => [
        ...current.filter((candidate) => candidate.id !== restored.id),
        restored
      ])
    })

  const deleteWorkItem = async (item: PlanningWorkItem) => {
    const blocker = deletionBlocker(item)
    if (blocker) {
      setError(blocker)
      return
    }
    // No confirmation: deleting only moves the item to the recycle bin, where it
    // can be restored for 30 days, and the toast offers to undo it at once.
    await runBusy("Couldn't delete task. Try again.", async () => {
      const result = await window.nexusAPI.deletePlanningWorkItem(item.id)
      assertResult(result)
      removeFromBoard(item)
      toastUndo(`Moved "${item.title}" to the recycle bin`, () =>
        putBack("Couldn't restore task. Try again.", () =>
          window.nexusAPI.restorePlanningWorkItem(item.id)
        )
      )
    })
  }

  /**
   * The bulk bar's "Move to recycle bin": every selected task the single
   * delete would allow, with one undo for all of them. Tasks the rule keeps
   * (agent work in flight) are left where they are and named.
   */
  const deleteWorkItems = async (items: PlanningWorkItem[]) => {
    const allowed = items.filter((item) => deletionBlocker(item) === null)
    const kept = items.filter((item) => deletionBlocker(item) !== null)
    if (allowed.length === 0) {
      if (kept.length > 0) setError(deletionBlocker(kept[0]))
      return
    }
    await runBusy("Couldn't delete the selected tasks. Try again.", async () => {
      const deleted: PlanningWorkItem[] = []
      const failed: string[] = []
      for (const item of allowed) {
        const result = await window.nexusAPI.deletePlanningWorkItem(item.id)
        if (result.ok) {
          deleted.push(item)
          removeFromBoard(item)
        } else failed.push(`${item.title}: ${result.error}`)
      }
      const notes = [
        ...(kept.length > 0
          ? [`Not deleted while agent work is open: ${kept.map((item) => item.title).join(', ')}`]
          : []),
        ...failed
      ]
      if (notes.length > 0) setError(notes.join('; '))
      if (deleted.length === 0) return
      toastUndo(
        deleted.length === 1
          ? `Moved "${deleted[0].title}" to the recycle bin`
          : `Moved ${deleted.length} tasks to the recycle bin`,
        async () => {
          for (const item of deleted) {
            await putBack("Couldn't restore task. Try again.", () =>
              window.nexusAPI.restorePlanningWorkItem(item.id)
            )
          }
        }
      )
    })
  }

  /** Same gate as delete: finished work only. The item leaves the Board for the archive. */
  const archiveWorkItem = async (item: PlanningWorkItem) => {
    const blocker = deletionBlocker(item)
    if (blocker) {
      setError(blocker.replace('deleted', 'archived'))
      return
    }
    await runBusy("Couldn't archive task. Try again.", async () => {
      const result = await window.nexusAPI.archivePlanningWorkItem(item.id)
      assertResult(result)
      removeFromBoard(item)
      toastUndo(`Archived "${item.title}"`, () =>
        putBack("Couldn't unarchive task. Try again.", () =>
          window.nexusAPI.unarchivePlanningWorkItem(item.id)
        )
      )
    })
  }

  const assignWorkItemMilestone = async (item: PlanningWorkItem, milestoneId: string | null) => {
    await runBusy("Couldn't assign milestone. Try again.", async () => {
      const result = await window.nexusAPI.updatePlanningWorkItem(item.id, { milestoneId })
      assertResult(result)
      replaceItem(result.value)
    })
  }

  return {
    createPlanningRecord,
    moveWorkItem,
    bulkUpdateWorkItems,
    updateWorkItemInline,
    rescheduleWorkItem,
    quickAddWorkItem,
    createSubtask,
    deleteWorkItem,
    deleteWorkItems,
    archiveWorkItem,
    assignWorkItemMilestone,
    internal: { moveLinkedWorkItem, moveWorkItemToMilestone }
  }
}

export type WorkItemActions = ReturnType<typeof useWorkItemActions>
