import { randomUUID } from 'crypto'
import type {
  AgentRunRecordOutcome,
  HarnessEmbeddedRuntime,
  HarnessAttachmentFetch,
  HarnessAttachmentGiven,
  HarnessSession,
  HarnessTask,
  HarnessTaskReport,
  HarnessWorkspace,
  SessionTranscriptEntry,
  WatchedProject,
  WorkspaceSetupRecord
} from '@shared/nexus-api'
import type { HarnessContext } from './context'
import {
  emptyState,
  generateSessionToken,
  requireSession,
  toSession,
  type StoredHarnessState,
  type StoredSession,
  type StoredTask
} from './types'
import { provisionWorkspace } from './git-worktree'
import { abortWorkspaceSetup } from './context'
import { planWorkspaceSetup, runWorkspaceSetup, type SetupRun } from './workspace-setup'

export async function startSession(
  ctx: HarnessContext,
  project: WatchedProject,
  title: string,
  overview: string
): Promise<HarnessSession> {
  const id = randomUUID()
  return createSession(ctx, project, id, title, overview)
}

/** Starts a session and reserves one queued task until that session connects. */
export async function startSessionForTask(
  ctx: HarnessContext,
  project: WatchedProject,
  taskId: string
): Promise<HarnessSession> {
  const id = randomUUID()
  let task: StoredTask | undefined
  ctx.mutate(project, (state) => {
    task = state.tasks.find((item) => item.id === taskId)
    if (!task) throw new Error(`Task ${taskId} not found`)
    if (task.status !== 'pending' || task.reservedBy)
      throw new Error(`Task "${task.title}" is no longer available to start`)
    task.reservedBy = id
  })

  if (!task) throw new Error('Task reservation failed')
  try {
    return await createSession(ctx, project, id, task.title, task.details, task.id)
  } catch (error) {
    // Provisioning can fail, so do not strand a task reserved by a session
    // that was never created.
    ctx.mutate(project, (state) => {
      const reserved = state.tasks.find((item) => item.id === task!.id)
      if (reserved?.reservedBy === id) reserved.reservedBy = null
    })
    throw error
  }
}

/**
 * Same reservation flow as `startSessionForTask`, but marks the resulting
 * session `provenance: 'embedded'` so `OpenCodeRunnerService` can drive it
 * with a Nexus-managed opencode process instead of waiting for an external
 * agent to connect. Everything else - workspace provisioning, task
 * reservation, token issuance - is identical to the external path.
 */
export async function startEmbeddedSessionForTask(
  ctx: HarnessContext,
  project: WatchedProject,
  taskId: string
): Promise<HarnessSession> {
  const id = randomUUID()
  let task: StoredTask | undefined
  ctx.mutate(project, (state) => {
    task = state.tasks.find((item) => item.id === taskId)
    if (!task) throw new Error(`Task ${taskId} not found`)
    if (task.status !== 'pending' || task.reservedBy)
      throw new Error(`Task "${task.title}" is no longer available to start`)
    task.reservedBy = id
  })

  if (!task) throw new Error('Task reservation failed')
  try {
    return await createSession(ctx, project, id, task.title, task.details, task.id, 'embedded')
  } catch (error) {
    ctx.mutate(project, (state) => {
      const reserved = state.tasks.find((item) => item.id === task!.id)
      if (reserved?.reservedBy === id) reserved.reservedBy = null
    })
    throw error
  }
}

/** Backwards-compatible shorthand used by direct harness clients. */
export async function startTaskSession(
  ctx: HarnessContext,
  project: WatchedProject,
  taskId: string
): Promise<HarnessSession> {
  return startSessionForTask(ctx, project, taskId)
}

