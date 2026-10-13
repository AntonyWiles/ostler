import type {
  AgentLimitUsage,
  AgentModelPrice,
  AgentRunHistory,
  AgentRunRecordOutcome,
  AgentUsageStatus,
  WorkspaceSetupRecord,
  HarnessAttachmentFetch,
  HarnessAttachmentGiven,
  HarnessEmbeddedRuntime,
  HarnessGuidance,
  HarnessMergeReviewWorkspace,
  HumanControlConflict,
  HumanControlReconciliation,
  HarnessProjectState,
  HarnessQuestion,
  HarnessRecoveryRecord,
  HarnessReport,
  RecentAgentRun,
  HarnessSession,
  HarnessControlExport,
  HarnessControlExportMerge,
  HarnessSessionBranchComparison,
  HarnessSessionDiff,
  HarnessSnapshot,
  HarnessTask,
  HarnessTaskRejection,
  HarnessTaskReport,
  NexusWorkspaceComparison,
  PlanningPriority,
  ProjectDriftOverview,
  SessionTranscriptEntry,
  WatchedProject
} from '@shared/nexus-api'
import type { AgentRunChoice } from '@shared/agent-model'
import type { EventDatabase } from './event-database'
import { abortAllWorkspaceSetups, abortWorkspaceSetup, HarnessContextImpl } from './harness/context'
import * as gitWorktree from './harness/git-worktree'
import * as projectDrift from './harness/project-drift'
import * as sessions from './harness/sessions'
import * as taskQueue from './harness/task-queue'
import * as filePresence from './harness/file-presence'
import * as snapshots from './harness/snapshots'
import * as questions from './harness/questions'
import * as guidance from './harness/guidance'
import type { AgentEventStream } from './agent-events'
import * as reporting from './harness/reporting'
import { recentAgentRuns } from './harness/recent-runs'
import { changedRunRecords, runRecordFor } from './harness/run-records'
import {
  agentLimitMessage,
  agentLimitUsage,
  buildRunHistory,
  limitPeriods,
  normalizeAgentLimits,
  parseRunFilter,
  reachedLimit,
  runHistoryCsv
} from '@shared/agent-run-history'
import { Refusal } from '@shared/refusal'
import type {
  HarnessAutomationOptions,
  HarnessFilePresenceAction,
  HarnessTaskAction
} from './harness/types'
import { reviewSessionsAwaitingDecision, storedTaskWorkComplete } from './harness/types'

export type {
  HarnessFilePresenceAction,
  HarnessTaskAction,
  HarnessAutomationOptions,
  GitWorktreeEntry
} from './harness/types'

export {
  parseWorktreeListing,
  isNexusSessionBranch,
  normalizeRelativePath,
  formatHarnessReportMarkdown
} from './harness/types'

/**
 * Nexus-owned coordination state. All state and snapshot bytes are kept under
 * NEXUS_USER_DATA; watched projects are only read for monitoring and snapshot
 * creation. Recovery exports are written back into NEXUS_USER_DATA and never
 * into watched projects.
 */
export class HarnessService {
  private readonly ctx: HarnessContextImpl

  constructor(dataDir: string, database: EventDatabase) {
    this.ctx = new HarnessContextImpl(
      dataDir,
      database,
      (project) => this.getState(project),
      (project) => this.getReport(project)
    )
    this.ctx.setRunSink((projectId, before, after) => this.recordRuns(projectId, before, after))
  }

  private modelPrices: () => AgentModelPrice[] = () => []

  /** Teaches the run history the person's prices (Settings › Agents › Usage). Wired in main. */
  setModelPrices(prices: () => AgentModelPrice[]): void {
    this.modelPrices = prices
  }

  /**
   * Writes the run history from a state write (R5.3): every run that ended
   * in it, and every ended run whose record changed. Commits and files come
   * from Git later, while the run's branch still exists (see
   * `fillRunWork`), never from a process left running here.
   */
  private recordRuns(
    projectId: string,
    before: Parameters<typeof changedRunRecords>[1],
    after: Parameters<typeof changedRunRecords>[2]
  ): void {
    const repository = this.ctx.database.agentRuns
    if (!repository) return
    const { records } = changedRunRecords(projectId, before, after)
    for (const record of records) repository.upsert(record)
  }

