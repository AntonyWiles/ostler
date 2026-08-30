import type {
  AIConnectionTest,
  AIConversation,
  AIStreamChunk,
  ImprovementReview,
  ImprovementTaskDraft,
  SessionTranscriptEntry
} from './ai-types'
import type {
  CodeCommandOutputEvent,
  CodeDirEntry,
  DatabaseStats,
  ProjectStateUpdate,
  Result
} from './common-types'
import type { NexusConfig, NexusConfigUpdate, NexusNotification } from './config-types'
import type {
  HarnessMergeReviewWorkspace,
  HumanControlConflict,
  HumanControlReconciliation,
  HarnessProjectState,
  HarnessQuestion,
  HarnessRecoveryRecord,
  HarnessReport,
  HarnessSession,
  HarnessSessionBranchComparison,
  HarnessSessionDiff,
  HarnessSnapshot,
  HarnessTask,
  NexusWorkspaceComparison,
  ProjectAutoDispatchConfig,
  ProjectDriftOverview
} from './harness-types'
import type {
  AIDecisionApproval,
  AIDecisionDraft,
  AgentConversationImportResult,
  AgentConversationReport,
  AgentConversationReportAnnotation,
  AgentConversationState,
  AIMasterPlanApproval,
  AIMasterPlanDraft,
  AINextTaskApproval,
  AINextTasksDraft,
  AIPlanningDraft,
  AIPlanningSuggestionApproval,
  AIProjectBrief,
  AITaskSplitApproval,
  AITaskSplitDraft,
  AIWorkItemImprovement,
  CreatePlanningDecisionInput,
  CreatePlanningBoardPresetInput,
  CreatePlanningGoalInput,
  CreatePlanningMilestoneInput,
  CreatePlanningWorkItemInput,
  HarnessTaskPlanningUpdate,
  KnowledgeItemStatus,
  PlanningBlocker,
  PlanningBlockerWithWorkItem,
  PlanningDecision,
  PlanningAggregateMetrics,
  PlanningStatusTransition,
  PlanningBoardPreset,
  PlanningGoal,
  PlanningHarnessHandoff,
  PlanningMilestone,
  PlanningPriority,
  PlanningReadinessReport,
  PlanningWipLimits,
  PlanningWorkItem,
  PlanningWorkItemMetrics,
  PlanningWorkItemStatus,
  TaskReview,
  ProjectKnowledgeDocument,
  ProjectKnowledgeIgnore,
  ProjectKnowledgeScanResult,
  ProjectKnowledgeState,
  TaskStatusReviewDraft,
  UpdatePlanningDecisionInput,
  UpdatePlanningBoardPresetInput,
  UpdatePlanningGoalInput,
  UpdatePlanningMilestoneInput,
  UpdatePlanningWorkItemInput
} from './planning-types'
import type {
  EventQuery,
  EventStats,
  ExportOptions,
  GitBranchGraph,
  GitCommit,
  GitProjectState,
  ProjectRemoval,
  WatchedProject,
  WatcherStatus,
  WatchEvent
} from './project-types'

// ─── IPC Channel Names ─────────────────────────────────────────────────────