export async function createSession(
  ctx: HarnessContext,
  project: WatchedProject,
  id: string,
  title: string,
  overview: string,
  assignedTaskId: string | null = null,
  provenance: 'external' | 'embedded' = 'external'
): Promise<HarnessSession> {
  // A title is a nicety for the human-facing session list, not a
  // precondition for starting - the one-click "New agent session" flow
  // never asks for one, so a blank title falls back to something
  // recognizable instead of failing.
  const cleanTitle = title.trim() || `Agent session ${id.slice(0, 8)}`
  const workspace = await provisionWorkspace(ctx, project, id)
  // Setup is decided here, before the session exists, so the session is
  // returned already showing `running` or `skipped`. It runs after the session
  // is stored, below, and no agent can act in the workspace until it ends.
  const planned = workspace ? planWorkspaceSetup(project, workspace.worktreePath) : null
  if (workspace && planned) workspace.setup = planned.setup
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
    // Durable: `assignedTaskId` is cleared the moment the agent connects and
    // claims, so it cannot answer "which task is this workspace for?" later.
    taskId: assignedTaskId,
    workspace,
    token: generateSessionToken(),
    lastSeenAt: null,
    provenance
  }
  ctx.mutate(project, (state) => state.sessions.push(session))
  ctx.recordEvent(
    project,
    'session_start',
    session,
    workspace
      ? `Started session: ${session.title} (branch ${workspace.branchName})`
      : `Started session: ${session.title}`
  )
  // An external agent must never be handed a workspace whose setup failed, and
  // the work routes only block while setup is `running`, so a failure already
  // known here ends the session now. An embedded run is ended by its caller,
  // which also owns the transcript.
  if (workspace && planned?.setup.status === 'failed' && provenance === 'external') {
    failSession(ctx, project, id, planned.setup.failure ?? 'Workspace setup failed')
  } else if (workspace && planned?.run) {
    // An external agent that never sees a usable workspace must not be left
    // holding a session, so its failed setup ends the session; an embedded run
    // is ended by its caller, which also owns the transcript.
    startWorkspaceSetup(ctx, project, { id, workspace }, planned.run, provenance === 'external')
  }
  return toSession(session)
}

/**
 * Starts setup in the background and registers its abort, so every session
 * end path can stop it. The record it resolves to is written onto the
 * workspace by `runWorkspaceSetup`; this only handles the bookkeeping.
 */
export function startWorkspaceSetup(
  ctx: HarnessContext,
  project: WatchedProject,
  session: { id: string; workspace: HarnessWorkspace },
  run: SetupRun,
  endSessionOnFailure: boolean
): void {
  const controller = new AbortController()
  const done = runWorkspaceSetup(ctx, project, session, run, controller.signal)
    .catch((error: unknown): WorkspaceSetupRecord => {
      // runWorkspaceSetup resolves on every outcome; this is a last resort so
      // a bug there is recorded, not an unhandled rejection.
      const failed: WorkspaceSetupRecord = {
        status: 'failed',
        failure: `Setup failed: ${error instanceof Error ? error.message : String(error)}`,
        finishedAt: new Date().toISOString()
      }
      ctx.mutate(project, (state) => {
        const stored = state.sessions.find((item) => item.id === session.id)
        if (stored?.workspace) stored.workspace.setup = failed
      })
      ctx.notifyWorkspaceSetup(project)
      return failed
    })
    .then((record) => {
      if (ctx.workspaceSetups.get(session.id)?.done === done) ctx.workspaceSetups.delete(session.id)
      if (record.status === 'failed' && endSessionOnFailure) {
        try {
          failSession(ctx, project, session.id, record.failure ?? 'Workspace setup failed')
        } catch {
          // The session already ended by another path; its setup record is the record of why.
        }
      }
      return record
    })
  ctx.workspaceSetups.set(session.id, { controller, done })
}

/**
 * The setup record a caller should act on. A record still `running` with no
 * live setup behind it was interrupted (Nexus quit mid-setup), and it reads
 * as `cancelled`, so nothing waits on a process that no longer exists.
 */
export function workspaceSetupRecord(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): WorkspaceSetupRecord {
  const session = (ctx.loadState(project.id) ?? emptyState()).sessions.find(
    (item) => item.id === sessionId
  )
  const stored = session?.workspace?.setup
  // A session from before setup existed: nothing was recorded, so nothing ran.
  if (!stored) return { status: 'skipped' }
  if (stored.status === 'running' && !ctx.workspaceSetups.has(sessionId)) {
    return {
      ...stored,
      status: 'cancelled',
      failure: 'Nexus stopped preparing this workspace before it finished.',
      finishedAt: new Date().toISOString()
    }
  }
  return stored
}