  /**
   * Reads commits and files from Git for ended runs whose branch is still
   * there (in review) and whose record lacks them. A review's accept or
   * discard reads them before it removes the branch.
   */
  private async fillRunWork(project: WatchedProject): Promise<void> {
    const repository = this.ctx.database.agentRuns
    const stored = this.ctx.loadState(project.id)
    if (!repository || !stored) return
    const missing = new Set(
      repository
        .list(project.id)
        .filter((run) => run.commits === null)
        .map((run) => run.sessionId)
    )
    for (const session of reviewSessionsAwaitingDecision(stored)) {
      if (!missing.has(session.id) || !session.workspace) continue
      await gitWorktree.recordSessionWork(this.ctx, project.id, session.id, session.workspace)
    }
  }

  /** Records every finished run the history does not have yet: runs from before it existed. */
  backfillRunHistory(project: WatchedProject): number {
    const repository = this.ctx.database.agentRuns
    const stored = this.ctx.loadState(project.id)
    if (!repository || !stored) return 0
    let added = 0
    for (const session of stored.sessions) {
      const record = runRecordFor(project.id, stored, session)
      if (record && repository.insertMissing(record)) added += 1
    }
    return added
  }

  /** The Agents view's History and `GET /agent-runs`: runs, totals and a breakdown by model. */
  async getRunHistory(project: WatchedProject, filter: unknown = {}): Promise<AgentRunHistory> {
    await this.fillRunWork(project)
    const runs = this.ctx.database.agentRuns?.list(project.id) ?? []
    return buildRunHistory(runs, parseRunFilter(filter), this.modelPrices())
  }

  /** The filtered history as CSV, for Export CSV and `GET /agent-runs?format=csv`. */
  async getRunHistoryCsv(project: WatchedProject, filter: unknown = {}): Promise<string> {
    return runHistoryCsv((await this.getRunHistory(project, filter)).runs, this.modelPrices())
  }

  /**
   * How much of each token limit the built-in agent has used (D43): the
   * built-in runs that started this day and this month, finished and running.
   */
  getAgentUsage(project: WatchedProject, now = Date.now()): AgentUsageStatus {
    const since = limitPeriods(now).monthStart
    const runs = new Map<
      string,
      { startedAt: number; inputTokens: number | null; outputTokens: number | null }
    >()
    for (const record of this.ctx.database.agentRuns?.listEmbeddedSince(project.id, since) ?? []) {
      runs.set(record.sessionId, record)
    }
    for (const session of this.ctx.loadState(project.id)?.sessions ?? []) {
      if (session.status === 'done' || session.provenance !== 'embedded') continue
      runs.set(session.id, {
        startedAt: Date.parse(session.startedAt),
        inputTokens: session.embeddedRuntime?.usage?.inputTokens ?? null,
        outputTokens: session.embeddedRuntime?.usage?.outputTokens ?? null
      })
    }
    return {
      projectId: project.id,
      ...agentLimitUsage([...runs.values()], normalizeAgentLimits(project.agentLimits), now)
    }
  }

  /** The limit the built-in agent has reached in this project, if any. */
  reachedAgentLimit(project: WatchedProject, now = Date.now()): AgentLimitUsage | null {
    return reachedLimit(this.getAgentUsage(project, now))
  }

  /** Refuses to start a built-in run once a limit is reached (D43), in plain words. */
  assertWithinAgentLimits(project: WatchedProject, now = Date.now()): void {
    const reached = this.reachedAgentLimit(project, now)
    if (!reached) return
    throw new Refusal(agentLimitMessage(reached))
  }

  /**
   * Teaches the harness which queued work its planning dependencies still
   * block. Wired in main.ts; without it every task is dispatchable, which is
   * the right answer for a harness running without planning.
   */
  /**
   * Whether a linked task's work is finished and no longer awaiting a merge
   * decision. Reads stored state directly rather than the projected queue:
   * planning asks this while the harness is projecting its queue, and going
   * through getState() would send the two services round in circles.
   */
  isTaskWorkComplete(project: WatchedProject, taskId: string, sessionId?: string): boolean {
    const stored = this.ctx.loadState(project.id)
    return stored ? storedTaskWorkComplete(stored, taskId, sessionId) : false
  }

