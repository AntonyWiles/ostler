import * as fs from 'fs'
import * as path from 'path'
import { createHash, randomBytes, randomUUID } from 'crypto'
import simpleGit from 'simple-git'
import { labelPathLowIntegrity } from './sandbox-service'
import { writeCommitHook, writeCommitRules } from './harness-commit-hook'
import { isWithinRoot, pathsEqual } from '../paths'
import type {
  HarnessEventType,
  HarnessFilePresence,
  HarnessAutomationStatus,
  HarnessQuestion,
  HarnessReport,
  HarnessReportAlert,
  HarnessProjectState,
  HarnessRecoveryRecord,
  HarnessSession,
  HarnessSessionDiff,
  HarnessMergeReviewWorkspace,
  HarnessSnapshot,
  HarnessTask,
  HarnessWorkspace,
  NexusWorkspaceComparison,
  SessionTranscriptEntry,
  PlanningPriority,
  WatchedProject
} from '@shared/nexus-api'
import type { EventDatabase } from './event-database'

interface StoredSession extends Omit<HarnessSession, 'blocked'> {
  status: 'active' | 'done' | 'blocked'
  overview: string
  assignedTaskId: string | null
}

function generateSessionToken(): string {
  return randomBytes(24).toString('hex')
}

type StoredQuestion = HarnessQuestion

interface StoredTask {
  id: string
  title: string
  details: string
  status: 'pending' | 'claimed' | 'complete' | 'cancelled'
  claimedBy: string | null
  reservedBy: string | null
  priority: PlanningPriority
  planningWorkItemId: string | null
  autoContinue: boolean
}

/**
 * A slot is a stable, reusable worktree path - not tied to any one session.
 * `git worktree add`/`remove` cycle through the same path across many
 * sessions over time, so an agent's tool only ever sees a small, fixed set
 * of directories per project instead of a brand-new never-before-seen path
 * every session (which would trigger a "trust this folder?" prompt every
 * single time).
 */
interface StoredWorkspaceSlot {
  slotId: string
  worktreePath: string
  sessionId: string | null
}

/** Private control-repository provenance. Never stored in a watched project. */
interface NexusRepositoryMetadata {
  sourceRemoteUrl: string | null
  sourceBranch: string
  createdAt: string
}

interface HumanCheckoutFreshness {
  branch: string
  commit: string
  dirty: boolean
  relationship: 'equal' | 'control-ahead' | 'human-ahead' | 'diverged'
  agentStartAllowed: boolean
  agentStartMessage: string | null
}

interface StoredHarnessState {
  version: 1
  updatedAt: string
  sessions: StoredSession[]
  tasks: StoredTask[]
  filePresence: HarnessFilePresence[]
  questions: StoredQuestion[]
  snapshots: HarnessSnapshot[]
  recoveryRecords: HarnessRecoveryRecord[]
  workspaceSlots: StoredWorkspaceSlot[]
  watcherRunning: boolean
}

interface MonitorState {
  interval: NodeJS.Timeout | null
  lastState: HarnessProjectState | null
  options: HarnessAutomationOptions
  lastReport: HarnessReport
}

export type HarnessFilePresenceAction = 'checkout' | 'lock' | 'clear'
export type HarnessTaskAction = 'claim' | 'release' | 'complete'

export interface HarnessAutomationOptions {
  pollIntervalMs: number
  reportIntervalMs: number
  staleSessionThresholdMs: number
  reportRetentionDays: number
}

const DEFAULT_AUTOMATION_OPTIONS: HarnessAutomationOptions = {
  pollIntervalMs: 10000,
  reportIntervalMs: 60000,
  staleSessionThresholdMs: 30 * 60 * 1000,
  reportRetentionDays: 30
}

/**
 * How many concurrent session workspaces a single project can have. Caps
 * how many distinct worktree paths ever exist per project, which is exactly
 * what keeps the "trust this folder" problem bounded - an agent tool only
 * ever has to trust this many directories, ever, no matter how many
 * sessions run against the project over its lifetime.
 */
const DEFAULT_MAX_WORKSPACE_SLOTS = 4
const TASK_PRIORITIES: PlanningPriority[] = ['low', 'medium', 'high', 'critical']

/**
 * Nexus-owned coordination state. All state and snapshot bytes are kept under
 * NEXUS_USER_DATA; watched projects are only read for monitoring and snapshot
 * creation. Recovery exports are written back into NEXUS_USER_DATA and never
 * into watched projects.
 */
export class HarnessService {
  private readonly root: string
  private readonly dataDir: string
  private readonly projects = new Map<string, MonitorState>()

  constructor(
    dataDir: string,
    private readonly database: EventDatabase
  ) {
    this.dataDir = dataDir
    this.root = path.join(dataDir, 'harness')
    fs.mkdirSync(this.root, { recursive: true })
  }

  startMonitoring(
    project: WatchedProject,
    pollIntervalMs: number,
    onStateChange: (projectId: string, state: HarnessProjectState) => void,
    automation: Partial<HarnessAutomationOptions> = {}
  ): void {
    this.stopMonitoring(project.id)
    const stored = this.loadState(project.id) ?? this.emptyState()
    stored.watcherRunning = true
    this.saveState(project.id, stored)
    const options: HarnessAutomationOptions = {
      ...DEFAULT_AUTOMATION_OPTIONS,
      ...automation,
      pollIntervalMs,
      reportIntervalMs: Math.max(
        1000,
        automation.reportIntervalMs ?? DEFAULT_AUTOMATION_OPTIONS.reportIntervalMs
      ),
      staleSessionThresholdMs: Math.max(
        60_000,
        automation.staleSessionThresholdMs ?? DEFAULT_AUTOMATION_OPTIONS.staleSessionThresholdMs
      ),
      reportRetentionDays: Math.max(
        1,
        automation.reportRetentionDays ?? DEFAULT_AUTOMATION_OPTIONS.reportRetentionDays
      )
    }
    const report = this.publishReport(project, options)
    const monitor: MonitorState = { interval: null, lastState: null, options, lastReport: report }
    this.projects.set(project.id, monitor)
    const state = this.getState(project)
    monitor.lastState = state
    monitor.interval = setInterval(
      () => {
        const current = this.getState(project)
        const reportDue =
          Date.now() - Date.parse(monitor.lastReport.generatedAt) >= options.reportIntervalMs
        const nextReport = reportDue ? this.publishReport(project, options) : monitor.lastReport
        const stateChanged =
          monitor.lastState === null ||
          JSON.stringify(current) !== JSON.stringify(monitor.lastState)
        const reportChanged = nextReport.healthStatus !== monitor.lastReport.healthStatus
        if (stateChanged || reportChanged || reportDue) {
          monitor.lastState = current
          monitor.lastReport = nextReport
          onStateChange(project.id, current)
        }
      },
      Math.max(250, pollIntervalMs)
    )
    onStateChange(project.id, state)
  }

  stopMonitoring(projectId: string): void {
    const monitor = this.projects.get(projectId)
    if (monitor?.interval) clearInterval(monitor.interval)
    this.projects.delete(projectId)
    const stored = this.loadState(projectId)
    if (stored) {
      stored.watcherRunning = false
      this.saveState(projectId, stored)
    }
  }

  stopAll(): void {
    for (const projectId of [...this.projects.keys()]) this.stopMonitoring(projectId)
  }

  getState(project: WatchedProject): HarnessProjectState {
    const stored = this.loadState(project.id) ?? this.emptyState()
    const monitor = this.projects.get(project.id)
    const latestReport = monitor?.lastReport ?? this.readLatestReport(project.id)
    const reviewSessions = this.reviewSessionsAwaitingDecision(stored)
    return {
      projectId: project.id,
      hasHarness: true,
      activeSessions: stored.sessions
        .filter((session) => session.status !== 'done')
        .map((session) => this.toSession(session)),
      reviewSessions: reviewSessions.map((session) => this.toSession(session)),
      workspaceCapacity: {
        used: stored.workspaceSlots.filter((slot) => slot.sessionId !== null).length,
        maximum: DEFAULT_MAX_WORKSPACE_SLOTS
      },
      taskQueue: stored.tasks,
      filePresence: stored.filePresence,
      questions: stored.questions,
      watcherRunning: stored.watcherRunning,
      snapshots: stored.snapshots,
      recoveryRecords: stored.recoveryRecords,
      automation: this.getAutomationStatus(project.id, monitor, latestReport)
    }
  }

  /** Returns the latest automated report, generating one if this project has no report yet. */
  getReport(project: WatchedProject): HarnessReport {
    const monitor = this.projects.get(project.id)
    if (monitor) {
      monitor.lastReport = this.publishReport(project, monitor.options)
      monitor.lastState = this.getState(project)
      return monitor.lastReport
    }
    return this.publishReport(project, DEFAULT_AUTOMATION_OPTIONS)
  }

  /** Rebuilds the report after an explicit management action. */
  refreshReport(project: WatchedProject): HarnessReport {
    return this.getReport(project)
  }

  /** Updates the private policy file read by all active agent-worktree hooks. */
  syncCommitRules(project: WatchedProject): void {
    writeCommitRules(this.commitRulesPath(project.id), project.harnessCommitRules)
  }

  async startSession(
    project: WatchedProject,
    title: string,
    overview: string
  ): Promise<HarnessSession> {
    const id = randomUUID()
    return this.createSession(project, id, title, overview)
  }

