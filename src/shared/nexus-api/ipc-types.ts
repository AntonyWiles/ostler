import type {
  CreatePlanningRuleInput,
  PlanningRule,
  PlanningRuleDeletion,
  PlanningRulePreview,
  UpdatePlanningRuleInput
} from './rule-types'
import type { AgentRunChoice } from '../agent-model'
import type { ResolvedSetup } from '../workspace-setup'
import type {
  AIConnectionDraft,
  AIConnectionTest,
  AIModelEffortSupport,
  AIModelInfo,
  AIPrivacyStatement,
  LocalAiDetection,
  ProjectAiSettings,
  AIHaltState,
  AIConversation,
  AIStreamChunk,
  SessionTranscriptEntry
} from './ai-types'
import type {
  CodeCommandOutputEvent,
  CodeDirEntry,
  DatabaseStats,
  ProjectStateUpdate,
  RendererErrorReport,
  Result
} from './common-types'
import type { NexusNotification, RendererConfig, RendererConfigUpdate } from './config-types'
import type { BackupEntry } from './backup-types'
import type { RestartToUpdateMode, UpdateState } from './update-types'
import type { GettingStarted, GettingStartedActivity } from '../getting-started'
import type { ProjectReport, ReportRange } from './report-types'
import type { ProjectTemplateSummary, SaveProjectTemplateInput } from './template-types'
import type {
  CsvImportOptions,
  CsvImportPreview,
  ImportBatch,
  ImportFileInfo,
  ImportRequest,
  ImportResult,
  ImportTarget,
  ImportUndoCheck,
  ImportUndoResult,
  PrintRequest,
  ProjectExportOptions,
  CalendarExportOptions,
  ShareReportOptions,
  TaskCsvExportRequest,
  TrelloImportOptions,
  TrelloImportPreview
} from './import-types'
import type {
  GithubImportPreview,
  GithubIssueQuery,
  GithubLink,
  GithubLinkAdded,
  GithubLinksRefresh
} from './github-types'
import type { ProjectPackage } from '../project-package'
import type { InitialAppearance } from './appearance-types'
import type { LocaleInfo } from './locale-types'
import type {
  CreateLibraryItemInput,
  ImportLibraryFileInput,
  ImportLibraryResult,
  LibraryAiContextSummary,
  LibraryAttachedBy,
  LibraryItem,
  LibraryItemAttachmentLink,
  LibraryItemSourceLink,
  LibraryQuery,
  LibraryRevision,
  UpdateLibraryItemInput,
  WorkItemAttachment,
  WorkItemSource
} from './library-types'
import type {
  HarnessMergeReviewWorkspace,
  HumanControlConflict,
  HumanControlReconciliation,
  HarnessControlExport,
  HarnessControlExportMerge,
  HarnessProjectState,
  HarnessGuidance,
  HarnessQuestion,
  HarnessRecoveryRecord,
  HarnessReport,
  HarnessSession,
  RendererHarnessSession,
  HarnessTaskRejection,
  HarnessSessionBranchComparison,
  HarnessSessionDiff,
  HarnessSnapshot,
  HarnessTask,
  NexusWorkspaceComparison,
  ProjectAutoDispatchConfig,
  ProjectDriftOverview,
  AgentRequirements,
  RecentAgentRun,
  AgentRunFilter,
  AgentRunHistory,
  AgentUsageStatus
} from './harness-types'
import type {
  CreatePersonInput,
  Person,
  PlanningLabel,
  PlanningLabelDeletion,
  UpdatePersonInput
} from './people-types'
import type {
  CreatePlanningFieldInput,
  PlanningFieldDefinition,
  PlanningFieldDeletion,
  UpdatePlanningFieldInput
} from './field-types'
import type {
  CreateTimeEntryInput,
  TimeEntry,
  TimeEntryQuery,
  TimerStart,
  TimerState,
  TimeTotals,
  UpdateTimeEntryInput
} from './time-types'
import type {
  InboxList,
  InboxSnooze,
  MyWork,
  AssignedTask,
  AssignedTasksQuery,
  WorkloadTasksQuery,
  NavigateRequest,
  NeedsYouEntry,
  PlanningRecurrence,
  PlanningRecurrenceInput,
  PlanningReminder
} from './home-types'
import type { ActivityPage, ActivityQuery, PlanningComment } from './activity-types'
import type { AppCommand, MenuContext } from './desktop-types'
import type {
  AIDecisionApproval,
  AIDecisionDraft,
  AIMasterPlanApproval,
  AILibraryGoalProposal,
  AIMasterPlanDraft,
  AIMilestoneAdvisory,
  AINextTaskApproval,
  AINextTasksDraft,
  AIPlanningDraft,
  AIPlanningSuggestionApproval,
  AIProjectBrief,
  AITaskSplitApproval,
  AITaskSplitDraft,
  TaskSplitJob,
  AIWorkItemImprovement,
  CreatePlanningDecisionInput,
  CreatePlanningGoalInput,
  CreatePlanningMilestoneInput,
  CreatePlanningWorkItemInput,
  PlanningWorkItemBatchRow,
  PlanningWorkItemBatchRowError,
  HarnessTaskPlanningUpdate,
  PlanningBlocker,
  PlanningBlockerWithWorkItem,
  PlanningBulkQueueResult,
  PlanningDecision,
  PlanningAggregateMetrics,
  PlanningStatusTransition,
  PlanningGoal,
  PlanningHarnessHandoff,
  PlanningMilestone,
  PlanningPriority,
  PlanningReadinessReport,
  PlanningWipLimits,
  PlanningColumnSettings,
  UpdatePlanningColumnSettingsInput,
  CreatePlanningIterationInput,
  PlanningIteration,
  PlanningIterationCarryOver,
  PlanningIterationDeletion,
  PlanningIterationFinish,
  UpdatePlanningIterationInput,
  PlanningWorkItem,
  PlanningWorkItemMetrics,
  PlanningWorkItemStatus,
  TaskReview,
  TaskStatusReviewDraft,
  UpdatePlanningDecisionInput,
  UpdatePlanningGoalInput,
  UpdatePlanningMilestoneInput,
  UpdatePlanningWorkItemInput,
  PlanningWorkItemPlacement,
  PlanningWorkItemScope
} from './planning-types'
import type {
  CreateSavedViewInput,
  SavedView,
  SavedViewConfig,
  SavedViewType,
  SearchOptions,
  SearchResult,
  UpdateSavedViewInput
} from './search-types'
import type {
  EventQuery,
  EventStats,
  ExportOptions,
  GitBranchGraph,
  GitCommit,
  GitProjectState,
  NewProjectDefaults,
  NewProjectLocationCheck,
  NewProjectRequest,
  NewProjectResult,
  ProjectRemoval,
  ProjectRemovalArchive,
  ProjectRemovalInventory,
  ProjectRemovalPurge,
  ProjectTokenKind,
  McpClientForm,
  McpConnection,
  RendererProject,
  RendererProjectUpdate,
  WatcherStatus,
  WatchEvent
} from './project-types'

// ─── IPC Channel Names ─────────────────────────────────────────────────────

