import * as path from 'path'
import { requireProjectFolder } from '@shared/project-folder'
import { randomBytes } from 'crypto'
import type {
  AgentRunRecordOutcome,
  AIEffortSetting,
  HarnessFilePresence,
  HarnessGuidance,
  HarnessQuestion,
  HarnessReport,
  HarnessRecoveryRecord,
  HarnessSession,
  HarnessSnapshot,
  HarnessTaskRejection,
  HarnessTaskReport,
  PlanningPriority,
  WatchedProject
} from '@shared/nexus-api'

export interface StoredSession extends Omit<HarnessSession, 'blocked'> {
  status: 'active' | 'done' | 'blocked'
  overview: string
  assignedTaskId: string | null
  /** How the run ended, set by the path that ended it (R5.3); the run history reads it. */
  endedAs?: AgentRunRecordOutcome
}

export function generateSessionToken(): string {
  return randomBytes(24).toString('hex')
}

export type StoredQuestion = HarnessQuestion

export interface StoredTask {
  id: string
  title: string
  details: string
  status: 'pending' | 'claimed' | 'complete' | 'cancelled'
  claimedBy: string | null
  reservedBy: string | null
  priority: PlanningPriority
  planningWorkItemId: string | null
  autoContinue: boolean
  hold: boolean
  report?: HarnessTaskReport | null
  rejections?: HarnessTaskRejection[]
  model?: string
  effort?: AIEffortSetting
}

/**
 * A slot is a stable, reusable worktree path - not tied to any one session.
 * `git worktree add`/`remove` cycle through the same path across many
 * sessions over time, so an agent's tool only ever sees a small, fixed set
 * of directories per project instead of a brand-new never-before-seen path
 * every session (which would trigger a "trust this folder?" prompt every
 * single time).
 */
export interface StoredWorkspaceSlot {
  slotId: string
  worktreePath: string
  sessionId: string | null
}

/** Private control-repository provenance. Never stored in a watched project. */
export interface NexusRepositoryMetadata {
  sourceRemoteUrl: string | null
  sourceBranch: string
  createdAt: string
  /**
   * The folder the control repository was cloned from. Agent history belongs
   * to that folder: a project may re-link it, never a different one. Absent
   * in metadata written before folders were optional (P3.1).
   */
  sourcePath?: string
}

export interface HumanCheckoutFreshness {
  branch: string
  commit: string
  dirty: boolean
  relationship: 'equal' | 'control-ahead' | 'human-ahead' | 'diverged'
  /** Commits on Nexus control that the human's checked-out branch does not have: merged agent work not yet exported. */
  controlAhead: number
  agentStartAllowed: boolean
  agentStartMessage: string | null
}

export interface StoredHarnessState {
  version: 1
  updatedAt: string
  sessions: StoredSession[]
  tasks: StoredTask[]
  filePresence: HarnessFilePresence[]
  questions: StoredQuestion[]
  guidance: HarnessGuidance[]
  snapshots: HarnessSnapshot[]
  recoveryRecords: HarnessRecoveryRecord[]
  workspaceSlots: StoredWorkspaceSlot[]
  watcherRunning: boolean
}

export interface MonitorState {
  interval: NodeJS.Timeout | null
  lastState: import('@shared/nexus-api').HarnessProjectState | null
  options: HarnessAutomationOptions
  lastReport: HarnessReport
  /**
   * When a report was last written to the retained history, as opposed to
   * merely recomputed. Reads refresh `lastReport` constantly, so the archive
   * cadence has to be tracked separately or it would never come due.
   */
  lastArchivedAt: number
}

export type HarnessFilePresenceAction = 'checkout' | 'lock' | 'clear'
export type HarnessTaskAction = 'claim' | 'release' | 'complete'

export interface HarnessAutomationOptions {
  pollIntervalMs: number
  reportIntervalMs: number
  staleSessionThresholdMs: number
  reportRetentionDays: number
  maxToolCallsPerMinute: number
}

export const DEFAULT_AUTOMATION_OPTIONS: HarnessAutomationOptions = {
  pollIntervalMs: 10000,
  reportIntervalMs: 60000,
  staleSessionThresholdMs: 30 * 60 * 1000,
  reportRetentionDays: 30,
  maxToolCallsPerMinute: 50
}

/**
 * How many concurrent session workspaces a single project can have. Caps
 * how many distinct worktree paths ever exist per project, which is exactly
 * what keeps the "trust this folder" problem bounded - an agent tool only
 * ever has to trust this many directories, ever, no matter how many
 * sessions run against the project over its lifetime.
 */
export const DEFAULT_MAX_WORKSPACE_SLOTS = 4
export const TASK_PRIORITIES: PlanningPriority[] = ['low', 'medium', 'high', 'critical']

export function emptyState(): StoredHarnessState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    sessions: [],
    tasks: [],
    filePresence: [],
    questions: [],
    guidance: [],
    snapshots: [],
    recoveryRecords: [],
    workspaceSlots: [],
    watcherRunning: false
  }
}

export function requireSession(state: StoredHarnessState, sessionId: string): StoredSession {
  const session = state.sessions.find((item) => item.id === sessionId)
  if (!session) throw new Error(`Session ${sessionId} not found`)
  return session
}

export function requireTaskPriority(priority: PlanningPriority): PlanningPriority {
  if (!TASK_PRIORITIES.includes(priority)) throw new Error('Invalid task priority')
  return priority
}

export function toSession(session: StoredSession): HarnessSession {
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
    lastSeenAt: session.lastSeenAt,
    taskId: session.taskId ?? session.assignedTaskId ?? null,
    provenance: session.provenance ?? 'external',
    embeddedRuntime: session.embeddedRuntime,
    ...(session.attachmentsGiven ? { attachmentsGiven: session.attachmentsGiven } : {}),
    ...(session.attachmentFetches ? { attachmentFetches: session.attachmentFetches } : {})
  }
}

export function reviewSessionsAwaitingDecision(state: StoredHarnessState): StoredSession[] {
  return state.sessions.filter(
    (session) =>
      session.status === 'done' &&
      session.workspace !== null &&
      state.workspaceSlots.some(
        (slot) => slot.slotId === session.workspace!.slotId && slot.sessionId === session.id
      )
  )
}

/**
 * Whether a task's work is finished and no longer awaiting a merge decision,
 * read from stored state. Main's half of a rule the Board holds too: the
 * renderer calls the same work done when `projectWorkItemStatus` projects it
 * into the Done column. Both are tested against one table of cases
 * (tests/unit/planning-rules.test.ts); main alone also knows `sessionId`, so a
 * session chaining its own work never waits on itself.
 */
export function storedTaskWorkComplete(
  stored: StoredHarnessState,
  taskId: string,
  sessionId?: string
): boolean {
  const task = stored.tasks.find((candidate) => candidate.id === taskId)
  if (task?.status !== 'complete') return false
  // Work this same session did is already in its workspace, merged or not.
  if (sessionId && task.claimedBy === sessionId) return true
  return !reviewSessionsAwaitingDecision(stored).some((session) => session.id === task.claimedBy)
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

export function resolveProjectFile(project: WatchedProject, relativePath: string): string {
  const root = path.resolve(requireProjectFolder(project, 'Reading project files'))
  const target = path.resolve(root, relativePath)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Path is outside the watched project')
  }
  return target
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
      current.branchName = line
        .slice('branch '.length)
        .trim()
        .replace(/^refs\/heads\//, '')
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
