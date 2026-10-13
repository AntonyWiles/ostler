import type {
  HarnessProjectState,
  HarnessSession,
  HarnessTask,
  PlanningWorkItem,
  WatchedProject
} from '@shared/nexus-api'
import { projectFolder } from '@shared/project-folder'
import { reportHasBlockers } from './harness/report-rules'
import type { ConfigStore } from '../config-store'
import type { HarnessService } from './harness-service'
import type { OpenCodeRunnerService } from './opencode-runner-service'
import { embeddedFailureNote } from './opencode-runner-service'
import type { PlanningService } from './planning-service'
import { isAiHalted } from './ai-halt'

/**
 * Phase 4 (H4) Automatic Dispatcher:
 * Automatically starts embedded agent sessions for eligible queued tasks when a project
 * has auto-dispatch enabled and available concurrency capacity.
 *
 * Invariants:
 * 1. Default disabled (enabled: false, maxConcurrentEmbeddedSessions: 0).
 * 2. Concurrency limit is strictly enforced (never exceeds configured capacity).
 * 3. Planning dependency completion and Ready status are strictly gated via PlanningService.
 * 4. Held tasks (task.hold === true) are never automatically dispatched.
 * 5. Evaluations per project are serialized to prevent concurrent dispatch race conditions.
 * 6. A task that repeatedly fails to launch backs off instead of retrying forever.
 * 7. Optional, off by default: queue Ready work itself, and close finished
 *    sessions that committed nothing. Both exist so an unattended run is not
 *    stalled by a human step that has no decision in it. Neither ever merges
 *    code or touches the human's checkout.
 */
/** The harness's "all slots in use" refusal, which is a wait, not a failure. */
function isWorkspaceCapacityError(error: unknown): boolean {
  return /workspace slots/i.test(error instanceof Error ? error.message : String(error))
}

export class DispatcherService {
  /**
   * Every failed launch still consumes a workspace slot, and slots are only
   * returned by a human merging or discarding. Retrying a task that cannot
   * start -- on every state change, and every state change includes the ones
   * this retry causes -- exhausts the project's slots and blocks all work.
   */
  private static readonly DISPATCH_BACKOFF_MS = 5 * 60_000
  private static readonly MAX_DISPATCH_BACKOFF_STEPS = 6

  private readonly projectQueues = new Map<string, Promise<unknown>>()
  private readonly dispatchFailures = new Map<string, { count: number; retryAfter: number }>()

  constructor(
    private readonly harnessService: HarnessService,
    private readonly openCodeRunnerService: OpenCodeRunnerService,
    private readonly planningService: PlanningService,
    private readonly configStore: ConfigStore,
    private readonly notifyHarnessState?: (project: WatchedProject) => void,
    /**
     * Queues one planning work item exactly the way the board's Queue button
     * does. Supplied by main.ts, which owns that flow; without it auto-queue
     * is simply inert.
     */
    private readonly queueWorkItem?: (project: WatchedProject, workItemId: string) => void
  ) {}