/**
 * Waits for a session's setup to finish and returns its record. A session
 * with no setup in flight answers at once with what is stored.
 */
export async function waitForWorkspaceSetup(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): Promise<WorkspaceSetupRecord> {
  const handle = ctx.workspaceSetups.get(sessionId)
  if (handle) return handle.done
  return workspaceSetupRecord(ctx, project, sessionId)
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
export function resolveToken(
  ctx: HarnessContext,
  project: WatchedProject,
  token: string
): { valid: boolean; sessionId: string | null; expiredSessionId: string | null } {
  if (!token) return { valid: false, sessionId: null, expiredSessionId: null }
  if (token === project.harnessToken) {
    return { valid: true, sessionId: null, expiredSessionId: null }
  }
  const state = ctx.loadState(project.id) ?? emptyState()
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
export function touchSessionConnection(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): void {
  let connectedSession: StoredSession | undefined
  let claimedTask: StoredTask | undefined
  ctx.mutate(project, (state) => {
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
      session.taskId = task.id
    }
    session.assignedTaskId = null
  })
  if (connectedSession && claimedTask) {
    ctx.recordEvent(project, 'task_claimed', connectedSession, `claimed task ${claimedTask.id}`)
  }
}

/**
 * Records the opencode process backing an embedded session, once
 * `OpenCodeRunnerService` has actually launched it and created its opencode
 * session. Only valid for `provenance: 'embedded'` sessions.
 */
export function setEmbeddedRuntime(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  embeddedRuntime: HarnessEmbeddedRuntime
): HarnessSession {
  let updated: StoredSession | undefined
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
    if (updated.provenance !== 'embedded') {
      throw new Error(`Session ${sessionId} is not an embedded session`)
    }
    updated.embeddedRuntime = embeddedRuntime
    updated.lastUpdate = new Date().toISOString()
  })
  if (!updated) throw new Error('Session update failed')
  return toSession(updated)
}

/**
 * Records which library attachments, at which revisions, a coding session was
 * given: an embedded session at start, an external one when it takes the
 * task. On the session for review, and as a harness event. Handing the same
 * list again (an agent re-reading its index) records nothing new.
 */
export function recordAttachmentsGiven(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  attachments: HarnessAttachmentGiven[]
): HarnessSession {
  let updated: StoredSession | undefined
  ctx.mutate(project, (state) => {
    const session = requireSession(state, sessionId)
    if (sameAttachments(session.attachmentsGiven ?? [], attachments)) return
    session.attachmentsGiven = attachments
    session.lastUpdate = new Date().toISOString()
    updated = session
  })
  if (!updated) {
    return toSession(requireSession(ctx.loadState(project.id) ?? emptyState(), sessionId))
  }
  ctx.recordEvent(
    project,
    'session_start',
    updated,
    `Attachments given: ${attachments
      .map((entry) => `${entry.libraryItemId} r${entry.revision} (${entry.attachedBy})`)
      .join(', ')}`
  )
  return toSession(updated)
}

function sameAttachments(a: HarnessAttachmentGiven[], b: HarnessAttachmentGiven[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (entry, index) =>
        entry.libraryItemId === b[index].libraryItemId && entry.revision === b[index].revision
    )
  )
}

const MAX_ATTACHMENT_FETCHES = 200

/** Records one download of a task attachment by an external session, on the session and as an event. */
export function recordAttachmentFetch(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  fetch: Omit<HarnessAttachmentFetch, 'fetchedAt'>
): void {
  let updated: StoredSession | undefined
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
    updated.attachmentFetches = [
      ...(updated.attachmentFetches ?? []),
      { ...fetch, fetchedAt: new Date().toISOString() }
    ].slice(-MAX_ATTACHMENT_FETCHES)
  })
  if (!updated) return
  ctx.recordEvent(
    project,
    'attachment_fetched',
    updated,
    `Fetched attachment ${fetch.libraryItemId} r${fetch.revision} (${fetch.form})`
  )
}

