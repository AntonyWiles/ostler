import type { LibraryAttachedBy, LibraryItemKind } from './library-types'
import type { PlanningPriority } from './planning-types'
import type { AIEffortLevel, AIEffortSetting } from './ai-types'

// ─── Harness Types ──────────────────────────────────────────────────────────

/**
 * A Git branch + worktree provisioned for one agent session, isolated from the
 * project's real working tree. Null when the project isn't a Git repo.
 */
export interface HarnessWorkspace {
  branchName: string
  worktreePath: string
  baseBranch: string
  baseCommit: string
  /** Which reusable slot this workspace's path belongs to - see HarnessService's slot pool. */
  slotId: string
  /** The workspace setup that ran before any agent could act here. Missing on sessions from before setup existed; read it as `skipped`. */
  setup?: WorkspaceSetupRecord
}

/**
 * What the harness did to a new workspace before the agent could start in it
 * (install dependencies, typically). Stored on the workspace and reported to
 * the agent as a fact, never as a prompt.
 */
export interface WorkspaceSetupRecord {
  status: 'skipped' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  /** Why nothing ran, when status is `skipped`. */
  skipReason?: 'off' | 'no-lockfile'
  command?: string
  source?: 'detected' | 'custom'
  startedAt?: string
  finishedAt?: string
  exitCode?: number | null
  /** One line, human-readable, shown to the human and the agent. */
  failure?: string
  /** Full output, under the project's harness folder. */
  logPath?: string
}

/** Read-only comparison between Nexus's private integration checkout and origin. */
export interface NexusWorkspaceComparison {
  available: boolean
  /** Nexus-owned checkout; always outside the watched project. */
  controlPath: string | null
  controlBranch: string | null
  controlCommit: string | null
  originBranch: string | null
  originCommit: string | null
  relationship: 'equal' | 'ahead' | 'behind' | 'diverged' | 'unavailable'
  ahead: number
  behind: number
  changedFiles: number
  lastEqualAt: string | null
  checkedAt: string | null
  message: string | null
  /** The watched human checkout is observed but never copied implicitly. */
  humanBranch: string | null
  humanCommit: string | null
  humanWorkingTreeDirty: boolean
  humanRelationship: 'equal' | 'control-ahead' | 'human-ahead' | 'diverged' | 'unavailable'
  /** Commits of merged agent work the human's checked-out branch does not have yet. */
  humanControlAhead: number
  /** True only when a new agent would receive a complete, committed baseline. */
  agentStartAllowed: boolean
  agentStartMessage: string | null
}

/**
 * One worktree/branch Nexus is tracking for a project - the private control
 * workspace, the human's own checkout, or one agent session - positioned by
 * how far it has drifted from the project's default branch.
 */
export interface ProjectDriftNode {
  /** sessionId for a session/review node, or 'control'/'human'. */
  id: string
  kind: 'control' | 'human' | 'session' | 'review'
  label: string
  branch: string | null
  ahead: number
  behind: number
  /** Files that differ from the default branch; null when not computed (e.g. comparison unavailable). */
  changedFiles: number | null
  relationship: 'equal' | 'ahead' | 'behind' | 'diverged' | 'unavailable'
  workingTree: { modified: number; untracked: number; staged: number; conflicted: number } | null
  severity: 'ok' | 'warning' | 'critical'
}

/** Read-only snapshot of how far every worktree Nexus manages for a project has drifted from its default branch. */
export interface ProjectDriftOverview {
  projectId: string
  defaultBranch: string | null
  generatedAt: number
  nodes: ProjectDriftNode[]
}

/**
 * Read-only comparison of a finished session's branch against the project's
 * default branch, plus copyable (never executed) command text for a human
 * to turn the branch into a diff review or PR themselves. Nexus never runs
 * `diffCommand`/`prCommand`/`fetchCommand` - it only renders and copies them.
 */
/**
 * Result of copying Nexus's merged agent work into the human's own checkout.
 *
 * Nexus writes exactly one new branch ref there and nothing else: no checkout
 * switch, no working-tree change, no push. The human merges it themselves,
 * which keeps the "Nexus stays out of push/PR" boundary intact while giving
 * the work a way out of the private control repository.
 */