  /**
   * The board column a reviewed session's work item belongs in, read from what
   * actually happened to its task rather than from which button was pressed.
   * Accepting a session whose task was already handed back to the queue (an
   * agent that gave up, a run Nexus interrupted) used to mark the item done
   * anyway -- releasing every item that depended on work nobody did.
   */
  workItemStatusForTask(project: WatchedProject, taskId: string): 'done' | 'ready' | null {
    const task = this.ctx.loadState(project.id)?.tasks.find((candidate) => candidate.id === taskId)
    if (task?.status === 'complete') return 'done'
    if (task?.status === 'pending') return 'ready'
    return null
  }

  /**
   * Which planning work item each harness task ran, and which tasks each
   * session held, so a task's activity can show its agent runs (P5.2). Read
   * from stored state, like isTaskWorkComplete.
   */
  activityLinks(project: WatchedProject): {
    taskWorkItems: Map<string, string>
    sessions: Map<string, { builtIn: boolean; taskIds: string[] }>
  } {
    const stored = this.ctx.loadState(project.id)
    const taskWorkItems = new Map<string, string>()
    const sessions = new Map<string, { builtIn: boolean; taskIds: string[] }>()
    for (const task of stored?.tasks ?? []) {
      if (task.planningWorkItemId) taskWorkItems.set(task.id, task.planningWorkItemId)
    }
    for (const session of stored?.sessions ?? []) {
      const taskIds = new Set<string>()
      if (session.taskId) taskIds.add(session.taskId)
      if (session.assignedTaskId) taskIds.add(session.assignedTaskId)
      for (const task of stored?.tasks ?? [])
        if (task.claimedBy === session.id) taskIds.add(task.id)
      sessions.set(session.id, {
        builtIn: session.provenance === 'embedded',
        taskIds: [...taskIds]
      })
    }
    return { taskWorkItems, sessions }
  }

  setPlanningDispatchResolver(
    resolver: ((projectId: string, planningWorkItemId: string, sessionId?: string) => number) | null
  ): void {
    this.ctx.setDispatchableResolver(resolver)
  }

  /**
   * Teaches every claim path about open blockers. Auto-dispatch already
   * refused blocked work; without this, the same work was still claimable
   * over the agent HTTP API, which is the opposite of what reporting a
   * blocker is documented to do.
   */
  setPlanningBlockerResolver(
    resolver: ((projectId: string, planningWorkItemId: string) => boolean) | null
  ): void {
    this.ctx.setBlockedResolver(resolver)
  }

  startMonitoring(
    project: WatchedProject,
    pollIntervalMs: number,
    onStateChange: (projectId: string, state: HarnessProjectState) => void,
    automation: Partial<HarnessAutomationOptions> = {}
  ): void {
    try {
      this.backfillRunHistory(project)
    } catch (error) {
      console.error(`[HarnessService] Run history backfill failed for ${project.id}:`, error)
    }
    reporting.startMonitoring(this.ctx, project, pollIntervalMs, onStateChange, automation)
  }

  stopMonitoring(projectId: string): void {
    reporting.stopMonitoring(this.ctx, projectId)
  }

  /**
   * App shutdown: stops monitoring and aborts every workspace setup in flight,
   * so no installer outlives Nexus.
   */
  stopAll(): void {
    reporting.stopAll(this.ctx)
    abortAllWorkspaceSetups(this.ctx)
  }

  /**
   * Called on every workspace setup change, so the UI shows setup as it runs.
   * Wired in main, next to the other harness state notifications.
   */
  setWorkspaceSetupListener(listener: ((project: WatchedProject) => void) | null): void {
    this.ctx.setWorkspaceSetupNotifier(listener)
  }

  /** Waits for a session's workspace setup and returns its record (the stored record when nothing is running). */
  async waitForWorkspaceSetup(
    project: WatchedProject,
    sessionId: string
  ): Promise<WorkspaceSetupRecord> {
    return sessions.waitForWorkspaceSetup(this.ctx, project, sessionId)
  }

  /** The session's setup record right now, with an interrupted setup read as cancelled. */
  getWorkspaceSetup(project: WatchedProject, sessionId: string): WorkspaceSetupRecord {
    return sessions.workspaceSetupRecord(this.ctx, project, sessionId)
  }