export function updateSession(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  note: string,
  done: boolean,
  report: HarnessTaskReport | null = null,
  /** How the run ended, for the run history (R5.3); worked out from the report when left out. */
  endedAs?: AgentRunRecordOutcome
): HarnessSession {
  if (done) abortWorkspaceSetup(ctx, sessionId)
  let updated: StoredSession | undefined
  const completedTaskIds: string[] = []
  const reportedTaskIds: string[] = []
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
    updated.statusNote = note.trim()
    updated.status = done ? 'done' : 'active'
    updated.lastUpdate = new Date().toISOString()
    if (done) {
      updated.endedAs = endedAs ?? completedRunEndedAs(updated, report)
      completedTaskIds.push(...settleSessionTasks(state, sessionId, 'complete', report))
      reportedTaskIds.push(...reportedTasks(state, completedTaskIds, report))
    }
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(
    project,
    done ? 'session_end' : 'session_start',
    updated,
    done ? `Completed session: ${updated.title}` : `Updated session: ${updated.title}`
  )
  for (const taskId of completedTaskIds) {
    ctx.recordEvent(
      project,
      'task_complete',
      updated,
      `Completed task ${taskId} when session completed`
    )
    if (reportedTaskIds.includes(taskId)) recordReportSubmitted(ctx, project, updated, taskId)
  }
  return toSession(updated)
}

/**
 * How a run that ended with its task settled ended: what its report says,
 * else waiting for review when it has a workspace to review. A session with
 * no workspace has nothing to review, so its completed task is its verdict.
 */
export function completedRunEndedAs(
  session: Pick<StoredSession, 'workspace'>,
  report: HarnessTaskReport | null
): AgentRunRecordOutcome {
  if (report?.outcome === 'unreported') return 'unreported'
  if (report?.outcome === 'abandoned') return 'abandoned'
  return session.workspace ? 'in_review' : 'accepted'
}

export function completeSessionWithAutoContinuation(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  note: string,
  completedTaskId: string | null,
  report: HarnessTaskReport | null = null
): { session: HarnessSession; nextTask: HarnessTask | null } {
  abortWorkspaceSetup(ctx, sessionId)
  let updated: StoredSession | undefined
  let nextTask: StoredTask | undefined
  const completedTaskIds: string[] = []
  const reportedTaskIds: string[] = []
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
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
    completedTaskIds.push(...settleSessionTasks(state, sessionId, 'complete', report))
    reportedTaskIds.push(...reportedTasks(state, completedTaskIds, report))
    // Auto-continuation used to take the first pending auto-continue task
    // whatever its dependencies said, which is exactly the case this queue is
    // meant to handle: the task ahead has only just completed.
    nextTask = completedTaskId
      ? state.tasks.find(
          (task) =>
            task.status === 'pending' &&
            !task.reservedBy &&
            !task.hold &&
            task.autoContinue &&
            // Same session, same workspace: work it just finished counts as
            // available to the next task even before that branch is merged.
            ctx.isTaskDispatchable(project.id, task.planningWorkItemId, sessionId)
        )
      : undefined
    if (nextTask) {
      nextTask.status = 'claimed'
      nextTask.claimedBy = sessionId
      nextTask.reservedBy = null
      updated.status = 'active'
      updated.statusNote = `Auto-continued to: ${nextTask.title}`
      updated.assignedTaskId = null
      updated.taskId = nextTask.id
      delete updated.endedAs
    } else {
      updated.status = 'done'
      updated.endedAs = completedRunEndedAs(updated, report)
    }
  })
  if (!updated) throw new Error('Session completion failed')
  for (const taskId of completedTaskIds) {
    ctx.recordEvent(
      project,
      'task_complete',
      updated,
      `Completed task ${taskId} when session completed`
    )
    if (reportedTaskIds.includes(taskId)) recordReportSubmitted(ctx, project, updated, taskId)
  }
  if (nextTask) {
    ctx.recordEvent(
      project,
      'task_claimed',
      updated,
      `Auto-continued to task ${nextTask.id} with existing session token`
    )
  } else {
    ctx.recordEvent(project, 'session_end', updated, `Completed session: ${updated.title}`)
  }
  return { session: toSession(updated), nextTask: nextTask ? { ...nextTask } : null }
}