  /**
   * Evaluates the task queue for a project and dispatches eligible tasks into new
   * embedded agent sessions up to the project's configured concurrency capacity.
   * Serialized per project to prevent race conditions.
   */
  async evaluate(projectId: string): Promise<HarnessSession[]> {
    const previous = this.projectQueues.get(projectId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(() => this.runEvaluation(projectId))

    this.projectQueues.set(projectId, next)
    return next
  }

  private async runEvaluation(projectId: string): Promise<HarnessSession[]> {
    let project: WatchedProject | undefined
    try {
      project = this.configStore.getProjects().find((p) => p.id === projectId)
      if (!project) return []
    } catch {
      return []
    }

    // Agents work in a copy of the project's folder: with none linked there is
    // nothing to queue or dispatch, and that is not an error.
    if (projectFolder(project) === null) return []

    const config = this.configStore.getProjectAutoDispatchConfig(projectId)
    if (!config.enabled || config.maxConcurrentEmbeddedSessions <= 0) {
      return []
    }
    // The human pressed the emergency stop: nothing starts on its own until
    // they resume. This also skips the auto-accept and auto-queue steps below.
    if (isAiHalted()) return []

    if (config.autoAcceptNoChangeSessions) {
      await this.acceptNoChangeSessions(project)
    }
    if (config.autoQueueReadyWork) {
      this.queueReadyWork(project)
    }

    const state = this.harnessService.getState(project)
    const activeEmbeddedCount = state.activeSessions.filter(
      (session) => session.provenance === 'embedded'
    ).length

    const spareCapacity = config.maxConcurrentEmbeddedSessions - activeEmbeddedCount
    if (spareCapacity <= 0) {
      return []
    }

    // Every session -- running or finished and awaiting a review decision --
    // holds one of the project's workspace slots, so slots can be exhausted
    // while embedded concurrency is free. Starting a session then throws, and
    // treating that as a launch failure parked the task in a five-minute
    // backoff: accepting a review freed the slot and still nothing started.
    // Waiting for a slot is a waiting condition, not a failure.
    const freeWorkspaceSlots = state.workspaceCapacity.maximum - state.workspaceCapacity.used
    if (freeWorkspaceSlots <= 0) {
      return []
    }

    // A token limit reached (D43): no more built-in runs start on their own
    // until it resets. A wait, not a launch failure, so nothing backs off; the
    // Inbox says which limit and when it resets.
    if (this.harnessService.reachedAgentLimit(project)) {
      return []
    }

    const eligibleTasks = this.getEligibleTasks(
      project,
      state,
      Math.min(spareCapacity, freeWorkspaceSlots)
    )
    if (eligibleTasks.length === 0) {
      return []
    }

    const launchedSessions: HarnessSession[] = []

    for (const task of eligibleTasks) {
      try {
        const session = await this.harnessService.startEmbeddedSessionForTask(project, task.id)
        this.harnessService.touchSessionConnection(project, session.id)
        this.notifyState(project)

        const refreshedTask =
          this.harnessService
            .getState(project)
            .taskQueue.find((item) => item.claimedBy === session.id) ?? task

        launchedSessions.push(session)

        void this.openCodeRunnerService
          .start(project, session, refreshedTask)
          // Reserving the session is not the part that fails; clear the
          // backoff only once the runner itself is actually up.
          .then(() => this.dispatchFailures.delete(task.id))
          .catch((error) => {
            console.error(`Auto-dispatched embedded session ${session.id} failed:`, error)
            this.recordDispatchFailure(task.id)
            try {
              this.harnessService.failSession(project, session.id, embeddedFailureNote(error))
            } catch {
              // Best-effort session update; project or session may have already closed
            } finally {
              this.notifyState(project)
            }
          })
      } catch (error) {
        console.error(`Failed to dispatch task ${task.id} for project ${projectId}:`, error)
        // Running out of workspace slots mid-loop is the same waiting
        // condition as above: back off on it and the task stays parked long
        // after a human frees a slot.
        if (isWorkspaceCapacityError(error)) break
        this.recordDispatchFailure(task.id)
      }
    }

    if (launchedSessions.length > 0) {
      this.notifyState(project)
    }

    return launchedSessions
  }

  /**
   * Frees workspace slots held by finished sessions with nothing to merge.
   * Merging an empty branch imports no commits, so this only removes the
   * worktree and settles the task complete -- the merge path itself still
   * refuses anything with uncommitted work, and a session with real commits
   * is left alone for a human to review.
   */
  private async acceptNoChangeSessions(project: WatchedProject): Promise<void> {
    const state = this.harnessService.getState(project)
    for (const session of state.reviewSessions) {
      if (!session.workspace) continue
      try {
        // An empty branch alone proves nothing. "Correctly found nothing to do"
        // and "quit after one turn without doing anything" produce the identical
        // empty diff, and auto-accepting the second silently marks real work
        // done. Require the agent's own structured report saying so, with no
        // blockers left -- anything less is a human's call.
        const report = state.taskQueue.find((task) =>
          session.taskId ? task.id === session.taskId : task.claimedBy === session.id
        )?.report
        if (!report?.structured) continue
        // A submitted report that contradicts the workspace is not evidence of
        // anything; it is the specific case a human has to read.
        if (report.inconsistent) continue
        if (report.filesChanged.length > 0) continue
        if (reportHasBlockers(report.blockers)) continue

        const diff = await this.harnessService.getSessionDiff(project, session.id)
        if (diff.mergeReadiness !== 'no_changes') continue
        await this.harnessService.mergeSessionWorkspace(project, session.id)
        this.notifyState(project)
      } catch (error) {
        console.error(`Auto-accept of no-change session ${session.id} failed:`, error)
      }
    }
  }

  /**
   * Queues Ready work nobody has queued yet. Dependencies need not be met:
   * the queue is the waiting room and every claim path re-checks them, so
   * queuing early is what stops an unattended run from waiting on a person.
   * Blocked work and container items are excluded, matching the board.
   */
  private queueReadyWork(project: WatchedProject): void {
    if (!this.queueWorkItem) return
    let items: PlanningWorkItem[]
    try {
      items = this.planningService.listWorkItems(project.id)
    } catch {
      return
    }
    const hasChildren = new Set(
      items.map((item) => item.parentWorkItemId).filter((id): id is string => Boolean(id))
    )
    for (const item of items) {
      if (item.status !== 'ready' || item.linkedHarnessTaskId) continue
      if (hasChildren.has(item.id)) continue
      try {
        if (
          this.planningService
            .listBlockersForWorkItem(item.id)
            .some((blocker) => blocker.status === 'open')
        ) {
          continue
        }
        this.queueWorkItem(project, item.id)
      } catch (error) {
        console.error(`Auto-queue of work item ${item.id} failed:`, error)
      }
    }
  }

  private getEligibleTasks(
    project: WatchedProject,
    state: HarnessProjectState,
    limit: number
  ): HarnessTask[] {
    const eligible: HarnessTask[] = []

    for (const task of state.taskQueue) {
      if (eligible.length >= limit) break

      if (task.status !== 'pending') continue
      if (task.reservedBy !== null || task.claimedBy !== null) continue
      if (task.hold === true) continue
      if (this.isBackingOff(task.id)) continue

      if (task.planningWorkItemId) {
        const isEligible = this.planningService.isWorkItemEligibleForDispatch(
          project.id,
          task.planningWorkItemId
        )
        if (!isEligible) continue
      }

      eligible.push(task)
    }

    return eligible
  }

  /**
   * Counts a failed launch and holds the task back, backing off further each
   * time up to a ceiling. It still retries eventually: whatever stopped the
   * launch (a missing binary, a provider outage) is usually fixed without
   * anyone thinking to nudge this particular task.
   */
  private recordDispatchFailure(taskId: string): void {
    const count = (this.dispatchFailures.get(taskId)?.count ?? 0) + 1
    const steps = Math.min(count, DispatcherService.MAX_DISPATCH_BACKOFF_STEPS)
    this.dispatchFailures.set(taskId, {
      count,
      retryAfter: Date.now() + steps * DispatcherService.DISPATCH_BACKOFF_MS
    })
  }

  /** True while a previously failed task is still inside its backoff window. */
  private isBackingOff(taskId: string): boolean {
    const failure = this.dispatchFailures.get(taskId)
    // The count is deliberately kept past the window so repeated failures keep
    // lengthening the wait rather than restarting at the shortest one.
    return failure !== undefined && Date.now() < failure.retryAfter
  }

  private notifyState(project: WatchedProject): void {
    if (this.notifyHarnessState) {
      this.notifyHarnessState(project)
    }
  }
}
