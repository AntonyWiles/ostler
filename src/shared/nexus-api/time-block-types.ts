import type { PlanningWorkItemStatus } from './planning-types'

// ─── Time blocks (N3.4a, decision N28) ──────────────────────────────────────

/**
 * Time put aside for a task: a local date and a wall-clock start and length,
 * so a 09:00 block stays at 09:00 across a clock change. A plan, never a time
 * entry (R2.3). Personal planning: it does not travel in the project file.
 */
export interface TimeBlock {
  id: string
  projectId: string
  workItemId: string
  /** The person's local date, `YYYY-MM-DD`. */
  date: string
  /** Minutes after local midnight, 0 to 1425. */
  startMinute: number
  /** 15 to 1440; never past midnight. */
  lengthMinutes: number
  createdAt: number
  /** The task's title and status when read, so a block draws without another call. */
  title: string
  status: PlanningWorkItemStatus
}

/** Blocks from `from` to `to` (inclusive, `YYYY-MM-DD`), in one query. */
export interface TimeBlocksQuery {
  from: string
  to: string
  /** Only this project's blocks; leave out for every enabled project. */
  projectId?: string
  /** Only this task's blocks. */
  workItemId?: string
}

export interface CreateTimeBlockInput {
  workItemId: string
  date: string
  startMinute: number
  /** Leave out for the task's estimate in hours (else an hour), cut at midnight. */
  lengthMinutes?: number
}

export interface UpdateTimeBlockInput {
  date?: string
  startMinute?: number
  lengthMinutes?: number
}