export const IPC_CHANNELS = {
  // Projects
  GET_PROJECTS: 'nexus:get-projects',
  ADD_PROJECT: 'nexus:add-project',
  REMOVE_PROJECT: 'nexus:remove-project',
  UPDATE_PROJECT: 'nexus:update-project',
  BROWSE_FOR_FOLDER: 'nexus:browse-for-folder',

  // Watcher
  GET_WATCHER_STATUS: 'nexus:get-watcher-status',
  PAUSE_WATCHER: 'nexus:pause-watcher',
  RESUME_WATCHER: 'nexus:resume-watcher',

  // Events
  GET_RECENT_EVENTS: 'nexus:get-recent-events',
  GET_EVENT_STATS: 'nexus:get-event-stats',
  EXPORT_EVENTS: 'nexus:export-events',

  // Git
  GET_GIT_STATE: 'nexus:get-git-state',
  GET_GIT_LOG: 'nexus:get-git-log',
  GET_GIT_FILE_DIFF: 'nexus:get-git-file-diff',
  GET_GIT_BRANCH_GRAPH: 'nexus:get-git-branch-graph',

  // Harness
  GET_HARNESS_STATE: 'nexus:get-harness-state',
  HARNESS_START_SESSION: 'nexus:harness-start-session',
  HARNESS_START_TASK_SESSION: 'nexus:harness-start-task-session',
  HARNESS_START_EMBEDDED_SESSION: 'nexus:harness-start-embedded-session',
  HARNESS_UPDATE_SESSION: 'nexus:harness-update-session',
  HARNESS_ADD_TASK: 'nexus:harness-add-task',
  HARNESS_UPDATE_TASK: 'nexus:harness-update-task',
  HARNESS_SET_FILE_PRESENCE: 'nexus:harness-set-file-presence',
  HARNESS_CREATE_SNAPSHOT: 'nexus:harness-create-snapshot',
  HARNESS_RESTORE_SNAPSHOT: 'nexus:harness-restore-snapshot',
  GET_HARNESS_REPORT: 'nexus:get-harness-report',
  EXPORT_HARNESS_REPORT: 'nexus:export-harness-report',
  HARNESS_ANSWER_QUESTION: 'nexus:harness-answer-question',
  HARNESS_REGENERATE_TOKEN: 'nexus:harness-regenerate-token',
  AUTOMATION_GENERATE_TOKEN: 'nexus:automation-generate-token',
  AUTOMATION_REVOKE_TOKEN: 'nexus:automation-revoke-token',
  HARNESS_FORCE_RELEASE_TASK: 'nexus:harness-force-release-task',
  HARNESS_CANCEL_TASK: 'nexus:harness-cancel-task',
  HARNESS_REORDER_TASKS: 'nexus:harness-reorder-tasks',
  HARNESS_SET_TASK_PRIORITY: 'nexus:harness-set-task-priority',
  HARNESS_SET_TASK_AUTO_CONTINUE: 'nexus:harness-set-task-auto-continue',
  HARNESS_FORCE_END_SESSION: 'nexus:harness-force-end-session',
  HARNESS_FORCE_CLEAR_FILE: 'nexus:harness-force-clear-file',
  HARNESS_GET_SESSION_DIFF: 'nexus:harness-get-session-diff',
  HARNESS_GET_SESSION_BRANCH_COMPARISON: 'nexus:harness-get-session-branch-comparison',
  HARNESS_GET_WORKSPACE_COMPARISON: 'nexus:harness-get-workspace-comparison',
  HARNESS_GET_PROJECT_DRIFT: 'nexus:harness-get-project-drift',
  HARNESS_CHECK_SESSION_DRIFT_CONFLICTS: 'nexus:harness-check-session-drift-conflicts',
  HARNESS_IMPORT_HUMAN_CHECKOUT: 'nexus:harness-import-human-checkout',
  HARNESS_GET_HUMAN_RECONCILIATION: 'nexus:harness-get-human-reconciliation',
  HARNESS_PREPARE_HUMAN_RECONCILIATION: 'nexus:harness-prepare-human-reconciliation',
  HARNESS_READ_HUMAN_CONFLICT: 'nexus:harness-read-human-conflict',
  HARNESS_WRITE_HUMAN_RESOLUTION: 'nexus:harness-write-human-resolution',
  HARNESS_ACCEPT_HUMAN_CONFLICT_SIDE: 'nexus:harness-accept-human-conflict-side',
  HARNESS_MARK_HUMAN_CONFLICT_RESOLVED: 'nexus:harness-mark-human-conflict-resolved',
  HARNESS_APPLY_HUMAN_RECONCILIATION: 'nexus:harness-apply-human-reconciliation',
  HARNESS_DISCARD_HUMAN_RECONCILIATION: 'nexus:harness-discard-human-reconciliation',
  HARNESS_MERGE_SESSION_WORKSPACE: 'nexus:harness-merge-session-workspace',
  HARNESS_DISCARD_SESSION_WORKSPACE: 'nexus:harness-discard-session-workspace',
  HARNESS_PREPARE_MERGE_REVIEW: 'nexus:harness-prepare-merge-review',
  GET_PROJECT_AUTO_DISPATCH_CONFIG: 'nexus:get-project-auto-dispatch-config',
  UPDATE_PROJECT_AUTO_DISPATCH_CONFIG: 'nexus:update-project-auto-dispatch-config',
  HARNESS_SET_TASK_HOLD: 'nexus:harness-set-task-hold',
  HARNESS_GET_SESSION_TRANSCRIPT: 'nexus:harness-get-session-transcript',

  // AI Chat
  SEND_MESSAGE: 'nexus:send-message',
  GET_CONVERSATIONS: 'nexus:get-conversations',
  GET_CONVERSATION: 'nexus:get-conversation',
  CREATE_CONVERSATION: 'nexus:create-conversation',
  DELETE_CONVERSATION: 'nexus:delete-conversation',
  SAVE_PROJECT_STATUS_NOTE: 'nexus:save-project-status-note',
  TEST_AI_CONNECTION: 'nexus:test-ai-connection',
  GET_IMPROVEMENT_REVIEW: 'nexus:get-improvement-review',
  REFRESH_IMPROVEMENT_REVIEW: 'nexus:refresh-improvement-review',
  ANNOTATE_IMPROVEMENT_SUGGESTION: 'nexus:annotate-improvement-suggestion',
  PREPARE_IMPROVEMENT_TASK_DRAFT: 'nexus:prepare-improvement-task-draft',

  // Planning
  GET_PLANNING_GOALS: 'nexus:get-planning-goals',
  CREATE_PLANNING_GOAL: 'nexus:create-planning-goal',
  UPDATE_PLANNING_GOAL: 'nexus:update-planning-goal',
  GET_PLANNING_MILESTONES: 'nexus:get-planning-milestones',
  CREATE_PLANNING_MILESTONE: 'nexus:create-planning-milestone',
  UPDATE_PLANNING_MILESTONE: 'nexus:update-planning-milestone',
  GET_PLANNING_WORK_ITEMS: 'nexus:get-planning-work-items',
  GET_PLANNING_STATUS_TRANSITIONS: 'nexus:get-planning-status-transitions',
  GET_PLANNING_WORK_ITEM_METRICS: 'nexus:get-planning-work-item-metrics',
  GET_PLANNING_MILESTONE_METRICS: 'nexus:get-planning-milestone-metrics',
  GET_PLANNING_READINESS: 'nexus:get-planning-readiness',
  GET_PLANNING_PROJECT_METRICS: 'nexus:get-planning-project-metrics',
  CREATE_PLANNING_WORK_ITEM: 'nexus:create-planning-work-item',
  UPDATE_PLANNING_WORK_ITEM: 'nexus:update-planning-work-item',
  DELETE_PLANNING_WORK_ITEM: 'nexus:delete-planning-work-item',
  GET_PLANNING_DECISIONS: 'nexus:get-planning-decisions',
  CREATE_PLANNING_DECISION: 'nexus:create-planning-decision',
  UPDATE_PLANNING_DECISION: 'nexus:update-planning-decision',
  DELETE_PLANNING_DECISION: 'nexus:delete-planning-decision',
  GET_PLANNING_WIP_LIMITS: 'nexus:get-planning-wip-limits',
  SET_PLANNING_WIP_LIMIT: 'nexus:set-planning-wip-limit',
  GET_PLANNING_BOARD_PRESETS: 'nexus:get-planning-board-presets',
  CREATE_PLANNING_BOARD_PRESET: 'nexus:create-planning-board-preset',
  UPDATE_PLANNING_BOARD_PRESET: 'nexus:update-planning-board-preset',
  DELETE_PLANNING_BOARD_PRESET: 'nexus:delete-planning-board-preset',
  QUEUE_PLANNING_WORK_ITEM: 'nexus:queue-planning-work-item',
  GET_PLANNING_AGENT_HANDOFF: 'nexus:get-planning-agent-handoff',
  BREAK_DOWN_PLANNING_GOAL: 'nexus:break-down-planning-goal',
  APPROVE_AI_PLANNING_DRAFT: 'nexus:approve-ai-planning-draft',
  GENERATE_AI_NEXT_TASKS: 'nexus:generate-ai-next-tasks',
  APPROVE_AI_NEXT_TASKS: 'nexus:approve-ai-next-tasks',
  GENERATE_AI_PROJECT_BRIEF: 'nexus:generate-ai-project-brief',
  GET_AI_PROJECT_BRIEF: 'nexus:get-ai-project-brief',
  REVIEW_AI_PROJECT_BRIEF_ACTION: 'nexus:review-ai-project-brief-action',
  REGENERATE_AI_PROJECT_BRIEF_ACTION: 'nexus:regenerate-ai-project-brief-action',
  RECORD_AI_PROJECT_BRIEF_ACTION_CREATION: 'nexus:record-ai-project-brief-action-creation',
  UNDO_AI_PROJECT_BRIEF_ACTION_CREATION: 'nexus:undo-ai-project-brief-action-creation',
  GET_PROJECT_KNOWLEDGE: 'nexus:get-project-knowledge',
  ADD_PROJECT_KNOWLEDGE_FOLDER: 'nexus:add-project-knowledge-folder',
  REMOVE_PROJECT_KNOWLEDGE_FOLDER: 'nexus:remove-project-knowledge-folder',
  CLEAR_PROJECT_KNOWLEDGE: 'nexus:clear-project-knowledge',
  UPDATE_PROJECT_KNOWLEDGE: 'nexus:update-project-knowledge',
  GENERATE_KNOWLEDGE_PROMPT: 'nexus:generate-knowledge-prompt',
  REGENERATE_PROJECT_KNOWLEDGE: 'nexus:regenerate-project-knowledge',
  GET_PROJECT_KNOWLEDGE_IGNORES: 'nexus:get-project-knowledge-ignores',
  IGNORE_PROJECT_KNOWLEDGE_FILE: 'nexus:ignore-project-knowledge-file',
  RESTORE_PROJECT_KNOWLEDGE_FILE: 'nexus:restore-project-knowledge-file',
  GET_AGENT_CONVERSATIONS: 'nexus:get-agent-conversations',
  ADD_AGENT_CONVERSATION_SOURCE: 'nexus:add-agent-conversation-source',
  REMOVE_AGENT_CONVERSATION_SOURCE: 'nexus:remove-agent-conversation-source',
  IMPORT_AGENT_CONVERSATIONS: 'nexus:import-agent-conversations',
  GENERATE_AGENT_CONVERSATION_REPORT: 'nexus:generate-agent-conversation-report',
  DELETE_AGENT_CONVERSATION_REPORT: 'nexus:delete-agent-conversation-report',
  EXPORT_AGENT_CONVERSATION_REPORT: 'nexus:export-agent-conversation-report',
  ANNOTATE_AGENT_CONVERSATION_REPORT: 'nexus:annotate-agent-conversation-report',
  IMPROVE_PLANNING_WORK_ITEM: 'nexus:improve-planning-work-item',
  DRAFT_AI_DECISION: 'nexus:draft-ai-decision',
  APPROVE_AI_DECISION: 'nexus:approve-ai-decision',

  // Agent Plan & Split workflow
  GENERATE_AI_MASTER_PLAN: 'nexus:generate-ai-master-plan',
  APPROVE_AI_MASTER_PLAN: 'nexus:approve-ai-master-plan',
  GENERATE_AI_TASK_SPLIT: 'nexus:generate-ai-task-split',
  CREATE_AGENT_PLAN_TASKS: 'nexus:create-agent-plan-tasks',
  LIST_OPEN_BLOCKERS: 'nexus:list-open-blockers',
  REPORT_BLOCKER: 'nexus:report-blocker',
  RESOLVE_BLOCKER: 'nexus:resolve-blocker',
  REVIEW_TASK_STATUS: 'nexus:review-task-status',
  ACCEPT_TASK_STATUS_REVIEW: 'nexus:accept-task-status-review',

  // AI Task Review
  TASK_REVIEW_GET: 'nexus:task-review-get',
  TASK_REVIEW_REFRESH: 'nexus:task-review-refresh',
  TASK_REVIEW_ANNOTATE: 'nexus:task-review-annotate',
  TASK_REVIEW_ACCEPT: 'nexus:task-review-accept',
  TASK_REVIEW_DISMISS: 'nexus:task-review-dismiss',
  TASK_REVIEW_RESOLVE: 'nexus:task-review-resolve',

  // Config
  GET_CONFIG: 'nexus:get-config',
  UPDATE_CONFIG: 'nexus:update-config',

  // System
  OPEN_IN_EXPLORER: 'nexus:open-in-explorer',
  OPEN_CHECKOUT: 'nexus:open-checkout',
  COPY_TEXT: 'nexus:copy-text',
  GET_DATABASE_STATS: 'nexus:get-database-stats',
  PRUNE_DATABASE: 'nexus:prune-database',

  // Code workspace (embedded file browser/editor/command runner)
  CODE_LIST_DIRECTORY: 'nexus:code-list-directory',
  CODE_READ_FILE: 'nexus:code-read-file',
  CODE_WRITE_FILE: 'nexus:code-write-file',
  CODE_RUN_COMMAND: 'nexus:code-run-command',
  CODE_CANCEL_COMMAND: 'nexus:code-cancel-command',

  // Subscriptions (main → renderer events)
  ON_WATCH_EVENT: 'nexus:on-watch-event',
  ON_AI_STREAM_CHUNK: 'nexus:on-ai-stream-chunk',
  ON_PROJECT_STATE_CHANGE: 'nexus:on-project-state-change',
  ON_NOTIFICATION: 'nexus:on-notification',
  ON_CODE_COMMAND_OUTPUT: 'nexus:on-code-command-output'
} as const