/** The result of merging an exported branch into the human's checkout. */
export interface HarnessControlExportMerge {
  exportBranch: string
  humanBranch: string
  /** HEAD before the merge, so the human can undo it with `git reset --hard <previousCommit>`. */
  previousCommit: string
  commit: string
}

export interface HarnessControlExport {
  /** Branch created in the human checkout, e.g. `nexus/export/2026-09-09-1408`. */
  branchName: string
  /** Commit the branch points at. */
  commit: string
  /** Commits the exported branch carries that the human's current branch does not. */
  ahead: number
  /** The human branch the export was measured against. */
  humanBranch: string
  /** Copyable only: merges the exported branch into the current checkout. */
  mergeCommand: string
  /** Copyable only: reviews the export before merging it. */
  diffCommand: string
}

export interface HarnessSessionBranchComparison {
  available: boolean
  sessionBranch: string | null
  defaultBranch: string | null
  relationship: 'equal' | 'ahead' | 'behind' | 'diverged' | 'unavailable'
  ahead: number
  behind: number
  /** True when this comparison is against a freshly fetched origin ref rather than a locally tracked snapshot. */
  usedRemoteFetch: boolean
  message: string | null
  /** Copyable only: fetches the session branch into the human's own checkout from Nexus's private control repo. */
  fetchCommand: string | null
  /** Copyable only: unified diff of the session branch against the default branch. */
  diffCommand: string | null
  /** Copyable only: a plausible `gh pr create` scaffold with branch names filled in. */
  prCommand: string | null
}

export interface HarnessSessionDiffFile {
  path: string
  insertions: number
  deletions: number
  binary: boolean
}

/** Read-only session-workspace changes, diffed from the merge-base so the live preview excludes unrelated base-branch changes. */
export interface HarnessSessionDiff {
  branchName: string
  baseBranch: string
  filesChanged: number
  insertions: number
  deletions: number
  files: HarnessSessionDiffFile[]
  /** Bounded unified patch for an in-app, read-only code review preview. */
  patch: string
  /** True when the preview was clipped to keep the renderer responsive. */
  patchTruncated: boolean
  /** Changes already committed on the session branch and therefore eligible for Git merge. */
  committedFilesChanged: number
  committedInsertions: number
  committedDeletions: number
  /** True when staged, unstaged, or untracked work would be omitted from a merge. */
  hasUncommittedChanges: boolean
  /** Paths Git reports as changed but not committed. */
  uncommittedFiles: string[]
  /** Authoritative merge state; computed in the main process, never inferred by the renderer. */
  mergeReadiness: 'ready' | 'needs_commit' | 'no_changes'
  mergeReadinessReason: string
}

/** An isolated worktree where a human can resolve a session merge conflict safely. */
export interface HarnessMergeReviewWorkspace {
  branchName: string
  worktreePath: string
  conflictFiles: string[]
}

/** Durable, Nexus-owned workspace for resolving a committed human/control conflict. */
export interface HumanControlReconciliation {
  active: boolean
  stale: boolean
  message: string | null
  worktreePath: string | null
  branchName: string | null
  originalControlCommit: string | null
  humanCommit: string | null
  humanBranch: string | null
  conflictFiles: Array<{ path: string; state: 'unresolved' | 'modified' | 'resolved' }>
}

export interface HumanControlConflict {
  path: string
  base: string | null
  nexus: string | null
  human: string | null
  result: string
}

/**
 * Which process actually drives a session's agent work. `external` (the
 * default, and the only kind until embedded sessions shipped) is a fresh
 * CLI/tool run entirely outside Nexus, connecting back over
 * `HarnessHttpServer`. `embedded` is a Nexus-managed opencode process
 * (`OpenCodeRunnerService`) running headless inside the session's own
 * sandboxed slot. Every other field and every other HarnessService method
 * behaves identically regardless of provenance - this is a marker, not a
 * parallel session model.
 */
export type HarnessSessionProvenance = 'external' | 'embedded'