  /** Aborts a session's setup. Session end paths already do this; exposed for the emergency stop. */
  cancelWorkspaceSetup(sessionId: string): void {
    abortWorkspaceSetup(this.ctx, sessionId)
  }

  /** Aborts every workspace setup in flight, for the emergency stop. */
  cancelAllWorkspaceSetups(): void {
    abortAllWorkspaceSetups(this.ctx)
  }

  getState(project: WatchedProject): HarnessProjectState {
    return reporting.getState(this.ctx, project)
  }

  /** Returns the latest automated report, generating one if this project has no report yet. */
  /** Finished agent runs for the Agents view's Recent runs, newest first. */
  getRecentRuns(project: WatchedProject, limit = 10): RecentAgentRun[] {
    const stored = this.ctx.loadState(project.id)
    if (!stored) return []
    const inReview = new Set(reviewSessionsAwaitingDecision(stored).map((session) => session.id))
    return recentAgentRuns(stored.sessions, inReview, limit)
  }

  getReport(project: WatchedProject): HarnessReport {
    return reporting.getReport(this.ctx, project)
  }

  /** Rebuilds the report after an explicit management action. */
  refreshReport(project: WatchedProject): HarnessReport {
    return reporting.refreshReport(this.ctx, project)
  }

  /** Updates the private policy file read by all active agent-worktree hooks. */
  syncCommitRules(project: WatchedProject): void {
    this.ctx.syncCommitRules(project)
  }

  async startSession(
    project: WatchedProject,
    title: string,
    overview: string
  ): Promise<HarnessSession> {
    return sessions.startSession(this.ctx, project, title, overview)
  }

  /** Starts a session and reserves one queued task until that session connects. */
  async startSessionForTask(project: WatchedProject, taskId: string): Promise<HarnessSession> {
    return sessions.startSessionForTask(this.ctx, project, taskId)
  }

  /** Backwards-compatible shorthand used by direct harness clients. */
  async startTaskSession(project: WatchedProject, taskId: string): Promise<HarnessSession> {
    return sessions.startTaskSession(this.ctx, project, taskId)
  }

  /**
   * Manual trigger for Phase 1 of embedded sessions: reserves a queued task
   * and provisions a workspace exactly like `startSessionForTask`, but marks
   * the session `provenance: 'embedded'` so a caller (the IPC handler) can
   * then hand it to `OpenCodeRunnerService` instead of waiting for an
   * external agent to connect. Does not itself start any process.
   */
  async startEmbeddedSessionForTask(
    project: WatchedProject,
    taskId: string
  ): Promise<HarnessSession> {
    // Every built-in start comes through here: the app, auto-dispatch and the API.
    this.assertWithinAgentLimits(project)
    return sessions.startEmbeddedSessionForTask(this.ctx, project, taskId)
  }

  /** Records the opencode process backing an embedded session once it is actually running. */
  setEmbeddedRuntime(
    project: WatchedProject,
    sessionId: string,
    embeddedRuntime: HarnessEmbeddedRuntime
  ): HarnessSession {
    return sessions.setEmbeddedRuntime(this.ctx, project, sessionId, embeddedRuntime)
  }

  /** Records the library attachments a coding session was given. See `sessions.recordAttachmentsGiven`. */
  recordAttachmentsGiven(
    project: WatchedProject,
    sessionId: string,
    attachments: HarnessAttachmentGiven[]
  ): HarnessSession {
    return sessions.recordAttachmentsGiven(this.ctx, project, sessionId, attachments)
  }

  /** Records one attachment download by an external session. See `sessions.recordAttachmentFetch`. */
  recordAttachmentFetch(
    project: WatchedProject,
    sessionId: string,
    fetch: Omit<HarnessAttachmentFetch, 'fetchedAt'>
  ): void {
    sessions.recordAttachmentFetch(this.ctx, project, sessionId, fetch)
  }

  /**
   * Authenticates a bearer token against a project: either the project's
   * shared `harnessToken` (the legacy bootstrap credential an external tool
   * uses to self-register via `POST /session/start`), or an individual
   * active session's own token. Returns which session (if any) the token
   * belongs to, so the caller can record that the session just connected -
   * this is how Nexus knows which workspace folder a live agent is
   * actually working from. A done/merged/discarded session's token stops
   * validating the moment it's no longer active, with no separate
   * revocation step needed.
   */
  resolveToken(
    project: WatchedProject,
    token: string
  ): { valid: boolean; sessionId: string | null; expiredSessionId: string | null } {
    return sessions.resolveToken(this.ctx, project, token)
  }

