import type { PlanningWorkItemStatus } from '@shared/nexus-api'

/** The Board's columns, in order. */
export const COLUMNS: { status: PlanningWorkItemStatus; label: string; hint: string }[] = [
  { status: 'backlog', label: 'Backlog', hint: 'Ideas and unrefined work' },
  { status: 'ready', label: 'Ready', hint: 'Clear enough to start' },
  { status: 'active', label: 'Active', hint: 'Work currently underway' },
  { status: 'blocked', label: 'Blocked', hint: 'Waiting on a decision or dependency' },
  { status: 'review', label: 'Review', hint: 'Awaiting human verification' },
  { status: 'done', label: 'Done', hint: 'Completed outcomes' }
]