// ─── NexusAPI Interface (exposed via contextBridge) ─────────────────────────

/**
 * The complete API surface exposed to the renderer via contextBridge.
 * Every method returns Result<T> — never throws across the IPC bridge.
 */
export interface NexusAPI {
  // --- Projects ---
  getProjects(): Promise<Result<WatchedProject[]>>
  addProject(path: string, name: string): Promise<Result<WatchedProject>>
  removeProject(id: string): Promise<Result<ProjectRemoval>>
  updateProject(id: string, updates: Partial<WatchedProject>): Promise<Result<WatchedProject>>
  browseForFolder(): Promise<Result<string | null>>

  // --- Watcher ---
  getWatcherStatus(): Promise<Result<WatcherStatus>>
  pauseWatcher(projectId: string): Promise<Result<void>>
  resumeWatcher(projectId: string): Promise<Result<void>>

  // --- Events ---
  getRecentEvents(options: EventQuery): Promise<Result<WatchEvent[]>>
  getEventStats(projectId: string, windowMs: number): Promise<Result<EventStats>>
  exportEvents(options: ExportOptions): Promise<Result<string>>

  // --- Git ---
  getGitState(projectId: string): Promise<Result<GitProjectState>>
  getGitLog(projectId: string, limit: number): Promise<Result<GitCommit[]>>
  getGitFileDiff(
    projectId: string,
    commitHash: string,
    filePath: string
  ): Promise<Result<string | null>>
  getGitBranchGraph(projectId: string, maxCount: number): Promise<Result<GitBranchGraph>>