  /**
   * Records an authenticated agent connection and converts its reserved task
   * into a claim. A human clicking Start therefore never claims work by itself.
   */
  touchSessionConnection(project: WatchedProject, sessionId: string): void {
    sessions.touchSessionConnection(this.ctx, project, sessionId)
  }

  /**
   * Human-confirmed only: imports committed work from the watched checkout into
   * Nexus control. The source checkout is read-only throughout this operation.
   */
  async importHumanCheckoutIntoControl(project: WatchedProject): Promise<NexusWorkspaceComparison> {
    return gitWorktree.importHumanCheckoutIntoControl(this.ctx, project)
  }

  async getHumanControlReconciliation(
    project: WatchedProject
  ): Promise<HumanControlReconciliation> {
    return gitWorktree.getHumanControlReconciliation(this.ctx, project)
  }
  async prepareHumanControlReconciliation(
    project: WatchedProject
  ): Promise<HumanControlReconciliation> {
    return gitWorktree.prepareHumanControlReconciliation(this.ctx, project)
  }
  async readHumanControlConflict(
    project: WatchedProject,
    relativePath: string
  ): Promise<HumanControlConflict> {
    return gitWorktree.readHumanControlConflict(this.ctx, project, relativePath)
  }
  async writeHumanControlResolution(
    project: WatchedProject,
    relativePath: string,
    content: string
  ): Promise<HumanControlReconciliation> {
    return gitWorktree.writeHumanControlResolution(this.ctx, project, relativePath, content)
  }
  async acceptHumanControlConflictSide(
    project: WatchedProject,
    relativePath: string,
    side: 'human' | 'nexus' | 'both'
  ): Promise<HumanControlReconciliation> {
    return gitWorktree.acceptHumanControlConflictSide(this.ctx, project, relativePath, side)
  }
  async markHumanControlConflictResolved(
    project: WatchedProject,
    relativePath: string
  ): Promise<HumanControlReconciliation> {
    return gitWorktree.markHumanControlConflictResolved(this.ctx, project, relativePath)
  }
  async applyHumanControlReconciliation(
    project: WatchedProject
  ): Promise<NexusWorkspaceComparison> {
    return gitWorktree.applyHumanControlReconciliation(this.ctx, project)
  }
  async discardHumanControlReconciliation(project: WatchedProject): Promise<void> {
    return gitWorktree.discardHumanControlReconciliation(this.ctx, project)
  }

  /** Fetches origin only into the private control repository and never pushes. */
  async getWorkspaceComparison(project: WatchedProject): Promise<NexusWorkspaceComparison> {
    return gitWorktree.getWorkspaceComparison(this.ctx, project)
  }

  /**
   * Read-only: the changes in a session workspace. The comparison begins at
   * the merge-base so it remains accurate if the base branch moves; using the
   * worktree also includes an agent's uncommitted changes in the live preview.
   */
  async getSessionDiff(project: WatchedProject, sessionId: string): Promise<HarnessSessionDiff> {
    return gitWorktree.getSessionDiff(this.ctx, project, sessionId)
  }

  /**
   * Sweep an agent's uncommitted leftovers into a commit on its own session
   * branch, so work the agent failed to commit is reviewable rather than
   * stranded in a slot. Writes only inside the Nexus data directory, subject to
   * the project's commit policy, and never merges anything.
   */
  async commitSessionLeftovers(
    project: WatchedProject,
    sessionId: string,
    message: string
  ): Promise<gitWorktree.SessionLeftoverCommit> {
    return gitWorktree.commitSessionLeftovers(this.ctx, project, sessionId, message)
  }

  /**
   * Read-only: ahead/behind counts for a finished session's branch against
   * the project's default branch, plus copyable-only diff/PR command text.
   * Reuses `getWorkspaceComparison`'s existing origin fetch; never pushes,
   * creates a remote branch, or executes the generated commands.
   */
  async getSessionBranchComparison(
    project: WatchedProject,
    sessionId: string
  ): Promise<HarnessSessionBranchComparison> {
    return gitWorktree.getSessionBranchComparison(this.ctx, project, sessionId)
  }