  /** Starts a session and reserves one queued task until that session connects. */
  async startSessionForTask(project: WatchedProject, taskId: string): Promise<HarnessSession> {
    const id = randomUUID()
    let task: StoredTask | undefined
    this.mutate(project, (state) => {
      task = state.tasks.find((item) => item.id === taskId)
      if (!task) throw new Error(`Task ${taskId} not found`)
      if (task.status !== 'pending' || task.reservedBy)
        throw new Error(`Task "${task.title}" is no longer available to start`)
      task.reservedBy = id
    })

    if (!task) throw new Error('Task reservation failed')
    try {
      return await this.createSession(project, id, task.title, task.details, task.id)
    } catch (error) {
      // Provisioning can fail, so do not strand a task reserved by a session
      // that was never created.
      this.mutate(project, (state) => {
        const reserved = state.tasks.find((item) => item.id === task!.id)
        if (reserved?.reservedBy === id) reserved.reservedBy = null
      })
      throw error
    }
  }

  /** Backwards-compatible shorthand used by direct harness clients. */
  async startTaskSession(project: WatchedProject, taskId: string): Promise<HarnessSession> {
    return this.startSessionForTask(project, taskId)
  }

  private async createSession(
    project: WatchedProject,
    id: string,
    title: string,
    overview: string,
    assignedTaskId: string | null = null
  ): Promise<HarnessSession> {
    // A title is a nicety for the human-facing session list, not a
    // precondition for starting - the one-click "New agent session" flow
    // never asks for one, so a blank title falls back to something
    // recognizable instead of failing.
    const cleanTitle = title.trim() || `Agent session ${id.slice(0, 8)}`
    const workspace = await this.provisionWorkspace(project, id)
    const now = new Date().toISOString()
    const session: StoredSession = {
      id,
      title: cleanTitle,
      overview: overview.trim(),
      startedAt: now,
      lastUpdate: now,
      statusNote: '',
      status: 'active',
      assignedTaskId,
      workspace,
      token: generateSessionToken(),
      lastSeenAt: null
    }
    this.mutate(project, (state) => state.sessions.push(session))
    this.recordEvent(
      project,
      'session_start',
      session,
      workspace
        ? `Started session: ${session.title} (branch ${workspace.branchName})`
        : `Started session: ${session.title}`
    )
    return this.toSession(session)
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
    if (!token) return { valid: false, sessionId: null, expiredSessionId: null }
    if (token === project.harnessToken) {
      return { valid: true, sessionId: null, expiredSessionId: null }
    }
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = state.sessions.find((item) => item.status !== 'done' && item.token === token)
    if (session) return { valid: true, sessionId: session.id, expiredSessionId: null }

    // Keep completed tokens revoked, but tell a legitimate agent that it is
    // retrying a final request after the session already ended. This avoids
    // wasting time (and tokens) treating a completed session as a bad bearer
    // credential and attempting unrelated curl workarounds.
    const expiredSession = state.sessions.find(
      (item) => item.status === 'done' && item.token === token
    )
    if (expiredSession) {
      return { valid: false, sessionId: null, expiredSessionId: expiredSession.id }
    }
    return { valid: false, sessionId: null, expiredSessionId: null }
  }

  /**
   * Records an authenticated agent connection and converts its reserved task
   * into a claim. A human clicking Start therefore never claims work by itself.
   */
  touchSessionConnection(project: WatchedProject, sessionId: string): void {
    let connectedSession: StoredSession | undefined
    let claimedTask: StoredTask | undefined
    this.mutate(project, (state) => {
      const session = state.sessions.find((item) => item.id === sessionId)
      if (!session) return
      connectedSession = session
      session.lastSeenAt = new Date().toISOString()
      if (!session.assignedTaskId) return
      const task = state.tasks.find((item) => item.id === session.assignedTaskId)
      if (task?.status === 'pending' && task.reservedBy === sessionId) {
        task.status = 'claimed'
        task.claimedBy = sessionId
        task.reservedBy = null
        claimedTask = task
      }
      session.assignedTaskId = null
    })
    if (connectedSession && claimedTask) {
      this.recordEvent(project, 'task_claimed', connectedSession, `claimed task ${claimedTask.id}`)
    }
  }

  /**
   * Provisions an isolated Git branch + worktree for a new session, forked from
   * the project's current HEAD. Returns null (not an error) when the project
   * isn't a Git repo — the harness still works for coordination-only use.
   * This is the one deliberate exception to "project Git is read-only": it only
   * ever creates a new `nexus/session/*` branch and a worktree living under the
   * Nexus data directory, never touches the human's own checked-out branch,
   * index, or working tree.
   */
  private async provisionWorkspace(
    project: WatchedProject,
    sessionId: string
  ): Promise<HarnessWorkspace | null> {
    const sourceGit = simpleGit(project.path)
    let isRepo = false
    try {
      isRepo = await sourceGit.checkIsRepo()
    } catch {
      isRepo = false
    }
    if (!isRepo) return null

    const controlPath = await this.ensureControlRepository(project)
    const git = simpleGit(controlPath)
    await this.assertAgentStartSafe(project, controlPath)
    const baseBranch = 'nexus/control'
    const baseCommit = (await git.revparse(['HEAD'])).trim()

    const slot = this.claimWorkspaceSlot(project, sessionId)
    const branchName = `nexus/session/${sessionId}`
    fs.mkdirSync(path.dirname(slot.worktreePath), { recursive: true })
    try {
      await git.raw(['worktree', 'add', slot.worktreePath, '-b', branchName, baseBranch])
    } catch (error) {
      this.releaseWorkspaceSlot(project, slot.slotId)
      throw new Error(
        `Failed to provision a session workspace: ${error instanceof Error ? error.message : String(error)}`
      )
    }

    try {
      this.syncCommitRules(project)
      const hooksPath = this.commitHooksDir(project.id, sessionId)
      const validatorPath = this.commitValidatorPath(project.id, sessionId)
      writeCommitHook(hooksPath, validatorPath, this.commitRulesPath(project.id), process.execPath)
      // Linked worktrees otherwise share the control repository's hook path.
      // Make this setting worktree-specific so Nexus's own integration commits
      // and every other session keep their own policy hook.
      await git.raw(['config', '--local', 'extensions.worktreeConfig', 'true'])
      await simpleGit(slot.worktreePath, {
        unsafe: { allowUnsafeHooksPath: true }
      }).raw(['config', '--worktree', 'core.hooksPath', hooksPath])
    } catch (error) {
      // A policy is an enforcement boundary, not an optional enhancement. Do
      // not hand an agent a workspace when the pre-commit gate could not be
      // installed.
      try {
        await git.raw(['worktree', 'remove', slot.worktreePath, '--force'])
        await git.raw(['branch', '-D', branchName])
      } catch {
        // Preserve the original hook-installation error below.
      }
      this.releaseWorkspaceSlot(project, slot.slotId)
      const thrownMessage = (error as { message?: unknown } | null)?.message
      const message = thrownMessage === undefined ? String(error) : String(thrownMessage)
      throw new Error(`Failed to install the agent commit policy: ${message}`)
    }

    // Best-effort: a workspace is fully usable without this label, it just
    // means the OS write boundary (docs/proposals/spike-a1-low-integrity.md)
    // isn't active for it. A labeling failure shouldn't block session start.
    try {
      await labelPathLowIntegrity(slot.worktreePath)
    } catch (error) {
      console.warn(
        `[HarnessService] Failed to label workspace as Low integrity (${slot.worktreePath}): ${error instanceof Error ? error.message : String(error)}`
      )
    }

    return {
      branchName,
      worktreePath: slot.worktreePath,
      baseBranch,
      baseCommit,
      slotId: slot.slotId
    }
  }

  /**
   * Creates the Nexus-owned control checkout once. It is a separate Git
   * repository, so `nexus/*` refs and worktree registrations cannot appear in
   * the user's checkout. Its origin is removed immediately: session processes
   * inherit no remote capable of pushing the user's default branch.
   */
  private async ensureControlRepository(project: WatchedProject): Promise<string> {
    const controlPath = this.controlDir(project.id)
    try {
      if (fs.existsSync(controlPath) && (await simpleGit(controlPath).checkIsRepo())) return controlPath
    } catch {
      // A partial clone is never safe to reuse. It is wholly inside Nexus data.
      fs.rmSync(controlPath, { recursive: true, force: true })
    }

    const sourceGit = simpleGit(project.path)
    const sourceBranch = (await sourceGit.branch()).current
    if (!sourceBranch) throw new Error('Cannot create Nexus workspace from a detached project HEAD')
    let sourceRemoteUrl: string | null = null
    try {
      sourceRemoteUrl = (await sourceGit.raw(['remote', 'get-url', 'origin'])).trim() || null
    } catch {
      // Local-only repositories remain usable; they simply have no comparison remote.
    }

    fs.mkdirSync(path.dirname(controlPath), { recursive: true })
    await simpleGit().clone(project.path, controlPath)
    const createdGit = simpleGit(controlPath)
    try {
      await createdGit.remote(['remove', 'origin'])
    } catch {
      // A clone without origin is already in the intended safe state.
    }
    await createdGit.raw(['branch', '-M', 'nexus/control'])
    this.saveRepositoryMetadata(project.id, {
      sourceRemoteUrl,
      sourceBranch,
      createdAt: new Date().toISOString()
    })
    return controlPath
  }