  // --- Harness ---
  getHarnessState(projectId: string): Promise<Result<HarnessProjectState>>
  startHarnessSession(
    projectId: string,
    title: string,
    overview: string
  ): Promise<Result<HarnessSession>>
  /** Starts a sandboxed session and atomically claims the selected queued task. */
  startHarnessTaskSession(projectId: string, taskId: string): Promise<Result<HarnessSession>>
  /**
   * Manual trigger for a Nexus-managed embedded (opencode-backed) session:
   * provisions a slot exactly like `startHarnessTaskSession`, then starts a
   * headless opencode process inside it instead of waiting for an external
   * agent to connect. Additive - never replaces `startHarnessTaskSession`.
   */
  startHarnessEmbeddedSession(projectId: string, taskId: string): Promise<Result<HarnessSession>>
  updateHarnessSession(
    projectId: string,
    sessionId: string,
    note: string,
    done: boolean
  ): Promise<Result<HarnessSession>>
  addHarnessTask(
    projectId: string,
    title: string,
    details: string,
    priority?: PlanningPriority
  ): Promise<Result<HarnessTask>>
  updateHarnessTask(
    projectId: string,
    taskId: string,
    action: 'claim' | 'release' | 'complete',
    sessionId: string
  ): Promise<Result<HarnessTask>>
  setHarnessFilePresence(
    projectId: string,
    relativePath: string,
    sessionId: string,
    type: 'checkout' | 'lock' | 'clear'
  ): Promise<Result<void>>
  createHarnessSnapshot(projectId: string, relativePath: string): Promise<Result<HarnessSnapshot>>
  restoreHarnessSnapshot(
    projectId: string,
    snapshotId: string,
    confirmed: boolean
  ): Promise<Result<HarnessRecoveryRecord>>
  getHarnessReport(projectId: string): Promise<Result<HarnessReport>>
  exportHarnessReport(projectId: string, format: 'json' | 'markdown'): Promise<Result<string>>
  answerHarnessQuestion(
    projectId: string,
    questionId: string,
    answer: string
  ): Promise<Result<HarnessQuestion>>
  regenerateHarnessToken(projectId: string): Promise<Result<WatchedProject>>
  generateAutomationToken(projectId: string): Promise<Result<WatchedProject>>
  revokeAutomationToken(projectId: string): Promise<Result<WatchedProject>>
  forceReleaseHarnessTask(projectId: string, taskId: string): Promise<Result<HarnessTask>>
  cancelHarnessTask(projectId: string, taskId: string): Promise<Result<HarnessTaskPlanningUpdate>>
  reorderHarnessTasks(projectId: string, orderedTaskIds: string[]): Promise<Result<HarnessTask[]>>
  setHarnessTaskPriority(
    projectId: string,
    taskId: string,
    priority: PlanningPriority
  ): Promise<Result<HarnessTaskPlanningUpdate>>
  setHarnessTaskAutoContinue(
    projectId: string,
    taskId: string,
    enabled: boolean
  ): Promise<Result<HarnessTaskPlanningUpdate>>
  forceEndHarnessSession(projectId: string, sessionId: string): Promise<Result<HarnessSession>>
  /** Read-only: what a session's branch would bring in if merged, diffed against the merge-base. */
  getHarnessSessionDiff(projectId: string, sessionId: string): Promise<Result<HarnessSessionDiff>>
  /**
   * Read-only: ahead/behind counts for a finished session's branch against the
   * project's default branch, plus copyable-only diff/PR command text. Nexus
   * never executes `fetchCommand`/`diffCommand`/`prCommand` - only the human does.
   */
  getHarnessSessionBranchComparison(
    projectId: string,
    sessionId: string
  ): Promise<Result<HarnessSessionBranchComparison>>
  getHarnessWorkspaceComparison(projectId: string): Promise<Result<NexusWorkspaceComparison>>
  /** Read-only: drift of every worktree Nexus manages for this project from its default branch. */
  getProjectDriftOverview(projectId: string): Promise<Result<ProjectDriftOverview>>
  /** On-demand, read-only: files that would conflict if a session's branch were merged now. */
  checkSessionDriftConflicts(
    projectId: string,
    sessionId: string
  ): Promise<Result<{ conflictFiles: string[] }>>
  /** Human-confirmed: imports committed human work into private Nexus control. */
  importHarnessHumanCheckout(projectId: string): Promise<Result<NexusWorkspaceComparison>>
  getHumanControlReconciliation(projectId: string): Promise<Result<HumanControlReconciliation>>
  prepareHumanControlReconciliation(projectId: string): Promise<Result<HumanControlReconciliation>>
  readHumanControlConflict(
    projectId: string,
    relativePath: string
  ): Promise<Result<HumanControlConflict>>
  writeHumanControlResolution(
    projectId: string,
    relativePath: string,
    content: string
  ): Promise<Result<HumanControlReconciliation>>
  acceptHumanControlConflictSide(
    projectId: string,
    relativePath: string,
    side: 'human' | 'nexus' | 'both'
  ): Promise<Result<HumanControlReconciliation>>
  markHumanControlConflictResolved(
    projectId: string,
    relativePath: string
  ): Promise<Result<HumanControlReconciliation>>
  applyHumanControlReconciliation(projectId: string): Promise<Result<NexusWorkspaceComparison>>
  discardHumanControlReconciliation(projectId: string): Promise<Result<void>>
  /**
   * Human-confirmed: merges a session's branch into the project's real
   * working tree (`git merge --no-ff`). Refuses if the project's working
   * tree is dirty or on the wrong branch; cleanly aborts (never leaves
   * conflict markers) if the merge itself conflicts.
   */
  mergeHarnessSessionWorkspace(
    projectId: string,
    sessionId: string
  ): Promise<Result<HarnessSession>>
  /** Human-confirmed: discards a session's branch/worktree without merging anything. */
  discardHarnessSessionWorkspace(
    projectId: string,
    sessionId: string
  ): Promise<Result<HarnessSession>>
  /** Creates and opens an isolated conflict-resolution worktree; never writes the checked-out project branch. */
  prepareHarnessMergeReview(
    projectId: string,
    sessionId: string
  ): Promise<Result<HarnessMergeReviewWorkspace>>
  forceClearHarnessFile(projectId: string, relativePath: string): Promise<Result<void>>
  getProjectAutoDispatchConfig(projectId: string): Promise<Result<ProjectAutoDispatchConfig>>
  updateProjectAutoDispatchConfig(
    projectId: string,
    updates: Partial<ProjectAutoDispatchConfig>
  ): Promise<Result<ProjectAutoDispatchConfig>>
  setHarnessTaskHold(projectId: string, taskId: string, hold: boolean): Promise<Result<HarnessTask>>
  getHarnessSessionTranscript(
    projectId: string,
    sessionId: string
  ): Promise<Result<SessionTranscriptEntry[]>>