/** Present only when `provenance === 'embedded'`. Debugging/correlation metadata for the opencode process backing this session. */
export interface HarnessEmbeddedRuntime {
  kind: 'opencode'
  /** Pinned opencode version this session ran, e.g. "1.18.23". */
  version: string
  /** Ephemeral local port opencode's headless server bound to. */
  processPort: number
  /** opencode's own session id, for correlating with its own logs/SDK calls. */
  openCodeSessionId: string
  /** Total tool calls intercepted and executed in this session, lifetime (not rate-limited). */
  toolCallCount?: number
  /** Number of assistant turns executed. */
  turnCount?: number
  /** Configured tool-call rate limit for this session, calls allowed per rolling 60-second window. */
  maxToolCallsPerMinute?: number
  /** Tool calls made within the current rolling 60-second window. */
  toolCallsInLastMinute?: number
  /** True if the session was stopped by Nexus for human review due to exceeding the rate limit. */
  stoppedForReview?: boolean
  /**
   * Reason why the embedded session concluded. `idle` means the agent finished
   * and submitted its required report; `unreported` and `abandoned` are the two
   * ways going idle is *not* a completion -- see `HarnessTaskReport.outcome`.
   */
  stopReason?:
    | 'idle'
    | 'unreported'
    | 'abandoned'
    /** The model never answered: no assistant output, no tool calls, nothing ran. */
    | 'no-response'
    | 'tool_call_rate_exceeded'
    | 'error'
    | 'manual'
    | 'timeout'
    /** Nexus's stall watchdog ended it: a call hung and the session did not recover. */
    | 'stalled'
    | string
  /** How many continuation nudges Nexus sent after the agent went idle without finishing. */
  nudgeCount?: number
  /**
   * Whether the model ever produced anything in this session -- assistant text
   * or a tool call. False means Nexus started opencode and opencode answered,
   * but the AI behind it never did: a broken connection, not a finished task.
   */
  modelResponded?: boolean
  /**
   * The last time the agent showed any sign of life: a tool call starting or
   * returning, or any event from opencode. A running session whose
   * `lastProgressAt` is minutes old is stuck, not thinking.
   */
  lastProgressAt?: string
  /**
   * Present while Nexus's stall watchdog considers the session stuck: what is
   * stuck, and since when. Cleared as soon as the agent moves again.
   */
  stall?: { since: string; reason: string }
  /** How many times the stall watchdog aborted a stuck call in this session. */
  stallAborts?: number
  /** The model this run used, fixed when it started (D42). */
  model?: string
  /** The effort this run used; absent is the provider's default. */
  effort?: AIEffortLevel
  /** Best-effort token usage reported by provider/opencode. */
  usage?: {
    inputTokens?: number
    outputTokens?: number
    totalTokens?: number
  }
}

export interface HarnessSession {
  id: string
  title: string
  startedAt: string
  lastUpdate: string
  statusNote: string
  status: 'active' | 'blocked' | 'done'
  blocked: boolean
  workspace: HarnessWorkspace | null
  /**
   * Bearer token scoped to this session alone. Regenerating the project's
   * shared `WatchedProject.harnessToken` never invalidates this - each
   * session's credential is independent, so rotating one agent's access
   * (or a session ending) never disconnects any other session.
   */
  token: string
  /** Set whenever the agent identifies this session in an authenticated harness request. Null until the agent connects. */
  lastSeenAt: string | null
  /**
   * The task this session was started for, kept for the session's whole life.
   *
   * Deliberately distinct from `HarnessTask.claimedBy`: a failed run releases
   * its task back to pending and clears `claimedBy`, but the session stays in
   * review still holding a workspace slot. Resolving the pair through
   * `claimedBy` alone therefore lost every such session, leaving its workspace
   * unreachable from the UI and its slot leaked for good. Null for a session
   * started with no task (the bare "New agent session" flow), and absent only
   * on sessions persisted before this field existed -- callers fall back to
   * `HarnessTask.claimedBy` for those.
   */
  taskId?: string | null
  /** Who/what is actually running this session. Defaults to 'external' for every session started the existing way. */
  provenance: HarnessSessionProvenance
  /** Present only when `provenance === 'embedded'`. */
  embeddedRuntime?: HarnessEmbeddedRuntime
  /**
   * The task's library attachments as this session was given them: copied
   * into an embedded session's attachments folder at start, or listed to an
   * external session when it took the task.
   */
  attachmentsGiven?: HarnessAttachmentGiven[]
  /** Each time an external session downloaded one of its attachments, oldest first. */
  attachmentFetches?: HarnessAttachmentFetch[]
}