  private async readHumanCheckoutFreshness(
    project: WatchedProject,
    controlPath: string
  ): Promise<HumanCheckoutFreshness> {
    const humanGit = simpleGit(project.path)
    const controlGit = simpleGit(controlPath)
    const branch = (await humanGit.branch()).current
    if (!branch) throw new Error('The human checkout is detached; check out a branch before starting agents.')
    const [commit, status] = await Promise.all([humanGit.revparse(['HEAD']), humanGit.status()])
    const humanRef = `refs/remotes/nexus-human/${branch}`
    await controlGit.fetch([project.path, `+refs/heads/${branch}:${humanRef}`])
    const counts = await controlGit.raw([
      'rev-list',
      '--left-right',
      '--count',
      `nexus/control...${humanRef}`
    ])
    const [controlAheadText, humanAheadText] = counts.trim().split(/\s+/)
    const controlAhead = Number(controlAheadText) || 0
    const humanAhead = Number(humanAheadText) || 0
    const relationship =
      controlAhead === 0 && humanAhead === 0
        ? 'equal'
        : controlAhead > 0 && humanAhead > 0
          ? 'diverged'
          : humanAhead > 0
            ? 'human-ahead'
            : 'control-ahead'
    const dirty = !status.isClean()
    const agentStartMessage = dirty
      ? 'The human checkout has uncommitted changes. Commit or stash them; Nexus never gives uncommitted human work to agents.'
      : relationship === 'human-ahead' || relationship === 'diverged'
        ? 'The human checkout contains committed work missing from Nexus control. Import it into the private control workspace before starting an agent.'
        : null
    return {
      branch,
      commit: commit.trim(),
      dirty,
      relationship,
      agentStartAllowed: agentStartMessage === null,
      agentStartMessage
    }
  }

  private async assertAgentStartSafe(project: WatchedProject, controlPath: string): Promise<void> {
    const freshness = await this.readHumanCheckoutFreshness(project, controlPath)
    if (!freshness.agentStartAllowed) throw new Error(freshness.agentStartMessage!)
  }

  /**
   * Human-confirmed only: imports committed work from the watched checkout into
   * Nexus control. The source checkout is read-only throughout this operation.
   */
  async importHumanCheckoutIntoControl(project: WatchedProject): Promise<NexusWorkspaceComparison> {
    const controlPath = await this.ensureControlRepository(project)
    const freshness = await this.readHumanCheckoutFreshness(project, controlPath)
    if (freshness.dirty) {
      throw new Error('Commit or stash the human checkout first. Nexus will not import uncommitted changes.')
    }
    if (freshness.relationship === 'equal') {
      return this.getWorkspaceComparison(project)
    }
    const controlGit = simpleGit(controlPath)
    if (!(await controlGit.status()).isClean()) {
      throw new Error('Nexus private control has uncommitted changes and cannot safely import human work.')
    }
    const importRef = `refs/remotes/nexus-human/${freshness.branch}`
    await controlGit.fetch([project.path, `+refs/heads/${freshness.branch}:${importRef}`])
    if (freshness.relationship === 'control-ahead') {
      await this.removeRedundantHumanImport(
        project,
        controlGit,
        importRef,
        freshness.branch,
        freshness.commit
      )
      return this.getWorkspaceComparison(project)
    }
    try {
      const controlIsAncestorOfHuman = await this.isAncestor(controlGit, 'nexus/control', importRef)
      if (controlIsAncestorOfHuman) {
        // A fast-forward keeps control on the exact human commit.  Using
        // --no-ff here used to create a content-identical merge commit, which
        // made the monitor permanently show "1 ahead" after an import.
        await controlGit.merge(['--ff-only', importRef])
      } else {
        await controlGit.merge([
          '--no-ff',
          importRef,
          '-m',
          `Import human checkout: ${freshness.branch} (${freshness.commit.slice(0, 8)})`
        ])
      }
    } catch (error) {
      try {
        await controlGit.raw(['merge', '--abort'])
      } catch {
        // A failed pre-merge has nothing to abort.
      }
      throw new Error(
        `Human-work import conflicts with Nexus control and was aborted. Your checkout is unchanged. (${error instanceof Error ? error.message : String(error)})`
      )
    }
    return this.getWorkspaceComparison(project)
  }

  private async isAncestor(
    git: ReturnType<typeof simpleGit>,
    ancestor: string,
    descendant: string
  ): Promise<boolean> {
    try {
      await git.raw(['merge-base', '--is-ancestor', ancestor, descendant])
      return true
    } catch {
      return false
    }
  }

  /**
   * Removes the old, no-op merge shape created by versions that forced --no-ff
   * during a fast-forward human import.  This is deliberately narrow: it only
   * rewrites the private control branch when its sole extra commit is that
   * synthetic import and it has the same tree as the human commit.
   */
  private async removeRedundantHumanImport(
    project: WatchedProject,
    git: ReturnType<typeof simpleGit>,
    humanRef: string,
    humanBranch: string,
    humanCommit: string
  ): Promise<void> {
    const controlCommit = (await git.revparse(['nexus/control'])).trim()
    const state = this.loadState(project.id)
    if (state?.sessions.some((session) => session.workspace?.baseCommit === controlCommit)) return

    const [aheadText, behindText] = (
      await git.raw(['rev-list', '--left-right', '--count', `nexus/control...${humanRef}`])
    )
      .trim()
      .split(/\s+/)
    if (Number(aheadText) !== 1 || Number(behindText) !== 0) return

    const [parentsText, subject, controlTree, humanTree] = await Promise.all([
      git.raw(['show', '-s', '--format=%P', 'nexus/control']),
      git.raw(['show', '-s', '--format=%s', 'nexus/control']),
      git.revparse(['nexus/control^{tree}']),
      git.revparse([`${humanRef}^{tree}`])
    ])
    const parents = parentsText.trim().split(/\s+/).filter(Boolean)
    const expectedSubject = `Import human checkout: ${humanBranch} (${humanCommit.slice(0, 8)})`
    const isSyntheticImport =
      parents.length === 2 &&
      parents.includes(humanCommit) &&
      subject.trim() === expectedSubject &&
      controlTree.trim() === humanTree.trim()
    if (!isSyntheticImport) return

    await git.reset(['--hard', humanRef])
  }

  /** Fetches origin only into the private control repository and never pushes. */
  async getWorkspaceComparison(project: WatchedProject): Promise<NexusWorkspaceComparison> {
    let controlPath: string
    try {
      controlPath = await this.ensureControlRepository(project)
    } catch (error) {
      return this.unavailableComparison(error, null)
    }
    const metadata = this.loadRepositoryMetadata(project.id)
    if (!metadata?.sourceRemoteUrl) {
      return this.unavailableComparison('This project has no origin remote to compare.', controlPath)
    }

    const git = simpleGit(controlPath)
    const remoteRef = `refs/remotes/nexus-origin/${metadata.sourceBranch}`
    try {
      const human = await this.readHumanCheckoutFreshness(project, controlPath)
      await git.fetch([
        '--no-tags',
        metadata.sourceRemoteUrl,
        `+refs/heads/${metadata.sourceBranch}:${remoteRef}`
      ])
      const controlCommit = (await git.revparse(['nexus/control'])).trim()
      const originCommit = (await git.revparse([remoteRef])).trim()
      const [aheadText, behindText] = (
        await git.raw(['rev-list', '--left-right', '--count', `nexus/control...${remoteRef}`])
      )
        .trim()
        .split(/\s+/)
      const ahead = Number(aheadText) || 0
      const behind = Number(behindText) || 0
      const relationship =
        ahead === 0 && behind === 0
          ? 'equal'
          : ahead > 0 && behind > 0
            ? 'diverged'
            : ahead > 0
              ? 'ahead'
              : 'behind'
      const changedFiles = Number(
        (await git.raw(['diff', '--name-only', 'nexus/control', remoteRef]))
          .split(/\r?\n/)
          .filter(Boolean).length
      )
      const history = this.loadComparisonHistory(project.id)
      const checkedAt = new Date().toISOString()
      if (relationship === 'equal') history.lastEqualAt = checkedAt
      history.checkedAt = checkedAt
      this.saveComparisonHistory(project.id, history)
      return {
        available: true,
        controlPath,
        controlBranch: 'nexus/control',
        controlCommit,
        originBranch: metadata.sourceBranch,
        originCommit,
        relationship,
        ahead,
        behind,
        changedFiles,
        lastEqualAt: history.lastEqualAt,
        checkedAt,
        message: null,
        humanBranch: human.branch,
        humanCommit: human.commit,
        humanWorkingTreeDirty: human.dirty,
        humanRelationship: human.relationship,
        agentStartAllowed: human.agentStartAllowed,
        agentStartMessage: human.agentStartMessage
      }
    } catch (error) {
      return this.unavailableComparison(error, controlPath)
    }
  }

  private unavailableComparison(error: unknown, controlPath: string | null): NexusWorkspaceComparison {
    return {
      available: false,
      controlPath,
      controlBranch: null,
      controlCommit: null,
      originBranch: null,
      originCommit: null,
      relationship: 'unavailable',
      ahead: 0,
      behind: 0,
      changedFiles: 0,
      lastEqualAt: null,
      checkedAt: null,
      message: error instanceof Error ? error.message : String(error),
      humanBranch: null,
      humanCommit: null,
      humanWorkingTreeDirty: false,
      humanRelationship: 'unavailable',
      agentStartAllowed: false,
      agentStartMessage: 'Workspace freshness could not be verified.'
    }
  }

  /**
   * Synchronous, no `await` inside - the whole find-or-create-then-claim
   * sequence runs as one uninterrupted turn of the event loop, so two
   * concurrent startSession calls can never race for the same slot; whoever
   * calls this first always wins it before the other gets a chance to run.
   */
  private claimWorkspaceSlot(project: WatchedProject, sessionId: string): StoredWorkspaceSlot {
    let claimed: StoredWorkspaceSlot | undefined
    this.mutate(project, (state) => {
      let free = state.workspaceSlots.find((slot) => slot.sessionId === null)
      if (!free && state.workspaceSlots.length < DEFAULT_MAX_WORKSPACE_SLOTS) {
        const slotId = `slot-${state.workspaceSlots.length + 1}`
        free = { slotId, worktreePath: this.workspaceDir(project.id, slotId), sessionId: null }
        state.workspaceSlots.push(free)
      }
      if (!free) {
        throw new Error(
          `All ${DEFAULT_MAX_WORKSPACE_SLOTS} session workspace slots for this project are in use. Merge or discard an existing session before starting another.`
        )
      }
      free.sessionId = sessionId
      claimed = free
    })
    if (!claimed) throw new Error('Failed to claim a workspace slot')
    return claimed
  }