  // --- AI Chat ---
  sendMessage(
    conversationId: string,
    message: string,
    projectScope: string | null
  ): Promise<Result<void>>
  getConversations(): Promise<Result<AIConversation[]>>
  getConversation(id: string): Promise<Result<AIConversation>>
  createConversation(title?: string, projectId?: string | null): Promise<Result<AIConversation>>
  deleteConversation(id: string): Promise<Result<void>>
  /** Saves an AI-authored project status note outside the watched project directory. */
  saveProjectStatusNote(projectId: string, content: string): Promise<Result<string>>
  testAIConnection(): Promise<Result<AIConnectionTest>>

  getImprovementReview(projectId: string): Promise<Result<ImprovementReview | null>>
  refreshImprovementReview(projectId: string): Promise<Result<ImprovementReview>>
  annotateImprovementSuggestion(
    projectId: string,
    suggestionId: string,
    annotation: string
  ): Promise<Result<ImprovementReview>>
  prepareImprovementTaskDraft(
    projectId: string,
    suggestionId: string,
    taskName: string,
    taskDescription: string
  ): Promise<Result<ImprovementTaskDraft>>

  // --- Planning ---
  getPlanningGoals(projectId: string): Promise<Result<PlanningGoal[]>>
  createPlanningGoal(
    projectId: string,
    input: CreatePlanningGoalInput
  ): Promise<Result<PlanningGoal>>
  updatePlanningGoal(
    goalId: string,
    updates: UpdatePlanningGoalInput
  ): Promise<Result<PlanningGoal>>
  getPlanningMilestones(projectId: string): Promise<Result<PlanningMilestone[]>>
  createPlanningMilestone(
    projectId: string,
    input: CreatePlanningMilestoneInput
  ): Promise<Result<PlanningMilestone>>
  updatePlanningMilestone(
    milestoneId: string,
    updates: UpdatePlanningMilestoneInput
  ): Promise<Result<PlanningMilestone>>
  getPlanningWorkItems(projectId: string): Promise<Result<PlanningWorkItem[]>>
  getPlanningWorkItemMetrics(workItemId: string): Promise<Result<PlanningWorkItemMetrics>>
  getPlanningStatusTransitions(workItemId: string): Promise<Result<PlanningStatusTransition[]>>
  getPlanningMilestoneMetrics(milestoneId: string): Promise<Result<PlanningAggregateMetrics>>
  getPlanningReadiness(milestoneId: string): Promise<Result<PlanningReadinessReport>>
  getPlanningProjectMetrics(projectId: string): Promise<Result<PlanningAggregateMetrics>>
  createPlanningWorkItem(
    projectId: string,
    input: CreatePlanningWorkItemInput
  ): Promise<Result<PlanningWorkItem>>
  updatePlanningWorkItem(
    workItemId: string,
    updates: UpdatePlanningWorkItemInput
  ): Promise<Result<PlanningWorkItem>>
  deletePlanningWorkItem(workItemId: string): Promise<Result<void>>
  getPlanningDecisions(projectId: string): Promise<Result<PlanningDecision[]>>
  createPlanningDecision(
    projectId: string,
    input: CreatePlanningDecisionInput
  ): Promise<Result<PlanningDecision>>
  updatePlanningDecision(
    decisionId: string,
    updates: UpdatePlanningDecisionInput
  ): Promise<Result<PlanningDecision>>
  deletePlanningDecision(decisionId: string): Promise<Result<void>>
  getPlanningWipLimits(projectId: string): Promise<Result<PlanningWipLimits>>
  setPlanningWipLimit(
    projectId: string,
    status: PlanningWorkItemStatus,
    limit: number | null
  ): Promise<Result<PlanningWipLimits>>
  getPlanningBoardPresets(projectId: string): Promise<Result<PlanningBoardPreset[]>>
  createPlanningBoardPreset(
    projectId: string,
    input: CreatePlanningBoardPresetInput
  ): Promise<Result<PlanningBoardPreset>>
  updatePlanningBoardPreset(
    presetId: string,
    updates: UpdatePlanningBoardPresetInput
  ): Promise<Result<PlanningBoardPreset>>
  deletePlanningBoardPreset(presetId: string): Promise<Result<void>>
  /** Explicit human action: creates or returns the one harness task linked to this work item. */
  queuePlanningWorkItem(
    projectId: string,
    workItemId: string
  ): Promise<Result<PlanningHarnessHandoff>>
  getPlanningAgentHandoff(projectId: string, workItemId: string): Promise<Result<string>>
  breakDownPlanningGoal(projectId: string, goalId: string): Promise<Result<AIPlanningDraft>>
  approveAIPlanningDraft(
    projectId: string,
    goalId: string,
    suggestions: AIPlanningSuggestionApproval[]
  ): Promise<Result<PlanningWorkItem[]>>
  generateAINextTasks(projectId: string): Promise<Result<AINextTasksDraft>>
  approveAINextTasks(
    projectId: string,
    draftId: string,
    suggestions: AINextTaskApproval[]
  ): Promise<Result<PlanningWorkItem[]>>
  generateAIProjectBrief(projectId: string): Promise<Result<AIProjectBrief>>
  getAIProjectBrief(projectId: string): Promise<Result<AIProjectBrief | null>>
  reviewAIProjectBriefAction(
    projectId: string,
    actionId: string,
    reviewStatus: 'approved' | 'rejected',
    reviewNotes: string
  ): Promise<Result<AIProjectBrief>>
  regenerateAIProjectBriefAction(
    projectId: string,
    actionId: string,
    reviewNotes: string
  ): Promise<Result<AIProjectBrief>>
  recordAIProjectBriefActionCreation(
    projectId: string,
    actionId: string,
    type: 'goal' | 'milestone' | 'work-item',
    recordId: string
  ): Promise<Result<AIProjectBrief>>
  undoAIProjectBriefActionCreation(
    projectId: string,
    actionId: string
  ): Promise<Result<AIProjectBrief>>
  getProjectKnowledge(projectId: string): Promise<Result<ProjectKnowledgeState>>
  addProjectKnowledgeFolder(projectId: string): Promise<Result<ProjectKnowledgeScanResult | null>>
  removeProjectKnowledgeFolder(projectId: string, folderPath: string): Promise<Result<void>>
  clearProjectKnowledge(projectId: string): Promise<Result<void>>
  updateProjectKnowledge(
    projectId: string,
    documentId: string,
    updates: { status?: KnowledgeItemStatus; feedback?: string; content?: string }
  ): Promise<Result<ProjectKnowledgeDocument>>
  generateKnowledgePrompt(projectId: string, documentId: string): Promise<Result<string>>
  regenerateProjectKnowledge(
    projectId: string,
    documentId: string,
    instruction: string
  ): Promise<Result<ProjectKnowledgeDocument>>
  getProjectKnowledgeIgnores(projectId: string): Promise<Result<ProjectKnowledgeIgnore[]>>
  ignoreProjectKnowledgeFile(
    projectId: string,
    documentId: string
  ): Promise<Result<ProjectKnowledgeIgnore>>
  restoreProjectKnowledgeFile(projectId: string, relativePath: string): Promise<Result<void>>
  getAgentConversations(projectId: string): Promise<Result<AgentConversationState>>
  addAgentConversationSource(
    projectId: string
  ): Promise<Result<AgentConversationImportResult | null>>
  removeAgentConversationSource(projectId: string, folderPath: string): Promise<Result<void>>
  importAgentConversations(projectId: string): Promise<Result<AgentConversationImportResult>>
  generateAgentConversationReport(projectId: string): Promise<Result<AgentConversationReport>>
  deleteAgentConversationReport(projectId: string, reportId: string): Promise<Result<void>>
  exportAgentConversationReport(projectId: string, reportId: string): Promise<Result<string>>
  annotateAgentConversationReport(
    projectId: string,
    reportId: string,
    annotation: string
  ): Promise<Result<AgentConversationReportAnnotation>>
  improvePlanningWorkItem(
    projectId: string,
    workItemId: string
  ): Promise<Result<AIWorkItemImprovement>>
  draftAIDecision(projectId: string, workItemId?: string): Promise<Result<AIDecisionDraft>>
  approveAIDecision(
    projectId: string,
    draftId: string,
    approval: AIDecisionApproval
  ): Promise<Result<PlanningDecision>>

