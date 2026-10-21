import type { PlanningColumnSettings, PlanningWorkItemStatus } from '@shared/ostler-api'
import { isStatusHidden } from '@shared/board-columns'
import { TASK_STATUSES, TASK_STATUS_HINTS, taskStatusLabel } from '@shared/task-labels'

export interface BoardColumn {
  status: PlanningWorkItemStatus
  label: string
  hint: string
}

/**
 * A project's Board columns, in order, with its own words (R2.4, D34). A
 * hidden column is left out, unless a live task is in it (`occupied`): a
 * task never disappears from the Board.
 */
export function boardColumns(
  columns?: PlanningColumnSettings | null,
  occupied?: (status: PlanningWorkItemStatus) => boolean
): BoardColumn[] {
  return TASK_STATUSES.filter(
    (status) => !isStatusHidden(status, columns) || (occupied?.(status) ?? false)
  ).map((status) => ({
    status,
    label: taskStatusLabel(status, columns),
    hint: TASK_STATUS_HINTS[status]
  }))
}

/** The standard columns: every status, the standard words. */
export const COLUMNS: BoardColumn[] = boardColumns()