/** Settled tasks that took the report: only claimed work completes with one. */
function reportedTasks(
  state: StoredHarnessState,
  settledIds: string[],
  report: HarnessTaskReport | null
): string[] {
  if (!report) return []
  return state.tasks
    .filter((task) => settledIds.includes(task.id) && task.report === report)
    .map((task) => task.id)
}

/** The task's activity says the agent filed its report (P5.2). */
function recordReportSubmitted(
  ctx: HarnessContext,
  project: WatchedProject,
  session: StoredSession,
  taskId: string
): void {
  ctx.recordEvent(
    project,
    'task_report_submitted',
    session,
    `Submitted a report for task ${taskId}`
  )
}

export function settleSessionTasks(
  state: StoredHarnessState,
  sessionId: string,
  outcome: 'complete' | 'release',
  report: HarnessTaskReport | null = null
): string[] {
  const settled: string[] = []
  for (const task of state.tasks) {
    const isClaimed = task.status === 'claimed' && task.claimedBy === sessionId
    const isReserved = task.status === 'pending' && task.reservedBy === sessionId
    if (!isClaimed && !isReserved) continue
    task.status = isClaimed && outcome === 'complete' ? 'complete' : 'pending'
    task.claimedBy = isClaimed && outcome === 'complete' ? sessionId : null
    task.reservedBy = null
    if (isClaimed && outcome === 'complete' && report) task.report = report
    settled.push(task.id)
  }
  return settled
}

/** Marks a session done because it failed to start/run, releasing any claimed task back to pending instead of completing it. */
export function failSession(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  note: string,
  /** How the run ended, for the run history (R5.3). */
  endedAs: AgentRunRecordOutcome = 'failed'
): HarnessSession {
  abortWorkspaceSetup(ctx, sessionId)
  let updated: StoredSession | undefined
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
    updated.statusNote = note.trim()
    updated.status = 'done'
    updated.endedAs = endedAs
    updated.lastUpdate = new Date().toISOString()
    settleSessionTasks(state, sessionId, 'release')
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(project, 'session_end', updated, `Session failed: ${updated.title}`)
  return toSession(updated)
}

/** Emergency override: marks a stuck session done regardless of who owns it. */
export function forceEndSession(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string
): HarnessSession {
  abortWorkspaceSetup(ctx, sessionId)
  let updated: StoredSession | undefined
  ctx.mutate(project, (state) => {
    updated = requireSession(state, sessionId)
    updated.status = 'done'
    updated.statusNote = 'Force-ended by user'
    updated.endedAs = 'stopped'
    updated.lastUpdate = new Date().toISOString()
    settleSessionTasks(state, sessionId, 'release')
  })
  if (!updated) throw new Error('Session update failed')
  ctx.recordEvent(project, 'session_end', updated, `Force-ended session: ${updated.title}`)
  return toSession(updated)
}

/**
 * Entries kept per transcript. The default bounds what an untrusted external
 * agent can push into the database over HTTP; Nexus's own recording of a
 * session it runs raises it, because truncating there would keep only the
 * opening minutes of a long run.
 */
const EXTERNAL_TRANSCRIPT_LIMIT = 100

export function recordSessionTranscript(
  ctx: HarnessContext,
  project: WatchedProject,
  sessionId: string,
  entries: SessionTranscriptEntry[],
  limit: number = EXTERNAL_TRANSCRIPT_LIMIT,
  replace = false
): { accepted: number } {
  const state = ctx.loadState(project.id) ?? emptyState()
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
    .slice(0, Math.max(1, limit))
  if (!normalized.length) throw new Error('Transcript needs at least one non-empty entry')
  const transcript = {
    projectId: project.id,
    sessionId,
    receivedAt: new Date().toISOString(),
    entries: normalized
  }
  if (replace) ctx.database.replaceSessionTranscript(transcript)
  else ctx.database.insertSessionTranscript(transcript)
  return { accepted: normalized.length }
}