  private releaseWorkspaceSlot(project: WatchedProject, slotId: string): void {
    this.mutate(project, (state) => {
      const slot = state.workspaceSlots.find((item) => item.slotId === slotId)
      if (slot) slot.sessionId = null
    })
  }

  /**
   * Read-only: the changes in a session workspace. The comparison begins at
   * the merge-base so it remains accurate if the base branch moves; using the
   * worktree also includes an agent's uncommitted changes in the live preview.
   */
  async getSessionDiff(project: WatchedProject, sessionId: string): Promise<HarnessSessionDiff> {
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = this.requireSession(state, sessionId)
    if (!session.workspace) {
      throw new Error('This session has no workspace to diff (the project is not a Git repo)')
    }
    const { branchName, baseBranch, worktreePath } = session.workspace

    const worktreeGit = simpleGit(worktreePath)
    const mergeBase = (await worktreeGit.raw(['merge-base', baseBranch, branchName])).trim()
    const summary = await worktreeGit.diffSummary([mergeBase])
    // This is intentionally a bounded, read-only preview. Full diffs can be
    // arbitrarily large and should not make the renderer unresponsive.
    const patchLimit = 200_000
    const rawPatch = await worktreeGit.raw(['diff', '--no-ext-diff', '--unified=3', mergeBase])
    const patchTruncated = rawPatch.length > patchLimit

    return {
      branchName,
      baseBranch,
      filesChanged: summary.files.length,
      insertions: summary.insertions,
      deletions: summary.deletions,
      files: summary.files.map((file) =>
        file.binary
          ? { path: file.file, insertions: 0, deletions: 0, binary: true }
          : {
              path: file.file,
              insertions: file.insertions,
              deletions: file.deletions,
              binary: false
            }
      ),
      patch: patchTruncated ? rawPatch.slice(0, patchLimit) : rawPatch,
      patchTruncated
    }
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
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = this.requireSession(state, sessionId)
    if (!session.workspace) throw new Error('This session has no Git workspace to review')
    const { branchName, baseBranch } = session.workspace
    const reviewBranch = `nexus/merge-review/${sessionId}`
    const reviewPath = this.mergeReviewDir(project.id, sessionId)
    const git = simpleGit(await this.ensureControlRepository(project))

    if (!fs.existsSync(reviewPath)) {
      fs.mkdirSync(path.dirname(reviewPath), { recursive: true })
      await git.raw(['worktree', 'add', reviewPath, '-b', reviewBranch, baseBranch])
      const reviewGit = simpleGit(reviewPath)
      try {
        await reviewGit.merge(['--no-commit', '--no-ff', branchName])
      } catch {
        // Expected for a conflict. Leave it intact in this isolated worktree.
      }
    }
    const reviewGit = simpleGit(reviewPath)
    const conflictFiles = (await reviewGit.raw(['diff', '--name-only', '--diff-filter=U']))
      .split(/\r?\n/)
      .map((file) => file.trim())
      .filter(Boolean)
    return { branchName: reviewBranch, worktreePath: reviewPath, conflictFiles }
  }

  /**
   * Human-confirmed: merges only into Nexus's private `nexus/control`
   * integration branch. The watched checkout is never merged or modified.
   */
  async mergeSessionWorkspace(project: WatchedProject, sessionId: string): Promise<HarnessSession> {
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = this.requireSession(state, sessionId)
    if (!session.workspace) {
      throw new Error('This session has no workspace to merge (the project is not a Git repo)')
    }
    const { branchName, worktreePath, baseBranch, slotId } = session.workspace

    const git = simpleGit(await this.ensureControlRepository(project))
    const status = await git.status()
    if (!status.isClean()) {
      throw new Error(
        `Cannot merge: Nexus's private control workspace has uncommitted changes.`
      )
    }
    const currentBranch = (await git.branch()).current
    if (currentBranch !== baseBranch) {
      throw new Error(
        `Cannot merge: Nexus's control checkout is on "${currentBranch}", expected "${baseBranch}".`
      )
    }

    try {
      await git.merge(['--no-ff', branchName, '-m', `Merge agent session: ${session.title}`])
    } catch (error) {
      try {
        await git.raw(['merge', '--abort'])
      } catch {
        // Nothing to abort (e.g. the failure happened before a merge actually started) - fine.
      }
      throw new Error(
        `Merge conflict bringing "${branchName}" into private "${baseBranch}" - aborted automatically; your project checkout is unchanged. (${error instanceof Error ? error.message : String(error)})`
      )
    }

    // Before the session's own worktree, so a review copy still holding the
    // session branch checked out cannot block removing it.
    await this.discardMergeReview(project, sessionId)
    await this.removeWorktreeAndBranch(git, worktreePath, branchName)
    this.releaseWorkspaceSlot(project, slotId)

    let updated: StoredSession | undefined
    this.mutate(project, (next) => {
      updated = this.requireSession(next, sessionId)
      updated.status = 'done'
      updated.statusNote = `Merged into ${baseBranch}`
      updated.lastUpdate = new Date().toISOString()
      this.settleSessionTasks(next, sessionId, 'complete')
    })
    if (!updated) throw new Error('Session update failed')
    this.recordEvent(
      project,
      'session_end',
      updated,
      `Merged session "${updated.title}" into ${baseBranch}`
    )
    return this.toSession(updated)
  }

  /**
   * Human-confirmed: discards a session's branch and worktree without
   * merging anything. Nothing the agent did ever reaches the watched project.
   */
  async discardSessionWorkspace(
    project: WatchedProject,
    sessionId: string
  ): Promise<HarnessSession> {
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = this.requireSession(state, sessionId)
    if (!session.workspace) {
      throw new Error('This session has no workspace to discard (the project is not a Git repo)')
    }
    const { branchName, worktreePath, slotId } = session.workspace

    const git = simpleGit(await this.ensureControlRepository(project))
    await this.discardMergeReview(project, sessionId)
    await this.removeWorktreeAndBranch(git, worktreePath, branchName)
    this.releaseWorkspaceSlot(project, slotId)

    let updated: StoredSession | undefined
    this.mutate(project, (next) => {
      updated = this.requireSession(next, sessionId)
      updated.status = 'done'
      updated.statusNote = 'Discarded'
      updated.lastUpdate = new Date().toISOString()
      this.settleSessionTasks(next, sessionId, 'release')
    })
    if (!updated) throw new Error('Session update failed')
    this.recordEvent(project, 'session_end', updated, `Discarded session "${updated.title}"`)
    return this.toSession(updated)
  }

