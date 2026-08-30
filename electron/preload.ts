import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC_CHANNELS,
  NexusAPI,
  WatchEvent,
  AIStreamChunk,
  ProjectStateUpdate,
  NexusNotification,
  CodeCommandOutputEvent
} from '@shared/nexus-api'

function subscribe<T>(channel: string, callback: (data: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, data: T) => callback(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: NexusAPI = {
  // --- Projects ---
  getProjects: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECTS),
  addProject: (path, name) => ipcRenderer.invoke(IPC_CHANNELS.ADD_PROJECT, path, name),
  removeProject: (id) => ipcRenderer.invoke(IPC_CHANNELS.REMOVE_PROJECT, id),
  updateProject(id, updates) {
    return ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT, id, updates)
  },
  browseForFolder: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSE_FOR_FOLDER),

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
  startHarnessSession: (projectId, title, overview) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_SESSION, projectId, title, overview),
  startHarnessTaskSession: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_TASK_SESSION, projectId, taskId),
  startHarnessEmbeddedSession: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_START_EMBEDDED_SESSION, projectId, taskId),
  updateHarnessSession: (projectId, sessionId, note, done) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_UPDATE_SESSION, projectId, sessionId, note, done),
  addHarnessTask: (projectId, title, details, priority) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_ADD_TASK, projectId, title, details, priority),
  updateHarnessTask: (projectId, taskId, action, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_UPDATE_TASK, projectId, taskId, action, sessionId),
  setHarnessFilePresence: (projectId, relativePath, sessionId, type) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_SET_FILE_PRESENCE,
      projectId,
      relativePath,
      sessionId,
      type
    ),
  createHarnessSnapshot: (projectId, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_CREATE_SNAPSHOT, projectId, relativePath),
  restoreHarnessSnapshot: (projectId, snapshotId, confirmed) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_RESTORE_SNAPSHOT, projectId, snapshotId, confirmed),
  getHarnessReport: (projectId) => ipcRenderer.invoke(IPC_CHANNELS.GET_HARNESS_REPORT, projectId),
  exportHarnessReport: (projectId, format) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_HARNESS_REPORT, projectId, format),
  answerHarnessQuestion: (projectId, questionId, answer) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_ANSWER_QUESTION, projectId, questionId, answer),
  regenerateHarnessToken: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_REGENERATE_TOKEN, projectId),
  generateAutomationToken: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTOMATION_GENERATE_TOKEN, projectId),
  revokeAutomationToken: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTOMATION_REVOKE_TOKEN, projectId),
  forceReleaseHarnessTask: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_FORCE_RELEASE_TASK, projectId, taskId),
  cancelHarnessTask: (projectId, taskId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_CANCEL_TASK, projectId, taskId),
  reorderHarnessTasks: (projectId, orderedTaskIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_REORDER_TASKS, projectId, orderedTaskIds),
  setHarnessTaskPriority: (projectId, taskId, priority) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_PRIORITY, projectId, taskId, priority),
  setHarnessTaskAutoContinue: (projectId, taskId, enabled) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_AUTO_CONTINUE, projectId, taskId, enabled),
  forceEndHarnessSession: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_FORCE_END_SESSION, projectId, sessionId),
  getHarnessSessionDiff: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_DIFF, projectId, sessionId),
  getHarnessSessionBranchComparison: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_BRANCH_COMPARISON, projectId, sessionId),
  getHarnessWorkspaceComparison: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_WORKSPACE_COMPARISON, projectId),
  getProjectDriftOverview: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_PROJECT_DRIFT, projectId),
  checkSessionDriftConflicts: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_CHECK_SESSION_DRIFT_CONFLICTS, projectId, sessionId),
  importHarnessHumanCheckout: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_IMPORT_HUMAN_CHECKOUT, projectId),
  getHumanControlReconciliation: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_HUMAN_RECONCILIATION, projectId),
  prepareHumanControlReconciliation: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_PREPARE_HUMAN_RECONCILIATION, projectId),
  readHumanControlConflict: (projectId, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_READ_HUMAN_CONFLICT, projectId, relativePath),
  writeHumanControlResolution: (projectId, relativePath, content) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_WRITE_HUMAN_RESOLUTION,
      projectId,
      relativePath,
      content
    ),
  acceptHumanControlConflictSide: (projectId, relativePath, side) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.HARNESS_ACCEPT_HUMAN_CONFLICT_SIDE,
      projectId,
      relativePath,
      side
    ),
  markHumanControlConflictResolved: (projectId, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_MARK_HUMAN_CONFLICT_RESOLVED, projectId, relativePath),
  applyHumanControlReconciliation: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_APPLY_HUMAN_RECONCILIATION, projectId),
  discardHumanControlReconciliation: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_DISCARD_HUMAN_RECONCILIATION, projectId),
  mergeHarnessSessionWorkspace: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_MERGE_SESSION_WORKSPACE, projectId, sessionId),
  discardHarnessSessionWorkspace: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_DISCARD_SESSION_WORKSPACE, projectId, sessionId),
  prepareHarnessMergeReview: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_PREPARE_MERGE_REVIEW, projectId, sessionId),
  forceClearHarnessFile: (projectId, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_FORCE_CLEAR_FILE, projectId, relativePath),
  getProjectAutoDispatchConfig: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_AUTO_DISPATCH_CONFIG, projectId),
  updateProjectAutoDispatchConfig: (projectId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT_AUTO_DISPATCH_CONFIG, projectId, updates),
  setHarnessTaskHold: (projectId, taskId, hold) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_SET_TASK_HOLD, projectId, taskId, hold),
  getHarnessSessionTranscript: (projectId, sessionId) =>
    ipcRenderer.invoke(IPC_CHANNELS.HARNESS_GET_SESSION_TRANSCRIPT, projectId, sessionId),

  // --- AI Chat ---
  sendMessage: (conversationId, message, projectScope) =>
    ipcRenderer.invoke(IPC_CHANNELS.SEND_MESSAGE, conversationId, message, projectScope),
  getConversations: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CONVERSATIONS),
  getConversation: (id) => ipcRenderer.invoke(IPC_CHANNELS.GET_CONVERSATION, id),
  createConversation: (title, projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_CONVERSATION, title, projectId),
  deleteConversation: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_CONVERSATION, id),
  saveProjectStatusNote: (projectId, content) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_PROJECT_STATUS_NOTE, projectId, content),
  testAIConnection: () => ipcRenderer.invoke(IPC_CHANNELS.TEST_AI_CONNECTION),

  getImprovementReview: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_IMPROVEMENT_REVIEW, projectId),
  refreshImprovementReview: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.REFRESH_IMPROVEMENT_REVIEW, projectId),
  annotateImprovementSuggestion: (projectId, suggestionId, annotation) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ANNOTATE_IMPROVEMENT_SUGGESTION,
      projectId,
      suggestionId,
      annotation
    ),
  prepareImprovementTaskDraft: (projectId, suggestionId, taskName, taskDescription) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.PREPARE_IMPROVEMENT_TASK_DRAFT,
      projectId,
      suggestionId,
      taskName,
      taskDescription
    ),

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
  getPlanningMilestones: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_MILESTONES, projectId),
  createPlanningMilestone: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_MILESTONE, projectId, input),
  updatePlanningMilestone: (milestoneId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_MILESTONE, milestoneId, updates),
  getPlanningWorkItems: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WORK_ITEMS, projectId),
  getPlanningWorkItemMetrics: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_WORK_ITEM_METRICS, workItemId),
  getPlanningStatusTransitions: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_STATUS_TRANSITIONS, workItemId),
  getPlanningMilestoneMetrics: (milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_MILESTONE_METRICS, milestoneId),
  getPlanningReadiness: (milestoneId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_READINESS, milestoneId),
  getPlanningProjectMetrics: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_PROJECT_METRICS, projectId),
  createPlanningWorkItem: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_WORK_ITEM, projectId, input),
  updatePlanningWorkItem: (workItemId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_WORK_ITEM, workItemId, updates),
  deletePlanningWorkItem: (workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_WORK_ITEM, workItemId),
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
  getPlanningBoardPresets: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_BOARD_PRESETS, projectId),
  createPlanningBoardPreset: (projectId, input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CREATE_PLANNING_BOARD_PRESET, projectId, input),
  updatePlanningBoardPreset: (presetId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PLANNING_BOARD_PRESET, presetId, updates),
  deletePlanningBoardPreset: (presetId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_PLANNING_BOARD_PRESET, presetId),
  queuePlanningWorkItem: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEM, projectId, workItemId),
  getPlanningAgentHandoff: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PLANNING_AGENT_HANDOFF, projectId, workItemId),
  breakDownPlanningGoal: (projectId, goalId) =>
    ipcRenderer.invoke(IPC_CHANNELS.BREAK_DOWN_PLANNING_GOAL, projectId, goalId),
  approveAIPlanningDraft: (projectId, goalId, suggestions) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_PLANNING_DRAFT, projectId, goalId, suggestions),
  generateAINextTasks: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_NEXT_TASKS, projectId),
  approveAINextTasks: (projectId, draftId, suggestions) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_NEXT_TASKS, projectId, draftId, suggestions),
  generateAIProjectBrief: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_PROJECT_BRIEF, projectId),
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
  getProjectKnowledge: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE, projectId),
  addProjectKnowledgeFolder: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_PROJECT_KNOWLEDGE_FOLDER, projectId),
  removeProjectKnowledgeFolder: (projectId, folderPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_PROJECT_KNOWLEDGE_FOLDER, projectId, folderPath),
  clearProjectKnowledge: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLEAR_PROJECT_KNOWLEDGE, projectId),
  updateProjectKnowledge: (projectId, documentId, updates) =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_PROJECT_KNOWLEDGE, projectId, documentId, updates),
  generateKnowledgePrompt: (projectId, documentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_KNOWLEDGE_PROMPT, projectId, documentId),
  regenerateProjectKnowledge: (projectId, documentId, instruction) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.REGENERATE_PROJECT_KNOWLEDGE,
      projectId,
      documentId,
      instruction
    ),
  getProjectKnowledgeIgnores: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE_IGNORES, projectId),
  ignoreProjectKnowledgeFile: (projectId, documentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.IGNORE_PROJECT_KNOWLEDGE_FILE, projectId, documentId),
  restoreProjectKnowledgeFile: (projectId, relativePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESTORE_PROJECT_KNOWLEDGE_FILE, projectId, relativePath),
  getAgentConversations: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_AGENT_CONVERSATIONS, projectId),
  addAgentConversationSource: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.ADD_AGENT_CONVERSATION_SOURCE, projectId),
  removeAgentConversationSource: (projectId, folderPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMOVE_AGENT_CONVERSATION_SOURCE, projectId, folderPath),
  importAgentConversations: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPORT_AGENT_CONVERSATIONS, projectId),
  generateAgentConversationReport: (projectId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AGENT_CONVERSATION_REPORT, projectId),
  deleteAgentConversationReport: (projectId, reportId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DELETE_AGENT_CONVERSATION_REPORT, projectId, reportId),
  exportAgentConversationReport: (projectId, reportId) =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPORT_AGENT_CONVERSATION_REPORT, projectId, reportId),
  annotateAgentConversationReport: (projectId, reportId, annotation) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ANNOTATE_AGENT_CONVERSATION_REPORT,
      projectId,
      reportId,
      annotation
    ),
  improvePlanningWorkItem: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPROVE_PLANNING_WORK_ITEM, projectId, workItemId),
  draftAIDecision: (projectId, workItemId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DRAFT_AI_DECISION, projectId, workItemId),
  approveAIDecision: (projectId, draftId, approval) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_DECISION, projectId, draftId, approval),

  generateAIMasterPlan: (projectId, goalId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_MASTER_PLAN, projectId, goalId),
  approveAIMasterPlan: (projectId, goalId, draftId, approval) =>
    ipcRenderer.invoke(IPC_CHANNELS.APPROVE_AI_MASTER_PLAN, projectId, goalId, draftId, approval),
  generateAITaskSplit: (projectId, goalId, masterPlanDraftId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GENERATE_AI_TASK_SPLIT, projectId, goalId, masterPlanDraftId),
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

  // --- System ---
  openInExplorer: (path) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_IN_EXPLORER, path),
  openCheckout: (path, mode) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_CHECKOUT, path, mode),
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.COPY_TEXT, text),
  getDatabaseStats: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DATABASE_STATS),
  pruneDatabase: (olderThanDays) => ipcRenderer.invoke(IPC_CHANNELS.PRUNE_DATABASE, olderThanDays),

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

  // --- Subscriptions ---
  onWatchEvent: (callback) => subscribe<WatchEvent>(IPC_CHANNELS.ON_WATCH_EVENT, callback),
  onAIStreamChunk: (callback) =>
    subscribe<AIStreamChunk>(IPC_CHANNELS.ON_AI_STREAM_CHUNK, callback),
  onProjectStateChange: (callback) =>
    subscribe<ProjectStateUpdate>(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, callback),
  onNotification: (callback) =>
    subscribe<NexusNotification>(IPC_CHANNELS.ON_NOTIFICATION, callback),
  onCodeCommandOutput: (callback) =>
    subscribe<CodeCommandOutputEvent>(IPC_CHANNELS.ON_CODE_COMMAND_OUTPUT, callback)
}

contextBridge.exposeInMainWorld('nexusAPI', api)