/**
 * A session as a start-session call returns it to the renderer: without its
 * token. The prompt that carries the token is built and copied by main
 * (`copyHarnessSessionPrompt`).
 */
export type RendererHarnessSession = Omit<HarnessSession, 'token'>

/** One download of a task attachment over the harness API. */
export interface HarnessAttachmentFetch {
  libraryItemId: string
  revision: number
  /** `original` file, a document's extracted `text`, or the `markdown` of a text item. */
  form: 'original' | 'text' | 'markdown'
  fetchedAt: string
}

/** One library attachment as a coding session was given it. */
export interface HarnessAttachmentGiven {
  libraryItemId: string
  kind: LibraryItemKind
  title: string
  revision: number
  attachedBy: LibraryAttachedBy
}

export interface HarnessQuestion {
  id: string
  sessionId: string
  sessionTitle: string
  question: string
  answer: string | null
  askedAt: string
  answeredAt: string | null
  status: 'pending' | 'answered'
}

/**
 * A message the person sent to a running agent run (D41). Kept with the
 * session in the harness data, so an undelivered one survives a restart.
 */
export interface HarnessGuidance {
  id: string
  sessionId: string
  /** Markdown, as the person wrote it. */
  text: string
  /** The person's name from Settings, which the agent sees on the message. */
  from: string
  /** Where it was sent from: the app, or the automation API on the person's behalf. */
  via: 'app' | 'automation'
  sentAt: string
  /**
   * When the agent received it: posted into an embedded session, or returned
   * on an external agent's next read of its session. Null until then.
   */
  deliveredAt: string | null
}

/** What an agent event is about (D41). */
export type AgentEventType =
  | 'run.started'
  | 'run.updated'
  | 'run.review'
  | 'run.ended'
  | 'question.asked'
  | 'question.answered'
  | 'task.queued'
  | 'task.claimed'
  | 'task.released'
  | 'blocker.reported'
  | 'blocker.resolved'
  | 'guidance.sent'
  | 'guidance.delivered'

/** One entry of the harness and automation APIs' `GET /events` (D41). */
export interface AgentEvent {
  /** Increases with every event; pass the last one seen as `since`. */
  cursor: number
  type: AgentEventType
  at: string
  projectId: string
  sessionId?: string
  taskId?: string
  questionId?: string
  guidanceId?: string
  blockerId?: string
  workItemId?: string
  /** A guidance message's text, on guidance.sent only. */
  text?: string
}

export interface ProjectAutoDispatchConfig {
  projectId: string
  enabled: boolean
  maxConcurrentEmbeddedSessions: number
  /** Use this project's provider/model instead of the global Settings > AI selection. */
  aiOverrideEnabled: boolean
  defaultProvider: string
  defaultModel: string
  /** The effort for `defaultModel` ('' is the provider's default); used only with the override (D42). */
  defaultEffort: AIEffortSetting
  /**
   * Queue Ready work automatically instead of waiting for someone to press
   * Queue on each card. Work whose dependencies are still open joins the queue
   * and releases itself when they finish, so an unattended run does not stall
   * on a human returning to the board. Blocked work and container items are
   * never queued.
   */
  autoQueueReadyWork: boolean
  /**
   * Close a finished session that committed nothing, without asking. Nothing
   * is merged and no branch of the human's is touched -- the empty workspace
   * is removed and its task settles complete -- so dependent work is not held
   * behind a review that has nothing to review.
   */
  autoAcceptNoChangeSessions: boolean
  /**
   * Move Done work items into the project archive once they have sat untouched
   * for this many days. 0 turns it off.
   */
  autoArchiveDoneAfterDays: number
}

/**
 * Agent-authored completion report: the files it changed and a short
 * summary of what it did, submitted through the harness API alongside
 * `done: true`. Distinct from anything Nexus itself generates, so the UI
 * must always label it as coming from the agent, not from Nexus.
 */