  private async removeWorktreeAndBranch(
    git: ReturnType<typeof simpleGit>,
    worktreePath: string,
    branchName: string
  ): Promise<void> {
    try {
      await git.raw(['worktree', 'remove', worktreePath, '--force'])
    } catch (error) {
      throw new Error(
        `Failed to remove the session's worktree: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    try {
      await git.raw(['branch', '-D', branchName])
    } catch {
      // The branch may already be gone (e.g. worktree remove pruned it on some git versions) - not fatal.
    }
  }

  /**
   * Tears down the scratch worktree `prepareMergeReview` may have left behind
   * for this session. Both the worktree and its `nexus/merge-review/*` branch
   * are pure scratch - a copy of the base branch carrying an uncommitted merge
   * attempt - so discarding them loses nothing the user authored. Best-effort:
   * a session's merge or discard must not fail because its throwaway review
   * copy could not be cleaned up.
   */
  private async discardMergeReview(project: WatchedProject, sessionId: string): Promise<void> {
    const reviewPath = this.mergeReviewDir(project.id, sessionId)
    if (!fs.existsSync(reviewPath)) return
    const controlPath = this.controlDir(project.id)
    if (!fs.existsSync(controlPath)) return
    const git = simpleGit(controlPath)
    try {
      await git.raw(['worktree', 'remove', reviewPath, '--force'])
    } catch (error) {
      console.warn(
        `[HarnessService] Failed to remove merge-review worktree (${reviewPath}): ${error instanceof Error ? error.message : String(error)}`
      )
      return
    }
    try {
      await git.raw(['branch', '-D', `nexus/merge-review/${sessionId}`])
    } catch {
      // Already pruned along with the worktree on some git versions - not fatal.
    }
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
  async releaseProjectWorktrees(project: WatchedProject): Promise<string[]> {
    const controlPath = this.controlDir(project.id)
    if (!fs.existsSync(controlPath)) return []
    const git = simpleGit(controlPath)
    try {
      if (!(await git.checkIsRepo())) return []
    } catch {
      return []
    }

    const retainedBranches: string[] = []
    let listing: string
    try {
      listing = await git.raw(['worktree', 'list', '--porcelain'])
    } catch {
      return []
    }

    for (const entry of parseWorktreeListing(listing)) {
      // Never the project's own checkout, whatever else is true of it.
      if (pathsEqual(entry.worktreePath, controlPath)) continue
      // A `nexus/*` branch is Nexus-created by construction, so it identifies
      // our worktrees even when they were provisioned by a data directory
      // this instance knows nothing about. The root check additionally covers
      // a worktree of ours left detached or on a renamed branch.
      const isOurs =
        isNexusSessionBranch(entry.branchName) || isWithinRoot(entry.worktreePath, this.root)
      if (!isOurs) continue
      try {
        await git.raw(['worktree', 'remove', entry.worktreePath, '--force'])
        if (entry.branchName) retainedBranches.push(entry.branchName)
      } catch (error) {
        console.warn(
          `[HarnessService] Failed to remove worktree (${entry.worktreePath}): ${error instanceof Error ? error.message : String(error)}`
        )
      }
    }

    try {
      await git.raw(['worktree', 'prune'])
    } catch {
      // Pruning is a tidy-up over the removals above, not a correctness step.
    }
    return retainedBranches
  }

  updateSession(
    project: WatchedProject,
    sessionId: string,
    note: string,
    done: boolean
  ): HarnessSession {
    let updated: StoredSession | undefined
    const completedTaskIds: string[] = []
    this.mutate(project, (state) => {
      updated = this.requireSession(state, sessionId)
      updated.statusNote = note.trim()
      updated.status = done ? 'done' : 'active'
      updated.lastUpdate = new Date().toISOString()
      if (done) {
        completedTaskIds.push(...this.settleSessionTasks(state, sessionId, 'complete'))
      }
    })
    if (!updated) throw new Error('Session update failed')
    this.recordEvent(
      project,
      done ? 'session_end' : 'session_start',
      updated,
      done ? `Completed session: ${updated.title}` : `Updated session: ${updated.title}`
    )
    for (const taskId of completedTaskIds) {
      this.recordEvent(
        project,
        'task_complete',
        updated,
        `Completed task ${taskId} when session completed`
      )
    }
    return this.toSession(updated)
  }

  completeSessionWithAutoContinuation(
    project: WatchedProject,
    sessionId: string,
    note: string,
    completedTaskId: string | null
  ): { session: HarnessSession; nextTask: HarnessTask | null } {
    let updated: StoredSession | undefined
    let nextTask: StoredTask | undefined
    const completedTaskIds: string[] = []
    this.mutate(project, (state) => {
      updated = this.requireSession(state, sessionId)
      const ownedTask = state.tasks.find(
        (task) => task.status === 'claimed' && task.claimedBy === sessionId
      )
      if (completedTaskId && ownedTask?.id !== completedTaskId) {
        throw new Error(
          `Completion task mismatch: session currently owns ${ownedTask?.id ?? 'no task'}`
        )
      }
      updated.statusNote = note.trim()
      updated.lastUpdate = new Date().toISOString()
      completedTaskIds.push(...this.settleSessionTasks(state, sessionId, 'complete'))
      nextTask = completedTaskId
        ? state.tasks.find(
            (task) => task.status === 'pending' && !task.reservedBy && task.autoContinue
          )
        : undefined
      if (nextTask) {
        nextTask.status = 'claimed'
        nextTask.claimedBy = sessionId
        nextTask.reservedBy = null
        updated.status = 'active'
        updated.statusNote = `Auto-continued to: ${nextTask.title}`
        updated.assignedTaskId = null
      } else {
        updated.status = 'done'
      }
    })
    if (!updated) throw new Error('Session completion failed')
    for (const taskId of completedTaskIds)
      this.recordEvent(
        project,
        'task_complete',
        updated,
        `Completed task ${taskId} when session completed`
      )
    if (nextTask) {
      this.recordEvent(
        project,
        'task_claimed',
        updated,
        `Auto-continued to task ${nextTask.id} with existing session token`
      )
    } else {
      this.recordEvent(project, 'session_end', updated, `Completed session: ${updated.title}`)
    }
    return { session: this.toSession(updated), nextTask: nextTask ? { ...nextTask } : null }
  }

  private settleSessionTasks(
    state: StoredHarnessState,
    sessionId: string,
    outcome: 'complete' | 'release'
  ): string[] {
    const settled: string[] = []
    for (const task of state.tasks) {
      const isClaimed = task.status === 'claimed' && task.claimedBy === sessionId
      const isReserved = task.status === 'pending' && task.reservedBy === sessionId
      if (!isClaimed && !isReserved) continue
      task.status = isClaimed && outcome === 'complete' ? 'complete' : 'pending'
      task.claimedBy = isClaimed && outcome === 'complete' ? sessionId : null
      task.reservedBy = null
      settled.push(task.id)
    }
    return settled
  }

  addTask(
    project: WatchedProject,
    title: string,
    details: string,
    taskId: string = randomUUID().slice(0, 8),
    priority: PlanningPriority = 'medium',
    planningWorkItemId: string | null = null,
    autoContinue = false
  ): HarnessTask {
    const cleanTitle = title.trim()
    if (!cleanTitle) throw new Error('Task title is required')
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(taskId)) throw new Error('Invalid task identifier')
    const task: StoredTask = {
      id: taskId,
      title: cleanTitle,
      details: details.trim(),
      status: 'pending',
      claimedBy: null,
      reservedBy: null,
      priority: this.requireTaskPriority(priority),
      planningWorkItemId,
      autoContinue
    }
    let result = task
    this.mutate(project, (state) => {
      const existing = state.tasks.find((candidate) => candidate.id === taskId)
      if (existing) {
        if (
          existing.title !== task.title ||
          existing.details !== task.details ||
          existing.planningWorkItemId !== task.planningWorkItemId ||
          existing.autoContinue !== task.autoContinue
        ) {
          throw new Error('Harness task identifier is already in use')
        }
        result = existing
        return
      }
      state.tasks.push(task)
    })
    return result
  }

  setTaskAutoContinue(project: WatchedProject, taskId: string, enabled: boolean): HarnessTask {
    let updated: StoredTask | undefined
    this.mutate(project, (state) => {
      const task = state.tasks.find((candidate) => candidate.id === taskId)
      if (!task) throw new Error('Harness task not found')
      if (task.status !== 'pending') throw new Error('Only pending tasks can change auto-continue')
      task.autoContinue = Boolean(enabled)
      updated = task
    })
    if (!updated) throw new Error('Harness task update failed')
    return { ...updated }
  }

  updateTask(
    project: WatchedProject,
    taskId: string,
    action: HarnessTaskAction,
    sessionId: string
  ): HarnessTask {
    if (!sessionId.trim()) throw new Error('Session ID is required')
    let updated: StoredTask | undefined
    let actor: StoredSession | undefined
    this.mutate(project, (state) => {
      updated = state.tasks.find((task) => task.id === taskId)
      if (!updated) throw new Error(`Task ${taskId} not found`)
      if (updated.status === 'cancelled') throw new Error('Cancelled tasks cannot be updated')
      actor = state.sessions.find((session) => session.id === sessionId)
      if (actor) actor.lastSeenAt = new Date().toISOString()
      if (updated.reservedBy && updated.reservedBy !== sessionId) {
        throw new Error('Task is awaiting its assigned agent connection')
      }
      if (action === 'claim') {
        if (updated.status === 'complete') throw new Error('Completed tasks cannot be claimed')
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is already claimed by ${updated.claimedBy}`)
        }
        updated.status = 'claimed'
        updated.claimedBy = sessionId
        updated.reservedBy = null
      } else if (action === 'complete') {
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is claimed by ${updated.claimedBy}`)
        }
        updated.status = 'complete'
        updated.claimedBy = sessionId
        updated.reservedBy = null
      } else {
        if (updated.claimedBy && updated.claimedBy !== sessionId) {
          throw new Error(`Task is claimed by ${updated.claimedBy}`)
        }
        updated.status = 'pending'
        updated.claimedBy = null
        updated.reservedBy = null
      }
    })
    if (!updated) throw new Error('Task update failed')
    const eventType: HarnessEventType =
      action === 'claim' ? 'task_claimed' : action === 'complete' ? 'task_complete' : 'task_claimed'
    this.recordEvent(
      project,
      eventType,
      actor ? { id: actor.id, title: actor.title } : { id: sessionId, title: sessionId },
      `${action} task ${taskId}`
    )
    return updated
  }

  /** Human queue action: cancel work that no session has reserved or claimed. */
  cancelTask(
    project: WatchedProject,
    taskId: string,
    planningWorkItemId: string | null = null
  ): HarnessTask {
    let updated: StoredTask | undefined
    this.mutate(project, (state) => {
      updated = state.tasks.find((task) => task.id === taskId)
      if (!updated) throw new Error(`Task ${taskId} not found`)
      if (updated.status !== 'pending' || updated.reservedBy) {
        throw new Error('Only an unreserved queued task can be cancelled')
      }
      updated.status = 'cancelled'
      updated.claimedBy = null
      updated.reservedBy = null
      if (planningWorkItemId) updated.planningWorkItemId = planningWorkItemId
    })
    if (!updated) throw new Error('Task cancellation failed')
    this.recordEvent(
      project,
      'task_cancelled',
      { id: 'human', title: 'human' },
      `cancelled task ${taskId}`
    )
    return updated
  }

  /** Human queue action: persist the exact order of all unreserved queued work. */
  reorderPendingTasks(project: WatchedProject, orderedTaskIds: string[]): HarnessTask[] {
    if (
      !Array.isArray(orderedTaskIds) ||
      orderedTaskIds.some((taskId) => typeof taskId !== 'string' || !taskId.trim())
    ) {
      throw new Error('Queue order must contain valid task identifiers')
    }
    if (new Set(orderedTaskIds).size !== orderedTaskIds.length) {
      throw new Error('Queue order contains duplicate task identifiers')
    }
    let ordered: StoredTask[] = []
    this.mutate(project, (state) => {
      const pending = state.tasks.filter(
        (task) => task.status === 'pending' && task.reservedBy === null
      )
      const currentIds = new Set(pending.map((task) => task.id))
      if (
        orderedTaskIds.length !== pending.length ||
        orderedTaskIds.some((taskId) => !currentIds.has(taskId))
      ) {
        throw new Error('Queue order must include every unreserved queued task exactly once')
      }
      const byId = new Map(pending.map((task) => [task.id, task]))
      ordered = orderedTaskIds.map((taskId) => byId.get(taskId)!)
      let pendingIndex = 0
      state.tasks = state.tasks.map((task) =>
        task.status === 'pending' && task.reservedBy === null ? ordered[pendingIndex++] : task
      )
    })
    this.recordEvent(
      project,
      'task_reordered',
      { id: 'human', title: 'human' },
      `reordered ${orderedTaskIds.length} queued tasks`
    )
    return ordered
  }

  /** Human queue action: adjust scheduling priority without changing execution ownership. */
  setTaskPriority(
    project: WatchedProject,
    taskId: string,
    priority: PlanningPriority,
    planningWorkItemId: string | null = null
  ): HarnessTask {
    const normalized = this.requireTaskPriority(priority)
    let updated: StoredTask | undefined
    this.mutate(project, (state) => {
      updated = state.tasks.find((task) => task.id === taskId)
      if (!updated) throw new Error(`Task ${taskId} not found`)
      if (updated.status === 'cancelled')
        throw new Error('Cancelled task priority cannot be changed')
      updated.priority = normalized
      if (planningWorkItemId) updated.planningWorkItemId = planningWorkItemId
    })
    if (!updated) throw new Error('Task priority update failed')
    this.recordEvent(
      project,
      'task_priority_changed',
      { id: 'human', title: 'human' },
      `set task ${taskId} priority to ${normalized}`
    )
    return updated
  }

  /** An agent session blocks itself pending human input. Surfaced as a report alert until answered. */
  askQuestion(project: WatchedProject, sessionId: string, question: string): HarnessQuestion {
    const cleanQuestion = question.trim()
    if (!cleanQuestion) throw new Error('Question text is required')
    let created: StoredQuestion | undefined
    this.mutate(project, (state) => {
      const session = this.requireSession(state, sessionId)
      session.status = 'blocked'
      session.lastUpdate = new Date().toISOString()
      created = {
        id: randomUUID(),
        sessionId,
        sessionTitle: session.title,
        question: cleanQuestion,
        answer: null,
        askedAt: new Date().toISOString(),
        answeredAt: null,
        status: 'pending'
      }
      state.questions.push(created)
    })
    if (!created) throw new Error('Question creation failed')
    this.recordEvent(
      project,
      'question_asked',
      { id: sessionId, title: created.sessionTitle },
      cleanQuestion
    )
    return created
  }

  /** A human answers a pending agent question, unblocking the session. */
  answerQuestion(project: WatchedProject, questionId: string, answer: string): HarnessQuestion {
    const cleanAnswer = answer.trim()
    if (!cleanAnswer) throw new Error('Answer text is required')
    let updated: StoredQuestion | undefined
    this.mutate(project, (state) => {
      updated = state.questions.find((q) => q.id === questionId)
      if (!updated) throw new Error(`Question ${questionId} not found`)
      updated.answer = cleanAnswer
      updated.answeredAt = new Date().toISOString()
      updated.status = 'answered'
      const session = state.sessions.find((s) => s.id === updated!.sessionId)
      if (session && session.status === 'blocked') {
        session.status = 'active'
        session.lastUpdate = new Date().toISOString()
      }
    })
    if (!updated) throw new Error('Question update failed')
    this.recordEvent(
      project,
      'question_answered',
      { id: updated.sessionId, title: updated.sessionTitle },
      cleanAnswer
    )
    return updated
  }

  /** Emergency override: releases a claimed task regardless of who claimed it. */
  forceReleaseTask(project: WatchedProject, taskId: string): HarnessTask {
    let updated: StoredTask | undefined
    this.mutate(project, (state) => {
      updated = state.tasks.find((task) => task.id === taskId)
      if (!updated) throw new Error(`Task ${taskId} not found`)
      updated.status = 'pending'
      updated.claimedBy = null
      updated.reservedBy = null
    })
    if (!updated) throw new Error('Task update failed')
    this.recordEvent(
      project,
      'task_claimed',
      { id: 'human', title: 'human' },
      `force-release task ${taskId}`
    )
    return updated
  }

  /** Emergency override: marks a stuck session done regardless of who owns it. */
  forceEndSession(project: WatchedProject, sessionId: string): HarnessSession {
    let updated: StoredSession | undefined
    this.mutate(project, (state) => {
      updated = this.requireSession(state, sessionId)
      updated.status = 'done'
      updated.statusNote = 'Force-ended by user'
      updated.lastUpdate = new Date().toISOString()
      this.settleSessionTasks(state, sessionId, 'release')
    })
    if (!updated) throw new Error('Session update failed')
    this.recordEvent(project, 'session_end', updated, `Force-ended session: ${updated.title}`)
    return this.toSession(updated)
  }

  /** Emergency override: clears a file lock/checkout regardless of who owns it. */
  forceClearFilePresence(project: WatchedProject, relativePath: string): void {
    const cleanPath = normalizeRelativePath(relativePath)
    this.mutate(project, (state) => {
      state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
    })
    this.recordEvent(
      project,
      'file_checkout',
      { id: 'human', title: 'human' },
      `force-clear ${cleanPath}`
    )
  }

  setFilePresence(
    project: WatchedProject,
    relativePath: string,
    sessionId: string,
    type: HarnessFilePresenceAction
  ): void {
    const cleanPath = normalizeRelativePath(relativePath)
    if (!sessionId.trim()) throw new Error('Session ID is required')
    this.mutate(project, (state) => {
      const existing = state.filePresence.find((file) => file.path === cleanPath)
      if (type === 'clear') {
        if (existing && existing.agentSession !== sessionId) {
          throw new Error(`File presence belongs to ${existing.agentSession}`)
        }
        state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
        return
      }
      if (type === 'lock' && existing && existing.agentSession !== sessionId) {
        throw new Error(`File is already present for ${existing.agentSession}`)
      }
      const next: HarnessFilePresence = {
        path: cleanPath,
        agentSession: sessionId,
        type
      }
      state.filePresence = state.filePresence.filter((file) => file.path !== cleanPath)
      state.filePresence.push(next)
    })
    this.recordEvent(
      project,
      type === 'lock' ? 'file_lock' : 'file_checkout',
      { id: sessionId, title: sessionId },
      `${type} ${cleanPath}`
    )
  }

  createSnapshot(project: WatchedProject, relativePath: string): HarnessSnapshot {
    const cleanPath = normalizeRelativePath(relativePath)
    const sourcePath = resolveProjectFile(project, cleanPath)
    if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      throw new Error(`Project file does not exist: ${cleanPath}`)
    }
    const content = fs.readFileSync(sourcePath)
    const snapshot: HarnessSnapshot = {
      id: randomUUID(),
      relativePath: cleanPath,
      createdAt: new Date().toISOString(),
      sizeBytes: content.byteLength,
      hash: createHash('sha256').update(content).digest('hex')
    }
    const snapshotPath = this.snapshotPath(project.id, snapshot.id)
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true })
    fs.writeFileSync(snapshotPath, content, { flag: 'wx' })
    this.mutate(project, (state) => state.snapshots.push(snapshot))
    return snapshot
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
    if (!confirmed) throw new Error('User confirmation is required before recovery')
    const state = this.loadState(project.id) ?? this.emptyState()
    const snapshot = state.snapshots.find((item) => item.id === snapshotId)
    if (!snapshot) throw new Error(`Snapshot ${snapshotId} not found`)
    const sourcePath = this.snapshotPath(project.id, snapshot.id)
    if (!fs.existsSync(sourcePath)) throw new Error('Snapshot data is missing')
    const recoveryId = randomUUID()
    const recovery: HarnessRecoveryRecord = {
      id: recoveryId,
      snapshotId: snapshot.id,
      relativePath: snapshot.relativePath,
      recoveredAt: new Date().toISOString(),
      confirmedByUser: true,
      artifactPath: this.recoveryPath(project.id, recoveryId, snapshot.relativePath)
    }
    const artifactDir = path.dirname(recovery.artifactPath)
    fs.mkdirSync(artifactDir, { recursive: true })
    const tempPath = `${recovery.artifactPath}.${randomUUID()}.tmp`
    fs.copyFileSync(sourcePath, tempPath)
    fs.renameSync(tempPath, recovery.artifactPath)
    this.mutate(project, (next) => next.recoveryRecords.push(recovery))
    return recovery
  }

  private publishReport(project: WatchedProject, options: HarnessAutomationOptions): HarnessReport {
    const report = this.createReport(project, options)
    const reportDir = this.reportDir(project.id)
    fs.mkdirSync(reportDir, { recursive: true })
    const latestPath = path.join(reportDir, 'latest.json')
    const tempPath = `${latestPath}.${randomUUID()}.tmp`
    fs.writeFileSync(tempPath, JSON.stringify(report, null, 2), 'utf8')
    fs.renameSync(tempPath, latestPath)

    const historyPath = path.join(reportDir, `report-${Date.now()}-${randomUUID()}.json`)
    fs.writeFileSync(historyPath, JSON.stringify(report, null, 2), 'utf8')
    this.pruneReports(reportDir, options.reportRetentionDays)
    return report
  }

  private createReport(project: WatchedProject, options: HarnessAutomationOptions): HarnessReport {
    const stored = this.loadState(project.id) ?? this.emptyState()
    const now = Date.now()
    const windowStart = now - 24 * 60 * 60 * 1000
    const activeSessions = stored.sessions.filter((session) => session.status !== 'done')
    const staleSessions = activeSessions.filter((session) => {
      const lastUpdate = Date.parse(session.lastUpdate)
      return Number.isFinite(lastUpdate) && now - lastUpdate >= options.staleSessionThresholdMs
    })
    const pendingQuestions = stored.questions.filter((question) => question.status === 'pending')
    const pendingTasks = stored.tasks.filter((task) => task.status === 'pending')
    const readyTasks = pendingTasks.filter((task) => task.reservedBy === null)
    const reservedTasks = pendingTasks.filter((task) => task.reservedBy !== null)
    const claimedTasks = stored.tasks.filter((task) => task.status === 'claimed')
    const completedTasks = stored.tasks.filter((task) => task.status === 'complete')
    const reviewSessions = this.reviewSessionsAwaitingDecision(stored)
    const usedWorkspaceSlots = stored.workspaceSlots.filter(
      (slot) => slot.sessionId !== null
    ).length
    const lockedFiles = stored.filePresence.filter((file) => file.type === 'lock')
    const checkedOutFiles = stored.filePresence.filter((file) => file.type === 'checkout')
    const activeSessionIds = new Set(activeSessions.map((session) => session.id))
    const orphanedFiles = stored.filePresence.filter(
      (file) => !activeSessionIds.has(file.agentSession)
    )
    const recentEvents = this.database
      .getHarnessEvents(project.id, 100)
      .filter((event) => event.timestamp >= windowStart)
      .map((event) => ({
        timestamp: event.timestamp,
        eventType: event.event_type,
        sessionId: event.agent_session_id,
        sessionTitle: event.agent_title,
        details: event.details
      }))

    const alerts: HarnessReportAlert[] = []
    if (staleSessions.length > 0) {
      alerts.push({
        severity: 'warning',
        code: 'stale_sessions',
        title: `${staleSessions.length} stale session${staleSessions.length === 1 ? '' : 's'}`,
        detail: `${staleSessions.map((session) => session.title).join(', ')} has not reported an update within the configured threshold.`
      })
    }
    if (orphanedFiles.length > 0) {
      alerts.push({
        severity: 'warning',
        code: 'orphaned_file_presence',
        title: `${orphanedFiles.length} file presence record${orphanedFiles.length === 1 ? '' : 's'} need review`,
        detail: 'These checkouts or locks belong to sessions that are no longer active.'
      })
    }
    if (claimedTasks.length > 0 && activeSessions.length === 0) {
      alerts.push({
        severity: 'error',
        code: 'claimed_tasks_without_session',
        title: 'Claimed tasks have no active session',
        detail: `${claimedTasks.length} claimed task${claimedTasks.length === 1 ? '' : 's'} may be blocked until an agent session resumes.`
      })
    }
    if (pendingTasks.length > 0) {
      const canStartNextTask =
        readyTasks.length > 0 && usedWorkspaceSlots < DEFAULT_MAX_WORKSPACE_SLOTS
      alerts.push({
        severity: 'info',
        code: 'pending_tasks',
        title: canStartNextTask
          ? `Ready to start: ${readyTasks[0].title}`
          : reservedTasks.length > 0
            ? `Awaiting agent connection: ${reservedTasks[0].title}`
            : `${pendingTasks.length} task${pendingTasks.length === 1 ? '' : 's'} waiting`,
        detail: canStartNextTask
          ? 'A workspace is available. Select “Start this task” beside it in Task Queue, or use “Start next queued task” above.'
          : reservedTasks.length > 0
            ? 'The task remains pending until its reserved session makes its first authenticated harness request.'
            : 'Pending work is available in the shared task queue.'
      })
    }
    if (pendingTasks.length > 0 && usedWorkspaceSlots >= DEFAULT_MAX_WORKSPACE_SLOTS) {
      alerts.push({
        severity: 'warning',
        code: 'workspace_capacity_blocked',
        title: `Pending work is blocked by ${reviewSessions.length} workspace${reviewSessions.length === 1 ? '' : 's'} awaiting review`,
        detail:
          'Merge or discard the completed session workspaces in Nexus before starting another queued task. No workspace is removed automatically.'
      })
    }
    if (pendingQuestions.length > 0) {
      const stalledQuestions = pendingQuestions.filter((question) => {
        const askedAt = Date.parse(question.askedAt)
        return Number.isFinite(askedAt) && now - askedAt >= options.staleSessionThresholdMs
      })
      alerts.push({
        severity: stalledQuestions.length > 0 ? 'error' : 'warning',
        code: 'agent_question_pending',
        title: `${pendingQuestions.length} agent question${pendingQuestions.length === 1 ? '' : 's'} awaiting an answer`,
        detail: pendingQuestions
          .map((question) => `${question.sessionTitle}: ${question.question}`)
          .join(' | ')
      })
    }

    const healthStatus = alerts.some((alert) => alert.severity === 'error')
      ? 'error'
      : alerts.some((alert) => alert.severity === 'warning')
        ? 'warning'
        : 'healthy'
    const recoveryExports = stored.recoveryRecords.length
    const summary = `${activeSessions.length} active session${activeSessions.length === 1 ? '' : 's'}, ${reviewSessions.length} workspace${reviewSessions.length === 1 ? '' : 's'} awaiting review, ${pendingTasks.length} pending task${pendingTasks.length === 1 ? '' : 's'}, ${lockedFiles.length} lock${lockedFiles.length === 1 ? '' : 's'}, and ${recentEvents.length} harness event${recentEvents.length === 1 ? '' : 's'} in the last 24 hours.`

    return {
      projectId: project.id,
      generatedAt: new Date(now).toISOString(),
      windowStart: new Date(windowStart).toISOString(),
      windowEnd: new Date(now).toISOString(),
      healthStatus,
      summary,
      metrics: {
        activeSessions: activeSessions.length,
        reviewSessions: reviewSessions.length,
        usedWorkspaceSlots,
        maximumWorkspaceSlots: DEFAULT_MAX_WORKSPACE_SLOTS,
        staleSessions: staleSessions.length,
        pendingTasks: pendingTasks.length,
        claimedTasks: claimedTasks.length,
        completedTasks: completedTasks.length,
        checkedOutFiles: checkedOutFiles.length,
        lockedFiles: lockedFiles.length,
        snapshots: stored.snapshots.length,
        recoveryExports,
        recentEvents: recentEvents.length,
        pendingQuestions: pendingQuestions.length
      },
      alerts,
      recentEvents
    }
  }

  private getAutomationStatus(
    projectId: string,
    monitor: MonitorState | undefined,
    latestReport: HarnessReport | null
  ): HarnessAutomationStatus {
    const options = monitor?.options ?? DEFAULT_AUTOMATION_OPTIONS
    return {
      enabled: true,
      running: Boolean(monitor),
      pollIntervalMs: options.pollIntervalMs,
      reportIntervalMs: options.reportIntervalMs,
      staleSessionThresholdMs: options.staleSessionThresholdMs,
      lastReportAt: latestReport?.generatedAt ?? null,
      lastReportHealth: latestReport?.healthStatus ?? null
    }
  }

  private reportDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'reports')
  }

  private readLatestReport(projectId: string): HarnessReport | null {
    const reportPath = path.join(this.reportDir(projectId), 'latest.json')
    if (!fs.existsSync(reportPath)) return null
    try {
      return JSON.parse(fs.readFileSync(reportPath, 'utf8')) as HarnessReport
    } catch {
      return null
    }
  }

  private pruneReports(reportDir: string, retentionDays: number): void {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
    for (const fileName of fs.readdirSync(reportDir)) {
      if (!fileName.startsWith('report-') || !fileName.endsWith('.json')) continue
      const filePath = path.join(reportDir, fileName)
      try {
        if (fs.statSync(filePath).mtimeMs < cutoff) fs.unlinkSync(filePath)
      } catch {
        // A report being removed while cleanup runs is harmless.
      }
    }
  }

  private mutate(project: WatchedProject, mutation: (state: StoredHarnessState) => void): void {
    const state = this.loadState(project.id) ?? this.emptyState()
    mutation(state)
    state.updatedAt = new Date().toISOString()
    this.saveState(project.id, state)
  }

  private loadState(projectId: string): StoredHarnessState | null {
    const statePath = path.join(this.projectDir(projectId), 'state.json')
    if (!fs.existsSync(statePath)) return null
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<StoredHarnessState>
      return {
        ...this.emptyState(),
        ...parsed,
        // Sessions persisted before per-session tokens existed lack `token`/
        // `lastSeenAt` - backfill them so an old in-flight session doesn't
        // end up with an unusable (undefined) credential.
        sessions: (parsed.sessions ?? []).map((session) => ({
          ...session,
          token: session.token ?? generateSessionToken(),
          lastSeenAt: session.lastSeenAt ?? null,
          assignedTaskId: session.assignedTaskId ?? null
        })),
        tasks: (parsed.tasks ?? []).map((task) => ({
          ...task,
          reservedBy: task.reservedBy ?? null,
          priority: task.priority ?? 'medium',
          planningWorkItemId: task.planningWorkItemId ?? null,
          autoContinue: task.autoContinue ?? false
        })),
        filePresence: parsed.filePresence ?? [],
        questions: parsed.questions ?? [],
        snapshots: parsed.snapshots ?? [],
        recoveryRecords: parsed.recoveryRecords ?? [],
        workspaceSlots: parsed.workspaceSlots ?? []
      }
    } catch {
      throw new Error(`Harness state is corrupt for project ${projectId}`)
    }
  }

  private saveState(projectId: string, state: StoredHarnessState): void {
    const projectDir = this.projectDir(projectId)
    fs.mkdirSync(projectDir, { recursive: true })
    const statePath = path.join(projectDir, 'state.json')
    const tempPath = `${statePath}.${randomUUID()}.tmp`
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tempPath, statePath)
  }

  /**
   * The per-project directory under dataDir/harness, keyed by a hash of the
   * project id rather than the id itself. Callers that need to validate a
   * workspace path (e.g. the Code tab's IPC handlers) must use this instead
   * of reconstructing dataDir/harness/<projectId>, which does not exist.
   */
  getProjectWorkspaceRoot(projectId: string): string {
    return this.projectDir(projectId)
  }

  private projectDir(projectId: string): string {
    const key = createHash('sha256').update(projectId).digest('hex')
    return path.join(this.root, key)
  }

  private snapshotPath(projectId: string, snapshotId: string): string {
    return path.join(this.projectDir(projectId), 'snapshots', `${snapshotId}.bin`)
  }

  private workspaceDir(projectId: string, sessionId: string): string {
    return path.join(this.projectDir(projectId), 'workspaces', sessionId)
  }

  private mergeReviewDir(projectId: string, sessionId: string): string {
    return path.join(this.projectDir(projectId), 'merge-reviews', sessionId)
  }

  private recoveryPath(projectId: string, recoveryId: string, relativePath: string): string {
    const recoveryRoot = path.join(this.projectDir(projectId), 'recoveries', recoveryId)
    const artifactPath = path.resolve(recoveryRoot, relativePath)
    if (artifactPath !== recoveryRoot && !artifactPath.startsWith(`${recoveryRoot}${path.sep}`)) {
      throw new Error('Snapshot path is outside the Nexus recovery directory')
    }
    return artifactPath
  }

  private emptyState(): StoredHarnessState {
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      sessions: [],
      tasks: [],
      filePresence: [],
      questions: [],
      snapshots: [],
      recoveryRecords: [],
      workspaceSlots: [],
      watcherRunning: false
    }
  }

  private requireSession(state: StoredHarnessState, sessionId: string): StoredSession {
    const session = state.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)
    return session
  }

  private requireTaskPriority(priority: PlanningPriority): PlanningPriority {
    if (!TASK_PRIORITIES.includes(priority)) throw new Error('Invalid task priority')
    return priority
  }

  private toSession(session: StoredSession): HarnessSession {
    return {
      id: session.id,
      title: session.title,
      startedAt: session.startedAt,
      lastUpdate: session.lastUpdate,
      statusNote: session.statusNote,
      status: session.status,
      blocked: session.status === 'blocked',
      workspace: session.workspace,
      token: session.token,
      lastSeenAt: session.lastSeenAt
    }
  }

  private reviewSessionsAwaitingDecision(state: StoredHarnessState): StoredSession[] {
    return state.sessions.filter(
      (session) =>
        session.status === 'done' &&
        session.workspace !== null &&
        state.workspaceSlots.some(
          (slot) => slot.slotId === session.workspace!.slotId && slot.sessionId === session.id
        )
    )
  }

  private recordEvent(
    project: WatchedProject,
    eventType: HarnessEventType,
    session: { id: string; title: string },
    details: string
  ): void {
    this.database.insertHarnessEvent({
      id: randomUUID(),
      projectId: project.id,
      timestamp: Date.now(),
      eventType,
      agentSessionId: session.id,
      agentTitle: session.title,
      details
    })
  }

  private commitRulesPath(projectId: string): string {
    return path.join(this.root, projectId, 'commit-policy', 'rules.json')
  }

  private commitHooksDir(projectId: string, sessionId: string): string {
    return path.join(this.root, projectId, 'commit-policy', 'sessions', sessionId, 'hooks')
  }

  private commitValidatorPath(projectId: string, sessionId: string): string {
    return path.join(this.root, projectId, 'commit-policy', 'sessions', sessionId, 'validate-commit.cjs')
  }

  private controlDir(projectId: string): string {
    return path.join(this.projectDir(projectId), 'control')
  }

  private repositoryMetadataPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'control-repository.json')
  }

  private saveRepositoryMetadata(projectId: string, metadata: NexusRepositoryMetadata): void {
    const directory = this.projectDir(projectId)
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(this.repositoryMetadataPath(projectId), JSON.stringify(metadata, null, 2), 'utf8')
  }

  private loadRepositoryMetadata(projectId: string): NexusRepositoryMetadata | null {
    try {
      return JSON.parse(fs.readFileSync(this.repositoryMetadataPath(projectId), 'utf8')) as NexusRepositoryMetadata
    } catch {
      return null
    }
  }

  private comparisonHistoryPath(projectId: string): string {
    return path.join(this.projectDir(projectId), 'origin-comparison.json')
  }

  private loadComparisonHistory(projectId: string): { lastEqualAt: string | null; checkedAt: string | null } {
    try {
      return JSON.parse(fs.readFileSync(this.comparisonHistoryPath(projectId), 'utf8')) as {
        lastEqualAt: string | null
        checkedAt: string | null
      }
    } catch {
      return { lastEqualAt: null, checkedAt: null }
    }
  }

  private saveComparisonHistory(
    projectId: string,
    history: { lastEqualAt: string | null; checkedAt: string | null }
  ): void {
    fs.writeFileSync(this.comparisonHistoryPath(projectId), JSON.stringify(history, null, 2), 'utf8')
  }

  recordSessionTranscript(
    project: WatchedProject,
    sessionId: string,
    entries: SessionTranscriptEntry[]
  ): { accepted: number } {
    const state = this.loadState(project.id) ?? this.emptyState()
    const session = state.sessions.find((item) => item.id === sessionId && item.status !== 'done')
    if (!session) throw new Error('Session not found or already ended')
    const normalized = entries
      .filter((entry) => entry && ['user', 'assistant', 'tool', 'system'].includes(entry.role))
      .map((entry) => ({
        role: entry.role,
        content: String(entry.content || '').slice(0, 20_000),
        timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : new Date().toISOString()
      }))
      .filter((entry) => entry.content.trim())
      .slice(0, 100)
    if (!normalized.length) throw new Error('Transcript needs at least one non-empty entry')
    this.database.insertSessionTranscript({ projectId: project.id, sessionId, receivedAt: new Date().toISOString(), entries: normalized })
    return { accepted: normalized.length }
  }
}