export const IPC_CHANNELS = {
  // Projects
  GET_PROJECTS: 'nexus:get-projects',
  GET_NEW_PROJECT_DEFAULTS: 'nexus:get-new-project-defaults',
  CHECK_NEW_PROJECT_LOCATION: 'nexus:check-new-project-location',
  CREATE_PROJECT: 'nexus:create-project',
  LIST_PROJECT_TEMPLATES: 'nexus:list-project-templates',
  SAVE_PROJECT_AS_TEMPLATE: 'nexus:save-project-as-template',
  RENAME_PROJECT_TEMPLATE: 'nexus:rename-project-template',
  DELETE_PROJECT_TEMPLATE: 'nexus:delete-project-template',
  RESTORE_PROJECT_TEMPLATE: 'nexus:restore-project-template',
  EXPORT_PROJECT_TEMPLATE_FILE: 'nexus:export-project-template-file',
  IMPORT_TEMPLATE_FILE: 'nexus:import-template-file',
  // Import and export (P6.1)
  PICK_IMPORT_FILE: 'nexus:pick-import-file',
  FORGET_IMPORT_FILE: 'nexus:forget-import-file',
  PREVIEW_CSV_IMPORT: 'nexus:preview-csv-import',
  PREVIEW_TRELLO_IMPORT: 'nexus:preview-trello-import',
  RUN_IMPORT: 'nexus:run-import',
  LIST_IMPORT_BATCHES: 'nexus:list-import-batches',
  CHECK_UNDO_IMPORT: 'nexus:check-undo-import',
  UNDO_IMPORT: 'nexus:undo-import',
  RESTORE_IMPORT: 'nexus:restore-import',
  // GitHub (R4.4, D40)
  LOAD_GITHUB_ISSUES: 'nexus:load-github-issues',
  PREVIEW_GITHUB_IMPORT: 'nexus:preview-github-import',
  REFRESH_GITHUB_LINKS: 'nexus:refresh-github-links',
  ADD_GITHUB_LINK: 'nexus:add-github-link',
  REMOVE_GITHUB_LINK: 'nexus:remove-github-link',
  RESTORE_GITHUB_LINK: 'nexus:restore-github-link',
  SUGGEST_GITHUB_REPOSITORY: 'nexus:suggest-github-repository',
  SET_GITHUB_TOKEN: 'nexus:set-github-token',
  CLEAR_GITHUB_TOKEN: 'nexus:clear-github-token',
  EXPORT_PROJECT: 'nexus:export-project',
  EXPORT_TASKS_CSV: 'nexus:export-tasks-csv',
  EXPORT_CALENDAR_FILE: 'nexus:export-calendar-file',
  EXPORT_SHARE_REPORT: 'nexus:export-share-report',
  PRINT_PROJECT_VIEW: 'nexus:print-project-view',
  LINK_PROJECT_FOLDER: 'nexus:link-project-folder',
  UNLINK_PROJECT_FOLDER: 'nexus:unlink-project-folder',
  REMOVE_PROJECT: 'nexus:remove-project',
  GET_PROJECT_REMOVAL_INVENTORY: 'nexus:get-project-removal-inventory',
  ARCHIVE_PROJECT_DATA: 'nexus:archive-project-data',
  PURGE_PROJECT_DATA: 'nexus:purge-project-data',
  UPDATE_PROJECT: 'nexus:update-project',
  REORDER_PROJECTS: 'nexus:reorder-projects',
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
  HARNESS_SEND_GUIDANCE: 'nexus:harness-send-guidance',
  HARNESS_REGENERATE_TOKEN: 'nexus:harness-regenerate-token',
  AUTOMATION_GENERATE_TOKEN: 'nexus:automation-generate-token',
  AUTOMATION_REVOKE_TOKEN: 'nexus:automation-revoke-token',
  HARNESS_FORCE_RELEASE_TASK: 'nexus:harness-force-release-task',
  HARNESS_CANCEL_TASK: 'nexus:harness-cancel-task',
  HARNESS_REORDER_TASKS: 'nexus:harness-reorder-tasks',
  HARNESS_SET_TASK_PRIORITY: 'nexus:harness-set-task-priority',
  HARNESS_SET_TASK_AUTO_CONTINUE: 'nexus:harness-set-task-auto-continue',
  HARNESS_FORCE_END_SESSION: 'nexus:harness-force-end-session',
  HARNESS_STOP_EMBEDDED_SESSION: 'nexus:harness-stop-embedded-session',
  HARNESS_EXPORT_CONTROL_TO_CHECKOUT: 'nexus:harness-export-control-to-checkout',
  HARNESS_MERGE_EXPORT_INTO_CHECKOUT: 'nexus:harness-merge-export-into-checkout',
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
  HARNESS_COMMIT_SESSION_WORKSPACE: 'nexus:harness-commit-session-workspace',
  HARNESS_DISCARD_SESSION_WORKSPACE: 'nexus:harness-discard-session-workspace',
  HARNESS_REJECT_SESSION_WORKSPACE: 'nexus:harness-reject-session-workspace',
  HARNESS_PREPARE_MERGE_REVIEW: 'nexus:harness-prepare-merge-review',
  GET_PROJECT_AUTO_DISPATCH_CONFIG: 'nexus:get-project-auto-dispatch-config',
  CHECK_AGENT_REQUIREMENTS: 'nexus:check-agent-requirements',
  HARNESS_LIST_RECENT_RUNS: 'nexus:harness-list-recent-runs',
  HARNESS_RUN_HISTORY: 'nexus:harness-run-history',
  HARNESS_EXPORT_RUN_HISTORY: 'nexus:harness-export-run-history',
  HARNESS_AGENT_USAGE: 'nexus:harness-agent-usage',
  UPDATE_PROJECT_AUTO_DISPATCH_CONFIG: 'nexus:update-project-auto-dispatch-config',
  HARNESS_SET_TASK_HOLD: 'nexus:harness-set-task-hold',
  HARNESS_SET_TASK_RUN_MODEL: 'nexus:harness-set-task-run-model',
  HARNESS_GET_SESSION_TRANSCRIPT: 'nexus:harness-get-session-transcript',

  // AI Chat
  SEND_MESSAGE: 'nexus:send-message',
  GET_CONVERSATIONS: 'nexus:get-conversations',
  GET_CONVERSATION: 'nexus:get-conversation',
  CREATE_CONVERSATION: 'nexus:create-conversation',
  DELETE_CONVERSATION: 'nexus:delete-conversation',
  SAVE_PROJECT_STATUS_NOTE: 'nexus:save-project-status-note',
  TEST_AI_CONNECTION: 'nexus:test-ai-connection',
  LIST_AI_MODELS: 'nexus:list-ai-models',
  GET_AI_MODEL_EFFORT_SUPPORT: 'nexus:get-ai-model-effort-support',
  EMERGENCY_STOP_AI: 'nexus:emergency-stop-ai',
  RESUME_AI: 'nexus:resume-ai',
  GET_AI_HALT_STATE: 'nexus:get-ai-halt-state',
  FIND_LOCAL_AI: 'nexus:find-local-ai',
  OPEN_AI_PROVIDER_PAGE: 'nexus:open-ai-provider-page',
  GET_AI_PRIVACY: 'nexus:get-ai-privacy',
  GET_PROJECT_AI_SETTINGS: 'nexus:get-project-ai-settings',
  UPDATE_PROJECT_AI_SETTINGS: 'nexus:update-project-ai-settings',

  // Planning
  GET_PLANNING_GOALS: 'nexus:get-planning-goals',
  CREATE_PLANNING_GOAL: 'nexus:create-planning-goal',
  UPDATE_PLANNING_GOAL: 'nexus:update-planning-goal',
  DELETE_PLANNING_GOAL: 'nexus:delete-planning-goal',
  GET_PLANNING_MILESTONES: 'nexus:get-planning-milestones',
  CREATE_PLANNING_MILESTONE: 'nexus:create-planning-milestone',
  UPDATE_PLANNING_MILESTONE: 'nexus:update-planning-milestone',
  DELETE_PLANNING_MILESTONE: 'nexus:delete-planning-milestone',
  GET_PLANNING_ITERATIONS: 'nexus:get-planning-iterations',
  CREATE_PLANNING_ITERATION: 'nexus:create-planning-iteration',
  UPDATE_PLANNING_ITERATION: 'nexus:update-planning-iteration',
  START_PLANNING_ITERATION: 'nexus:start-planning-iteration',
  FINISH_PLANNING_ITERATION: 'nexus:finish-planning-iteration',
  DELETE_PLANNING_ITERATION: 'nexus:delete-planning-iteration',
  RESTORE_PLANNING_ITERATION: 'nexus:restore-planning-iteration',
  GET_PLANNING_RULES: 'nexus:get-planning-rules',
  CREATE_PLANNING_RULE: 'nexus:create-planning-rule',
  UPDATE_PLANNING_RULE: 'nexus:update-planning-rule',
  DELETE_PLANNING_RULE: 'nexus:delete-planning-rule',
  RESTORE_PLANNING_RULE: 'nexus:restore-planning-rule',
  PREVIEW_PLANNING_RULE: 'nexus:preview-planning-rule',
  GET_PLANNING_WORK_ITEMS: 'nexus:get-planning-work-items',
  GET_PLANNING_STATUS_TRANSITIONS: 'nexus:get-planning-status-transitions',
  GET_PLANNING_LATEST_STATUS_CHANGES: 'nexus:get-planning-latest-status-changes',
  GET_PLANNING_WORK_ITEM_METRICS: 'nexus:get-planning-work-item-metrics',
  GET_PLANNING_PROJECT_WORK_ITEM_METRICS: 'nexus:get-planning-project-work-item-metrics',
  GET_PLANNING_MILESTONE_METRICS: 'nexus:get-planning-milestone-metrics',
  GET_PLANNING_READINESS: 'nexus:get-planning-readiness',
  GET_PLANNING_PROJECT_METRICS: 'nexus:get-planning-project-metrics',
  GET_PROJECT_REPORT: 'nexus:get-project-report',
  CREATE_PLANNING_WORK_ITEM: 'nexus:create-planning-work-item',
  CREATE_PLANNING_WORK_ITEM_BATCH: 'nexus:create-planning-work-item-batch',
  CHECK_PLANNING_WORK_ITEM_BATCH: 'nexus:check-planning-work-item-batch',
  UPDATE_PLANNING_WORK_ITEM: 'nexus:update-planning-work-item',
  MOVE_PLANNING_WORK_ITEM: 'nexus:move-planning-work-item',
  DELETE_PLANNING_WORK_ITEM: 'nexus:delete-planning-work-item',
  ARCHIVE_PLANNING_WORK_ITEM: 'nexus:archive-planning-work-item',
  UNARCHIVE_PLANNING_WORK_ITEM: 'nexus:unarchive-planning-work-item',
  RESTORE_PLANNING_WORK_ITEM: 'nexus:restore-planning-work-item',
  DELETE_PLANNING_WORK_ITEM_FOREVER: 'nexus:delete-planning-work-item-forever',
  SET_PLANNING_CHECKLIST_ITEM_CHECKED: 'nexus:set-planning-checklist-item-checked',
  GET_PLANNING_LABELS: 'nexus:get-planning-labels',
  SET_PLANNING_LABEL_COLOR: 'nexus:set-planning-label-color',
  RENAME_PLANNING_LABEL: 'nexus:rename-planning-label',
  DELETE_PLANNING_LABEL: 'nexus:delete-planning-label',
  RESTORE_PLANNING_LABEL: 'nexus:restore-planning-label',
  GET_PLANNING_FIELDS: 'nexus:get-planning-fields',
  CREATE_PLANNING_FIELD: 'nexus:create-planning-field',
  UPDATE_PLANNING_FIELD: 'nexus:update-planning-field',
  REORDER_PLANNING_FIELDS: 'nexus:reorder-planning-fields',
  DELETE_PLANNING_FIELD: 'nexus:delete-planning-field',
  RESTORE_PLANNING_FIELD: 'nexus:restore-planning-field',
  GET_TASK_TIME_ENTRIES: 'nexus:get-task-time-entries',
  GET_TIME_TOTALS: 'nexus:get-time-totals',
  LIST_TIME_ENTRIES: 'nexus:list-time-entries',
  CREATE_TIME_ENTRY: 'nexus:create-time-entry',
  UPDATE_TIME_ENTRY: 'nexus:update-time-entry',
  DELETE_TIME_ENTRY: 'nexus:delete-time-entry',
  RESTORE_TIME_ENTRY: 'nexus:restore-time-entry',
  EXPORT_TIME_CSV: 'nexus:export-time-csv',
  GET_TIMER: 'nexus:get-timer',
  START_TIMER: 'nexus:start-timer',
  STOP_TIMER: 'nexus:stop-timer',
  UNDO_TIMER_START: 'nexus:undo-timer-start',
  RESOLVE_INTERRUPTED_TIMER: 'nexus:resolve-interrupted-timer',
  GET_PLANNING_ACTIVITY: 'nexus:get-planning-activity',
  GET_PLANNING_PROJECT_ACTIVITY: 'nexus:get-planning-project-activity',
  GET_PLANNING_COMMENT_COUNTS: 'nexus:get-planning-comment-counts',
  ADD_PLANNING_COMMENT: 'nexus:add-planning-comment',
  UPDATE_PLANNING_COMMENT: 'nexus:update-planning-comment',
  DELETE_PLANNING_COMMENT: 'nexus:delete-planning-comment',
  RESTORE_PLANNING_COMMENT: 'nexus:restore-planning-comment',
  GET_PEOPLE: 'nexus:get-people',
  CREATE_PERSON: 'nexus:create-person',
  UPDATE_PERSON: 'nexus:update-person',
  ARCHIVE_PERSON: 'nexus:archive-person',
  UNARCHIVE_PERSON: 'nexus:unarchive-person',
  SET_ME: 'nexus:set-me',
  GET_MY_WORK: 'nexus:get-my-work',
  GET_ASSIGNED_TASKS: 'nexus:get-assigned-tasks',
  GET_WORKLOAD_TASKS: 'nexus:get-workload-tasks',
  GET_NEEDS_YOU: 'nexus:get-needs-you',
  GET_GETTING_STARTED: 'nexus:get-getting-started',
  RECORD_GETTING_STARTED: 'nexus:record-getting-started',
  DISMISS_GETTING_STARTED: 'nexus:dismiss-getting-started',
  GET_INBOX: 'nexus:get-inbox',
  SET_INBOX_READ: 'nexus:set-inbox-read',
  ARCHIVE_INBOX_ITEMS: 'nexus:archive-inbox-items',
  UNARCHIVE_INBOX_ITEMS: 'nexus:unarchive-inbox-items',
  MARK_ALL_INBOX_READ: 'nexus:mark-all-inbox-read',
  SNOOZE_INBOX_REMINDER: 'nexus:snooze-inbox-reminder',
  GET_PLANNING_RECURRENCE: 'nexus:get-planning-recurrence',
  SET_PLANNING_RECURRENCE: 'nexus:set-planning-recurrence',
  GET_PLANNING_REMINDERS: 'nexus:get-planning-reminders',
  ADD_PLANNING_REMINDER: 'nexus:add-planning-reminder',
  DELETE_PLANNING_REMINDER: 'nexus:delete-planning-reminder',
  GET_PLANNING_DECISIONS: 'nexus:get-planning-decisions',
  CREATE_PLANNING_DECISION: 'nexus:create-planning-decision',
  UPDATE_PLANNING_DECISION: 'nexus:update-planning-decision',
  DELETE_PLANNING_DECISION: 'nexus:delete-planning-decision',
  GET_PLANNING_WIP_LIMITS: 'nexus:get-planning-wip-limits',
  SET_PLANNING_WIP_LIMIT: 'nexus:set-planning-wip-limit',
  GET_PLANNING_COLUMN_SETTINGS: 'nexus:get-planning-column-settings',
  UPDATE_PLANNING_COLUMN_SETTINGS: 'nexus:update-planning-column-settings',
  SEARCH: 'nexus:search',
  LIST_SAVED_VIEWS: 'nexus:list-saved-views',
  CREATE_SAVED_VIEW: 'nexus:create-saved-view',
  UPDATE_SAVED_VIEW: 'nexus:update-saved-view',
  DELETE_SAVED_VIEW: 'nexus:delete-saved-view',
  RESTORE_SAVED_VIEW: 'nexus:restore-saved-view',
  GET_DEFAULT_SAVED_VIEW: 'nexus:get-default-saved-view',
  SET_DEFAULT_SAVED_VIEW: 'nexus:set-default-saved-view',
  QUEUE_PLANNING_WORK_ITEM: 'nexus:queue-planning-work-item',
  QUEUE_PLANNING_WORK_ITEMS: 'nexus:queue-planning-work-items',
  COPY_PLANNING_AGENT_HANDOFF: 'nexus:copy-planning-agent-handoff',
  BREAK_DOWN_PLANNING_GOAL: 'nexus:break-down-planning-goal',
  APPROVE_AI_PLANNING_DRAFT: 'nexus:approve-ai-planning-draft',
  GENERATE_AI_NEXT_TASKS: 'nexus:generate-ai-next-tasks',
  REVIEW_AI_MILESTONE: 'nexus:review-ai-milestone',
  GET_AI_MILESTONE_ADVISORY: 'nexus:get-ai-milestone-advisory',
  APPROVE_AI_NEXT_TASKS: 'nexus:approve-ai-next-tasks',
  GENERATE_AI_PROJECT_BRIEF: 'nexus:generate-ai-project-brief',
  GET_AI_PROJECT_BRIEF: 'nexus:get-ai-project-brief',
  REVIEW_AI_PROJECT_BRIEF_ACTION: 'nexus:review-ai-project-brief-action',
  REGENERATE_AI_PROJECT_BRIEF_ACTION: 'nexus:regenerate-ai-project-brief-action',
  RECORD_AI_PROJECT_BRIEF_ACTION_CREATION: 'nexus:record-ai-project-brief-action-creation',
  UNDO_AI_PROJECT_BRIEF_ACTION_CREATION: 'nexus:undo-ai-project-brief-action-creation',
  IMPROVE_PLANNING_WORK_ITEM: 'nexus:improve-planning-work-item',
  DRAFT_AI_DECISION: 'nexus:draft-ai-decision',
  APPROVE_AI_DECISION: 'nexus:approve-ai-decision',

  // Agent Plan & Split workflow
  PROPOSE_AI_GOAL_FROM_LIBRARY: 'nexus:propose-ai-goal-from-library',
  GENERATE_AI_MASTER_PLAN: 'nexus:generate-ai-master-plan',
  APPROVE_AI_MASTER_PLAN: 'nexus:approve-ai-master-plan',
  START_AI_TASK_SPLIT: 'nexus:start-ai-task-split',
  GET_AI_TASK_SPLIT_JOB: 'nexus:get-ai-task-split-job',
  RETRY_AI_TASK_SPLIT_PHASE: 'nexus:retry-ai-task-split-phase',
  CANCEL_AI_TASK_SPLIT: 'nexus:cancel-ai-task-split',
  GET_AI_TASK_SPLIT_DRAFT: 'nexus:get-ai-task-split-draft',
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
  CLEAR_AI_API_KEY: 'nexus:clear-ai-api-key',

  // Prompts and tokens (built in main, which holds the secrets)
  COPY_HARNESS_SESSION_PROMPT: 'nexus:copy-harness-session-prompt',
  COPY_AUTOMATION_TASK_PROMPT: 'nexus:copy-automation-task-prompt',
  COPY_PROJECT_CONNECTION: 'nexus:copy-project-connection',
  REVEAL_PROJECT_TOKEN: 'nexus:reveal-project-token',
  DESCRIBE_MCP_CONNECTION: 'nexus:describe-mcp-connection',
  COPY_MCP_CLIENT_CONFIG: 'nexus:copy-mcp-client-config',
  DESCRIBE_PROJECT_SETUP: 'nexus:describe-project-setup',

  // Diagnostics
  LOG_RENDERER_ERROR: 'nexus:log-renderer-error',
  COPY_DIAGNOSTICS: 'nexus:copy-diagnostics',
  REPORT_PROBLEM: 'nexus:report-problem',
  GET_APP_VERSION: 'nexus:get-app-version',
  GET_THIRD_PARTY_NOTICES: 'nexus:get-third-party-notices',

  // Updates (P10.1)
  GET_UPDATE_STATE: 'nexus:get-update-state',
  CHECK_FOR_UPDATES: 'nexus:check-for-updates',
  DOWNLOAD_UPDATE: 'nexus:download-update',
  RESTART_TO_UPDATE: 'nexus:restart-to-update',

  // System
  OPEN_IN_EXPLORER: 'nexus:open-in-explorer',
  OPEN_EXTERNAL_LINK: 'nexus:open-external-link',
  GET_LOCALE: 'nexus:get-locale',
  OPEN_CHECKOUT: 'nexus:open-checkout',
  COPY_TEXT: 'nexus:copy-text',
  GET_DATABASE_STATS: 'nexus:get-database-stats',
  PRUNE_DATABASE: 'nexus:prune-database',

  // Backups
  LIST_BACKUPS: 'nexus:list-backups',
  CREATE_BACKUP: 'nexus:create-backup',
  RESTORE_BACKUP: 'nexus:restore-backup',
  DELETE_BACKUP: 'nexus:delete-backup',
  OPEN_BACKUPS_FOLDER: 'nexus:open-backups-folder',

  // Code workspace (embedded file browser/editor/command runner)
  CODE_LIST_DIRECTORY: 'nexus:code-list-directory',
  CODE_READ_FILE: 'nexus:code-read-file',
  CODE_WRITE_FILE: 'nexus:code-write-file',
  CODE_RUN_COMMAND: 'nexus:code-run-command',
  CODE_CANCEL_COMMAND: 'nexus:code-cancel-command',

  // Project Library
  LIBRARY_LIST_ITEMS: 'nexus:library-list-items',
  LIBRARY_GET_ITEM: 'nexus:library-get-item',
  LIBRARY_GET_ITEM_TEXT: 'nexus:library-get-item-text',
  LIBRARY_CREATE_ITEM: 'nexus:library-create-item',
  LIBRARY_UPDATE_ITEM: 'nexus:library-update-item',
  LIBRARY_SET_PRIMARY_BRIEF: 'nexus:library-set-primary-brief',
  LIBRARY_ARCHIVE_ITEM: 'nexus:library-archive-item',
  LIBRARY_UNARCHIVE_ITEM: 'nexus:library-unarchive-item',
  LIBRARY_DELETE_ITEM: 'nexus:library-delete-item',
  LIBRARY_LIST_REVISIONS: 'nexus:library-list-revisions',
  LIBRARY_RESTORE_REVISION: 'nexus:library-restore-revision',
  LIBRARY_IMPORT_FILES: 'nexus:library-import-files',
  LIBRARY_PICK_FILES: 'nexus:library-pick-files',
  LIBRARY_OPEN_EXTERNALLY: 'nexus:library-open-externally',
  LIBRARY_ADD_WORK_ITEM_SOURCE: 'nexus:library-add-work-item-source',
  LIBRARY_REMOVE_WORK_ITEM_SOURCE: 'nexus:library-remove-work-item-source',
  LIBRARY_LIST_WORK_ITEM_SOURCES: 'nexus:library-list-work-item-sources',
  LIBRARY_LIST_CHANGED_SOURCE_WORK_ITEMS: 'nexus:library-list-changed-source-work-items',
  LIBRARY_COUNT_WORK_ITEM_ATTACHMENTS: 'nexus:library-count-work-item-attachments',
  LIBRARY_LIST_ITEM_WORK_ITEMS: 'nexus:library-list-item-work-items',
  LIBRARY_ATTACH_TO_WORK_ITEM: 'nexus:library-attach-to-work-item',
  LIBRARY_DETACH_FROM_WORK_ITEM: 'nexus:library-detach-from-work-item',
  LIBRARY_LIST_WORK_ITEM_ATTACHMENTS: 'nexus:library-list-work-item-attachments',
  LIBRARY_LIST_ITEM_ATTACHMENTS: 'nexus:library-list-item-attachments',
  LIBRARY_GET_AI_CONTEXT_SUMMARY: 'nexus:library-get-ai-context-summary',

  // Subscriptions (main → renderer events)
  ON_WATCH_EVENT: 'nexus:on-watch-event',
  ON_AI_STREAM_CHUNK: 'nexus:on-ai-stream-chunk',
  ON_PROJECT_STATE_CHANGE: 'nexus:on-project-state-change',
  ON_NOTIFICATION: 'nexus:on-notification',
  ON_TASK_SPLIT_PROGRESS: 'nexus:on-task-split-progress',
  ON_CODE_COMMAND_OUTPUT: 'nexus:on-code-command-output',
  ON_WINDOWS_ACCENT_CHANGED: 'nexus:on-windows-accent-changed',
  ON_LOCALE_CHANGED: 'nexus:on-locale-changed',
  ON_NAVIGATE: 'nexus:on-navigate',
  ON_APP_COMMAND: 'nexus:on-app-command',
  ON_UPDATE_STATE: 'nexus:on-update-state',
  ON_TIME_CHANGE: 'nexus:on-time-change',
  ON_FLUSH_EDITS: 'nexus:on-flush-edits',

  // Windows integration (P8.2)
  SET_MENU_CONTEXT: 'nexus:set-menu-context',
  POPUP_APP_MENU: 'nexus:popup-app-menu',
  GET_WINDOW_CHROME: 'nexus:get-window-chrome',
  EDITS_FLUSHED: 'nexus:edits-flushed',

  // Performance (P9.1)
  APP_FIRST_SCREEN: 'nexus:app-first-screen'
} as const