export interface HarnessTaskReport {
  filesChanged: string[]
  summary: string
  submittedAt: string
  /** Tool names intercepted by Nexus for an embedded session. */
  toolsRun?: string[]
  /** Nexus could not capture the agent's required final report. Review is needed. */
  missing?: boolean
  /**
   * The agent actually submitted the required structured report (embedded:
   * `nexus_complete_task`). False/absent means Nexus assembled this report from
   * observed evidence instead, and nothing here is the agent's own account of
   * being done. Anything that auto-accepts a session must require this.
   */
  structured?: boolean
  /** Verbatim `blockers` from a structured report, so callers need not parse it back out of `summary`. */
  blockers?: string
  /**
   * Where `filesChanged` came from. `agent` is the list the agent itself
   * reported; `nexus` means the agent named no files and Nexus filled the list
   * in from the workspace diff.
   *
   * Worth recording because a `nexus` list inside an otherwise structured
   * report is a red flag: an agent that changed files but reported none was not
   * describing the work in front of it. One such report summarised an unrelated
   * Python task while Nexus's own list showed five TypeScript files.
   */
  filesChangedSource?: 'agent' | 'nexus'
  /**
   * The agent's own account does not line up with what Nexus observed, so the
   * report should not be trusted or auto-accepted without a human reading the
   * transcript. Set alongside `structured: true` -- the report was submitted,
   * it just does not match the evidence.
   */
  inconsistent?: boolean
  /** Why `inconsistent` was set, in one human-readable line. */
  inconsistentReason?: string
  /**
   * Nexus's own verdict on how the session ended, independent of what the agent said:
   * - `reported`  - structured report submitted.
   * - `unreported` - committed work exists, but the agent never reported. Needs a human read.
   * - `abandoned` - went quiet with no commits and no report. Treat the task as not done.
   * - `blocked` - reported blockers and committed nothing. The task is held, not done.
   */
  outcome?: 'reported' | 'unreported' | 'abandoned' | 'blocked' | 'no-response'
  /**
   * Token usage the agent reported itself in its completion report (R5.3).
   * Optional, and never checked: the app labels it as reported by the agent.
   */
  usage?: HarnessReportedUsage
}

/** Usage an agent reports in its completion report (R5.3, D43). */
export interface HarnessReportedUsage {
  inputTokens?: number
  outputTokens?: number
  /** The model the agent says it used. */
  model?: string
}

/** Why a human sent an agent's finished work back, and what they asked for next. */
export interface HarnessTaskRejection {
  reason: string
  rejectedAt: string
  /**
   * 'retry' puts the task back in the queue for another agent, carrying the
   * reason; 'rework' cancels the queue entry so a human can revise the work
   * item first; 'hold' keeps the task queued but held, which reads as Blocked
   * on the board.
   */
  disposition: 'retry' | 'rework' | 'hold'
  /** The session whose work was rejected. */
  sessionId: string
}

export interface HarnessTask {
  id: string
  title: string
  status: 'pending' | 'claimed' | 'complete' | 'cancelled'
  claimedBy: string | null
  /** Session awaiting its first successful harness request; this is not a task claim. */
  reservedBy: string | null
  details: string
  priority: PlanningPriority
  /** Durable planning origin for linked tasks, including after an execution is cancelled. */
  planningWorkItemId: string | null
  /** Human-enabled: this queued task may be handed to the same agent after it finishes its current task. */
  autoContinue: boolean
  /** Human-enabled: paused/held task skipped by the automatic dispatcher. */
  hold?: boolean
  /**
   * Every time a human rejected an attempt at this task, newest last. Kept on
   * the task rather than the session so the reason survives the workspace it
   * came from and reaches whoever picks the work up next.
   */
  rejections?: HarnessTaskRejection[]
  /**
   * Planning dependencies still standing between this queued task and an agent.
   * Above zero the task waits in the queue and every claim path refuses it;
   * it needs no human action and clears itself as the work ahead finishes.
   */
  waitingOnDependencies?: number
  /** Set when the completing agent submitted a completion report. Never present for a still-pending or claimed task. */
  report?: HarnessTaskReport | null
  /**
   * The model chosen for this run of the task, for the built-in agent only
   * (D42). '' or absent uses the project's default, then Settings'. Can change
   * while the task waits in the queue; fixed once a run takes it.
   */
  model?: string
  /** The effort chosen for this run ('' or absent: the default's effort, see `resolveAgentModel`). */
  effort?: AIEffortSetting
}

