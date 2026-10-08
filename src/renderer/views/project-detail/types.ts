import { HarnessTask, PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'
import { TASK_STATUSES, TASK_STATUS_LABELS } from '@shared/task-labels'
import { t } from '@shared/i18n'

/** Status choices, in Board order, with the shared words (src/shared/task-labels.ts). */
export const PROJECT_TASK_STATUSES: { value: PlanningWorkItemStatus; label: string }[] =
  TASK_STATUSES.map((value) => ({ value, label: TASK_STATUS_LABELS[value] }))

export type HarnessTaskStage = 'queued' | 'starting' | 'claimed' | 'complete' | 'cancelled'

export const HARNESS_TASK_FILTERS: { value: HarnessTaskStage | 'all'; label: string }[] = [
  {
    value: 'all',
    get label() {
      return t('projects:types.open')
    }
  },
  {
    value: 'queued',
    get label() {
      return t('projects:types.queued')
    }
  },
  {
    value: 'starting',
    get label() {
      return t('projects:types.starting')
    }
  },
  {
    value: 'claimed',
    get label() {
      return t('projects:types.progress')
    }
  },
  {
    value: 'complete',
    get label() {
      return t('projects:types.complete')
    }
  },
  {
    value: 'cancelled',
    get label() {
      return t('projects:types.cancelled')
    }
  }
]

export interface NextTaskReviewItem {
  suggestionIndex: number
  included: boolean
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string
  milestoneId: string
  status: 'backlog' | 'ready'
  /** Proposed attachments the human left ticked; starts as the draft's proposal. */
  attachments: string[]
}

export function getHarnessTaskStage(task: HarnessTask): HarnessTaskStage {
  if (task.status === 'cancelled') return 'cancelled'
  if (task.status === 'complete') return 'complete'
  if (task.status === 'claimed') return 'claimed'
  return task.reservedBy ? 'starting' : 'queued'
}

export interface CodeWorkspaceRoot {
  label: string
  path: string
}

export type AgentTaskMenuState = {
  kind: 'planning' | 'execution'
  id: string
  x: number
  y: number
} | null

export type ConversationReportContextMenuState = {
  reportId: string
  x: number
  y: number
} | null