export interface GitWorktreeEntry {
  worktreePath: string
  branchName: string | null
}

/**
 * Parses `git worktree list --porcelain`: blank-line-separated records that
 * open with `worktree <path>` and carry either `branch refs/heads/<name>` or
 * a bare `detached`. Written against the porcelain form specifically because
 * the human-readable one cannot be parsed safely - it separates columns with
 * spaces that also occur in paths and branch names.
 */
export function parseWorktreeListing(listing: string): GitWorktreeEntry[] {
  const entries: GitWorktreeEntry[] = []
  let current: GitWorktreeEntry | null = null

  for (const rawLine of listing.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      if (current) entries.push(current)
      current = null
      continue
    }
    if (line.startsWith('worktree ')) {
      if (current) entries.push(current)
      current = { worktreePath: line.slice('worktree '.length).trim(), branchName: null }
      continue
    }
    if (current && line.startsWith('branch ')) {
      current.branchName = line.slice('branch '.length).trim().replace(/^refs\/heads\//, '')
    }
  }
  if (current) entries.push(current)
  return entries.filter((entry) => entry.worktreePath.length > 0)
}

/** True for the branch names `provisionWorkspace`/`prepareMergeReview` create. */
export function isNexusSessionBranch(branchName: string | null): boolean {
  if (!branchName) return false
  return branchName.startsWith('nexus/session/') || branchName.startsWith('nexus/merge-review/')
}