export interface HarnessSessionCompletionResult {
  session: HarnessSession
  nextAssignment: { task: HarnessTask; prompt: string; tokenUnchanged: true } | null
}

export interface HarnessFilePresence {
  path: string
  agentSession: string
  type: 'checkout' | 'lock'
}

export interface HarnessSnapshot {
  id: string
  relativePath: string
  createdAt: string
  sizeBytes: number
  hash: string
}

export interface HarnessRecoveryRecord {
  id: string
  snapshotId: string
  relativePath: string
  recoveredAt: string
  confirmedByUser: boolean
  artifactPath: string
}

export type HarnessReportHealth = 'healthy' | 'warning' | 'error'

export interface HarnessReportAlert {
  severity: 'info' | 'warning' | 'error'
  code: string
  title: string
  detail: string
}

export interface HarnessReportEvent {
  timestamp: number
  eventType: string
  sessionId: string
  sessionTitle: string
  details: string
}

export interface HarnessReport {
  projectId: string
  generatedAt: string
  windowStart: string
  windowEnd: string
  healthStatus: HarnessReportHealth
  summary: string
  metrics: {
    activeSessions: number
    reviewSessions: number
    usedWorkspaceSlots: number
    maximumWorkspaceSlots: number
    staleSessions: number
    pendingTasks: number
    claimedTasks: number
    completedTasks: number
    checkedOutFiles: number
    lockedFiles: number
    snapshots: number
    recoveryExports: number
    recentEvents: number
    pendingQuestions: number
  }
  alerts: HarnessReportAlert[]
  recentEvents: HarnessReportEvent[]
}

export interface HarnessAutomationStatus {
  enabled: boolean
  running: boolean
  pollIntervalMs: number
  reportIntervalMs: number
  staleSessionThresholdMs: number
  lastReportAt: string | null
  lastReportHealth: HarnessReportHealth | null
}

export interface HarnessWorkspaceCapacity {
  used: number
  maximum: number
}

export interface HarnessProjectState {
  projectId: string
  hasHarness: boolean
  activeSessions: HarnessSession[]
  /** Completed sessions whose workspaces need a human merge or discard decision. */
  reviewSessions: HarnessSession[]
  workspaceCapacity: HarnessWorkspaceCapacity
  taskQueue: HarnessTask[]
  filePresence: HarnessFilePresence[]
  questions: HarnessQuestion[]
  /** Messages the person sent to running agents (D41), oldest first. */
  guidance?: HarnessGuidance[]
  watcherRunning: boolean
  snapshots: HarnessSnapshot[]
  recoveryRecords: HarnessRecoveryRecord[]
  automation?: HarnessAutomationStatus
}

export type HarnessEventType =
  | 'session_start'
  | 'session_end'
  | 'task_claimed'
  | 'task_complete'
  | 'task_cancelled'
  | 'task_reordered'
  | 'task_priority_changed'
  | 'file_checkout'
  | 'file_lock'
  | 'question_asked'
  | 'question_answered'
  | 'attachment_fetched'
  /** A task was added to the queue (P5.2: the task's activity). */
  | 'task_queued'
  /** An agent filed its completion report for a task (P5.2). */
  | 'task_report_submitted'
  /** A person chose the model and effort for a queued task's run (R5.2). */
  | 'task_model_changed'

/** What the guided agent setup checks before agents go on (P7.2). */
export interface AgentRequirements {
  /** `git --version`, or null when Git could not be run. */
  gitVersion: string | null
  /** Nexus AI has a model and a key, or a keyless local provider. */
  aiConfigured: boolean
  /** The built-in agent's runtime ships with this copy of the app. */
  runtimePresent: boolean
}

