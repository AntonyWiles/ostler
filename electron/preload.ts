import { contextBridge, ipcRenderer } from 'electron'
// Values from the modules that hold them, never the '@shared/ostler-api' barrel:
// the barrel also brings in modules that need i18next, which a sandboxed
// preload cannot load (P11.1).
import { IPC_CHANNELS } from '@shared/ostler-api/ipc-types'
import { parseAppearanceArgument } from '@shared/ostler-api/appearance-types'
import { parseLocaleArgument } from '@shared/ostler-api/locale-types'
import { OFF_SCREEN_ARGUMENT } from '@shared/off-screen-clipboard'
import { keepClipboardKeysInOstler } from './preload-clipboard'
import type {
  OstlerAPI,
  WatchEvent,
  AIStreamChunk,
  ProjectStateUpdate,
  OstlerNotification,
  CodeCommandOutputEvent,
  TaskSplitJob,
  AskOstlerProgress,
  NavigateRequest,
  AppCommand,
  UpdateState,
  LocaleInfo,
  FocusChange,
  WindowState
} from '@shared/ostler-api'
import type { TryRun } from '@shared/try-it'

function subscribe<T>(channel: string, callback: (data: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, data: T) => callback(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: OstlerAPI = {
  // --- Projects ---
  getProjects: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECTS),
  getNewProjectDefaults: () => ipcRenderer.invoke(IPC_CHANNELS.GET_NEW_PROJECT_DEFAULTS),
  checkNewProjectLocation: (parentPath, folderName) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHECK_NEW_PROJECT_LOCATION, parentPath, folderName),
  createProject: (request) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_PROJECT, request),
  listProjectTemplates: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_PROJECT_TEMPLATES),
  saveProjectAsTemplate: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_PROJECT_AS_TEMPLATE, projectId, input),
  renameProjectTemplate: (templateId, name) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_PROJECT_TEMPLATE, templateId, name),
  deleteProjectTemplate: (templateId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PROJECT_TEMPLATE, templateId),
  restoreProjectTemplate: (templateId, pkg) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PROJECT_TEMPLATE, templateId, pkg),
  exportProjectTemplateFile: (templateId) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PROJECT_TEMPLATE_FILE, templateId),
  importTemplateFile: () => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_TEMPLATE_FILE),
  pickImportFile: (mode) => ipcRenderer.invoke(IPC_CHANNELS.PICK_IMPORT_FILE, mode),
  forgetImportFile: (fileId) => ipcRenderer.invoke(IPC_CHANNELS.FORGET_IMPORT_FILE, fileId),
  unlockImportFile: (fileId, password) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNLOCK_IMPORT_FILE, fileId, password),
  previewCsvImport: (fileId, options, projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_CSV_IMPORT, fileId, options, projectId),
  previewTrelloImport: (fileId, options, projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_TRELLO_IMPORT, fileId, options, projectId),
  runImport: (fileId, request, target) =>
    ipcRenderer.invoke(IPC_CHANNELS.RUN_IMPORT, fileId, request, target),
  listImportBatches: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_IMPORT_BATCHES),
  checkUndoImport: (batchId) => ipcRenderer.invoke(IPC_CHANNELS.CHECK_UNDO_IMPORT, batchId),
  undoImport: (batchId, includeChanged) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_IMPORT, batchId, includeChanged),
  loadGithubIssues: (query) => ipcRenderer.invoke(IPC_CHANNELS.LOAD_GITHUB_ISSUES, query),
  previewGithubImport: (fileId, projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_GITHUB_IMPORT, fileId, projectId),
  refreshGithubLinks: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REFRESH_GITHUB_LINKS, projectId, workItemId),
  addGithubLink: (projectId, workItemId, reference) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_GITHUB_LINK, projectId, workItemId, reference),
  removeGithubLink: (projectId, linkId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_GITHUB_LINK, projectId, linkId),
  restoreGithubLink: (projectId, link) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_GITHUB_LINK, projectId, link),
  suggestGithubRepository: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUGGEST_GITHUB_REPOSITORY, projectId),
  restoreImport: (batchId, taskIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_IMPORT, batchId, taskIds),
  exportProject: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PROJECT, projectId, options),
  exportTasksCsv: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TASKS_CSV, projectId, request),
  editInExcel: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.EDIT_IN_EXCEL, projectId, request),
  previewBringBack: (projectId, editId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_BRING_BACK, projectId, editId),
  applyBringBack: (projectId, fileId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPLY_BRING_BACK, projectId, fileId, request),
  restoreTaskValues: (projectId, restores) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_TASK_VALUES, projectId, restores),
  exportCalendarFile: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CALENDAR_FILE, projectId, options),
  exportTimelineSlides: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TIMELINE_SLIDES, projectId, options),
  exportShareReport: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_SHARE_REPORT, projectId, options),
  printProjectView: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.PRINT_PROJECT_VIEW, projectId, request),
  printMyWeek: (request) => ipcRenderer.invoke(IPC_CHANNELS.PRINT_MY_WEEK, request),
  printYearInReview: (request) => ipcRenderer.invoke(IPC_CHANNELS.PRINT_YEAR_IN_REVIEW, request),
  printTimelineOverview: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.PRINT_TIMELINE_OVERVIEW, request),
  printRoundComparison: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.PRINT_ROUND_COMPARISON, request),
  exportRoundComparisonCsv: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_ROUND_COMPARISON_CSV, request),
  linkProjectFolder: (id, path) => ipcRenderer.invoke(IPC_CHANNELS.LINK_PROJECT_FOLDER, id, path),
  unlinkProjectFolder: (id) => ipcRenderer.invoke(IPC_CHANNELS.UNLINK_PROJECT_FOLDER, id),
  removeProject: (id) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_PROJECT, id),
  getProjectRemovalInventory: (id) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_REMOVAL_INVENTORY, id),
  archiveProjectData: (id) => ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_PROJECT_DATA, id),
  purgeProjectData: (id) => ipcRenderer.invoke(IPC_CHANNELS.PURGE_PROJECT_DATA, id),
  getDemoProjects: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DEMO_PROJECTS),
  removeDemoProjects: () => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_DEMO_PROJECTS),
  listProjectBackups: (id) => ipcRenderer.invoke(IPC_CHANNELS.LIST_PROJECT_BACKUPS, id),
  createProjectBackup: (id) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_PROJECT_BACKUP, id),
  deleteProjectBackup: (id, backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PROJECT_BACKUP, id, backupId),
  verifyProjectBackup: (id, backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.VERIFY_PROJECT_BACKUP, id, backupId),
  writeProjectBackupChecksum: (id, backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.WRITE_PROJECT_BACKUP_CHECKSUM, id, backupId),
  showProjectBackup: (id, backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHOW_PROJECT_BACKUP, id, backupId),
  openProjectBackup: (id, backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_PROJECT_BACKUP, id, backupId),
  writeChecksumFile: () => ipcRenderer.invoke(IPC_CHANNELS.WRITE_CHECKSUM_FILE),
  verifyChecksumFile: () => ipcRenderer.invoke(IPC_CHANNELS.VERIFY_CHECKSUM_FILE),
  checkProjectRecords: (id) => ipcRenderer.invoke(IPC_CHANNELS.CHECK_PROJECT_RECORDS, id),
  repairProjectRecords: (id) => ipcRenderer.invoke(IPC_CHANNELS.REPAIR_PROJECT_RECORDS, id),
  updateProject(id, updates) {
    return ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT, id, updates)
  },
  reorderProjects: (orderedIds) => ipcRenderer.invoke(IPC_CHANNELS.REORDER_PROJECTS, orderedIds),
  getAreas: () => ipcRenderer.invoke(IPC_CHANNELS.GET_AREAS),
  saveAreas: (areas, assignments) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_AREAS, areas, assignments),
  browseForFolder: (title) => ipcRenderer.invoke(IPC_CHANNELS.BROWSE_FOR_FOLDER, title),

  // --- Watcher ---
  getWatcherStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_WATCHER_STATUS),
  pauseWatcher: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.PAUSE_WATCHER, projectId),
  resumeWatcher: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.RESUME_WATCHER, projectId),

  // --- Events ---
  getRecentEvents: (options) => ipcRenderer.invoke(IPC_CHANNELS.GET_RECENT_EVENTS, options),
  getEventStats: (projectId, windowMs) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_EVENT_STATS, projectId, windowMs),
  exportEvents: (options) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_EVENTS, options),

  // --- Git ---
  getGitState: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_GIT_STATE, projectId),
  getGitLog: (projectId, limit) => ipcRenderer.invoke(IPC_CHANNELS.GET_GIT_LOG, projectId, limit),
  getGitFileDiff: (projectId, commitHash, filePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_GIT_FILE_DIFF, projectId, commitHash, filePath),
  getGitBranchGraph: (projectId, maxCount) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_GIT_BRANCH_GRAPH, projectId, maxCount),

  // --- Harness ---
  getHarnessState: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_HARNESS_STATE, projectId),
  startHarnessTaskSession: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_TASK_SESSION, projectId, taskId),
  startHarnessEmbeddedSession: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_EMBEDDED_SESSION, projectId, taskId),
  updateHarnessSession: (projectId, sessionId, note, done) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_UPDATE_SESSION, projectId, sessionId, note, done),
  addHarnessTask: (projectId, title, details, priority, runChoice) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_ADD_TASK,
      projectId,
      title,
      details,
      priority,
      runChoice
    ),
  updateHarnessTask: (projectId, taskId, action, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_UPDATE_TASK, projectId, taskId, action, sessionId),
  getHarnessReport: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_HARNESS_REPORT, projectId),
  answerHarnessQuestion: (projectId, questionId, answer) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_ANSWER_QUESTION, projectId, questionId, answer),
  getHarnessSessionPlan: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_PLAN, projectId, sessionId),
  approveHarnessPlan: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_APPROVE_PLAN, projectId, sessionId),
  requestHarnessPlanChanges: (projectId, sessionId, note) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_REQUEST_PLAN_CHANGES, projectId, sessionId, note),
  listWorkItemPlans: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_WORK_ITEM_PLANS, workItemId),
  sendHarnessGuidance: (projectId, sessionId, text) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SEND_GUIDANCE, projectId, sessionId, text),
  generateAutomationToken: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTOMATION_GENERATE_TOKEN, projectId),
  revokeAutomationToken: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTOMATION_REVOKE_TOKEN, projectId),
  cancelHarnessTask: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_CANCEL_TASK, projectId, taskId),
  reorderHarnessTasks: (projectId, orderedTaskIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_REORDER_TASKS, projectId, orderedTaskIds),
  setHarnessTaskPriority: (projectId, taskId, priority) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_PRIORITY, projectId, taskId, priority),
  setHarnessTaskAutoContinue: (projectId, taskId, enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_AUTO_CONTINUE, projectId, taskId, enabled),
  stopHarnessSession: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_STOP_SESSION, projectId, sessionId),
  applyHarnessTaskWork: (projectId, sessionId, onCurrentVersion) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_APPLY_TASK_WORK,
      projectId,
      sessionId,
      onCurrentVersion
    ),
  discardHarnessTaskWork: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_DISCARD_TASK_WORK, projectId, sessionId),
  acceptTriagedWorkItem: (projectId, workItemId, fields) =>
    ipcRenderer.invoke(IPC_CHANNELS.ACCEPT_TRIAGED_WORK_ITEM, projectId, workItemId, fields),
  acceptAllTriagedWorkItems: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.ACCEPT_ALL_TRIAGED_WORK_ITEMS, projectId),
  moveTriagedWorkItem: (projectId, workItemId, toProjectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.MOVE_TRIAGED_WORK_ITEM, projectId, workItemId, toProjectId),
  undoTriageMove: (projectId, move) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_TRIAGE_MOVE, projectId, move),
  getTriage: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_TRIAGE, projectId),
  getProjectUsage: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_USAGE),
  suggestTriage: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUGGEST_AI_TRIAGE, projectId, workItemId),
  getTryRun: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_TRY_RUN, projectId, sessionId),
  startTryRun: (projectId, sessionId, acknowledged) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_TRY_RUN, projectId, sessionId, acknowledged),
  stopTryRun: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOP_TRY_RUN, projectId, sessionId),
  undoTryLeftFiles: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_TRY_LEFT_FILES, projectId, sessionId),
  keepTryLeftFiles: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.KEEP_TRY_LEFT_FILES, projectId, sessionId),
  openTryAddress: (url) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_TRY_ADDRESS, url),
  sendBackHarnessTaskWork: (projectId, sessionId, reason, disposition, runAgainWith) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_SEND_BACK_TASK_WORK,
      projectId,
      sessionId,
      reason,
      disposition,
      runAgainWith
    ),
  saveHarnessReviewDrafts: (projectId, sessionId, drafts) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SAVE_REVIEW_DRAFTS, projectId, sessionId, drafts),
  startHarnessReview: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_REVIEW, projectId, sessionId),
  dismissHarnessReviewFinding: (projectId, sessionId, findingId, dismissed) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_DISMISS_REVIEW_FINDING,
      projectId,
      sessionId,
      findingId,
      dismissed
    ),
  bringBackHarnessTaskWork: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_BRING_BACK_TASK_WORK, projectId, sessionId),
  getProjectHistory: (projectId, filter) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_HISTORY, projectId, filter),
  undoHistoryEntries: (projectId, entryIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_HISTORY_ENTRIES, projectId, entryIds),
  restoreHistoryEntry: (projectId, entryId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_HISTORY_ENTRY, projectId, entryId),
  getAgentStorage: () => ipcRenderer.invoke(IPC_CHANNELS.GET_AGENT_STORAGE),
  removeLegacyAgentFiles: () => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_LEGACY_AGENT_FILES),
  retryLegacyMigration: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RETRY_LEGACY_MIGRATION, projectId),
  getHarnessSessionDiff: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_DIFF, projectId, sessionId),
  checkAgentRequirements: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_AGENT_REQUIREMENTS),
  listRecentAgentRuns: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_LIST_RECENT_RUNS, projectId),
  getAgentRunHistory: (projectId, filter) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_RUN_HISTORY, projectId, filter),
  exportAgentRunHistory: (projectId, filter) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_EXPORT_RUN_HISTORY, projectId, filter),
  getAgentUsage: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.HARNESS_AGENT_USAGE, projectId),
  getProjectAutoDispatchConfig: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_AUTO_DISPATCH_CONFIG, projectId),
  updateProjectAutoDispatchConfig: (projectId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT_AUTO_DISPATCH_CONFIG, projectId, updates),
  setHarnessTaskHold: (projectId, taskId, hold) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_HOLD, projectId, taskId, hold),
  setHarnessTaskRunModel: (projectId, taskId, choice) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_RUN_MODEL, projectId, taskId, choice),
  getHarnessSessionTranscript: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_TRANSCRIPT, projectId, sessionId),

  // --- AI Chat ---
  sendMessage: (conversationId, message, projectScope, selectedItemIds) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SEND_MESSAGE,
      conversationId,
      message,
      projectScope,
      selectedItemIds
    ),
  getConversations: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CONVERSATIONS),
  getConversation: (id) => ipcRenderer.invoke(IPC_CHANNELS.GET_CONVERSATION, id),
  createConversation: (title, projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_CONVERSATION, title, projectId),
  deleteConversation: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_CONVERSATION, id),
  saveProjectStatusNote: (projectId, content) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_PROJECT_STATUS_NOTE, projectId, content),
  testAIConnection: (draft) => ipcRenderer.invoke(IPC_CHANNELS.TEST_AI_CONNECTION, draft),
  listAIModels: (draft) => ipcRenderer.invoke(IPC_CHANNELS.LIST_AI_MODELS, draft),
  getAIModelEffortSupport: (draft) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AI_MODEL_EFFORT_SUPPORT, draft),
  findLocalAI: (presetId) => ipcRenderer.invoke(IPC_CHANNELS.FIND_LOCAL_AI, presetId),
  openAIProviderPage: (presetId) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_AI_PROVIDER_PAGE, presetId),
  getProjectAISettings: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_AI_SETTINGS, projectId),
  updateProjectAISettings: (projectId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT_AI_SETTINGS, projectId, updates),
  emergencyStopAI: () => ipcRenderer.invoke(IPC_CHANNELS.EMERGENCY_STOP_AI),
  resumeAI: () => ipcRenderer.invoke(IPC_CHANNELS.RESUME_AI),
  getAIHaltState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_AI_HALT_STATE),

  // --- AI Task Review ---
  getTaskReviews: (workItemId) => ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_GET, workItemId),
  refreshTaskReview: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_REFRESH, projectId, workItemId),
  annotateTaskReview: (reviewId, workItemId, humanComment) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_ANNOTATE, reviewId, workItemId, humanComment),
  acceptTaskReview: (reviewId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_ACCEPT, reviewId, workItemId),
  dismissTaskReview: (reviewId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_DISMISS, reviewId, workItemId),
  resolveTaskReview: (reviewId, workItemId, includeComment) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_REVIEW_RESOLVE, reviewId, workItemId, includeComment),

  // --- Planning ---
  getPlanningGoals: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_GOALS, projectId),
  createPlanningGoal: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_GOAL, projectId, input),
  updatePlanningGoal: (goalId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_GOAL, goalId, updates),
  deletePlanningGoal: (goalId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_GOAL, goalId),
  getPlanningMilestones: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_MILESTONES, projectId),
  createPlanningMilestone: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_MILESTONE, projectId, input),
  updatePlanningMilestone: (milestoneId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_MILESTONE, milestoneId, updates),
  deletePlanningMilestone: (milestoneId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_MILESTONE, milestoneId, options),
  setMilestoneRepeat: (milestoneId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_MILESTONE_REPEAT, milestoneId, input),
  previewMilestoneRound: (milestoneId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_MILESTONE_ROUND, milestoneId, input),
  startNextMilestoneRound: (milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_NEXT_MILESTONE_ROUND, milestoneId),
  getPlanningIterations: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_ITERATIONS, projectId),
  createPlanningIteration: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_ITERATION, projectId, input),
  updatePlanningIteration: (iterationId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_ITERATION, iterationId, updates),
  startPlanningIteration: (iterationId) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_PLANNING_ITERATION, iterationId),
  finishPlanningIteration: (iterationId, carryOver) =>
    ipcRenderer.invoke(IPC_CHANNELS.FINISH_PLANNING_ITERATION, iterationId, carryOver),
  deletePlanningIteration: (iterationId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_ITERATION, iterationId),
  restorePlanningIteration: (deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_ITERATION, deletion),
  getPlanningTaskTypes: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_TASK_TYPES, projectId),
  createPlanningTaskType: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_TASK_TYPE, projectId, input),
  updatePlanningTaskType: (typeId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_TASK_TYPE, typeId, updates),
  reorderPlanningTaskTypes: (projectId, typeIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.REORDER_PLANNING_TASK_TYPES, projectId, typeIds),
  deletePlanningTaskType: (typeId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_TASK_TYPE, typeId),
  restorePlanningTaskType: (deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_TASK_TYPE, deletion),
  listSubprojects: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_SUBPROJECTS, projectId),
  createSubproject: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_SUBPROJECT, projectId, input),
  updateSubproject: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SUBPROJECT, id, input),
  moveSubproject: (id, direction) =>
    ipcRenderer.invoke(IPC_CHANNELS.MOVE_SUBPROJECT, id, direction),
  archiveSubproject: (id, archived) =>
    ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_SUBPROJECT, id, archived),
  deleteSubproject: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_SUBPROJECT, id),
  getPlanningRules: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_RULES, projectId),
  createPlanningRule: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_RULE, projectId, input),
  updatePlanningRule: (ruleId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_RULE, ruleId, updates),
  deletePlanningRule: (ruleId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_RULE, ruleId),
  restorePlanningRule: (deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_RULE, deletion),
  previewPlanningRule: (projectId, rule, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_PLANNING_RULE, projectId, rule, workItemId),
  getTaskTemplates: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_TASK_TEMPLATES, projectId),
  getAllTaskTemplates: () => ipcRenderer.invoke(IPC_CHANNELS.GET_ALL_TASK_TEMPLATES),
  saveTaskTemplateFromWorkItem: (workItemId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_TASK_TEMPLATE_FROM_WORK_ITEM, workItemId, input),
  updateTaskTemplate: (templateId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_TASK_TEMPLATE, templateId, updates),
  deleteTaskTemplate: (templateId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_TASK_TEMPLATE, templateId),
  restoreTaskTemplate: (deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_TASK_TEMPLATE, deletion),
  useTaskTemplate: (projectId, templateId, overrides) =>
    ipcRenderer.invoke(IPC_CHANNELS.USE_TASK_TEMPLATE, projectId, templateId, overrides),
  runPlaybook: (projectId, templateId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.RUN_PLAYBOOK, projectId, templateId, input),
  getPlanningWorkItems: (projectId, scope) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WORK_ITEMS, projectId, scope),
  getWorkItemCommits: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_WORK_ITEM_COMMITS, projectId, workItemId),
  getPlanningWorkItemMetrics: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WORK_ITEM_METRICS, workItemId),
  getPlanningProjectWorkItemMetrics: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_PROJECT_WORK_ITEM_METRICS, projectId),
  getPlanningStatusTransitions: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_STATUS_TRANSITIONS, workItemId),
  getPlanningLatestStatusChanges: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_LATEST_STATUS_CHANGES, projectId),
  getPlanningMilestoneMetrics: (milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_MILESTONE_METRICS, milestoneId),
  getPlanningReadiness: (milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_READINESS, milestoneId),
  getPlanningProjectMetrics: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_PROJECT_METRICS, projectId),
  getProjectReport: (projectId, range) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_REPORT, projectId, range),
  getRoundComparison: (projectId, milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_ROUND_COMPARISON, projectId, milestoneId),
  createPlanningWorkItem: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_WORK_ITEM, projectId, input),
  createPlanningWorkItemBatch: (projectId, rows) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_WORK_ITEM_BATCH, projectId, rows),
  checkPlanningWorkItemBatch: (projectId, rows) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHECK_PLANNING_WORK_ITEM_BATCH, projectId, rows),
  updatePlanningWorkItem: (workItemId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_WORK_ITEM, workItemId, updates),
  movePlanningWorkItem: (workItemId, placement) =>
    ipcRenderer.invoke(IPC_CHANNELS.MOVE_PLANNING_WORK_ITEM, workItemId, placement),
  deletePlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_WORK_ITEM, workItemId),
  archivePlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_PLANNING_WORK_ITEM, workItemId),
  unarchivePlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNARCHIVE_PLANNING_WORK_ITEM, workItemId),
  closePlanningWorkItemAsWontDo: (workItemId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.WONT_DO_PLANNING_WORK_ITEM, workItemId, options),
  restorePlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_WORK_ITEM, workItemId),
  deletePlanningWorkItemForever: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_WORK_ITEM_FOREVER, workItemId),
  getPlanningWorkItemLinks: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WORK_ITEM_LINKS, workItemId),
  resolveItemLinks: (refs) => ipcRenderer.invoke(IPC_CHANNELS.RESOLVE_ITEM_LINKS, refs),
  getLinkedFrom: (kind, id) => ipcRenderer.invoke(IPC_CHANNELS.GET_LINKED_FROM, kind, id),
  queryLiveLists: (projectId, blocks) =>
    ipcRenderer.invoke(IPC_CHANNELS.QUERY_LIVE_LISTS, projectId, blocks),
  getPlanningDescriptionVersions: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_DESCRIPTION_VERSIONS, workItemId),
  restorePlanningDescriptionVersion: (workItemId, versionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_DESCRIPTION_VERSION, workItemId, versionId),
  addPlanningWorkItemLink: (workItemId, toWorkItemId, kind) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_PLANNING_WORK_ITEM_LINK, workItemId, toWorkItemId, kind),
  removePlanningWorkItemLink: (workItemId, linkId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_PLANNING_WORK_ITEM_LINK, workItemId, linkId),
  markPlanningWorkItemDuplicate: (workItemId, originalId) =>
    ipcRenderer.invoke(IPC_CHANNELS.MARK_PLANNING_WORK_ITEM_DUPLICATE, workItemId, originalId),
  copyPlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_PLANNING_WORK_ITEM, workItemId),
  setPlanningChecklistItemChecked: (workItemId, criterionText, checked) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SET_PLANNING_CHECKLIST_ITEM_CHECKED,
      workItemId,
      criterionText,
      checked
    ),
  setPlanningChecklistItemDetails: (workItemId, criterionText, details) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SET_PLANNING_CHECKLIST_ITEM_DETAILS,
      workItemId,
      criterionText,
      details
    ),
  renamePlanningChecklistItem: (workItemId, from, to) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_PLANNING_CHECKLIST_ITEM, workItemId, from, to),
  getPlanningLabels: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_LABELS, projectId),
  setPlanningLabelColor: (projectId, name, color) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PLANNING_LABEL_COLOR, projectId, name, color),
  renamePlanningLabel: (projectId, from, to) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_PLANNING_LABEL, projectId, from, to),
  deletePlanningLabel: (projectId, name) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_LABEL, projectId, name),
  restorePlanningLabel: (projectId, deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_LABEL, projectId, deletion),
  getPlanningFields: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_FIELDS, projectId),
  createPlanningField: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_FIELD, projectId, input),
  updatePlanningField: (projectId, fieldId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_FIELD, projectId, fieldId, input),
  reorderPlanningFields: (projectId, fieldIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.REORDER_PLANNING_FIELDS, projectId, fieldIds),
  deletePlanningField: (projectId, fieldId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_FIELD, projectId, fieldId),
  restorePlanningField: (projectId, deletion) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_FIELD, projectId, deletion),
  suggestAiFieldValue: (projectId, workItemId, fieldId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUGGEST_AI_FIELD_VALUE, projectId, workItemId, fieldId),
  applyAiFieldFills: (projectId, fieldId, fills, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPLY_AI_FIELD_FILLS, projectId, fieldId, fills, options),
  restoreAiFieldFills: (projectId, undo) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_AI_FIELD_FILLS, projectId, undo),
  getTaskTimeEntries: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_TASK_TIME_ENTRIES, projectId, workItemId),
  getTimeTotals: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_TIME_TOTALS, projectId),
  listTimeEntries: (query) => ipcRenderer.invoke(IPC_CHANNELS.LIST_TIME_ENTRIES, query),
  createTimeEntry: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_TIME_ENTRY, projectId, input),
  updateTimeEntry: (projectId, entryId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_TIME_ENTRY, projectId, entryId, input),
  deleteTimeEntry: (projectId, entryId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_TIME_ENTRY, projectId, entryId),
  restoreTimeEntry: (projectId, entry) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_TIME_ENTRY, projectId, entry),
  exportTimeCsv: (query) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TIME_CSV, query),
  getTimer: () => ipcRenderer.invoke(IPC_CHANNELS.GET_TIMER),
  startTimer: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_TIMER, projectId, workItemId),
  stopTimer: () => ipcRenderer.invoke(IPC_CHANNELS.STOP_TIMER),
  undoTimerStart: (startedId, stoppedId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_TIMER_START, startedId, stoppedId),
  resolveInterruptedTimer: (choice) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESOLVE_INTERRUPTED_TIMER, choice),
  getFocus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_FOCUS),
  startFocus: (projectId, workItemId, minutes) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_FOCUS, projectId, workItemId, minutes),
  stopFocus: () => ipcRenderer.invoke(IPC_CHANNELS.STOP_FOCUS),
  chooseFocusEnd: (choice) => ipcRenderer.invoke(IPC_CHANNELS.CHOOSE_FOCUS_END, choice),
  getPlanningActivity: (projectId, workItemId, query) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_ACTIVITY, projectId, workItemId, query),
  getPlanningProjectActivity: (projectId, query) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_PROJECT_ACTIVITY, projectId, query),
  getPlanningCommentCounts: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_COMMENT_COUNTS, projectId),
  addPlanningComment: (workItemId, body) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_PLANNING_COMMENT, workItemId, body),
  updatePlanningComment: (commentId, body) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_COMMENT, commentId, body),
  deletePlanningComment: (commentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_COMMENT, commentId),
  restorePlanningComment: (commentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PLANNING_COMMENT, commentId),
  pinPlanningComment: (commentId, pinned) =>
    ipcRenderer.invoke(IPC_CHANNELS.PIN_PLANNING_COMMENT, commentId, pinned),
  getPeople: (options) => ipcRenderer.invoke(IPC_CHANNELS.GET_PEOPLE, options),
  createPerson: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_PERSON, input),
  updatePerson: (personId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PERSON, personId, updates),
  archivePerson: (personId) => ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_PERSON, personId),
  unarchivePerson: (personId) => ipcRenderer.invoke(IPC_CHANNELS.UNARCHIVE_PERSON, personId),
  getPersonUsage: (personId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PERSON_USAGE, personId),
  deletePerson: (personId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PERSON, personId, options),
  getDaysOff: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_DAYS_OFF, query),
  getTaskFollow: (taskId) => ipcRenderer.invoke(IPC_CHANNELS.GET_TASK_FOLLOW, taskId),
  setTaskFollow: (projectId, taskId, following) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_TASK_FOLLOW, projectId, taskId, following),
  listSignOffsForItem: (item) => ipcRenderer.invoke(IPC_CHANNELS.LIST_SIGN_OFFS_FOR_ITEM, item),
  requestSignOff: (input) => ipcRenderer.invoke(IPC_CHANNELS.REQUEST_SIGN_OFF, input),
  approveSignOff: (id) => ipcRenderer.invoke(IPC_CHANNELS.APPROVE_SIGN_OFF, id),
  sendBackSignOff: (id, note) => ipcRenderer.invoke(IPC_CHANNELS.SEND_BACK_SIGN_OFF, id, note),
  cancelSignOff: (id) => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_SIGN_OFF, id),
  listSignOffsWaitingForMe: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_SIGN_OFFS_WAITING_FOR_ME),
  listSignOffsForProject: (projectId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_SIGN_OFFS_FOR_PROJECT, projectId),
  listTeams: (options) => ipcRenderer.invoke(IPC_CHANNELS.LIST_TEAMS, options),
  createTeam: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_TEAM, input),
  updateTeam: (teamId, updates) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_TEAM, teamId, updates),
  setTeamMembers: (teamId, personIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_TEAM_MEMBERS, teamId, personIds),
  archiveTeam: (teamId) => ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_TEAM, teamId),
  restoreTeam: (teamId) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_TEAM, teamId),
  deleteTeam: (teamId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_TEAM, teamId),
  getSharedAway: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_SHARED_AWAY, query),
  getAwaySharing: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_AWAY_SHARING, projectId),
  setAwaySharing: (projectId, shared) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_AWAY_SHARING, projectId, shared),
  createDayOff: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_DAY_OFF, input),
  updateDayOff: (dayOffId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DAY_OFF, dayOffId, updates),
  removeDayOff: (dayOffId) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_DAY_OFF, dayOffId),
  restoreDaysOff: (days) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_DAYS_OFF, days),
  chooseDaysOffFile: () => ipcRenderer.invoke(IPC_CHANNELS.CHOOSE_DAYS_OFF_FILE),
  previewDaysOffImport: (input) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_DAYS_OFF_IMPORT, input),
  importDaysOff: (input) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_DAYS_OFF, input),
  removeDaysOffFile: (fileName, personId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_DAYS_OFF_FILE, fileName, personId),
  getOutsideCalendars: () => ipcRenderer.invoke(IPC_CHANNELS.GET_OUTSIDE_CALENDARS),
  chooseCalendarFile: () => ipcRenderer.invoke(IPC_CHANNELS.CHOOSE_CALENDAR_FILE),
  addCalendarFile: (input) => ipcRenderer.invoke(IPC_CHANNELS.ADD_CALENDAR_FILE, input),
  reloadOutsideCalendar: (calendarId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RELOAD_OUTSIDE_CALENDAR, calendarId),
  updateOutsideCalendar: (calendarId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_OUTSIDE_CALENDAR, calendarId, updates),
  removeOutsideCalendar: (calendarId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_OUTSIDE_CALENDAR, calendarId),
  restoreOutsideCalendar: (calendarId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_OUTSIDE_CALENDAR, calendarId),
  addCalendarLink: (input) => ipcRenderer.invoke(IPC_CHANNELS.ADD_CALENDAR_LINK, input),
  refreshCalendarLink: (calendarId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REFRESH_CALENDAR_LINK, calendarId),
  replaceCalendarLink: (calendarId, link) =>
    ipcRenderer.invoke(IPC_CHANNELS.REPLACE_CALENDAR_LINK, calendarId, link),
  getCalendarEvents: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_CALENDAR_EVENTS, query),
  setMe: (personId) => ipcRenderer.invoke(IPC_CHANNELS.SET_ME, personId),
  getMyWork: (today) => ipcRenderer.invoke(IPC_CHANNELS.GET_MY_WORK, today),
  getHomeProgress: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_HOME_PROGRESS, query),
  getYearInReview: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_YEAR_IN_REVIEW, query),
  getAssignedTasks: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_ASSIGNED_TASKS, query),
  getAssignedChecklistItems: (query) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_ASSIGNED_CHECKLIST_ITEMS, query),
  getWorkloadTasks: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_WORKLOAD_TASKS, query),
  getTeamOverview: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_TEAM_OVERVIEW, query),
  getTimelineOverview: () => ipcRenderer.invoke(IPC_CHANNELS.GET_TIMELINE_OVERVIEW),
  getPlanMyDay: (today) => ipcRenderer.invoke(IPC_CHANNELS.GET_PLAN_MY_DAY, today),
  addToMyDay: (workItemId, placement) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_TO_MY_DAY, workItemId, placement),
  moveInMyDay: (workItemId, placement) =>
    ipcRenderer.invoke(IPC_CHANNELS.MOVE_IN_MY_DAY, workItemId, placement),
  removeFromMyDay: (workItemId, date) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_FROM_MY_DAY, workItemId, date),
  startMyDay: (date, workItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_MY_DAY, date, workItemIds),
  letGoMyDay: (date, workItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.LET_GO_MY_DAY, date, workItemIds),
  getTimeBlocks: (query) => ipcRenderer.invoke(IPC_CHANNELS.GET_TIME_BLOCKS, query),
  createTimeBlock: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_TIME_BLOCK, input),
  updateTimeBlock: (blockId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_TIME_BLOCK, blockId, updates),
  removeTimeBlock: (blockId) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_TIME_BLOCK, blockId),
  restoreTimeBlock: (block) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_TIME_BLOCK, block),
  removeTimeBlocks: (blockIds) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_TIME_BLOCKS, blockIds),
  previewBlockMoves: (blockIds) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_BLOCK_MOVES, blockIds),
  applyBlockMoves: (plan) => ipcRenderer.invoke(IPC_CHANNELS.APPLY_BLOCK_MOVES, plan),
  previewFillDay: (date) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_FILL_DAY, date),
  applyFillDay: (plan) => ipcRenderer.invoke(IPC_CHANNELS.APPLY_FILL_DAY, plan),
  previewReschedule: (query) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_RESCHEDULE, query),
  applyReschedule: (changes) => ipcRenderer.invoke(IPC_CHANNELS.APPLY_RESCHEDULE, changes),
  previewFindReplace: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_FIND_REPLACE, projectId, request),
  applyFindReplace: (projectId, replace, matches) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPLY_FIND_REPLACE, projectId, replace, matches),
  revertFindReplace: (projectId, changes) =>
    ipcRenderer.invoke(IPC_CHANNELS.REVERT_FIND_REPLACE, projectId, changes),
  previewMoveDependents: (moves) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_MOVE_DEPENDENTS, moves),
  getNeedsYou: () => ipcRenderer.invoke(IPC_CHANNELS.GET_NEEDS_YOU),
  getWeeklyReview: (today) => ipcRenderer.invoke(IPC_CHANNELS.GET_WEEKLY_REVIEW, today),
  finishWeeklyReview: (steps) => ipcRenderer.invoke(IPC_CHANNELS.FINISH_WEEKLY_REVIEW, steps),
  getLastWeeklyReview: () => ipcRenderer.invoke(IPC_CHANNELS.GET_LAST_WEEKLY_REVIEW),
  getBriefing: (since) => ipcRenderer.invoke(IPC_CHANNELS.GET_BRIEFING, since),
  writeBriefing: (since, until) => ipcRenderer.invoke(IPC_CHANNELS.WRITE_BRIEFING, since, until),
  getGettingStarted: () => ipcRenderer.invoke(IPC_CHANNELS.GET_GETTING_STARTED),
  recordGettingStarted: (activity) =>
    ipcRenderer.invoke(IPC_CHANNELS.RECORD_GETTING_STARTED, activity),
  dismissGettingStarted: () => ipcRenderer.invoke(IPC_CHANNELS.DISMISS_GETTING_STARTED),
  getInbox: () => ipcRenderer.invoke(IPC_CHANNELS.GET_INBOX),
  setInboxRead: (keys, read) => ipcRenderer.invoke(IPC_CHANNELS.SET_INBOX_READ, keys, read),
  archiveInboxItems: (keys) => ipcRenderer.invoke(IPC_CHANNELS.ARCHIVE_INBOX_ITEMS, keys),
  unarchiveInboxItems: (keys) => ipcRenderer.invoke(IPC_CHANNELS.UNARCHIVE_INBOX_ITEMS, keys),
  markAllInboxRead: () => ipcRenderer.invoke(IPC_CHANNELS.MARK_ALL_INBOX_READ),
  snoozeInboxReminder: (key, until) =>
    ipcRenderer.invoke(IPC_CHANNELS.SNOOZE_INBOX_REMINDER, key, until),
  queueScheduledTaskNow: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_SCHEDULED_TASK_NOW, workItemId),
  getPlanningRecurrence: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_RECURRENCE, workItemId),
  setPlanningRecurrence: (workItemId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PLANNING_RECURRENCE, workItemId, input),
  getPlanningReminders: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_REMINDERS, workItemId),
  addPlanningReminder: (workItemId, remindAt, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_PLANNING_REMINDER, workItemId, remindAt, options),
  deletePlanningReminder: (workItemId, reminderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_REMINDER, workItemId, reminderId),
  stopPlanningReminder: (workItemId, reminderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.STOP_PLANNING_REMINDER, workItemId, reminderId),
  getPlanningDecisions: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_DECISIONS, projectId),
  createPlanningDecision: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_DECISION, projectId, input),
  updatePlanningDecision: (decisionId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_DECISION, decisionId, updates),
  deletePlanningDecision: (decisionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_DECISION, decisionId),
  getPlanningWipLimits: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WIP_LIMITS, projectId),
  setPlanningWipLimit: (projectId, status, limit) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PLANNING_WIP_LIMIT, projectId, status, limit),
  getPlanningColumnSettings: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_COLUMN_SETTINGS),
  updatePlanningColumnSettings: (projectId, change) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_COLUMN_SETTINGS, projectId, change),
  search: (query, options) => ipcRenderer.invoke(IPC_CHANNELS.SEARCH, query, options),
  askOstler: (askId, question, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.ASK_OSTLER, askId, question, options),
  cancelAskOstler: (askId) => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_ASK_OSTLER, askId),
  listSavedViews: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_SAVED_VIEWS, projectId),
  createSavedView: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_SAVED_VIEW, projectId, input),
  updateSavedView: (viewId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SAVED_VIEW, viewId, updates),
  deleteSavedView: (viewId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_SAVED_VIEW, viewId),
  restoreSavedView: (view) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_SAVED_VIEW, view),
  getDefaultSavedView: (projectId, viewType) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_DEFAULT_SAVED_VIEW, projectId, viewType),
  setDefaultSavedView: (projectId, viewType, config) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_DEFAULT_SAVED_VIEW, projectId, viewType, config),
  listSharedSavedViews: (viewType) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_SHARED_SAVED_VIEWS, viewType),
  clearDefaultSavedView: (projectId, viewType) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLEAR_DEFAULT_SAVED_VIEW, projectId, viewType),
  listChangeHistory: (query) => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_LIST, query),
  getChangeHistoryDetails: (entryId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_DETAILS, entryId),
  getChangeHistoryHead: () => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_HEAD),
  getChangeHistoryStats: () => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_STATS),
  undoChange: (entryId) => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_UNDO, entryId),
  redoChange: (entryId) => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_REDO, entryId),
  undoLatestChange: () => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_UNDO_LATEST),
  redoLatestChange: () => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_REDO_LATEST),
  deleteChangeHistoryEntry: (entryId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_DELETE, entryId),
  clearChangeHistory: (options) => ipcRenderer.invoke(IPC_CHANNELS.CHANGE_HISTORY_CLEAR, options),
  listPins: (query) => ipcRenderer.invoke(IPC_CHANNELS.LIST_PINS, query),
  createPin: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_PIN, input),
  deletePin: (pinId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PIN, pinId),
  restorePin: (pin) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PIN, pin),
  movePin: (pinId, input) => ipcRenderer.invoke(IPC_CHANNELS.MOVE_PIN, pinId, input),
  setPinCountdown: (pinId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PIN_COUNTDOWN, pinId, input),
  listCountdowns: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_COUNTDOWNS),
  listStatusUpdates: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_STATUS_UPDATES, projectId),
  latestStatusUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.LATEST_STATUS_UPDATES),
  postStatusUpdate: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.POST_STATUS_UPDATE, projectId, input),
  editStatusUpdate: (updateId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.EDIT_STATUS_UPDATE, updateId, input),
  deleteStatusUpdate: (updateId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_STATUS_UPDATE, updateId),
  restoreStatusUpdate: (updateId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_STATUS_UPDATE, updateId),
  revertStatusUpdate: (updateId, before) =>
    ipcRenderer.invoke(IPC_CHANNELS.REVERT_STATUS_UPDATE, updateId, before),
  draftStatusUpdate: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.DRAFT_STATUS_UPDATE, projectId),
  getBudget: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_BUDGET, projectId),
  setBudget: (projectId, input) => ipcRenderer.invoke(IPC_CHANNELS.SET_BUDGET, projectId, input),
  getMoneySummary: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_MONEY_SUMMARY, projectId),
  listCosts: (projectId, query) => ipcRenderer.invoke(IPC_CHANNELS.LIST_COSTS, projectId, query),
  listCostCategories: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_COST_CATEGORIES, projectId),
  createCost: (projectId, input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_COST, projectId, input),
  updateCost: (projectId, costId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_COST, projectId, costId, input),
  markCostPaid: (projectId, costId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.MARK_COST_PAID, projectId, costId, input),
  deleteCost: (projectId, costId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_COST, projectId, costId),
  restoreCost: (projectId, cost) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_COST, projectId, cost),
  exportCostsCsv: (projectId, query) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_COSTS_CSV, projectId, query),
  listShopping: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_SHOPPING, projectId),
  createShoppingItem: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_SHOPPING_ITEM, projectId, input),
  updateShoppingItem: (projectId, itemId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SHOPPING_ITEM, projectId, itemId, input),
  deleteShoppingItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_SHOPPING_ITEM, projectId, itemId),
  restoreShoppingItem: (projectId, item) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_SHOPPING_ITEM, projectId, item),
  buyShoppingItem: (projectId, itemId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.BUY_SHOPPING_ITEM, projectId, itemId, input),
  unbuyShoppingItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNBUY_SHOPPING_ITEM, projectId, itemId),
  rebuyShoppingItem: (projectId, itemId, cost) =>
    ipcRenderer.invoke(IPC_CHANNELS.REBUY_SHOPPING_ITEM, projectId, itemId, cost),
  listBaselines: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_BASELINES, projectId),
  getBaseline: (projectId, baselineId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_BASELINE, projectId, baselineId),
  createBaseline: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_BASELINE, projectId, input),
  renameBaseline: (projectId, baselineId, name) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_BASELINE, projectId, baselineId, name),
  deleteBaseline: (projectId, baselineId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_BASELINE, projectId, baselineId),
  restoreBaseline: (projectId, baseline) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_BASELINE, projectId, baseline),
  compareBaseline: (projectId, baselineId) =>
    ipcRenderer.invoke(IPC_CHANNELS.COMPARE_BASELINE, projectId, baselineId),
  getBillingSettings: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_BILLING_SETTINGS, projectId),
  setBillingSettings: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_BILLING_SETTINGS, projectId, input),
  getTimeReport: (projectId, from, to) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_TIME_REPORT, projectId, from, to),
  markBilled: (projectId, range) => ipcRenderer.invoke(IPC_CHANNELS.MARK_BILLED, projectId, range),
  unmarkBilling: (projectId, billingId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNMARK_BILLING, projectId, billingId),
  restoreBilling: (projectId, unmarked) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_BILLING, projectId, unmarked),
  exportTimeReportCsv: (projectId, from, to) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_TIME_REPORT_CSV, projectId, from, to),
  printTimeReport: (request) => ipcRenderer.invoke(IPC_CHANNELS.PRINT_TIME_REPORT, request),
  listGoalCheckIns: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_GOAL_CHECK_INS, projectId),
  goalGlances: () => ipcRenderer.invoke(IPC_CHANNELS.GOAL_GLANCES),
  listContacts: (query) => ipcRenderer.invoke(IPC_CHANNELS.LIST_CONTACTS, query),
  createContact: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_CONTACT, input),
  updateContact: (contactId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CONTACT, contactId, input),
  deleteContact: (contactId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_CONTACT, contactId),
  restoreContact: (deleted) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_CONTACT, deleted),
  contactTasks: (contactId) => ipcRenderer.invoke(IPC_CHANNELS.CONTACT_TASKS, contactId),
  taskContacts: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_CONTACTS, projectId, workItemId),
  projectTaskContacts: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROJECT_TASK_CONTACTS, projectId),
  linkTaskContact: (projectId, workItemId, contactId, role) =>
    ipcRenderer.invoke(IPC_CHANNELS.LINK_TASK_CONTACT, projectId, workItemId, contactId, role),
  unlinkTaskContact: (projectId, workItemId, linkId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNLINK_TASK_CONTACT, projectId, workItemId, linkId),
  relinkTaskContact: (projectId, workItemId, link) =>
    ipcRenderer.invoke(IPC_CHANNELS.RELINK_TASK_CONTACT, projectId, workItemId, link),
  openContact: (contactId, how) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_CONTACT, contactId, how),
  readVCardFile: () => ipcRenderer.invoke(IPC_CHANNELS.READ_VCARD_FILE),
  importContacts: (choices) => ipcRenderer.invoke(IPC_CHANNELS.IMPORT_CONTACTS, choices),
  recordGoalCheckIn: (goalId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.RECORD_GOAL_CHECK_IN, goalId, input),
  deleteGoalCheckIn: (goalId, date) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_GOAL_CHECK_IN, goalId, date),
  restoreGoalCheckIn: (goalId, checkIn) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_GOAL_CHECK_IN, goalId, checkIn),
  listPersonalGoals: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_PERSONAL_GOALS),
  createPersonalGoal: (input) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_PERSONAL_GOAL, input),
  updatePersonalGoal: (id, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PERSONAL_GOAL, id, input),
  deletePersonalGoal: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PERSONAL_GOAL, id),
  restorePersonalGoal: (deleted) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PERSONAL_GOAL, deleted),
  recordPersonalGoalCheckIn: (id, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.RECORD_PERSONAL_GOAL_CHECK_IN, id, input),
  deletePersonalGoalCheckIn: (id, date) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PERSONAL_GOAL_CHECK_IN, id, date),
  restorePersonalGoalCheckIn: (id, checkIn) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PERSONAL_GOAL_CHECK_IN, id, checkIn),
  setGoalCountsTowards: (goalId, personalGoalId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_GOAL_COUNTS_TOWARDS, goalId, personalGoalId),
  listGoalsCountsTowards: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_GOALS_COUNTS_TOWARDS, projectId),
  listLinkableProjectGoals: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_LINKABLE_PROJECT_GOALS),
  queuePlanningWorkItem: (projectId, workItemId, runChoice) =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEM, projectId, workItemId, runChoice),
  queuePlanningWorkItems: (projectId, workItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEMS, projectId, workItemIds),
  copyPlanningAgentHandoff: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_PLANNING_AGENT_HANDOFF, projectId, workItemId),
  breakDownPlanningGoal: (projectId, goalId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.BREAK_DOWN_PLANNING_GOAL, projectId, goalId, selectedItemIds),
  approveAIPlanningDraft: (projectId, goalId, suggestions) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_PLANNING_DRAFT, projectId, goalId, suggestions),
  generateAINextTasks: (projectId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_NEXT_TASKS, projectId, selectedItemIds),
  reviewAIMilestone: (projectId, milestoneId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.REVIEW_AI_MILESTONE, projectId, milestoneId, selectedItemIds),
  getAIMilestoneAdvisory: (projectId, milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AI_MILESTONE_ADVISORY, projectId, milestoneId),
  approveAINextTasks: (projectId, draftId, suggestions) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_NEXT_TASKS, projectId, draftId, suggestions),
  findTasksFromText: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.FIND_TASKS_FROM_TEXT, projectId, request),
  filterFromWords: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILTER_FROM_WORDS, projectId, request),
  addTasksFromText: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_TASKS_FROM_TEXT, projectId, input),
  findNoteActions: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.FIND_NOTE_ACTIONS, projectId, request),
  improveWriting: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPROVE_WRITING, projectId, request),
  polishReleaseNotes: (projectId, request) =>
    ipcRenderer.invoke(IPC_CHANNELS.POLISH_RELEASE_NOTES, projectId, request),
  summariseComments: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SUMMARISE_COMMENTS, projectId, workItemId),
  addCommentSummary: (projectId, workItemId, summary) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_COMMENT_SUMMARY, projectId, workItemId, summary),
  addNoteActions: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_NOTE_ACTIONS, projectId, input),
  makeLineTasks: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.MAKE_LINE_TASKS, projectId, input),
  undoLineTasks: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_LINE_TASKS, projectId, input),
  generateAIProjectBrief: (projectId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_PROJECT_BRIEF, projectId, selectedItemIds),
  getAIProjectBrief: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AI_PROJECT_BRIEF, projectId),
  reviewAIProjectBriefAction: (projectId, actionId, reviewStatus, reviewNotes) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.REVIEW_AI_PROJECT_BRIEF_ACTION,
      projectId,
      actionId,
      reviewStatus,
      reviewNotes
    ),
  regenerateAIProjectBriefAction: (projectId, actionId, reviewNotes) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.REGENERATE_AI_PROJECT_BRIEF_ACTION,
      projectId,
      actionId,
      reviewNotes
    ),
  recordAIProjectBriefActionCreation: (projectId, actionId, type, recordId) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.RECORD_AI_PROJECT_BRIEF_ACTION_CREATION,
      projectId,
      actionId,
      type,
      recordId
    ),
  undoAIProjectBriefActionCreation: (projectId, actionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_AI_PROJECT_BRIEF_ACTION_CREATION, projectId, actionId),
  improvePlanningWorkItem: (projectId, workItemId, selectedItemIds) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.IMPROVE_PLANNING_WORK_ITEM,
      projectId,
      workItemId,
      selectedItemIds
    ),
  draftAIDecision: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DRAFT_AI_DECISION, projectId, workItemId),
  approveAIDecision: (projectId, draftId, approval) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_DECISION, projectId, draftId, approval),

  proposeAIGoalFromLibrary: (projectId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROPOSE_AI_GOAL_FROM_LIBRARY, projectId, selectedItemIds),
  generateAIMasterPlan: (projectId, goalId, selectedItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_MASTER_PLAN, projectId, goalId, selectedItemIds),
  approveAIMasterPlan: (projectId, goalId, draftId, approval) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_MASTER_PLAN, projectId, goalId, draftId, approval),
  startAITaskSplit: (projectId, goalId, masterPlanDraftId, selectedItemIds) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.START_AI_TASK_SPLIT,
      projectId,
      goalId,
      masterPlanDraftId,
      selectedItemIds
    ),
  getAITaskSplitJob: (projectId, goalId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AI_TASK_SPLIT_JOB, projectId, goalId),
  retryAITaskSplitPhase: (jobId, phaseCode) =>
    ipcRenderer.invoke(IPC_CHANNELS.RETRY_AI_TASK_SPLIT_PHASE, jobId, phaseCode),
  cancelAITaskSplit: (jobId) => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_AI_TASK_SPLIT, jobId),
  getAITaskSplitDraft: (projectId, draftId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AI_TASK_SPLIT_DRAFT, projectId, draftId),
  createAgentPlanTasks: (projectId, goalId, taskSplitDraftId, milestoneId, approval) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.CREATE_AGENT_PLAN_TASKS,
      projectId,
      goalId,
      taskSplitDraftId,
      milestoneId,
      approval
    ),
  listOpenBlockers: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_OPEN_BLOCKERS, projectId),
  reportBlocker: (workItemId, description, resolutionOptions) =>
    ipcRenderer.invoke(IPC_CHANNELS.REPORT_BLOCKER, workItemId, description, resolutionOptions),
  resolveBlocker: (blockerId, choice, note) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESOLVE_BLOCKER, blockerId, choice, note),
  reviewTaskStatus: (projectId, workItemIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.REVIEW_TASK_STATUS, projectId, workItemIds),
  acceptTaskStatusReview: (workItemId, verificationStatus, verificationNotes) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ACCEPT_TASK_STATUS_REVIEW,
      workItemId,
      verificationStatus,
      verificationNotes
    ),

  // --- Config ---
  getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CONFIG),
  updateConfig: (updates) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CONFIG, updates),
  clearAiApiKey: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_AI_API_KEY),
  setGithubToken: (token) => ipcRenderer.invoke(IPC_CHANNELS.SET_GITHUB_TOKEN, token),
  clearGithubToken: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_GITHUB_TOKEN),
  setEmailSettings: (settings) => ipcRenderer.invoke(IPC_CHANNELS.SET_EMAIL_SETTINGS, settings),
  clearEmailSettings: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_EMAIL_SETTINGS),
  sendTestEmail: () => ipcRenderer.invoke(IPC_CHANNELS.SEND_TEST_EMAIL),
  copyHarnessSessionPrompt: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_HARNESS_SESSION_PROMPT, projectId, sessionId),
  copyAutomationTaskPrompt: (projectId, task) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_AUTOMATION_TASK_PROMPT, projectId, task),
  copyProjectConnection: (projectId, kind) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_PROJECT_CONNECTION, projectId, kind),
  revealProjectToken: (projectId, kind) =>
    ipcRenderer.invoke(IPC_CHANNELS.REVEAL_PROJECT_TOKEN, projectId, kind),
  describeMcpConnection: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DESCRIBE_MCP_CONNECTION, projectId),
  copyMcpClientConfig: (projectId, form) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_MCP_CLIENT_CONFIG, projectId, form),
  describeProjectSetup: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DESCRIBE_PROJECT_SETUP, projectId),
  logRendererError: (report) => ipcRenderer.invoke(IPC_CHANNELS.LOG_RENDERER_ERROR, report),
  copyDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.COPY_DIAGNOSTICS),
  reportProblem: () => ipcRenderer.invoke(IPC_CHANNELS.REPORT_PROBLEM),
  getAppVersion: () => ipcRenderer.invoke(IPC_CHANNELS.GET_APP_VERSION),
  getThirdPartyNotices: () => ipcRenderer.invoke(IPC_CHANNELS.GET_THIRD_PARTY_NOTICES),
  getUpdateState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_UPDATE_STATE),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_FOR_UPDATES),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_UPDATE),
  restartToUpdate: (mode) => ipcRenderer.invoke(IPC_CHANNELS.RESTART_TO_UPDATE, mode),
  setMenuContext: (context) => ipcRenderer.invoke(IPC_CHANNELS.SET_MENU_CONTEXT, context),
  popupAppMenu: (position) => ipcRenderer.invoke(IPC_CHANNELS.POPUP_APP_MENU, position),
  getWindowChrome: () => ipcRenderer.invoke(IPC_CHANNELS.GET_WINDOW_CHROME),
  windowControl: (control) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CONTROL, control),
  getWindowState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_WINDOW_STATE),
  editsFlushed: (requestId) => ipcRenderer.invoke(IPC_CHANNELS.EDITS_FLUSHED, requestId),
  openInNewWindow: (route, closeOldest) =>
    ipcRenderer.invoke(IPC_CHANNELS.POP_OUT_OPEN, route, closeOldest === true),
  getPopOut: () => ipcRenderer.invoke(IPC_CHANNELS.POP_OUT_GET),
  setPopOutReopenAtStart: (reopen) => ipcRenderer.invoke(IPC_CHANNELS.POP_OUT_SET_REOPEN, reopen),
  openInMainWindow: (path) => ipcRenderer.invoke(IPC_CHANNELS.POP_OUT_OPEN_IN_MAIN, path),
  pinTaskToDesktop: (projectId, taskId, unpinOldest) =>
    ipcRenderer.invoke(IPC_CHANNELS.STICKY_PIN, projectId, taskId, unpinOldest === true),
  unpinStickyTask: () => ipcRenderer.invoke(IPC_CHANNELS.STICKY_UNPIN),
  getStickyTask: () => ipcRenderer.invoke(IPC_CHANNELS.STICKY_GET),
  openTaskWindow: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TASK_WINDOW_OPEN, projectId, taskId),
  openNewTaskWindow: (projectId, draft) =>
    ipcRenderer.invoke(IPC_CHANNELS.NEW_TASK_WINDOW_OPEN, projectId, draft),
  takeNewTaskDraft: () => ipcRenderer.invoke(IPC_CHANNELS.NEW_TASK_WINDOW_TAKE),
  returnNewTaskToMain: (draft) => ipcRenderer.invoke(IPC_CHANNELS.NEW_TASK_WINDOW_RETURN, draft),
  takeReturnedNewTask: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.NEW_TASK_WINDOW_TAKE_RETURNED, projectId),
  releaseStickyFocus: () => ipcRenderer.invoke(IPC_CHANNELS.STICKY_RELEASE_FOCUS),
  startSnip: () => ipcRenderer.invoke(IPC_CHANNELS.SNIP_START),
  getSnipPicture: (displayId) => ipcRenderer.invoke(IPC_CHANNELS.SNIP_GET_PICTURE, displayId),
  selectSnip: (selection) => ipcRenderer.invoke(IPC_CHANNELS.SNIP_SELECT, selection),
  cancelSnip: () => ipcRenderer.invoke(IPC_CHANNELS.SNIP_CANCEL),
  saveSnipToTask: (projectId, workItemId, snipId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SNIP_SAVE, projectId, workItemId, snipId),
  discardSnip: (snipId) => ipcRenderer.invoke(IPC_CHANNELS.SNIP_DISCARD, snipId),
  getSnipFullPicture: (snipId) => ipcRenderer.invoke(IPC_CHANNELS.SNIP_GET_FULL_PICTURE, snipId),
  replaceSnip: (snipId, png) => ipcRenderer.invoke(IPC_CHANNELS.SNIP_REPLACE, snipId, png),
  getLibraryImage: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_IMAGE, projectId, itemId),
  saveMarkedUpCopy: (projectId, itemId, workItemId, png) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.LIBRARY_SAVE_MARKED_UP_COPY,
      projectId,
      itemId,
      workItemId,
      png
    ),
  reportFirstScreen: () => ipcRenderer.invoke(IPC_CHANNELS.APP_FIRST_SCREEN),

  // --- System ---
  openInExplorer: (path) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_IN_EXPLORER, path),
  openExternalLink: (url) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL_LINK, url),
  getLocale: () => ipcRenderer.invoke(IPC_CHANNELS.GET_LOCALE),
  openCheckout: (path, mode) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_CHECKOUT, path, mode),
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.COPY_TEXT, text),
  getDatabaseStats: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DATABASE_STATS),
  getLibraryTextProgress: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_TEXT_PROGRESS),
  pruneDatabase: (olderThanDays) => ipcRenderer.invoke(IPC_CHANNELS.PRUNE_DATABASE, olderThanDays),

  // --- Backups ---
  listBackups: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_BACKUPS),
  createBackup: () => ipcRenderer.invoke(IPC_CHANNELS.CREATE_BACKUP),
  restoreBackup: (backupId) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_BACKUP, backupId),
  deleteBackup: (backupId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_BACKUP, backupId),
  openBackupsFolder: () => ipcRenderer.invoke(IPC_CHANNELS.OPEN_BACKUPS_FOLDER),
  getBackupCopyStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_BACKUP_COPY_STATUS),
  chooseBackupCopyFolder: () => ipcRenderer.invoke(IPC_CHANNELS.CHOOSE_BACKUP_COPY_FOLDER),
  stopBackupCopy: () => ipcRenderer.invoke(IPC_CHANNELS.STOP_BACKUP_COPY),
  listSecondPlaceBackups: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_SECOND_PLACE_BACKUPS),
  restoreFromSecondPlace: (backupId) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_FROM_SECOND_PLACE, backupId),

  // --- Sharing a project through a synced folder ---
  getShareState: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_SHARE_STATE, projectId),
  getMembershipHistory: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_MEMBERSHIP_HISTORY, projectId),
  openShareFolder: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_SHARE_FOLDER, projectId),
  listSyncPlaces: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_SYNC_PLACES),
  shareProject: (projectId, place) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHARE_PROJECT, projectId, place),
  shareProjectOnServer: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHARE_PROJECT_ON_SERVER, projectId),
  shareProjectOnDrive: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHARE_PROJECT_ON_DRIVE, projectId),
  getDriveSharingReady: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DRIVE_SHARING_READY),
  grantDriveAccess: (projectId, email, role) =>
    ipcRenderer.invoke(IPC_CHANNELS.GRANT_DRIVE_ACCESS, projectId, email, role),
  copyShareInvite: (projectId, role) =>
    ipcRenderer.invoke(IPC_CHANNELS.COPY_SHARE_INVITE, projectId, role),
  emailShareInvite: (projectId, role, to) =>
    ipcRenderer.invoke(IPC_CHANNELS.EMAIL_SHARE_INVITE, projectId, role, to),
  joinShare: (invite) => ipcRenderer.invoke(IPC_CHANNELS.JOIN_SHARE, invite),
  joinShareChooseFolder: (invite) =>
    ipcRenderer.invoke(IPC_CHANNELS.JOIN_SHARE_CHOOSE_FOLDER, invite),
  leaveShare: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LEAVE_SHARE, projectId),
  syncShareNow: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.SYNC_SHARE_NOW, projectId),
  removeShareMember: (projectId, memberId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_SHARE_MEMBER, projectId, memberId),
  stopOldInvites: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.STOP_OLD_INVITES, projectId),
  removeSharePerson: (projectId, personKey, giveOpenTasksTo) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_SHARE_PERSON, projectId, personKey, giveOpenTasksTo),
  setShareRole: (projectId, personKey, role) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_SHARE_ROLE, projectId, personKey, role),
  getPersonLinks: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_PERSON_LINKS, projectId),
  answerPersonLink: (projectId, personKey, candidatePersonId, answer) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ANSWER_PERSON_LINK,
      projectId,
      personKey,
      candidatePersonId,
      answer
    ),
  // --- The personal space: this person's devices ---
  getPersonalSpace: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PERSONAL_SPACE),
  createPersonalSpace: (deviceName, place) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PERSONAL_SPACE, deviceName, place),
  requestPairing: (deviceName) => ipcRenderer.invoke(IPC_CHANNELS.REQUEST_PAIRING, deviceName),
  choosePersonalSpace: (deviceName) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHOOSE_PERSONAL_SPACE, deviceName),
  cancelPairing: () => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_PAIRING),
  startNewPersonalSpace: (deviceName) =>
    ipcRenderer.invoke(IPC_CHANNELS.START_NEW_PERSONAL_SPACE, deviceName),
  allowDevice: (deviceId) => ipcRenderer.invoke(IPC_CHANNELS.ALLOW_DEVICE, deviceId),
  removeDevice: (deviceId) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_DEVICE, deviceId),
  listAccounts: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_ACCOUNTS),
  listAccountProviders: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_ACCOUNT_PROVIDERS),
  connectAccount: (input) => ipcRenderer.invoke(IPC_CHANNELS.CONNECT_ACCOUNT, input),
  addAccountCapabilities: (id, capabilities) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_ACCOUNT_CAPABILITIES, id, capabilities),
  disconnectAccount: (id) => ipcRenderer.invoke(IPC_CHANNELS.DISCONNECT_ACCOUNT, id),
  setAccountApp: (input) => ipcRenderer.invoke(IPC_CHANNELS.SET_ACCOUNT_APP, input),
  removeAccountApp: (provider) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_ACCOUNT_APP, provider),
  listAccountCalendars: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIST_ACCOUNT_CALENDARS, accountId),
  addAccountCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.ADD_ACCOUNT_CALENDAR, input),
  readCloudFile: (url) => ipcRenderer.invoke(IPC_CHANNELS.READ_CLOUD_FILE, url),
  listTaskLists: (accountId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_TASK_LISTS, accountId),
  getTaskListTarget: () => ipcRenderer.invoke(IPC_CHANNELS.GET_TASK_LIST_TARGET),
  setTaskListTarget: (input) => ipcRenderer.invoke(IPC_CHANNELS.SET_TASK_LIST_TARGET, input),
  getPolicy: () => ipcRenderer.invoke(IPC_CHANNELS.GET_POLICY),
  getSyncServer: () => ipcRenderer.invoke(IPC_CHANNELS.GET_SYNC_SERVER),
  setSyncServer: (input) => ipcRenderer.invoke(IPC_CHANNELS.SET_SYNC_SERVER, input),
  clearSyncServer: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_SYNC_SERVER),
  getCalendarWriteTarget: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CALENDAR_WRITE_TARGET),
  setCalendarWriteTarget: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_CALENDAR_WRITE_TARGET, input),
  listWebhooks: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.LIST_WEBHOOKS, projectId),
  addWebhook: (input) => ipcRenderer.invoke(IPC_CHANNELS.ADD_WEBHOOK, input),
  updateWebhook: (id, input) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_WEBHOOK, id, input),
  removeWebhook: (id) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_WEBHOOK, id),
  testWebhook: (id) => ipcRenderer.invoke(IPC_CHANNELS.TEST_WEBHOOK, id),
  readAccountContacts: (accountId) =>
    ipcRenderer.invoke(IPC_CHANNELS.READ_ACCOUNT_CONTACTS, accountId),

  // --- Code workspace ---
  listCodeDirectory: (projectId, rootPath, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_LIST_DIRECTORY, projectId, rootPath, relativePath),
  readCodeFile: (projectId, rootPath, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_READ_FILE, projectId, rootPath, relativePath),
  writeCodeFile: (projectId, rootPath, relativePath, content) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_WRITE_FILE, projectId, rootPath, relativePath, content),
  runCodeCommand: (projectId, rootPath, runId, command) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_RUN_COMMAND, projectId, rootPath, runId, command),
  cancelCodeCommand: (runId) => ipcRenderer.invoke(IPC_CHANNELS.CODE_CANCEL_COMMAND, runId),

  // --- Project Library ---
  listLibraryItems: (projectId, query) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_ITEMS, projectId, query),
  getLibraryItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_ITEM, projectId, itemId),
  getLibraryItemText: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_ITEM_TEXT, projectId, itemId),
  createLibraryItem: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_CREATE_ITEM, projectId, input),
  updateLibraryItem: (projectId, itemId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_UPDATE_ITEM, projectId, itemId, updates),
  setPrimaryBrief: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_SET_PRIMARY_BRIEF, projectId, itemId),
  archiveLibraryItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_ARCHIVE_ITEM, projectId, itemId),
  unarchiveLibraryItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_UNARCHIVE_ITEM, projectId, itemId),
  deleteLibraryItem: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_DELETE_ITEM, projectId, itemId),
  listLibraryRevisions: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_REVISIONS, projectId, itemId),
  restoreLibraryRevision: (projectId, itemId, revision) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_RESTORE_REVISION, projectId, itemId, revision),
  importLibraryFiles: (projectId, files) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_IMPORT_FILES, projectId, files),
  pickLibraryFiles: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_PICK_FILES, projectId, options),
  importLibraryFromClipboard: (projectId, options) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_IMPORT_CLIPBOARD, projectId, options),
  openLibraryItemExternally: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_OPEN_EXTERNALLY, projectId, itemId),
  addWorkItemSource: (projectId, workItemId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_ADD_WORK_ITEM_SOURCE, projectId, workItemId, itemId),
  removeWorkItemSource: (projectId, workItemId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_REMOVE_WORK_ITEM_SOURCE, projectId, workItemId, itemId),
  listWorkItemSources: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_WORK_ITEM_SOURCES, projectId, workItemId),
  listItemWorkItems: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_ITEM_WORK_ITEMS, projectId, itemId),
  listWorkItemsWithChangedSources: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_CHANGED_SOURCE_WORK_ITEMS, projectId),
  countWorkItemAttachments: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_COUNT_WORK_ITEM_ATTACHMENTS, projectId),
  attachToWorkItem: (projectId, workItemId, itemId, attachedBy) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.LIBRARY_ATTACH_TO_WORK_ITEM,
      projectId,
      workItemId,
      itemId,
      attachedBy
    ),
  detachFromWorkItem: (projectId, workItemId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_DETACH_FROM_WORK_ITEM, projectId, workItemId, itemId),
  listWorkItemAttachments: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_WORK_ITEM_ATTACHMENTS, projectId, workItemId),
  listItemAttachments: (projectId, itemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_ITEM_ATTACHMENTS, projectId, itemId),
  getLibraryAiContextSummary: (projectId, selectedItemIds, use) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.LIBRARY_GET_AI_CONTEXT_SUMMARY,
      projectId,
      selectedItemIds,
      use
    ),

  // --- Whiteboards ---
  createWhiteboard: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.WHITEBOARD_CREATE, projectId, input),
  getWhiteboard: (projectId, whiteboardId) =>
    ipcRenderer.invoke(IPC_CHANNELS.WHITEBOARD_GET, projectId, whiteboardId),
  saveWhiteboard: (projectId, whiteboardId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.WHITEBOARD_SAVE, projectId, whiteboardId, input),
  makeWhiteboardTasks: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.MAKE_WHITEBOARD_TASKS, projectId, input),
  undoWhiteboardTasks: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_WHITEBOARD_TASKS, projectId, input),
  saveWhiteboardImage: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_WHITEBOARD_IMAGE, projectId, input),
  exportWhiteboardFile: (projectId, whiteboardId) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_WHITEBOARD_FILE, projectId, whiteboardId),
  importWhiteboardFile: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPORT_WHITEBOARD_FILE, projectId),
  printWhiteboard: (request) => ipcRenderer.invoke(IPC_CHANNELS.PRINT_WHITEBOARD, request),

  // --- Subscriptions ---
  onWatchEvent: (callback) => subscribe<WatchEvent>(IPC_CHANNELS.ON_WATCH_EVENT, callback),
  onAIStreamChunk: (callback) =>
    subscribe<AIStreamChunk>(IPC_CHANNELS.ON_AI_STREAM_CHUNK, callback),
  onProjectStateChange: (callback) =>
    subscribe<ProjectStateUpdate>(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, callback),
  onAccountsChange: (callback) =>
    subscribe<null>(IPC_CHANNELS.ON_ACCOUNTS_CHANGE, () => callback()),
  onNotification: (callback) =>
    subscribe<OstlerNotification>(IPC_CHANNELS.ON_NOTIFICATION, callback),
  onCodeCommandOutput: (callback) =>
    subscribe<CodeCommandOutputEvent>(IPC_CHANNELS.ON_CODE_COMMAND_OUTPUT, callback),
  onTaskSplitProgress: (callback) =>
    subscribe<TaskSplitJob>(IPC_CHANNELS.ON_TASK_SPLIT_PROGRESS, callback),
  onAskOstlerProgress: (callback) =>
    subscribe<AskOstlerProgress>(IPC_CHANNELS.ON_ASK_OSTLER_PROGRESS, callback),
  onTryRunChanged: (callback) => subscribe<TryRun>(IPC_CHANNELS.ON_TRY_RUN_CHANGED, callback),
  onWindowsAccentChanged: (callback) =>
    subscribe<string | null>(IPC_CHANNELS.ON_WINDOWS_ACCENT_CHANGED, callback),
  onLocaleChanged: (callback) => subscribe<LocaleInfo>(IPC_CHANNELS.ON_LOCALE_CHANGED, callback),
  onNavigate: (callback) => subscribe<NavigateRequest>(IPC_CHANNELS.ON_NAVIGATE, callback),
  onAppCommand: (callback) => subscribe<AppCommand>(IPC_CHANNELS.ON_APP_COMMAND, callback),
  onWindowState: (callback) => subscribe<WindowState>(IPC_CHANNELS.ON_WINDOW_STATE, callback),
  onFlushEdits: (callback) => subscribe<number>(IPC_CHANNELS.ON_FLUSH_EDITS, callback),
  onOpenInMainWindow: (callback) =>
    subscribe<string>(IPC_CHANNELS.ON_OPEN_IN_MAIN_WINDOW, callback),
  onNewTaskReturned: (callback) => subscribe<string>(IPC_CHANNELS.ON_NEW_TASK_RETURNED, callback),
  onUpdateState: (callback) => subscribe<UpdateState>(IPC_CHANNELS.ON_UPDATE_STATE, callback),
  onTimeChange: (callback) =>
    subscribe<{ projectId: string }>(IPC_CHANNELS.ON_TIME_CHANGE, callback),
  onFocusChange: (callback) => subscribe<FocusChange>(IPC_CHANNELS.ON_FOCUS_CHANGE, callback),

  // --- Values ---
  // Main passes it through webPreferences.additionalArguments (window.ts).
  initialAppearance: (() => {
    const appearance = parseAppearanceArgument(process.argv)
    return appearance ? Object.freeze(appearance) : null
  })(),
  initialLocale: (() => {
    const locale = parseLocaleArgument(process.argv)
    return locale ? Object.freeze(locale) : null
  })()
}

contextBridge.exposeInMainWorld('ostlerAPI', api)

// Off screen (main says so), copy and paste use Ostler's own clipboard, never the Windows one.
if (process.argv.includes(OFF_SCREEN_ARGUMENT)) {
  keepClipboardKeysInOstler((channel, ...args) => ipcRenderer.invoke(channel, ...args))
}