export function normalizeRelativePath(relativePath: string): string {
  const normalized = path.normalize(relativePath.trim()).replaceAll('\\', '/')
  if (
    !normalized ||
    normalized === '.' ||
    path.isAbsolute(relativePath) ||
    normalized.startsWith('../')
  ) {
    throw new Error('A relative project file path is required')
  }
  return normalized
}

function resolveProjectFile(project: WatchedProject, relativePath: string): string {
  const target = path.resolve(project.path, relativePath)
  const root = path.resolve(project.path)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Path is outside the watched project')
  }
  return target
}

export function formatHarnessReportMarkdown(report: HarnessReport, projectName: string): string {
  const metricRows = [
    ['Health', report.healthStatus],
    ['Active sessions', report.metrics.activeSessions],
    ['Stale sessions', report.metrics.staleSessions],
    ['Pending tasks', report.metrics.pendingTasks],
    ['Claimed tasks', report.metrics.claimedTasks],
    ['Completed tasks', report.metrics.completedTasks],
    ['Checked out files', report.metrics.checkedOutFiles],
    ['Locked files', report.metrics.lockedFiles],
    ['Snapshots', report.metrics.snapshots],
    ['Recovery exports', report.metrics.recoveryExports],
    ['Events (24h)', report.metrics.recentEvents],
    ['Pending agent questions', report.metrics.pendingQuestions]
  ]
    .map(([label, value]) => `| ${label} | ${value} |`)
    .join('\n')
  const alerts = report.alerts.length
    ? report.alerts
        .map((alert) => `- **${alert.severity.toUpperCase()} — ${alert.title}:** ${alert.detail}`)
        .join('\n')
    : '- None'
  const events = report.recentEvents.length
    ? report.recentEvents
        .slice(0, 20)
        .map(
          (event) =>
            `- ${new Date(event.timestamp).toISOString()} — ${event.eventType}: ${event.details}`
        )
        .join('\n')
    : '- None'

  return `# Nexus Harness Report — ${projectName}\n\nGenerated: ${report.generatedAt}\nWindow: ${report.windowStart} to ${report.windowEnd}\n\n${report.summary}\n\n## Metrics\n\n| Metric | Value |\n| --- | ---: |\n${metricRows}\n\n## Alerts\n\n${alerts}\n\n## Recent events\n\n${events}\n`
}