/** How an agent run ended, as the Agents view's Recent runs shows it (P7.2). */
export type AgentRunOutcome = 'accepted' | 'discarded' | 'rejected' | 'ended'

/** One finished agent run: a session that is done and no longer in review. */
export interface RecentAgentRun {
  sessionId: string
  title: string
  /** The task the run was started for, when it had one. */
  taskId: string | null
  provenance: HarnessSessionProvenance
  startedAt: number
  endedAt: number
  outcome: AgentRunOutcome
  /** How the run ended, in Nexus's words ("Merged into main", "Rejected: …"). */
  detail: string
}

/**
 * How a run in the history ended (R5.3, D43). `in_review` is a run whose work
 * waits for a person; the review's verdict (accepted, discarded, rejected)
 * replaces it. The rest say how the run itself ended.
 */
export type AgentRunRecordOutcome =
  | 'in_review'
  | 'accepted'
  | 'discarded'
  | 'rejected'
  | 'abandoned'
  | 'unreported'
  | 'stopped'
  | 'failed'

/** One agent run, embedded or external, as the history keeps it (R5.3, D43). */
export interface AgentRunRecord {
  sessionId: string
  projectId: string
  /** The task the run worked, when it had one (the last one, for an auto-continued run). */
  taskId: string | null
  title: string
  /** `embedded` is the built-in agent; `external` a connected one. */
  provenance: HarnessSessionProvenance
  /** The model the run used (R5.2); for an external agent, the one it reported, if any. */
  model: string | null
  effort: string | null
  startedAt: number
  endedAt: number
  durationMs: number
  /** Where the run stands now: the review's verdict once there is one. */
  outcome: AgentRunRecordOutcome
  /** How the run itself ended, before any review. */
  endedAs: AgentRunRecordOutcome
  /** Nexus's note on how it ended. */
  detail: string
  /** Stuck calls the stall watchdog caught. */
  stalls: number
  /** Continuation nudges the completion gate sent. */
  nudges: number
  /** Guidance messages the person sent the run (R5.1). */
  guidance: number
  /** Commits on the run's branch; null when Nexus could not read them. */
  commits: number | null
  filesChanged: number | null
  /** Tokens in and out; null when nothing was measured or reported. */
  inputTokens: number | null
  outputTokens: number | null
  /** The tokens come from the agent's own completion report, not from Nexus. */
  usageReported: boolean
}

/** A price per million tokens for one model, entered by the person (D43). */
export interface AgentModelPrice {
  model: string
  inputPerMillion: number
  outputPerMillion: number
}

/** What the history shows: every filter is optional. */
export interface AgentRunFilter {
  outcome?: AgentRunRecordOutcome
  model?: string
  /** Local days, `YYYY-MM-DD`, inclusive; a run belongs to the day it started. */
  from?: string
  to?: string
}

/** Totals over a set of runs. */
export interface AgentRunTotals {
  runs: number
  /** Runs no longer waiting for review. */
  finished: number
  accepted: number
  /** Accepted out of finished; null with nothing finished. */
  successRate: number | null
  medianDurationMs: number | null
  inputTokens: number
  outputTokens: number
  /** Cost of the runs whose model has a price; null when none has. */
  cost: number | null
  /** Some runs with tokens have no price, so `cost` leaves them out. */
  costIncomplete: boolean
  /** Some of the tokens were reported by the agents themselves. */
  includesReportedUsage: boolean
}

export interface AgentRunHistory {
  runs: AgentRunRecord[]
  totals: AgentRunTotals
  byModel: (AgentRunTotals & { model: string | null })[]
  /** Every model in the project's history, for the model filter. */
  models: string[]
}

/** A project's token limits for the built-in agent (D43); null is no limit. */
export interface AgentUsageLimits {
  tokensPerDay: number | null
  tokensPerMonth: number | null
}

export interface AgentLimitUsage {
  period: 'day' | 'month'
  limit: number | null
  /** Built-in agent tokens, in and out, of runs started in this period. */
  used: number
  /** When the period starts again: local midnight, or the first of next month. */
  resetsAt: number
  reached: boolean
}

export interface AgentUsageStatus {
  projectId: string
  day: AgentLimitUsage
  month: AgentLimitUsage
}