  // --- Agent Plan & Split workflow ---
  generateAIMasterPlan(projectId: string, goalId: string): Promise<Result<AIMasterPlanDraft>>
  approveAIMasterPlan(
    projectId: string,
    goalId: string,
    draftId: string,
    approval: AIMasterPlanApproval
  ): Promise<Result<AIMasterPlanDraft>>
  generateAITaskSplit(
    projectId: string,
    goalId: string,
    masterPlanDraftId: string
  ): Promise<Result<AITaskSplitDraft>>
  createAgentPlanTasks(
    projectId: string,
    goalId: string,
    taskSplitDraftId: string,
    milestoneId: string | null,
    approval: AITaskSplitApproval
  ): Promise<Result<PlanningWorkItem[]>>
  listOpenBlockers(projectId: string): Promise<Result<PlanningBlockerWithWorkItem[]>>
  reportBlocker(
    workItemId: string,
    description: string,
    resolutionOptions: string[]
  ): Promise<Result<PlanningBlocker>>
  resolveBlocker(blockerId: string, choice: string, note: string): Promise<Result<PlanningBlocker>>
  reviewTaskStatus(projectId: string, workItemIds: string[]): Promise<Result<TaskStatusReviewDraft>>
  acceptTaskStatusReview(
    workItemId: string,
    verificationStatus: PlanningWorkItem['verificationStatus'],
    verificationNotes: string
  ): Promise<Result<PlanningWorkItem>>

