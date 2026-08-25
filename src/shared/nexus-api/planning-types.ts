import type { AIProvider } from './ai-types'
import type { HarnessTask } from './harness-types'

// ─── Planning Types ─────────────────────────────────────────────────────────

export type PlanningGoalStatus = 'active' | 'achieved' | 'archived'
export type PlanningMilestoneStatus = 'planned' | 'active' | 'complete' | 'archived'
export type PlanningWorkItemStatus = 'backlog' | 'ready' | 'active' | 'blocked' | 'review' | 'done'

export interface PlanningStatusTransition {
  workItemId: string
  from: PlanningWorkItemStatus | null
  to: PlanningWorkItemStatus
  at: number
}

export interface PlanningWorkItemMetrics {
  leadTimeMs: number | null
  cycleTimeMs: number | null
  queueAgeMs: number
  blockedTimeMs: number
  completedAt: number | null
}

export interface PlanningAggregateMetrics {
  itemCount: number
  completedCount: number
  averageLeadTimeMs: number | null
  averageCycleTimeMs: number | null
  averageQueueAgeMs: number
  totalBlockedTimeMs: number
  throughput: Array<{ periodStart: number; count: number }>
}

export type PlanningReadinessState = 'pass' | 'fail' | 'warning'
export interface PlanningReadinessCheck {
  id:
    | 'acceptance-criteria'
    | 'blocked-or-stale'
    | 'workspace-review'
    | 'agent-questions'
    | 'git-state'
    | 'human-sign-off'
  label: string
  state: PlanningReadinessState
  detail: string
  evidence: string[]
}
export interface PlanningHumanSignOff {
  id: string
  label: string
  completed: boolean
}
export interface PlanningReadinessReport {
  milestoneId: string
  generatedAt: number
  checks: PlanningReadinessCheck[]
  signOffs: PlanningHumanSignOff[]
}
export type PlanningPriority = 'low' | 'medium' | 'high' | 'critical'
export type PlanningWorkItemOrigin = 'human' | 'ai-approved' | 'imported'

export interface PlanningGoal {
  id: string
  projectId: string
  title: string
  outcome: string
  status: PlanningGoalStatus
  createdAt: number
  updatedAt: number
}

export interface PlanningMilestone {
  id: string
  projectId: string
  goalId: string | null
  name: string
  outcome: string
  targetDate: string | null
  successCriteria: string[]
  status: PlanningMilestoneStatus
  createdAt: number
  updatedAt: number
}

export interface PlanningWorkItem {
  id: string
  projectId: string
  milestoneId: string | null
  title: string
  description: string
  status: PlanningWorkItemStatus
  priority: PlanningPriority
  labels: string[]
  acceptanceCriteria: string[]
  dependencyIds: string[]
  targetDate: string | null
  origin: PlanningWorkItemOrigin
  /** Set only by the later, explicit human-confirmed harness handoff flow. */
  linkedHarnessTaskId: string | null
  autoQueue: boolean
  createdAt: number
  updatedAt: number
}

export interface CreatePlanningGoalInput {
  title: string
  outcome?: string
}

export type UpdatePlanningGoalInput = Partial<Pick<PlanningGoal, 'title' | 'outcome' | 'status'>>

export interface CreatePlanningMilestoneInput {
  name: string
  outcome?: string
  goalId?: string | null
  targetDate?: string | null
  successCriteria?: string[]
}

export type UpdatePlanningMilestoneInput = Partial<
  Pick<
    PlanningMilestone,
    'name' | 'outcome' | 'goalId' | 'targetDate' | 'successCriteria' | 'status'
  >
>

export interface CreatePlanningWorkItemInput {
  title: string
  description?: string
  milestoneId?: string | null
  status?: PlanningWorkItemStatus
  priority?: PlanningPriority
  labels?: string[]
  acceptanceCriteria?: string[]
  dependencyIds?: string[]
  targetDate?: string | null
  autoQueue?: boolean
}