  /**
   * Read-only: how far every worktree Nexus manages for this project - the
   * control workspace, the human checkout, and every active/review session -
   * has drifted from the project's default branch.
   */
  async getProjectDriftOverview(project: WatchedProject): Promise<ProjectDriftOverview> {
    return projectDrift.getProjectDriftOverview(this.ctx, project)
  }

  /**
   * On-demand, read-only: what would conflict if a session's branch were
   * merged right now. Creates and always tears down its own ephemeral
   * scratch worktree - never the persistent one `prepareMergeReview` uses.
   */
  async checkSessionDriftConflicts(
    project: WatchedProject,
    sessionId: string
  ): Promise<{ conflictFiles: string[] }> {
    return projectDrift.checkSessionDriftConflicts(this.ctx, project, sessionId)
  }

  /**
   * Human-confirmed recovery: reproduce a merge conflict in a separate Nexus
   * worktree. The watched project's branch is never checked out, merged, or
   * modified by this method; the agent branch also remains untouched.
   */
  async prepareMergeReview(
    project: WatchedProject,
    sessionId: string
  ): Promise<HarnessMergeReviewWorkspace> {
    return gitWorktree.prepareMergeReview(this.ctx, project, sessionId)
  }

  /**
   * Human-confirmed: merges only into Nexus's private `nexus/control`
   * integration branch. The watched checkout is never merged or modified.
   */
  async mergeSessionWorkspace(project: WatchedProject, sessionId: string): Promise<HarnessSession> {
    return gitWorktree.mergeSessionWorkspace(this.ctx, project, sessionId)
  }

  async commitSessionWorkspace(
    project: WatchedProject,
    sessionId: string,
    message: string
  ): Promise<HarnessSession> {
    return gitWorktree.commitSessionWorkspace(this.ctx, project, sessionId, message)
  }

  /**
   * Human-confirmed: discards a session's branch and worktree without
   * merging anything. Nothing the agent did ever reaches the watched project.
   */
  /**
   * Human-confirmed: sends an agent's finished work back with a reason, and
   * routes the task according to what the human decided should happen next.
   */
  async rejectSessionWorkspace(
    project: WatchedProject,
    sessionId: string,
    reason: string,
    disposition: HarnessTaskRejection['disposition'],
    runAgainWith?: AgentRunChoice
  ): Promise<HarnessSession> {
    return gitWorktree.rejectSessionWorkspace(
      this.ctx,
      project,
      sessionId,
      reason,
      disposition,
      runAgainWith
    )
  }

  async discardSessionWorkspace(
    project: WatchedProject,
    sessionId: string
  ): Promise<HarnessSession> {
    return gitWorktree.discardSessionWorkspace(this.ctx, project, sessionId)
  }

  /**
   * Unregisters every worktree this service placed under NEXUS_USER_DATA from
   * `project`'s Git repository, then prunes registrations whose directories
   * are already gone. Called when a project leaves Nexus: without it the
   * project keeps `.git/worktrees` entries pointing into a data directory
   * Nexus no longer tracks, which `git worktree list` then reports forever.
   *
   * Derived from `git worktree list` rather than from stored state, so it also
   * cleans up after a data directory that was moved, wiped, or re-keyed - the
   * exact case where stored state can no longer name what it created.
   *
   * Branches are deliberately left alone. A `nexus/session/*` branch lives in
   * the user's own repository and may carry commits an agent authored; those
   * are only deleted by an explicit merge or discard. Returns the branch names
   * left behind so callers can tell the user where that work went.
   */
  /** Whether the project has agent history, and the folder it was made from (P3.1). */
  agentHistory(projectId: string): { exists: boolean; folder: string | null } {
    return gitWorktree.readAgentHistory(this.ctx, projectId)
  }

  rememberAgentHistoryFolder(project: WatchedProject): void {
    gitWorktree.rememberAgentHistoryFolder(this.ctx, project)
  }

  async releaseProjectWorktrees(project: WatchedProject): Promise<string[]> {
    return gitWorktree.releaseProjectWorktrees(this.ctx, project)
  }