  // --- AI Task Review ---
  getTaskReviews(workItemId: string): Promise<Result<TaskReview[]>>
  refreshTaskReview(projectId: string, workItemId: string): Promise<Result<TaskReview>>
  annotateTaskReview(
    reviewId: string,
    workItemId: string,
    humanComment: string
  ): Promise<Result<TaskReview>>
  /** Human-confirmed: creates a new work item from the review's proposal and marks the review accepted. */
  acceptTaskReview(
    reviewId: string,
    workItemId: string
  ): Promise<Result<{ review: TaskReview; createdWorkItem: PlanningWorkItem }>>
  dismissTaskReview(reviewId: string, workItemId: string): Promise<Result<TaskReview>>
  /**
   * Human-confirmed: has the AI draft a new task aimed at resolving this
   * review's diagnosis and downstream effects, creates it, marks the review
   * accepted, and immediately queues the new task for the harness.
   */
  resolveTaskReview(
    reviewId: string,
    workItemId: string,
    includeComment: boolean
  ): Promise<Result<{ review: TaskReview; createdWorkItem: PlanningWorkItem }>>

  // --- Config ---
  getConfig(): Promise<Result<NexusConfig>>
  updateConfig(updates: NexusConfigUpdate): Promise<Result<NexusConfig>>