export type UpdatePlanningWorkItemInput = Partial<
  Pick<
    PlanningWorkItem,
    | 'title'
    | 'description'
    | 'milestoneId'
    | 'status'
    | 'priority'
    | 'labels'
    | 'acceptanceCriteria'
    | 'dependencyIds'
    | 'targetDate'
    | 'autoQueue'
  >
>

/** Optional per-project, per-column WIP limits for the Kanban board. Advisory only — never enforced as a hard gate. */
export type PlanningWipLimits = Partial<Record<PlanningWorkItemStatus, number>>

/** The filter criteria captured by a named, project-scoped board preset. */
export interface PlanningBoardFilterCriteria {
  query: string
  priority: PlanningPriority | 'all'
  milestoneId: string
}

export interface PlanningBoardPreset {
  id: string
  projectId: string
  name: string
  criteria: PlanningBoardFilterCriteria
  createdAt: number
  updatedAt: number
}

export interface CreatePlanningBoardPresetInput {
  name: string
  criteria: PlanningBoardFilterCriteria
}

export type UpdatePlanningBoardPresetInput = Partial<Pick<PlanningBoardPreset, 'name' | 'criteria'>>

export type PlanningDecisionOrigin = 'human' | 'ai-approved'

export interface PlanningDecision {
  id: string
  projectId: string
  title: string
  context: string
  decision: string
  alternativesConsidered: string
  consequences: string
  date: string
  linkedWorkItemIds: string[]
  origin: PlanningDecisionOrigin
  createdAt: number
  updatedAt: number
}

export interface CreatePlanningDecisionInput {
  title: string
  context?: string
  decision: string
  alternativesConsidered?: string
  consequences?: string
  date?: string
  linkedWorkItemIds?: string[]
}

export type UpdatePlanningDecisionInput = Partial<
  Pick<
    PlanningDecision,
    | 'title'
    | 'context'
    | 'decision'
    | 'alternativesConsidered'
    | 'consequences'
    | 'date'
    | 'linkedWorkItemIds'
  >
>

export interface AIDecisionDraft {
  schemaVersion: 1
  promptVersion: 1
  draftId: string
  projectId: string
  generatedAt: string
  provider: AIProvider
  model: string
  title: string
  context: string
  decision: string
  alternativesConsidered: string
  consequences: string
  date: string
  linkedWorkItemIds: string[]
  rationale: string
  evidence: string[]
  assumptions: string[]
  warnings: string[]
}

export interface AIDecisionApproval {
  title: string
  context: string
  decision: string
  alternativesConsidered: string
  consequences: string
  date: string
  linkedWorkItemIds: string[]
}

/** Result of an explicit human-approved planning-to-harness handoff. */
export interface PlanningHarnessHandoff {
  workItem: PlanningWorkItem
  task: HarnessTask
}

/** Result of a human queue-management action that may also update linked planning work. */
export interface HarnessTaskPlanningUpdate {
  task: HarnessTask
  workItem: PlanningWorkItem | null
}

export interface AIPlanningSuggestion {
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string[]
  rationale: string
  evidence: string[]
}

export interface AIPlanningDraft {
  schemaVersion: 1
  promptVersion: 1
  projectId: string
  goalId: string
  generatedAt: string
  provider: AIProvider
  model: string
  summary: string
  assumptions: string[]
  warnings: string[]
  suggestions: AIPlanningSuggestion[]
}

export interface AIPlanningSuggestionApproval {
  suggestionIndex: number
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string[]
}

/** Counts of the bounded Nexus database records supplied to an AI next-task draft. */
export interface AINextTasksEvidenceSummary {
  goals: number
  milestones: number
  workItems: number
  watchEvents: number
  gitCommits: number
  harnessEvents: number
  windowDays: number
}

/** A persisted, read-only AI proposal. Nothing is added to planning until human approval. */
export interface AINextTasksDraft {
  schemaVersion: 1
  promptVersion: 1
  draftId: string
  projectId: string
  generatedAt: string
  provider: AIProvider
  model: string
  summary: string
  assumptions: string[]
  warnings: string[]
  evidenceSummary: AINextTasksEvidenceSummary
  suggestions: AIPlanningSuggestion[]
}

