import type {
  HarnessProjectState,
  HarnessSession,
  HarnessTask,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from './nexus-api'

/**
 * Whether this session is the one that was started for this task.
 *
 * `session.taskId` is the durable answer and must be tried first: when a run
 * fails, the task goes back to pending and `claimedBy` is cleared, but the
 * session stays in review still holding a workspace slot. Matching on
 * `claimedBy` alone made every such session unreachable -- no merge, no
 * discard, and the slot gone until the state file was edited by hand.
 * `claimedBy`/`reservedBy` remain as the fallback for sessions persisted
 * before `taskId` existed.
 */
export function sessionOwnsTask(session: HarnessSession, task: HarnessTask): boolean {
  if (session.taskId) return session.taskId === task.id
  return task.claimedBy === session.id || task.reservedBy === session.id
}

/**
 * Why this work item cannot be deleted right now, or null if it can. The one
 * rule for the Board menu, the desktop delete, and the automation API.
 *
 * Linked agent work blocks deletion only while it is still in flight: queued,
 * running, or finished but not yet merged/rejected/discarded. Once the work is
 * over -- cancelled, or completed and out of review -- the item is history and
 * can go. (This used to require `cancelled`, which a completed task can never
 * become, so every merged item was undeletable.)
 */
export function workItemDeletionBlocker(
  item: PlanningWorkItem,
  harness: Pick<HarnessProjectState, 'taskQueue' | 'reviewSessions'> | null | undefined
): string | null {
  if (!item.linkedHarnessTaskId) return null
  const task = harness?.taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
  if (!task || task.status === 'cancelled') return null
  if (task.status === 'pending' || task.status === 'claimed') {
    return 'Active or queued agent work cannot be deleted; cancel it first'
  }
  if (harness?.reviewSessions?.some((session) => sessionOwnsTask(session, task))) {
    return 'This work is awaiting review; merge, reject or discard it first'
  }
  return null
}

/**
 * The one answer to "which Board column is this work item in".
 *
 * Once a work item is handed to the harness, the harness task and its session
 * are the source of truth and the stored `status` is only a cache that can lag
 * (it reads `active` all through review, for example). The Board, the
 * automation API and status counts all go through this so they cannot
 * disagree.
 */
export function projectWorkItemStatus(
  item: PlanningWorkItem,
  harness: Pick<HarnessProjectState, 'taskQueue' | 'reviewSessions'> | null | undefined
): PlanningWorkItemStatus {
  if (!item.linkedHarnessTaskId) return item.status
  const task = harness?.taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
  // A held queue entry is the harness's own "nobody may take this", so the
  // board shows it where a reader looks for stopped work rather than leaving
  // it sitting in Ready looking startable.
  if (task?.status === 'pending' && task.hold) return 'blocked'
  // Reserved means an agent has been given it and is starting up: that is
  // work in flight, not work waiting to be picked.
  if (task?.status === 'pending' && task.reservedBy) return 'active'
  if (!task || task.status === 'pending' || task.status === 'cancelled') return 'ready'
  if (task.status === 'claimed') return 'active'
  const awaitingReview = harness?.reviewSessions.some((session) => sessionOwnsTask(session, task))
  return awaitingReview ? 'review' : 'done'
}