  updateSession(
    project: WatchedProject,
    sessionId: string,
    note: string,
    done: boolean,
    report: HarnessTaskReport | null = null,
    endedAs?: AgentRunRecordOutcome
  ): HarnessSession {
    return sessions.updateSession(this.ctx, project, sessionId, note, done, report, endedAs)
  }

  failSession(
    project: WatchedProject,
    sessionId: string,
    note: string,
    endedAs?: AgentRunRecordOutcome
  ): HarnessSession {
    return sessions.failSession(this.ctx, project, sessionId, note, endedAs)
  }

  completeSessionWithAutoContinuation(
    project: WatchedProject,
    sessionId: string,
    note: string,
    completedTaskId: string | null,
    report: HarnessTaskReport | null = null
  ): { session: HarnessSession; nextTask: HarnessTask | null } {
    return sessions.completeSessionWithAutoContinuation(
      this.ctx,
      project,
      sessionId,
      note,
      completedTaskId,
      report
    )
  }

  addTask(
    project: WatchedProject,
    title: string,
    details: string,
    taskId: string = undefined as unknown as string,
    priority: PlanningPriority = 'medium',
    planningWorkItemId: string | null = null,
    autoContinue = false
  ): HarnessTask {
    return taskQueue.addTask(
      this.ctx,
      project,
      title,
      details,
      taskId,
      priority,
      planningWorkItemId,
      autoContinue
    )
  }

  /** Human queue action: the model and effort for a queued task's run (D42), already validated. */
  setTaskRunModel(project: WatchedProject, taskId: string, choice: AgentRunChoice): HarnessTask {
    return taskQueue.setTaskRunModel(this.ctx, project, taskId, choice)
  }

  setTaskHold(project: WatchedProject, taskId: string, hold: boolean): HarnessTask {
    return taskQueue.setTaskHold(this.ctx, project, taskId, hold)
  }

  setTaskAutoContinue(project: WatchedProject, taskId: string, enabled: boolean): HarnessTask {
    return taskQueue.setTaskAutoContinue(this.ctx, project, taskId, enabled)
  }

  updateTask(
    project: WatchedProject,
    taskId: string,
    action: HarnessTaskAction,
    sessionId: string
  ): HarnessTask {
    return taskQueue.updateTask(this.ctx, project, taskId, action, sessionId)
  }

  /** Human queue action: cancel work that no session has reserved or claimed. */
  cancelTask(
    project: WatchedProject,
    taskId: string,
    planningWorkItemId: string | null = null
  ): HarnessTask {
    return taskQueue.cancelTask(this.ctx, project, taskId, planningWorkItemId)
  }

  /** Human queue action: persist the exact order of all unreserved queued work. */
  reorderPendingTasks(project: WatchedProject, orderedTaskIds: string[]): HarnessTask[] {
    return taskQueue.reorderPendingTasks(this.ctx, project, orderedTaskIds)
  }

  /** Human queue action: adjust scheduling priority without changing execution ownership. */
  setTaskPriority(
    project: WatchedProject,
    taskId: string,
    priority: PlanningPriority,
    planningWorkItemId: string | null = null
  ): HarnessTask {
    return taskQueue.setTaskPriority(this.ctx, project, taskId, priority, planningWorkItemId)
  }

  /** Re-copies a queued, unheld task's text from its work item. See `taskQueue.syncPendingTaskText`. */
  syncPendingTaskText(
    project: WatchedProject,
    taskId: string,
    title: string,
    details: string
  ): HarnessTask | null {
    return taskQueue.syncPendingTaskText(this.ctx, project, taskId, title, details)
  }

  /** An agent session blocks itself pending human input. Surfaced as a report alert until answered. */
  askQuestion(project: WatchedProject, sessionId: string, question: string): HarnessQuestion {
    return questions.askQuestion(this.ctx, project, sessionId, question)
  }

  /**
   * Sends every state change on to the agent event stream (D41) as events:
   * runs, questions, the queue and guidance, from whichever path wrote them.
   */
  setAgentEventStream(stream: AgentEventStream | null): void {
    this.ctx.setEventSink(
      stream
        ? (projectId, events) => {
            for (const event of events) stream.publish(projectId, event)
          }
        : null
    )
  }

