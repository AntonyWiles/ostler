import type { WatchedProject } from '@shared/nexus-api'
import type { HarnessService } from './harness-service'
import type { PlanningService } from './planning-service'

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
 *  - active or queued work is refused by default ("cancel it first");
 *  - `cancelActiveWork` (used only where deleting is an undo of something the
 *    human just created) cancels it first instead;
 *  - a cancelled task's link is cleared, then the item is deleted.
 * `PlanningService.deleteWorkItem` still refuses any item that is somehow still
 * linked, as a last line of defence.
 */
export function deleteWorkItem(
  planning: PlanningService,
  harness: Pick<HarnessService, 'getState' | 'cancelTask'> | undefined,
  project: WatchedProject,
  workItemId: string,
  options: { cancelActiveWork?: boolean } = {}
): WorkItemDeletion {
  const item = planning.getWorkItem(workItemId)
  if (item.projectId !== project.id) {
    throw new Error('Planning work item belongs to another project')
  }

  const result: WorkItemDeletion = { cancelledTask: false, clearedHandoff: false }
  if (item.linkedHarnessTaskId) {
    if (!harness) throw new Error('Harness API unavailable')
    const linkedTask = harness
      .getState(project)
      .taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
    if (linkedTask && linkedTask.status !== 'cancelled') {
      if (!options.cancelActiveWork) {
        throw new Error('Active or queued agent work cannot be deleted; cancel it first')
      }
      harness.cancelTask(project, linkedTask.id, item.id)
      result.cancelledTask = true
    }
    planning.clearHarnessHandoff(project.id, item.id, item.linkedHarnessTaskId)
    result.clearedHandoff = true
  }
  planning.deleteWorkItem(workItemId)
  return result
}