/** Human-edited selection from a persisted next-task draft. */
export interface AINextTaskApproval {
  suggestionIndex: number
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string[]
  milestoneId: string | null
  status: 'backlog' | 'ready'
}

export interface AIProjectBriefAction {
  id: string
  title: string
  rationale: string
  evidence: string[]
  reviewStatus: 'pending' | 'approved' | 'rejected'
  reviewNotes: string
}

export interface AIProjectBrief {
  schemaVersion: 1
  promptVersion: 1
  projectId: string
  generatedAt: string
  provider: AIProvider
  model: string
  health: 'on-track' | 'at-risk' | 'blocked'
  headline: string
  summary: string
  nextActions: AIProjectBriefAction[]
  risks: string[]
  assumptions: string[]
  warnings: string[]
}

export type KnowledgeItemStatus = 'accepted' | 'needs-review' | 'rejected'

export interface ProjectKnowledgeDocument {
  id: string
  projectId: string
  relativePath: string
  extension: string
  title: string
  content: string
  sizeBytes: number
  modifiedAt: number
  indexedAt: number
  status: KnowledgeItemStatus
  feedback: string
}

export interface ProjectKnowledgeFolder {
  projectId: string
  path: string
  addedAt: number
}

export interface ProjectKnowledgeState {
  documents: ProjectKnowledgeDocument[]
  folders: ProjectKnowledgeFolder[]
  lastScanAt: number | null
  summary: AIProjectBrief | null
}

export interface ProjectKnowledgeScanResult {
  scanned: number
  indexed: number
  skipped: number
  errors: string[]
}

export interface ProjectKnowledgeIgnore {
  projectId: string
  relativePath: string
  ignoredAt: number
}

/** A user-approved external folder containing Codex, Claude, or other agent transcripts. */
export interface AgentConversationSource {
  projectId: string
  path: string
  addedAt: number
  lastImportedAt: number | null
}

/** A normalized, read-only import of one external agent-session file. */
export interface AgentConversation {
  id: string
  projectId: string
  sourcePath: string
  sourceFile: string
  provider: 'codex' | 'claude' | 'other'
  title: string
  content: string
  messageCount: number
  modifiedAt: number
  importedAt: number
}

export interface AgentConversationImportResult {
  scanned: number
  imported: number
  skipped: number
  errors: string[]
}

/** Editable system prompt used when Nexus generates an imported-agent handoff report. */
export const DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT = [
  'Prepare a concise engineering handoff report from the supplied imported agent conversations.',
  'Return the report as clear plain text or Markdown. Use headings and bullet points where useful.'
].join('\n\n')

export interface AgentConversationReport {
  /** Stable database identity. Older reports may not have one until regenerated. */
  reportId?: string
  projectId: string
  generatedAt: string
  provider: AIProvider
  model: string
  sourceConversationCount: number
  summary: string
  decisions: string[]
  openQuestions: string[]
  suggestedTasks: string[]
  warnings: string[]
}

export interface AgentConversationReportAnnotation {
  id: string
  reportId: string
  projectId: string
  createdAt: string
  text: string
  aiResponse: string | null
}

export interface AgentConversationReportHistory {
  report: AgentConversationReport
  annotations: AgentConversationReportAnnotation[]
}

export interface AgentConversationState {
  sources: AgentConversationSource[]
  conversations: AgentConversation[]
  lastImportedAt: number | null
  latestReport: AgentConversationReport | null
  reportHistory: AgentConversationReportHistory[]
}

export interface AIWorkItemImprovement {
  schemaVersion: 1
  promptVersion: 1
  projectId: string
  workItemId: string
  generatedAt: string
  provider: AIProvider
  model: string
  title: string
  description: string
  priority: PlanningPriority
  acceptanceCriteria: string[]
  rationale: string
  assumptions: string[]
  warnings: string[]
}
