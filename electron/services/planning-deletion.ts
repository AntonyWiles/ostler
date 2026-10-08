import type { PlanningActor, PlanningWorkItem, WatchedProject } from '@shared/nexus-api'
import { workItemDeletionBlocker } from '@shared/work-item-status'
import type { HarnessService } from './harness-service'
import type { PlanningService } from './planning-service'
import { t } from '@shared/i18n'

export interface WorkItemDeletion {
  /** An active or queued agent task was cancelled so the item could go. */
  cancelledTask: boolean
  /** The item's link to a (now cancelled) execution task was cleared. */
  clearedHandoff: boolean
}

/**
 * The one rule for deleting a planning work item, shared by the desktop UI, the
 * project-brief undo, and the automation API so they cannot drift apart.
 *
 * A work item linked to agent work is only deletable once that work is over:
 *  - queued, running or in-review work is refused (see workItemDeletionBlocker);
 *  - `cancelActiveWork` (used only where deleting is an undo of something the
 *    human just created) cancels it first instead;
 *  - once the work is over (cancelled, or completed and out of review) the
 *    link is cleared and the item is deleted.
 * `PlanningService.deleteWorkItem` still refuses any item that is somehow still
 * linked, as a last line of defence.
 */
export function deleteWorkItem(
  planning: PlanningService,
  harness: Pick<HarnessService, 'getState' | 'cancelTask'> | undefined,
  project: WatchedProject,
  workItemId: string,
  actor: PlanningActor,
  options: { cancelActiveWork?: boolean; permanent?: boolean } = {}
): WorkItemDeletion {
  const item = planning.getWorkItem(workItemId)
  if (item.projectId !== project.id) {
    throw new Error('Planning work item belongs to another project')
  }

  const result: WorkItemDeletion = { cancelledTask: false, clearedHandoff: false }
  if (item.linkedHarnessTaskId) {
    if (!harness) throw new Error('Harness API unavailable')
    const state = harness.getState(project)
    const linkedTask = state.taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
    const blocker = workItemDeletionBlocker(item, state)
    if (blocker) {
      // Only queued work can be cancelled out of the way; running work and
      // work awaiting review must be stopped/merged/discarded by a human.
      if (!options.cancelActiveWork || linkedTask?.status !== 'pending') throw new Error(blocker)
      harness.cancelTask(project, linkedTask.id, item.id)
      result.cancelledTask = true
    }
    planning.clearHarnessHandoff(project.id, item.id, item.linkedHarnessTaskId)
    result.clearedHandoff = true
  }
  // The recycle bin by default; `permanent` is for undoing a creation the
  // human just made, where a bin entry would only be clutter.
  if (options.permanent) planning.deleteWorkItem(workItemId, actor)
  else planning.moveWorkItemToBin(workItemId, actor)
  return result
}

/**
 * Moves a finished work item off the Board into the project archive. Same
 * gate as deletion -- work still queued, running or in review stays put -- but
 * the link to the agent task is kept so its report remains readable.
 */
export function archiveWorkItem(
  planning: PlanningService,
  harness: Pick<HarnessService, 'getState'> | undefined,
  project: WatchedProject,
  workItemId: string,
  actor: PlanningActor,
  now = Date.now()
): PlanningWorkItem {
  const item = planning.getWorkItem(workItemId)
  if (item.projectId !== project.id) {
    throw new Error('Planning work item belongs to another project')
  }
  if (item.linkedHarnessTaskId) {
    if (!harness) throw new Error('Harness API unavailable')
    const blocker = workItemDeletionBlocker(item, harness.getState(project))
    if (blocker) throw new Error(blocker.replace('deleted', 'archived'))
  }
  return planning.archiveWorkItem(workItemId, actor, now)
}

/** Permanently deletes an item that is already in the recycle bin. */
export function deleteWorkItemForever(
  planning: PlanningService,
  project: WatchedProject,
  workItemId: string,
  actor: PlanningActor
): void {
  const item = planning.getWorkItem(workItemId)
  if (item.projectId !== project.id) {
    throw new Error('Planning work item belongs to another project')
  }
  if (!item.deletedAt) throw new Error(t('errors:planningDeletion.onlyItemsRecycleBin'))
  planning.deleteWorkItem(workItemId, actor)
}