  // --- System ---
  openInExplorer(path: string): Promise<Result<void>>
  openCheckout(path: string, mode: 'vscode' | 'other'): Promise<Result<void>>
  copyText(text: string): Promise<Result<void>>
  getDatabaseStats(): Promise<Result<DatabaseStats>>
  pruneDatabase(olderThanDays: number): Promise<Result<{ deletedCount: number }>>

  // --- Code workspace ---
  listCodeDirectory(
    projectId: string,
    rootPath: string,
    relativePath: string
  ): Promise<Result<CodeDirEntry[]>>
  readCodeFile(projectId: string, rootPath: string, relativePath: string): Promise<Result<string>>
  writeCodeFile(
    projectId: string,
    rootPath: string,
    relativePath: string,
    content: string
  ): Promise<Result<void>>
  runCodeCommand(
    projectId: string,
    rootPath: string,
    runId: string,
    command: string
  ): Promise<Result<void>>
  cancelCodeCommand(runId: string): Promise<Result<void>>

  // --- Subscriptions (returns unsubscribe function) ---
  onWatchEvent(callback: (event: WatchEvent) => void): () => void
  onAIStreamChunk(callback: (chunk: AIStreamChunk) => void): () => void
  onProjectStateChange(callback: (state: ProjectStateUpdate) => void): () => void
  onNotification(callback: (notification: NexusNotification) => void): () => void
  onCodeCommandOutput(callback: (event: CodeCommandOutputEvent) => void): () => void
}
