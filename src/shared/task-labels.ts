import type { EstimateUnit, PlanningPriority, PlanningWorkItemStatus } from './nexus-api'

/*
 * The words the interface uses for a task's status and priority: the one
 * mapping from the stored values to the glossary. StatusBadge, PriorityIcon
 * and the Board's columns read from here, and main may use it for
 * notifications and exports. Change a word here, not at a call site.
 */

/** Board order. */
export const TASK_STATUSES: readonly PlanningWorkItemStatus[] = [
  'backlog',
  'ready',
  'active',
  'blocked',
  'review',
  'done'
]

export const TASK_STATUS_LABELS: Record<PlanningWorkItemStatus, string> = {
  backlog: 'Backlog',
  ready: 'Ready',
  active: 'In progress',
  blocked: 'Blocked',
  review: 'In review',
  done: 'Done'
}

/** One line on what belongs in each status (the Board's column hints). */
export const TASK_STATUS_HINTS: Record<PlanningWorkItemStatus, string> = {
  backlog: 'Ideas and unrefined work',
  ready: 'Clear enough to start',
  active: 'Work currently underway',
  blocked: 'Waiting on a decision or dependency',
  review: 'Awaiting human verification',
  done: 'Completed outcomes'
}

/** Lowest first. */
export const TASK_PRIORITIES: readonly PlanningPriority[] = ['low', 'medium', 'high', 'critical']

export const TASK_PRIORITY_LABELS: Record<PlanningPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical'
}

export function taskStatusLabel(status: PlanningWorkItemStatus): string {
  return TASK_STATUS_LABELS[status] ?? status
}

export function taskPriorityLabel(priority: PlanningPriority): string {
  return TASK_PRIORITY_LABELS[priority] ?? priority
}

/** The estimate field's unit, short: "pts" or "h". */
export const ESTIMATE_UNIT_SHORT: Record<EstimateUnit, string> = { points: 'pts', hours: 'h' }

/** An estimate in words: "1 point", "3 hours", "2.5 points". */
export function formatEstimate(estimate: number, unit: EstimateUnit): string {
  const word = unit === 'hours' ? 'hour' : 'point'
  return `${estimate} ${word}${estimate === 1 ? '' : 's'}`
}