  /**
   * Stores a message from the person for a running run (D41). Refused for a
   * run that has ended, an empty or over-long message, or one over the rate
   * cap. Delivery is separate: see `RunGuidanceService`.
   */
  addGuidance(
    project: WatchedProject,
    sessionId: string,
    text: string,
    from: string,
    via: HarnessGuidance['via']
  ): HarnessGuidance {
    return guidance.addGuidance(this.ctx, project, sessionId, text, from, via)
  }

  /** Marks a message delivered once the embedded runner has posted it into the session. */
  markGuidanceDelivered(project: WatchedProject, guidanceId: string): HarnessGuidance | null {
    return guidance.markGuidanceDelivered(this.ctx, project, guidanceId)
  }

  /** An external agent's waiting messages, marked delivered: each is returned once. */
  takeUndeliveredGuidance(project: WatchedProject, sessionId: string): HarnessGuidance[] {
    return guidance.takeUndeliveredGuidance(this.ctx, project, sessionId)
  }

  /** A human answers a pending agent question, unblocking the session. */
  answerQuestion(project: WatchedProject, questionId: string, answer: string): HarnessQuestion {
    return questions.answerQuestion(this.ctx, project, questionId, answer)
  }

  /** Emergency override: releases a claimed task regardless of who claimed it. */
  forceReleaseTask(project: WatchedProject, taskId: string): HarnessTask {
    return taskQueue.forceReleaseTask(this.ctx, project, taskId)
  }

  /** Emergency override: marks a stuck session done regardless of who owns it. */
  /** Copies merged agent work into the human checkout as a new branch only. */
  /** Merged agent work the user's checkout does not have yet; null when unknown. */
  async unexportedControlCommits(project: WatchedProject): Promise<number | null> {
    return gitWorktree.readUnexportedControlCommits(this.ctx, project)
  }

  async exportControlToCheckout(project: WatchedProject): Promise<HarnessControlExport> {
    return gitWorktree.exportControlToCheckout(this.ctx, project)
  }

  async mergeExportIntoCheckout(
    project: WatchedProject,
    exportBranch: string,
    humanBranch: string
  ): Promise<HarnessControlExportMerge> {
    return gitWorktree.mergeExportIntoCheckout(project, exportBranch, humanBranch)
  }

  forceEndSession(project: WatchedProject, sessionId: string): HarnessSession {
    return sessions.forceEndSession(this.ctx, project, sessionId)
  }

  /** Emergency override: clears a file lock/checkout regardless of who owns it. */
  forceClearFilePresence(project: WatchedProject, relativePath: string): void {
    filePresence.forceClearFilePresence(this.ctx, project, relativePath)
  }

  setFilePresence(
    project: WatchedProject,
    relativePath: string,
    sessionId: string,
    type: HarnessFilePresenceAction
  ): void {
    filePresence.setFilePresence(this.ctx, project, relativePath, sessionId, type)
  }

  createSnapshot(project: WatchedProject, relativePath: string): HarnessSnapshot {
    return snapshots.createSnapshot(this.ctx, project, relativePath)
  }

  /**
   * Preserve the legacy API name while keeping recovery read-only: this
   * creates a recovery copy under Nexus data and never writes to `project`.
   */
  restoreSnapshot(
    project: WatchedProject,
    snapshotId: string,
    confirmed: boolean
  ): HarnessRecoveryRecord {
    return snapshots.restoreSnapshot(this.ctx, project, snapshotId, confirmed)
  }

  /**
   * The per-project directory under dataDir/harness, keyed by a hash of the
   * project id rather than the id itself. Callers that need to validate a
   * workspace path (e.g. the Code tab's IPC handlers) must use this instead
   * of reconstructing dataDir/harness/<projectId>, which does not exist.
   */
  getProjectWorkspaceRoot(projectId: string): string {
    return this.ctx.projectDir(projectId)
  }

  recordSessionTranscript(
    project: WatchedProject,
    sessionId: string,
    entries: SessionTranscriptEntry[],
    limit?: number,
    replace?: boolean
  ): { accepted: number } {
    return sessions.recordSessionTranscript(this.ctx, project, sessionId, entries, limit, replace)
  }

  getSessionTranscript(project: WatchedProject, sessionId: string): SessionTranscriptEntry[] {
    const transcript = this.ctx.database.getSessionTranscript(project.id, sessionId)
    return transcript?.entries ?? []
  }
}
