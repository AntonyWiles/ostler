import type { PlanningWorkItemStatus } from '@shared/nexus-api'
import { TASK_STATUSES, TASK_STATUS_HINTS, TASK_STATUS_LABELS } from '@shared/task-labels'

/** The Board's columns, in order. Words come from src/shared/task-labels.ts. */
export const COLUMNS: { status: PlanningWorkItemStatus; label: string; hint: string }[] =
  TASK_STATUSES.map((status) => ({
    status,
    label: TASK_STATUS_LABELS[status],
    hint: TASK_STATUS_HINTS[status]
  }))
