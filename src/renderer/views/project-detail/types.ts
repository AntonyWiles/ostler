import { HarnessTask, PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'

export const PROJECT_TASK_STATUSES: { value: PlanningWorkItemStatus; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'ready', label: 'Ready' },
  { value: 'active', label: 'Active' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'review', label: 'Review' },
  { value: 'done', label: 'Done' }
]

export type HarnessTaskStage = 'queued' | 'starting' | 'claimed' | 'complete' | 'cancelled'

export const HARNESS_TASK_FILTERS: { value: HarnessTaskStage | 'all'; label: string }[] = [
  { value: 'all', label: 'Open' },
  { value: 'queued', label: 'Queued' },
  { value: 'starting', label: 'Starting' },
  { value: 'claimed', label: 'In progress' },
  { value: 'complete', label: 'Complete' },
  { value: 'cancelled', label: 'Cancelled' }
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

export type ProjectDetailTab = 'overview' | 'code' | 'library'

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