// ─── NexusAPI Interface (exposed via contextBridge) ─────────────────────────

/**
 * The complete API surface exposed to the renderer via contextBridge.
 * Every method returns Result<T> — never throws across the IPC bridge.
 */
export interface NexusAPI {
  // --- Projects ---
  getProjects(): Promise<Result<RendererProject[]>>
  getNewProjectDefaults(): Promise<Result<NewProjectDefaults>>
  checkNewProjectLocation(
    parentPath: string,
    folderName: string
  ): Promise<Result<NewProjectLocationCheck>>
  /**
   * Creates a project with no folder, an existing folder, or a new folder
   * (which it creates and may scaffold and `git init`) (D4).
   */
  createProject(request: NewProjectRequest): Promise<Result<NewProjectResult>>
  // --- Templates (P5.8) ---
  /** Built-in templates (the sample project among them), then saved ones. */
  listProjectTemplates(): Promise<Result<ProjectTemplateSummary[]>>
  /** "Save as template…": saved to `<dataDir>/templates/`. */
  saveProjectAsTemplate(
    projectId: string,
    input: SaveProjectTemplateInput
  ): Promise<Result<ProjectTemplateSummary>>
  renameProjectTemplate(templateId: string, name: string): Promise<Result<ProjectTemplateSummary>>
  /** Deletes a saved template; the package it returns is what Undo restores. */
  deleteProjectTemplate(templateId: string): Promise<Result<ProjectPackage>>
  restoreProjectTemplate(
    templateId: string,
    pkg: ProjectPackage
  ): Promise<Result<ProjectTemplateSummary>>
  /** Saves the template's package file where the person chooses; null when cancelled. */
  exportProjectTemplateFile(templateId: string): Promise<Result<string | null>>
  /** "Import template…": a package file the person picks, kept as a saved template; null when cancelled. */
  importTemplateFile(): Promise<Result<ProjectTemplateSummary | null>>
  // --- Import and export (P6.1) ---
  /** Main shows the picker and reads the file (or an export folder from an earlier version); null when cancelled. */
  pickImportFile(mode: 'file' | 'folder'): Promise<Result<ImportFileInfo | null>>
  /** Lets main drop a picked file it holds (the import dialog closed). */
  forgetImportFile(fileId: string): Promise<Result<void>>
  /** The dry run: mapping, the first 50 rows and every row's problems. Writes nothing. */
  previewCsvImport(
    fileId: string,
    options: CsvImportOptions,
    projectId: string | null
  ): Promise<Result<CsvImportPreview>>
  previewTrelloImport(
    fileId: string,
    options: TrelloImportOptions,
    projectId: string | null
  ): Promise<Result<TrelloImportPreview>>
  /** Imports in one transaction; a package always lands as a new project. */
  runImport(
    fileId: string,
    request: ImportRequest,
    target: ImportTarget
  ): Promise<Result<ImportResult>>
  /** Every import into a registered project, newest first (Settings › Data). */
  listImportBatches(): Promise<Result<ImportBatch[]>>
  /** What Undo import would move, and which tasks changed since. */
  checkUndoImport(batchId: string): Promise<Result<ImportUndoCheck>>
  /** Moves the import's tasks to the recycle bin; changed ones only with `includeChanged`. */
  undoImport(batchId: string, includeChanged: boolean): Promise<Result<ImportUndoResult>>
  /** Undoes Undo import: those tasks come back from the recycle bin. */
  restoreImport(batchId: string, taskIds: string[]): Promise<Result<ImportBatch>>
  // --- GitHub (R4.4, D40): read only, and only on the person's action ---
  /** Import tasks › From GitHub issues: reads the issues and holds them like a picked file. */
  loadGithubIssues(query: GithubIssueQuery): Promise<Result<ImportFileInfo>>
  /** The dry run: issues a task in the project already links are skipped. Writes nothing. */
  previewGithubImport(
    fileId: string,
    projectId: string | null
  ): Promise<Result<GithubImportPreview>>
  /** Fetches a task's links again (the drawer opened, or Refresh). */
  refreshGithubLinks(projectId: string, workItemId: string): Promise<Result<GithubLinksRefresh>>
  /** Links a task to a github.com URL, `owner/repo#12` or `#12`, and fetches it. */
  addGithubLink(
    projectId: string,
    workItemId: string,
    reference: string
  ): Promise<Result<GithubLinkAdded>>
  /** Removes a link; the result is what `restoreGithubLink` puts back. */
  removeGithubLink(projectId: string, linkId: string): Promise<Result<GithubLink>>
  restoreGithubLink(projectId: string, link: GithubLink): Promise<Result<GithubLink>>
  /** `owner/repo` when the linked folder's origin remote is on GitHub (read-only Git), else null. */
  suggestGithubRepository(projectId: string): Promise<Result<string | null>>
  /** Exports to a `<project>.nexus-project` file (a zip, D29) the person names; its path, or null. */
  exportProject(projectId: string, options: ProjectExportOptions): Promise<Result<string | null>>
  /** Tasks as CSV (UTF-8 with a BOM) to a file the person names; its path, or null. */
  exportTasksCsv(projectId: string, request: TaskCsvExportRequest): Promise<Result<string | null>>
  /** Due dates as an iCalendar `.ics` file the person names (D37); its path, or null. */
  exportCalendarFile(
    projectId: string,
    options: CalendarExportOptions
  ): Promise<Result<string | null>>
  /** The project as one self-contained `.html` page the person names (D37); its path, or null. */
  exportShareReport(projectId: string, options: ShareReportOptions): Promise<Result<string | null>>
  /** Prints List, Overview or Timeline in full, or saves it as a PDF; the PDF's path, or null. */
  printProjectView(projectId: string, request: PrintRequest): Promise<Result<string | null>>
  /** Links a folder to a project without one; refused if agent history came from another folder. */
  linkProjectFolder(id: string, path: string): Promise<Result<RendererProject>>
  /** Unlinks the project's folder; refused while agent work is queued, open or in review. */
  unlinkProjectFolder(id: string): Promise<Result<RendererProject>>
  removeProject(id: string): Promise<Result<ProjectRemoval>>
  getProjectRemovalInventory(id: string): Promise<Result<ProjectRemovalInventory>>
  /**
   * Writes the archive into the project's folder, or, for a project with no
   * folder, where the human picks in a save dialog (null when they cancel).
   */
  archiveProjectData(id: string): Promise<Result<ProjectRemovalArchive | null>>
  /** Irreversible: deletes every Nexus-held record and directory, then forgets the project. */
  purgeProjectData(id: string): Promise<Result<ProjectRemovalPurge>>
  updateProject(id: string, updates: RendererProjectUpdate): Promise<Result<RendererProject>>
  /**
   * Saves the sidebar order: the named projects take that order in
   * config.projects; projects left out keep their places.
   */
  reorderProjects(orderedIds: string[]): Promise<Result<RendererProject[]>>
  browseForFolder(title?: string): Promise<Result<string | null>>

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
  ): Promise<Result<RendererHarnessSession>>
  /** Starts a sandboxed session and atomically claims the selected queued task. */
  startHarnessTaskSession(
    projectId: string,
    taskId: string
  ): Promise<Result<RendererHarnessSession>>
  /**
   * Manual trigger for a Nexus-managed embedded (opencode-backed) session:
   * provisions a slot exactly like `startHarnessTaskSession`, then starts a
   * headless opencode process inside it instead of waiting for an external
   * agent to connect. Additive - never replaces `startHarnessTaskSession`.
   */
  startHarnessEmbeddedSession(
    projectId: string,
    taskId: string
  ): Promise<Result<RendererHarnessSession>>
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
    priority?: PlanningPriority,
    /** The model and effort for this run (D42); left out, the project's default. */
    runChoice?: AgentRunChoice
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
  /** Sends the person's message to a running run (D41), labelled as theirs. */
  sendHarnessGuidance(
    projectId: string,
    sessionId: string,
    text: string
  ): Promise<Result<HarnessGuidance>>
  regenerateHarnessToken(projectId: string): Promise<Result<RendererProject>>
  generateAutomationToken(projectId: string): Promise<Result<RendererProject>>
  revokeAutomationToken(projectId: string): Promise<Result<RendererProject>>
  /**
   * Builds the external-agent prompt for a started session (with its token),
   * copies it to the clipboard, and returns the prompt with the token masked.
   */
  copyHarnessSessionPrompt(projectId: string, sessionId: string): Promise<Result<string>>
  /** The Agent Task Prompt card: builds, copies, and returns the masked preview. */
  copyAutomationTaskPrompt(projectId: string, task: string): Promise<Result<string>>
  /** Copies a token's connection text (base URL, token, /help); returns it masked. */
  copyProjectConnection(projectId: string, kind: ProjectTokenKind): Promise<Result<string>>
  /** One token, on demand, for an explicit Reveal action. */
  revealProjectToken(projectId: string, kind: ProjectTokenKind): Promise<Result<string>>
  /** How to connect an AI assistant over MCP (D39), with the token masked. */
  describeMcpConnection(projectId: string): Promise<Result<McpConnection>>
  /** Copies an MCP client configuration; returns it masked. */
  copyMcpClientConfig(projectId: string, form: McpClientForm): Promise<Result<string>>
  /** What a new workspace's setup would run for this project's folder (Automatic mode); read-only. */
  describeProjectSetup(projectId: string): Promise<Result<ResolvedSetup>>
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
  stopEmbeddedHarnessSession(projectId: string, sessionId: string): Promise<Result<void>>
  exportHarnessControlToCheckout(projectId: string): Promise<Result<HarnessControlExport>>
  mergeHarnessExportIntoCheckout(
    projectId: string,
    exportBranch: string,
    humanBranch: string
  ): Promise<Result<HarnessControlExportMerge>>
  /** Read-only: what a session's branch would bring in if merged, diffed against the merge-base. */
  getHarnessSessionDiff(projectId: string, sessionId: string): Promise<Result<HarnessSessionDiff>>
  /** Human-confirmed: stages and commits all reviewed changes in an isolated session workspace. */
  commitHarnessSessionWorkspace(
    projectId: string,
    sessionId: string,
    message: string
  ): Promise<Result<HarnessSession>>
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
  /** The guided agent setup's checks: Git, Nexus AI and the bundled agent runtime (P7.2). */
  checkAgentRequirements(): Promise<Result<AgentRequirements>>
  /** The Agents view's Recent runs: finished agent runs, newest first. */
  listRecentAgentRuns(projectId: string): Promise<Result<RecentAgentRun[]>>
  /** The Agents view's History (R5.3): runs that pass the filter, totals and a breakdown by model. */
  getAgentRunHistory(projectId: string, filter: AgentRunFilter): Promise<Result<AgentRunHistory>>
  /** Saves the filtered history as CSV; the file's path, or null when the person cancelled. */
  exportAgentRunHistory(projectId: string, filter: AgentRunFilter): Promise<Result<string | null>>
  /** How much of each token limit the built-in agent has used (D43). */
  getAgentUsage(projectId: string): Promise<Result<AgentUsageStatus>>
  updateProjectAutoDispatchConfig(
    projectId: string,
    updates: Partial<ProjectAutoDispatchConfig>
  ): Promise<Result<ProjectAutoDispatchConfig>>
  setHarnessTaskHold(projectId: string, taskId: string, hold: boolean): Promise<Result<HarnessTask>>
  /**
   * The model and effort for a queued task's run (D42); '' is the default.
   * Refused once a run has taken the task, and checked as Settings checks it.
   */
  setHarnessTaskRunModel(
    projectId: string,
    taskId: string,
    choice: AgentRunChoice
  ): Promise<Result<HarnessTask>>
  /**
   * Reject an agent's finished work: discards its workspace, records the reason
   * on the task, and routes the task by `disposition` — 'retry' (back in the
   * queue carrying the reason), 'rework' (queue entry cancelled, work item
   * returns to Ready for a human to revise), or 'hold' (queued but held, which
   * reads as Blocked on the board).
   */
  rejectHarnessSessionWorkspace(
    projectId: string,
    sessionId: string,
    reason: string,
    disposition: HarnessTaskRejection['disposition'],
    /** "Run again with…": the next run's model and effort, with disposition 'retry' only. */
    runAgainWith?: AgentRunChoice
  ): Promise<Result<HarnessSession>>
  getHarnessSessionTranscript(
    projectId: string,
    sessionId: string
  ): Promise<Result<SessionTranscriptEntry[]>>

  // --- AI Chat ---
  sendMessage(
    conversationId: string,
    message: string,
    projectScope: string | null,
    /** Library items attached to this message (project notes chat only). */
    selectedItemIds?: string[]
  ): Promise<Result<void>>
  getConversations(): Promise<Result<AIConversation[]>>
  getConversation(id: string): Promise<Result<AIConversation>>
  createConversation(title?: string, projectId?: string | null): Promise<Result<AIConversation>>
  deleteConversation(id: string): Promise<Result<void>>
  /** Saves an AI-authored project status note outside the watched project directory. */
  saveProjectStatusNote(projectId: string, content: string): Promise<Result<string>>
  /** Tests the saved settings, or a connection being set up (`draft`). */
  testAIConnection(draft?: AIConnectionDraft): Promise<Result<AIConnectionTest>>
  /** Asks the provider which models the key can use: the saved settings, or `draft`. */
  listAIModels(draft?: AIConnectionDraft): Promise<Result<AIModelInfo[]>>
  /** The effort levels the model takes, from its provider; may send one-word test requests. */
  getAIModelEffortSupport(draft?: AIConnectionDraft): Promise<Result<AIModelEffortSupport>>
  /**
   * "Find it": asks a local provider (Ollama, LM Studio) at its one default
   * address which models it has. Only on this call; nothing scans by itself.
   */
  findLocalAI(presetId: string): Promise<Result<LocalAiDetection>>
  /** Opens a provider's official download or key page (its preset's https link) in the browser. */
  openAIProviderPage(presetId: string): Promise<Result<void>>
  /** Settings › AI "What Nexus AI sends". */
  getAIPrivacy(): Promise<Result<AIPrivacyStatement>>
  /** "Nexus AI can read this project" and its profile (Auto, Software, General). */
  getProjectAISettings(projectId: string): Promise<Result<ProjectAiSettings>>
  updateProjectAISettings(
    projectId: string,
    updates: { access?: boolean; profileSetting?: ProjectAiSettings['profileSetting'] }
  ): Promise<Result<ProjectAiSettings>>
  /**
   * Cancels every in-flight AI request, ends every running embedded agent
   * session, and holds automatic dispatch off until `resumeAI`.
   */
  emergencyStopAI(): Promise<Result<AIHaltState>>
  resumeAI(): Promise<Result<AIHaltState>>
  getAIHaltState(): Promise<Result<AIHaltState>>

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
  deletePlanningGoal(goalId: string): Promise<Result<void>>
  getPlanningMilestones(projectId: string): Promise<Result<PlanningMilestone[]>>
  createPlanningMilestone(
    projectId: string,
    input: CreatePlanningMilestoneInput
  ): Promise<Result<PlanningMilestone>>
  updatePlanningMilestone(
    milestoneId: string,
    updates: UpdatePlanningMilestoneInput
  ): Promise<Result<PlanningMilestone>>
  deletePlanningMilestone(milestoneId: string): Promise<Result<void>>
  /** A project's iterations (R6.1, D44), oldest first. */
  getPlanningIterations(projectId: string): Promise<Result<PlanningIteration[]>>
  createPlanningIteration(
    projectId: string,
    input: CreatePlanningIterationInput
  ): Promise<Result<PlanningIteration>>
  updatePlanningIteration(
    iterationId: string,
    updates: UpdatePlanningIterationInput
  ): Promise<Result<PlanningIteration>>
  /** Makes it the active iteration; refused while another is active. */
  startPlanningIteration(iterationId: string): Promise<Result<PlanningIteration>>
  /** Finishes the active iteration, moving unfinished tasks to the next one or to none. */
  finishPlanningIteration(
    iterationId: string,
    carryOver: PlanningIterationCarryOver
  ): Promise<Result<PlanningIterationFinish>>
  /** Deletes it; its tasks keep everything but the iteration. Pass the result to restore. */
  deletePlanningIteration(iterationId: string): Promise<Result<PlanningIterationDeletion>>
  restorePlanningIteration(deletion: PlanningIterationDeletion): Promise<Result<PlanningIteration>>
  /** A project's rules (R6.2, D45), oldest first: the order they run in. */
  getPlanningRules(projectId: string): Promise<Result<PlanningRule[]>>
  createPlanningRule(
    projectId: string,
    input: CreatePlanningRuleInput
  ): Promise<Result<PlanningRule>>
  /** Any of name, enabled (the on and off switch), trigger, conditions and actions. */
  updatePlanningRule(
    ruleId: string,
    updates: UpdatePlanningRuleInput
  ): Promise<Result<PlanningRule>>
  /** Deletes a rule; what it already did stays. Pass the result to restore. */
  deletePlanningRule(ruleId: string): Promise<Result<PlanningRuleDeletion>>
  restorePlanningRule(deletion: PlanningRuleDeletion): Promise<Result<PlanningRule>>
  /** "Try it on a task…": what these conditions and actions would do to one task, doing nothing. */
  previewPlanningRule(
    projectId: string,
    rule: Pick<CreatePlanningRuleInput, 'conditions' | 'actions'>,
    workItemId: string
  ): Promise<Result<PlanningRulePreview>>
  /** Live items by default; pass 'archived' or 'deleted' for the archive and recycle bin. */
  getPlanningWorkItems(
    projectId: string,
    scope?: PlanningWorkItemScope
  ): Promise<Result<PlanningWorkItem[]>>
  getPlanningWorkItemMetrics(workItemId: string): Promise<Result<PlanningWorkItemMetrics>>
  /** Every live task's metrics in a project, by task id, in one call (P9.1). */
  getPlanningProjectWorkItemMetrics(
    projectId: string
  ): Promise<Result<Record<string, PlanningWorkItemMetrics>>>
  getPlanningStatusTransitions(workItemId: string): Promise<Result<PlanningStatusTransition[]>>
  /**
   * When each of a project's work items last changed status, in one call.
   *
   * The board needs exactly this timestamp per card for its aging colour.
   * Asking `getPlanningStatusTransitions` per item meant one IPC round trip
   * and one query for every work item, repeated on every poll.
   */
  getPlanningLatestStatusChanges(projectId: string): Promise<Result<Record<string, number>>>
  getPlanningMilestoneMetrics(milestoneId: string): Promise<Result<PlanningAggregateMetrics>>
  getPlanningReadiness(milestoneId: string): Promise<Result<PlanningReadinessReport>>
  getPlanningProjectMetrics(projectId: string): Promise<Result<PlanningAggregateMetrics>>
  /** The project dashboard for a range (P6.2); the same report as `GET /reports`. */
  getProjectReport(projectId: string, range: ReportRange): Promise<Result<ProjectReport>>
  createPlanningWorkItem(
    projectId: string,
    input: CreatePlanningWorkItemInput
  ): Promise<Result<PlanningWorkItem>>
  /**
   * Creates every task of a plan in one transaction: any refused row creates
   * nothing, and the error names the first refusal.
   */
  createPlanningWorkItemBatch(
    projectId: string,
    rows: PlanningWorkItemBatchRow[]
  ): Promise<Result<PlanningWorkItem[]>>
  /** Checks a plan without writing: every refused row, or an empty list when it would be created. */
  checkPlanningWorkItemBatch(
    projectId: string,
    rows: PlanningWorkItemBatchRow[]
  ): Promise<Result<PlanningWorkItemBatchRowError[]>>
  updatePlanningWorkItem(
    workItemId: string,
    updates: UpdatePlanningWorkItemInput
  ): Promise<Result<PlanningWorkItem>>
  /**
   * Moves a task in the manual order (D31): before or after another task, or
   * to the start or end of a status, and to `placement.status` when given.
   */
  movePlanningWorkItem(
    workItemId: string,
    placement: PlanningWorkItemPlacement
  ): Promise<Result<PlanningWorkItem>>
  /** Moves the item to the recycle bin; it is purged for good after 30 days. */
  deletePlanningWorkItem(workItemId: string): Promise<Result<void>>
  archivePlanningWorkItem(workItemId: string): Promise<Result<PlanningWorkItem>>
  unarchivePlanningWorkItem(workItemId: string): Promise<Result<PlanningWorkItem>>
  /** Takes an item out of the recycle bin, back to the Board (or archive). */
  restorePlanningWorkItem(workItemId: string): Promise<Result<PlanningWorkItem>>
  deletePlanningWorkItemForever(workItemId: string): Promise<Result<void>>
  /** Ticks or unticks one checklist item; the task's status never changes with it. */
  setPlanningChecklistItemChecked(
    workItemId: string,
    criterionText: string,
    checked: boolean
  ): Promise<Result<PlanningWorkItem>>
  /** Every label used in the project, with its colour. */
  getPlanningLabels(projectId: string): Promise<Result<PlanningLabel[]>>
  setPlanningLabelColor(
    projectId: string,
    name: string,
    color: string
  ): Promise<Result<PlanningLabel>>
  /** Renames the label on every task in the project. */
  renamePlanningLabel(projectId: string, from: string, to: string): Promise<Result<PlanningLabel>>
  /** Removes the label from every task; the result is what `restorePlanningLabel` puts back. */
  deletePlanningLabel(projectId: string, name: string): Promise<Result<PlanningLabelDeletion>>
  restorePlanningLabel(
    projectId: string,
    deletion: PlanningLabelDeletion
  ): Promise<Result<PlanningLabel[]>>
  /** The project's custom fields, in order (R2.2). */
  getPlanningFields(projectId: string): Promise<Result<PlanningFieldDefinition[]>>
  createPlanningField(
    projectId: string,
    input: CreatePlanningFieldInput
  ): Promise<Result<PlanningFieldDefinition>>
  /** Renames a field or replaces its options; the type never changes. */
  updatePlanningField(
    projectId: string,
    fieldId: string,
    input: UpdatePlanningFieldInput
  ): Promise<Result<PlanningFieldDefinition>>
  reorderPlanningFields(
    projectId: string,
    fieldIds: string[]
  ): Promise<Result<PlanningFieldDefinition[]>>
  /** Deletes a field and its values; the result is what `restorePlanningField` puts back. */
  deletePlanningField(projectId: string, fieldId: string): Promise<Result<PlanningFieldDeletion>>
  restorePlanningField(
    projectId: string,
    deletion: PlanningFieldDeletion
  ): Promise<Result<PlanningFieldDefinition>>
  /** A task's time entries, newest first (R2.3). */
  getTaskTimeEntries(projectId: string, workItemId: string): Promise<Result<TimeEntry[]>>
  /** Seconds logged per task in a project, finished entries only: one call for every card. */
  getTimeTotals(projectId: string): Promise<Result<TimeTotals>>
  /** Entries that started in a range, across projects (the Timesheet). */
  listTimeEntries(query: TimeEntryQuery): Promise<Result<TimeEntry[]>>
  createTimeEntry(projectId: string, input: CreateTimeEntryInput): Promise<Result<TimeEntry>>
  updateTimeEntry(
    projectId: string,
    entryId: string,
    input: UpdateTimeEntryInput
  ): Promise<Result<TimeEntry>>
  /** Deletes an entry; the result is what `restoreTimeEntry` puts back. */
  deleteTimeEntry(projectId: string, entryId: string): Promise<Result<TimeEntry>>
  restoreTimeEntry(projectId: string, entry: TimeEntry): Promise<Result<TimeEntry>>
  /** Saves entries in a range as CSV where the person chooses; null when they cancel. */
  exportTimeCsv(query: TimeEntryQuery): Promise<Result<string | null>>
  getTimer(): Promise<Result<TimerState>>
  /** Starts a timer on a task; a timer already running stops (D33). */
  startTimer(projectId: string, workItemId: string): Promise<Result<TimerStart>>
  stopTimer(): Promise<Result<TimeEntry | null>>
  /** Undoes a start: the new entry goes and the stopped timer runs on. */
  undoTimerStart(startedId: string, stoppedId: string | null): Promise<Result<TimerState>>
  /** Keeps a timer found running at start, or stops it at the time Nexus closed (D33). */
  resolveInterruptedTimer(choice: 'keep' | 'stop'): Promise<Result<TimerState>>
  /** A task's comments, changes, status moves and agent runs, newest first (P5.2). */
  getPlanningActivity(
    projectId: string,
    workItemId: string,
    query?: ActivityQuery
  ): Promise<Result<ActivityPage>>
  /** The same across the project, for Overview's Recent activity. */
  getPlanningProjectActivity(
    projectId: string,
    query?: ActivityQuery
  ): Promise<Result<ActivityPage>>
  /** How many comments each of a project's tasks has, for the cards. */
  getPlanningCommentCounts(projectId: string): Promise<Result<Record<string, number>>>
  addPlanningComment(workItemId: string, body: string): Promise<Result<PlanningComment>>
  updatePlanningComment(commentId: string, body: string): Promise<Result<PlanningComment>>
  /** Soft delete; `restorePlanningComment` is the undo. */
  deletePlanningComment(commentId: string): Promise<Result<PlanningComment>>
  restorePlanningComment(commentId: string): Promise<Result<PlanningComment>>
  /** People to assign work to (global). Archived people only with `includeArchived`. */
  getPeople(options?: { includeArchived?: boolean }): Promise<Result<Person[]>>
  createPerson(input: CreatePersonInput): Promise<Result<Person>>
  updatePerson(personId: string, updates: UpdatePersonInput): Promise<Result<Person>>
  archivePerson(personId: string): Promise<Result<Person>>
  unarchivePerson(personId: string): Promise<Result<Person>>
  /** Makes this person Me; whoever was Me before no longer is. */
  setMe(personId: string): Promise<Result<Person>>
  /** Home's Today and Upcoming across every enabled project; `today` is `YYYY-MM-DD`. */
  getMyWork(today: string): Promise<Result<MyWork>>
  /** My work (R3.1): every live task assigned to a person, across the enabled projects. */
  getAssignedTasks(query: AssignedTasksQuery): Promise<Result<AssignedTask[]>>
  /** Workload (R3.2): every unfinished task that can count in the weeks shown, in one call. */
  getWorkloadTasks(query: WorkloadTasksQuery): Promise<Result<AssignedTask[]>>
  /** Blocked tasks, and while agents are on, their questions and reviews. */
  getNeedsYou(): Promise<Result<NeedsYouEntry[]>>
  /** Home's getting-started checklist (P8.1), worked out from real state in main. */
  getGettingStarted(): Promise<Result<GettingStarted>>
  /** Ticks something the person did: tried a view, searched, saw the backups. */
  recordGettingStarted(activity: GettingStartedActivity): Promise<Result<GettingStarted>>
  dismissGettingStarted(): Promise<Result<GettingStarted>>
  getInbox(): Promise<Result<InboxList>>
  setInboxRead(keys: string[], read: boolean): Promise<Result<InboxList>>
  /** `unarchiveInboxItems` is the undo. */
  archiveInboxItems(keys: string[]): Promise<Result<InboxList>>
  unarchiveInboxItems(keys: string[]): Promise<Result<InboxList>>
  markAllInboxRead(): Promise<Result<InboxList>>
  /** A reminder item comes back unread in an hour, or tomorrow at 09:00. */
  snoozeInboxReminder(key: string, until: InboxSnooze): Promise<Result<InboxList>>
  getPlanningRecurrence(workItemId: string): Promise<Result<PlanningRecurrence | null>>
  /** Null stops the task repeating. */
  setPlanningRecurrence(
    workItemId: string,
    input: PlanningRecurrenceInput | null
  ): Promise<Result<PlanningRecurrence | null>>
  /** A task's reminders still to come. */
  getPlanningReminders(workItemId: string): Promise<Result<PlanningReminder[]>>
  /** "Remind me…": `remindAt` is the instant in ms. */
  addPlanningReminder(workItemId: string, remindAt: number): Promise<Result<PlanningReminder>>
  deletePlanningReminder(workItemId: string, reminderId: string): Promise<Result<void>>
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
  /** Every project's column names and hidden columns (R2.4), by project id; a project with standard columns is left out. */
  getPlanningColumnSettings(): Promise<Result<Record<string, PlanningColumnSettings>>>
  /** Renames or hides a project's columns, with D34's refusals. */
  updatePlanningColumnSettings(
    projectId: string,
    change: UpdatePlanningColumnSettingsInput
  ): Promise<Result<PlanningColumnSettings>>
  /** Content search across tasks, comments, decisions, milestones, goals and the Library (P5.7). */
  search(query: string, options?: SearchOptions): Promise<Result<SearchResult[]>>
  /** A project's saved views, defaults included; with no project, every project's named views. */
  listSavedViews(projectId?: string): Promise<Result<SavedView[]>>
  createSavedView(projectId: string, input: CreateSavedViewInput): Promise<Result<SavedView>>
  updateSavedView(viewId: string, updates: UpdateSavedViewInput): Promise<Result<SavedView>>
  /** Returns the deleted view for undo (`restoreSavedView`). */
  deleteSavedView(viewId: string): Promise<Result<SavedView>>
  restoreSavedView(view: SavedView): Promise<Result<SavedView>>
  /** What a project's view opens with, or null before it was first kept. */
  getDefaultSavedView(projectId: string, viewType: SavedViewType): Promise<Result<SavedView | null>>
  setDefaultSavedView(
    projectId: string,
    viewType: SavedViewType,
    config: SavedViewConfig
  ): Promise<Result<SavedView>>
  /** Explicit human action: creates or returns the one harness task linked to this work item. */
  queuePlanningWorkItem(
    projectId: string,
    workItemId: string,
    /** The model and effort for this run (D42); left out, the project's default. */
    runChoice?: AgentRunChoice
  ): Promise<Result<PlanningHarnessHandoff>>
  /**
   * Queues a whole selection in dependency order, skipping what is not yet
   * dispatchable, and reports both halves so the board can say what it did.
   */
  queuePlanningWorkItems(
    projectId: string,
    workItemIds: string[]
  ): Promise<Result<PlanningBulkQueueResult>>
  /** Builds a queued work item's agent handoff, copies it, and returns it with the token masked. */
  copyPlanningAgentHandoff(projectId: string, workItemId: string): Promise<Result<string>>
  breakDownPlanningGoal(
    projectId: string,
    goalId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AIPlanningDraft>>
  approveAIPlanningDraft(
    projectId: string,
    goalId: string,
    suggestions: AIPlanningSuggestionApproval[]
  ): Promise<Result<PlanningWorkItem[]>>
  generateAINextTasks(
    projectId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AINextTasksDraft>>
  reviewAIMilestone(
    projectId: string,
    milestoneId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AIMilestoneAdvisory>>
  getAIMilestoneAdvisory(
    projectId: string,
    milestoneId: string
  ): Promise<Result<AIMilestoneAdvisory | null>>
  approveAINextTasks(
    projectId: string,
    draftId: string,
    suggestions: AINextTaskApproval[]
  ): Promise<Result<PlanningWorkItem[]>>
  generateAIProjectBrief(
    projectId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AIProjectBrief>>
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
  improvePlanningWorkItem(
    projectId: string,
    workItemId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AIWorkItemImprovement>>
  draftAIDecision(projectId: string, workItemId?: string): Promise<Result<AIDecisionDraft>>
  approveAIDecision(
    projectId: string,
    draftId: string,
    approval: AIDecisionApproval
  ): Promise<Result<PlanningDecision>>

  // --- Agent Plan & Split workflow ---
  /** One AI call proposing a goal from library items. Creates nothing. */
  proposeAIGoalFromLibrary(
    projectId: string,
    selectedItemIds: string[]
  ): Promise<Result<AILibraryGoalProposal>>
  generateAIMasterPlan(
    projectId: string,
    goalId: string,
    selectedItemIds?: string[]
  ): Promise<Result<AIMasterPlanDraft>>
  approveAIMasterPlan(
    projectId: string,
    goalId: string,
    draftId: string,
    approval: AIMasterPlanApproval
  ): Promise<Result<AIMasterPlanDraft>>
  /** Starts the split in the background and returns immediately with the initial job. */
  startAITaskSplit(
    projectId: string,
    goalId: string,
    masterPlanDraftId: string,
    selectedItemIds?: string[]
  ): Promise<Result<TaskSplitJob>>
  /** The split job for a goal, if one has run this session. Null when there is none. */
  getAITaskSplitJob(projectId: string, goalId: string): Promise<Result<TaskSplitJob | null>>
  retryAITaskSplitPhase(jobId: string, phaseCode: string): Promise<Result<TaskSplitJob>>
  cancelAITaskSplit(jobId: string): Promise<Result<TaskSplitJob>>
  getAITaskSplitDraft(projectId: string, draftId: string): Promise<Result<AITaskSplitDraft>>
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
  getConfig(): Promise<Result<RendererConfig>>
  /** A missing or empty `ai.apiKey` keeps the saved key. */
  updateConfig(updates: RendererConfigUpdate): Promise<Result<RendererConfig>>
  clearAiApiKey(): Promise<Result<RendererConfig>>
  /** Saves a GitHub token, encrypted in main; the renderer never gets it back (R4.4). */
  setGithubToken(token: string): Promise<Result<RendererConfig>>
  clearGithubToken(): Promise<Result<RendererConfig>>

  // --- Diagnostics ---
  /** Forwards a renderer error to main.log (rate-limited and size-capped in main). */
  logRendererError(report: RendererErrorReport): Promise<Result<void>>
  /** Copies redacted diagnostics text for a bug report to the clipboard. */
  copyDiagnostics(): Promise<Result<void>>
  /**
   * Help › Report a problem: copies the same diagnostics, then opens the
   * repository's new-issue page. The person decides whether to paste them.
   */
  reportProblem(): Promise<Result<void>>
  /** The running version, for About and What's new. */
  getAppVersion(): Promise<Result<string>>
  /** Settings › About › Open source licences (P10.2): THIRD_PARTY_NOTICES.md as text. */
  getThirdPartyNotices(): Promise<Result<string>>

  // --- Updates (P10.1) ---
  /** Where updating stands; `off` in development and portable builds. */
  getUpdateState(): Promise<Result<UpdateState>>
  /** "Check for updates": resolves once the check has answered. */
  checkForUpdates(): Promise<Result<UpdateState>>
  /** Downloads a found update when automatic downloads are off. */
  downloadUpdate(): Promise<Result<UpdateState>>
  /** Restarts into the downloaded update, now or once no agent is working. Never automatic. */
  restartToUpdate(mode: RestartToUpdateMode): Promise<Result<UpdateState>>

  // --- Windows integration (P8.2) ---
  /** Where the person is: the menu's Go list, enabled items and deep links follow it. */
  setMenuContext(context: MenuContext): Promise<Result<void>>
  /** The title bar's menu button: pops up the application menu below it, at window coordinates. */
  popupAppMenu(position: { x: number; y: number }): Promise<Result<void>>
  /** Whether this window draws its own title bar (the setting applies when the window opens). */
  getWindowChrome(): Promise<Result<{ customTitleBar: boolean }>>
  /** The window has saved the edits main asked for with `onFlushEdits` (R1.5). */
  editsFlushed(requestId: number): Promise<Result<void>>

  // --- Performance (P9.1) ---
  /** The first screen (Home or a project view) has rendered: start-up work that waited may run. */
  reportFirstScreen(): Promise<Result<void>>

  // --- System ---
  openInExplorer(path: string): Promise<Result<void>>
  /** Opens an http or https link in the browser (a user guide link); anything else is refused. */
  openExternalLink(url: string): Promise<Result<void>>
  /** The interface language and formatting locale now (P11.1): a reloaded window checks its own. */
  getLocale(): Promise<Result<LocaleInfo>>
  openCheckout(path: string, mode: 'vscode' | 'other'): Promise<Result<void>>
  copyText(text: string): Promise<Result<void>>
  getDatabaseStats(): Promise<Result<DatabaseStats>>
  pruneDatabase(olderThanDays: number): Promise<Result<{ deletedCount: number }>>

  // --- Backups ---
  /** Every backup in the data folder, newest first. */
  listBackups(): Promise<Result<BackupEntry[]>>
  /** Backs up now (a `manual` backup, never deleted automatically). */
  createBackup(): Promise<Result<BackupEntry>>
  /** Saves the current data as a backup, then restarts Nexus and restores `backupId`. */
  restoreBackup(backupId: string): Promise<Result<void>>
  deleteBackup(backupId: string): Promise<Result<void>>
  openBackupsFolder(): Promise<Result<void>>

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

  // --- Project Library ---
  listLibraryItems(projectId: string, query?: LibraryQuery): Promise<Result<LibraryItem[]>>
  getLibraryItem(projectId: string, itemId: string): Promise<Result<LibraryItem>>
  /** Extracted text for documents, the body for everything else. */
  getLibraryItemText(projectId: string, itemId: string): Promise<Result<string>>
  createLibraryItem(projectId: string, input: CreateLibraryItemInput): Promise<Result<LibraryItem>>
  /** Bumps the revision and stores one when title, summary or body change. */
  updateLibraryItem(
    projectId: string,
    itemId: string,
    updates: UpdateLibraryItemInput
  ): Promise<Result<LibraryItem>>
  /** Makes the brief primary; null clears the project's primary brief. */
  setPrimaryBrief(projectId: string, itemId: string | null): Promise<Result<LibraryItem | null>>
  archiveLibraryItem(projectId: string, itemId: string): Promise<Result<LibraryItem>>
  unarchiveLibraryItem(projectId: string, itemId: string): Promise<Result<LibraryItem>>
  /** Permanent: removes the item, its revisions, links and stored files. */
  deleteLibraryItem(projectId: string, itemId: string): Promise<Result<void>>
  listLibraryRevisions(projectId: string, itemId: string): Promise<Result<LibraryRevision[]>>
  restoreLibraryRevision(
    projectId: string,
    itemId: string,
    revision: number
  ): Promise<Result<LibraryItem>>
  /** Bytes from drop or paste; no path ever crosses IPC. */
  importLibraryFiles(
    projectId: string,
    files: ImportLibraryFileInput[]
  ): Promise<Result<ImportLibraryResult[]>>
  /** Main opens the file picker and imports what is chosen; empty when cancelled. */
  pickLibraryFiles(projectId: string): Promise<Result<ImportLibraryResult[]>>
  /** Documents and images open their stored copy; links open in the browser (http/https). */
  openLibraryItemExternally(projectId: string, itemId: string): Promise<Result<void>>
  addWorkItemSource(
    projectId: string,
    workItemId: string,
    itemId: string
  ): Promise<Result<WorkItemSource[]>>
  removeWorkItemSource(
    projectId: string,
    workItemId: string,
    itemId: string
  ): Promise<Result<WorkItemSource[]>>
  listWorkItemSources(projectId: string, workItemId: string): Promise<Result<WorkItemSource[]>>
  listItemWorkItems(projectId: string, itemId: string): Promise<Result<LibraryItemSourceLink[]>>
  /** Ids of work items with a source edited since it was linked (the board marker). */
  listWorkItemsWithChangedSources(projectId: string): Promise<Result<string[]>>
  /** Agent attachment counts per work item id (the board's "N attached" chip). */
  countWorkItemAttachments(projectId: string): Promise<Result<Record<string, number>>>
  attachToWorkItem(
    projectId: string,
    workItemId: string,
    itemId: string,
    attachedBy: LibraryAttachedBy
  ): Promise<Result<WorkItemAttachment[]>>
  detachFromWorkItem(
    projectId: string,
    workItemId: string,
    itemId: string
  ): Promise<Result<WorkItemAttachment[]>>
  listWorkItemAttachments(
    projectId: string,
    workItemId: string
  ): Promise<Result<WorkItemAttachment[]>>
  listItemAttachments(
    projectId: string,
    itemId: string
  ): Promise<Result<LibraryItemAttachmentLink[]>>
  getLibraryAiContextSummary(
    projectId: string,
    selectedItemIds?: string[]
  ): Promise<Result<LibraryAiContextSummary>>

  // --- Subscriptions (returns unsubscribe function) ---
  onWatchEvent(callback: (event: WatchEvent) => void): () => void
  onAIStreamChunk(callback: (chunk: AIStreamChunk) => void): () => void
  onProjectStateChange(callback: (state: ProjectStateUpdate) => void): () => void
  onNotification(callback: (notification: NexusNotification) => void): () => void
  onTaskSplitProgress(callback: (job: TaskSplitJob) => void): () => void
  onCodeCommandOutput(callback: (event: CodeCommandOutputEvent) => void): () => void
  /** Windows' accent colour (`#RRGGBB`) whenever the user changes it. */
  onWindowsAccentChanged(callback: (color: string | null) => void): () => void
  /** The interface language or formatting locale changed (P11.1). */
  onLocaleChanged(callback: (locale: LocaleInfo) => void): () => void
  /** Main asks the window to open something: a clicked notification (P5.6). */
  onNavigate(callback: (request: NavigateRequest) => void): () => void
  /** A command from the application menu, the title bar's menu button or the tray (P8.2). */
  onAppCommand(callback: (command: AppCommand) => void): () => void
  /** Updating moved on: checking, downloading, ready to restart (P10.1). */
  onUpdateState(callback: (state: UpdateState) => void): () => void
  /** A time entry or the timer changed, from any surface (R2.3). */
  onTimeChange(callback: (change: { projectId: string }) => void): () => void
  /**
   * Nexus is quitting: save edits still waiting for their pause, then answer
   * with `editsFlushed(requestId)` (R1.5, D30).
   */
  onFlushEdits(callback: (requestId: number) => void): () => void

  // --- Values ---
  /**
   * The appearance main started this window with (theme, density, accent),
   * read-only. Applied before React renders, so there is no flash of the
   * wrong theme. Null if the window was opened without it.
   */
  readonly initialAppearance: Readonly<InitialAppearance> | null
  /** The language and formatting locale the window opened in (P11.1). */
  readonly initialLocale: Readonly<LocaleInfo> | null
}
