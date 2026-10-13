import { queueNewTask } from '../services/task-intake'
import { safeFileName } from '../app/file-names'
import { syncAgentWorkItemStatus } from '../services/agent-status-sync'
import { dialog, type BrowserWindow } from 'electron'
import { handleIpc, projectIpcHandlers } from './handle-ipc'
import * as fs from 'node:fs'
import {
  IPC_CHANNELS,
  type PlanningPriority,
  type PlanningWorkItemStatus,
  type HarnessTaskRejection,
  type ProjectAutoDispatchConfig,
  type WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import { formatHarnessReportMarkdown, type HarnessService } from '../services/harness-service'
import type { OpenCodeRunnerService } from '../services/opencode-runner-service'
import { embeddedFailureNote, embeddedRunPhase } from '../services/opencode-runner-service'
import type { PlanningService } from '../services/planning-service'
import {
  checkAgentRequirements,
  probeGitVersion,
  probeRuntime
} from '../services/agent-requirements'
import { toRendererProject, toRendererSession } from '@shared/renderer-config'
import { describeProjectSetup } from '../services/harness/workspace-setup'
import { t } from '@shared/i18n'
import { validateAgentRunChoice, validateRunAgainChoice } from '../services/agent-run-model'
import type { RunGuidanceService } from '../services/run-guidance'
export interface HarnessHandlerDependencies {
  configStore: ConfigStore
  harnessService: HarnessService
  openCodeRunnerService: OpenCodeRunnerService
  planningService: PlanningService
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  validateProjectRelativePath(project: WatchedProject, relativePath: string): string
  notifyHarnessState(project: WatchedProject): void
  runGuidance: RunGuidanceService
}
/** Registers the agent harness, workspace recovery, and dispatch-control IPC surface. */
export function registerHarnessHandlers({
  configStore,
  harnessService,
  openCodeRunnerService,
  planningService,
  getMainWindow,
  getProject,
  validateProjectRelativePath,
  notifyHarnessState,
  runGuidance
}: HarnessHandlerDependencies): void {
  const { projectIpc, mutatingIpc } = projectIpcHandlers(getProject, notifyHarnessState)

  /** The planning work item a queued task was handed off from, if any. */
  const linkedWorkItem = (projectId: string, taskId: string) =>
    planningService.listWorkItems(projectId).find((item) => item.linkedHarnessTaskId === taskId) ??
    null

  /** The task a session was started for, durable across a failed run's release. */
  const sessionTaskId = (project: WatchedProject, sessionId: string): string | null => {
    const state = harnessService.getState(project)
    const session = [...state.activeSessions, ...state.reviewSessions].find(
      (item) => item.id === sessionId
    )
    if (session?.taskId) return session.taskId
    return state.taskQueue.find((task) => task.claimedBy === sessionId)?.id ?? null
  }

  /**
   * Moves the planning work item in step with its agent task.
   *
   * Nothing did this before: the harness queue tracked execution correctly
   * while the work item's own `status` sat on whatever a human last set, so a
   * merged, shipped item still read `ready`. Everything derived from that
   * field -- completedCount, lead time, cycle time, throughput -- was
   * therefore permanently empty.
   */
  const syncLinkedWorkItem = (
    projectId: string,
    taskId: string | null,
    status: PlanningWorkItemStatus
  ): void => syncAgentWorkItemStatus(planningService, projectId, taskId, status)

  projectIpc(IPC_CHANNELS.GET_HARNESS_STATE, (project) => harnessService.getState(project))
  projectIpc(IPC_CHANNELS.DESCRIBE_PROJECT_SETUP, (project) => describeProjectSetup(project))
  // Start calls return the session without its token: the prompt that carries
  // it is built and copied by main (COPY_HARNESS_SESSION_PROMPT).
  mutatingIpc(IPC_CHANNELS.HARNESS_START_SESSION, (project, title: string, overview: string) =>
    harnessService.startSession(project, title, overview).then(toRendererSession)
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_START_TASK_SESSION, async (project, taskId: string) => {
    const session = await harnessService.startSessionForTask(project, taskId)
    syncLinkedWorkItem(project.id, taskId, 'active')
    // The terminal opens only once the workspace is ready: the agent must not
    // find dependencies missing. A failed setup has already ended the session
    // (it releases its task), so the work item goes back to ready here.
    const setup = await harnessService.waitForWorkspaceSetup(project, session.id)
    if (setup.status === 'failed' || setup.status === 'cancelled') {
      syncLinkedWorkItem(project.id, taskId, 'ready')
      throw new Error(setup.failure ?? t('errors:harnessHandlers.workspaceSetupDidNotFinish'))
    }
    return toRendererSession(session)
  })
  // Manual trigger only (H1) - never called automatically. Provisions a slot
  // exactly like HARNESS_START_TASK_SESSION, then hands it to
  // OpenCodeRunnerService instead of waiting for an external agent.
  projectIpc(IPC_CHANNELS.HARNESS_START_EMBEDDED_SESSION, async (project, taskId: string) => {
    const session = await harnessService.startEmbeddedSessionForTask(project, taskId)
    // Reuses the same reserved-to-claimed transition an external agent's
    // first authenticated HTTP request triggers via touchSessionConnection
    // - the embedded runner is about to start driving this session, which
    // is the embedded equivalent of "the agent connected."
    harnessService.touchSessionConnection(project, session.id)
    // Notified here rather than after the handler returns: the runner starts
    // driving the session below, so the renderer must already have the
    // connected state before that work begins.
    notifyHarnessState(project)
    const task = harnessService
      .getState(project)
      .taskQueue.find((item) => item.claimedBy === session.id)
    if (!task) throw new Error(t('errors:harnessHandlers.agentStartedButTask'))
    syncLinkedWorkItem(project.id, task.id, 'active')
    void openCodeRunnerService.start(project, session, task).catch((error) => {
      console.error(`Embedded session ${session.id} failed (${embeddedRunPhase(error)}):`, error)
      try {
        // failSession, not updateSession(done): `done` settles the task as
        // *complete*, so a run that crashed used to leave its task marked
        // finished and its work item looking delivered. Releasing it back to
        // pending is what the other two start paths already do.
        harnessService.failSession(project, session.id, embeddedFailureNote(error))
        // The run is over and the task is back in the queue; leaving the item
        // in `active` would show phantom work in flight on the board.
        syncLinkedWorkItem(project.id, task.id, 'ready')
      } finally {
        notifyHarnessState(project)
      }
    })
    return toRendererSession(session)
  })
  mutatingIpc(
    IPC_CHANNELS.HARNESS_UPDATE_SESSION,
    (project, sessionId: string, note: string, done: boolean) =>
      harnessService.updateSession(project, sessionId, note, done)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_ADD_TASK,
    // Backed by a work item like every other task, so it shows on the Board.
    async (
      project,
      title: string,
      details: string,
      priority: PlanningPriority = 'medium',
      runChoice?: unknown
    ) => {
      // Checked before the work item is made, so a refused model leaves nothing.
      const choice =
        runChoice !== undefined && runChoice !== null
          ? await validateAgentRunChoice(configStore.get(), project, runChoice)
          : undefined
      return queueNewTask(
        planningService,
        harnessService,
        project,
        { title, details, priority, runChoice: choice },
        planningService.humanActor()
      ).task
    }
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_UPDATE_TASK,
    (project, taskId: string, action: 'claim' | 'release' | 'complete', sessionId: string) =>
      harnessService.updateTask(project, taskId, action, sessionId)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_SET_FILE_PRESENCE,
    (
      project,
      relativePath: string,
      sessionId: string,
      type: 'checkout' | 'lock' | 'clear'
    ): void => {
      harnessService.setFilePresence(
        project,
        validateProjectRelativePath(project, relativePath),
        sessionId,
        type
      )
    }
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_CREATE_SNAPSHOT, (project, relativePath: string) =>
    harnessService.createSnapshot(project, validateProjectRelativePath(project, relativePath))
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_RESTORE_SNAPSHOT,
    (project, snapshotId: string, confirmed: boolean) =>
      harnessService.restoreSnapshot(project, snapshotId, confirmed)
  )
  projectIpc(IPC_CHANNELS.GET_HARNESS_REPORT, (project) => harnessService.getReport(project))
  projectIpc(IPC_CHANNELS.EXPORT_HARNESS_REPORT, async (project, format: 'json' | 'markdown') => {
    const report = harnessService.getReport(project)
    const extension = format === 'json' ? 'json' : 'md'
    const saveResult = await dialog.showSaveDialog(getMainWindow()!, {
      title: t('errors:harnessHandlers.exportAgentReport'),
      defaultPath: `nexus-harness-report-${project.name.replace(/[^a-z0-9_-]+/gi, '-')}.${extension}`,
      filters: [
        format === 'json'
          ? { name: 'JSON', extensions: ['json'] }
          : { name: 'Markdown', extensions: ['md'] }
      ]
    })
    if (saveResult.canceled || !saveResult.filePath) {
      return ''
    }
    const output =
      format === 'json'
        ? JSON.stringify(report, null, 2)
        : formatHarnessReportMarkdown(report, project.name)
    fs.writeFileSync(saveResult.filePath, output, 'utf8')
    return saveResult.filePath
  })
  mutatingIpc(
    IPC_CHANNELS.HARNESS_ANSWER_QUESTION,
    (project, questionId: string, answer: string) => {
      const question = harnessService.answerQuestion(project, questionId, answer)
      openCodeRunnerService.onQuestionAnswered(question)
      return question
    }
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_SEND_GUIDANCE, (project, sessionId: unknown, text: unknown) => {
    if (typeof sessionId !== 'string' || !sessionId || typeof text !== 'string') {
      throw new Error('A session and a message are required')
    }
    return runGuidance.send(project, sessionId, text, 'app')
  })
  handleIpc(IPC_CHANNELS.HARNESS_REGENERATE_TOKEN, async (_event, projectId: string) =>
    toRendererProject(configStore.regenerateHarnessToken(projectId))
  )
  handleIpc(IPC_CHANNELS.AUTOMATION_GENERATE_TOKEN, async (_event, projectId: string) =>
    toRendererProject(configStore.generateAutomationToken(projectId))
  )
  handleIpc(IPC_CHANNELS.AUTOMATION_REVOKE_TOKEN, async (_event, projectId: string) =>
    toRendererProject(configStore.revokeAutomationToken(projectId))
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_FORCE_RELEASE_TASK, async (project, taskId: string) => {
    const claimedBy = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === taskId)?.claimedBy
    const task = harnessService.forceReleaseTask(project, taskId)
    // Force-release only frees the task in Nexus's own bookkeeping -- if
    // an embedded opencode session was still driving it, that process
    // keeps running detached and unmanaged unless it's stopped here too.
    if (claimedBy && openCodeRunnerService?.isRunning(claimedBy)) {
      await openCodeRunnerService.stop(claimedBy, 'Stopped: force-released by human.')
    }
    return task
  })
  mutatingIpc(IPC_CHANNELS.HARNESS_CANCEL_TASK, (project, taskId: string) => {
    const linked = linkedWorkItem(project.id, taskId)
    const task = harnessService.cancelTask(project, taskId, linked?.id ?? null)
    const workItem = linked
      ? planningService.clearHarnessHandoff(project.id, linked.id, taskId)
      : null
    return { task, workItem }
  })
  mutatingIpc(IPC_CHANNELS.HARNESS_REORDER_TASKS, (project, orderedTaskIds: string[]) =>
    harnessService.reorderPendingTasks(project, orderedTaskIds)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_PRIORITY,
    (project, taskId: string, priority: PlanningPriority) => {
      const linked = linkedWorkItem(project.id, taskId)
      const task = harnessService.setTaskPriority(project, taskId, priority, linked?.id ?? null)
      const workItem = linked
        ? planningService.updateWorkItem(linked.id, { priority }, planningService.humanActor())
        : null
      return { task, workItem }
    }
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_AUTO_CONTINUE,
    (project, taskId: string, enabled: boolean) => {
      const task = harnessService.setTaskAutoContinue(project, taskId, enabled)
      const linked = linkedWorkItem(project.id, taskId)
      const workItem = linked
        ? planningService.updateWorkItem(
            linked.id,
            { autoQueue: enabled },
            planningService.humanActor()
          )
        : null
      return { task, workItem }
    }
  )
  projectIpc(IPC_CHANNELS.HARNESS_EXPORT_CONTROL_TO_CHECKOUT, (project) =>
    harnessService.exportControlToCheckout(project)
  )
  // The one route into the human's checked-out branch besides a session merge:
  // a UI button the human confirms. Deliberately not on any agent-facing API.
  mutatingIpc(
    IPC_CHANNELS.HARNESS_MERGE_EXPORT_INTO_CHECKOUT,
    (project, exportBranch: string, humanBranch: string) =>
      harnessService.mergeExportIntoCheckout(project, exportBranch, humanBranch)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_STOP_EMBEDDED_SESSION,
    async (_project, sessionId: string): Promise<void> => {
      if (!openCodeRunnerService?.isRunning(sessionId)) {
        throw new Error(t('errors:harnessHandlers.agentNotRunningBuilt'))
      }
      // Stops the agent where it stands and leaves the session and its
      // worktree alone, so whatever it already committed stays reviewable.
      await openCodeRunnerService.stop(sessionId, 'Stopped by human.')
    }
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_FORCE_END_SESSION, async (project, sessionId: string) => {
    // Ending the session in Nexus's bookkeeping does not stop the agent:
    // its opencode process is detached, so without this it keeps running
    // and keeps spending, invisible to the board that just called it done.
    if (openCodeRunnerService?.isRunning(sessionId)) {
      await openCodeRunnerService.stop(sessionId, 'Stopped: session force-ended by human.')
    }
    return harnessService.forceEndSession(project, sessionId)
  })
  projectIpc(IPC_CHANNELS.HARNESS_GET_SESSION_DIFF, (project, sessionId: string) =>
    harnessService.getSessionDiff(project, sessionId)
  )
  projectIpc(IPC_CHANNELS.HARNESS_GET_SESSION_BRANCH_COMPARISON, (project, sessionId: string) =>
    harnessService.getSessionBranchComparison(project, sessionId)
  )
  projectIpc(IPC_CHANNELS.HARNESS_GET_WORKSPACE_COMPARISON, (project) =>
    harnessService.getWorkspaceComparison(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_GET_PROJECT_DRIFT, (project) =>
    harnessService.getProjectDriftOverview(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_CHECK_SESSION_DRIFT_CONFLICTS, (project, sessionId: string) =>
    harnessService.checkSessionDriftConflicts(project, sessionId)
  )
  projectIpc(IPC_CHANNELS.HARNESS_IMPORT_HUMAN_CHECKOUT, (project) =>
    harnessService.importHumanCheckoutIntoControl(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_GET_HUMAN_RECONCILIATION, (project) =>
    harnessService.getHumanControlReconciliation(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_PREPARE_HUMAN_RECONCILIATION, (project) =>
    harnessService.prepareHumanControlReconciliation(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_READ_HUMAN_CONFLICT, (project, relativePath: string) =>
    harnessService.readHumanControlConflict(
      project,
      validateProjectRelativePath(project, relativePath)
    )
  )
  projectIpc(
    IPC_CHANNELS.HARNESS_WRITE_HUMAN_RESOLUTION,
    (project, relativePath: string, content: string) => {
      if (typeof content !== 'string' || content.length > 2_000_000)
        throw new Error(t('errors:harnessHandlers.resolvedFileNotValid'))
      return harnessService.writeHumanControlResolution(
        project,
        validateProjectRelativePath(project, relativePath),
        content
      )
    }
  )
  projectIpc(
    IPC_CHANNELS.HARNESS_ACCEPT_HUMAN_CONFLICT_SIDE,
    (project, relativePath: string, side: 'human' | 'nexus' | 'both') => {
      if (!['human', 'nexus', 'both'].includes(side))
        throw new Error('Invalid reconciliation side.')
      return harnessService.acceptHumanControlConflictSide(
        project,
        validateProjectRelativePath(project, relativePath),
        side
      )
    }
  )
  projectIpc(IPC_CHANNELS.HARNESS_MARK_HUMAN_CONFLICT_RESOLVED, (project, relativePath: string) =>
    harnessService.markHumanControlConflictResolved(
      project,
      validateProjectRelativePath(project, relativePath)
    )
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_APPLY_HUMAN_RECONCILIATION, (project) =>
    harnessService.applyHumanControlReconciliation(project)
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_DISCARD_HUMAN_RECONCILIATION, async (project): Promise<void> => {
    await harnessService.discardHumanControlReconciliation(project)
  })
  mutatingIpc(IPC_CHANNELS.HARNESS_MERGE_SESSION_WORKSPACE, async (project, sessionId: string) => {
    const taskId = sessionTaskId(project, sessionId)
    const session = await harnessService.mergeSessionWorkspace(project, sessionId)
    const status = taskId ? harnessService.workItemStatusForTask(project, taskId) : null
    if (status) syncLinkedWorkItem(project.id, taskId, status)
    return session
  })
  mutatingIpc(
    IPC_CHANNELS.HARNESS_COMMIT_SESSION_WORKSPACE,
    (project, sessionId: string, message: string) =>
      harnessService.commitSessionWorkspace(project, sessionId, message)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_DISCARD_SESSION_WORKSPACE,
    async (project, sessionId: string) => {
      const taskId = sessionTaskId(project, sessionId)
      const session = await harnessService.discardSessionWorkspace(project, sessionId)
      // Discarding throws the branch away and releases the task, so the item is
      // genuinely back to un-started -- not left sitting in `active`. Unless the
      // task has already moved on: a session that ended on a provider failure
      // hands its task straight back, and a retry may own it by now.
      const status = taskId ? harnessService.workItemStatusForTask(project, taskId) : null
      if (status) syncLinkedWorkItem(project.id, taskId, status)
      return session
    }
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_REJECT_SESSION_WORKSPACE,
    async (
      project,
      sessionId: string,
      reason: string,
      disposition: HarnessTaskRejection['disposition'],
      runAgainWith?: unknown
    ) =>
      harnessService.rejectSessionWorkspace(
        project,
        sessionId,
        reason,
        disposition,
        await validateRunAgainChoice(configStore.get(), project, disposition, runAgainWith)
      )
  )
  projectIpc(IPC_CHANNELS.HARNESS_PREPARE_MERGE_REVIEW, (project, sessionId: string) =>
    harnessService.prepareMergeReview(project, sessionId)
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_FORCE_CLEAR_FILE, (project, relativePath: string): void => {
    harnessService.forceClearFilePresence(
      project,
      validateProjectRelativePath(project, relativePath)
    )
  })
  handleIpc(IPC_CHANNELS.CHECK_AGENT_REQUIREMENTS, async () =>
    checkAgentRequirements({
      gitVersion: probeGitVersion,
      runtimePresent: probeRuntime,
      getConfig: () => configStore.get()
    })
  )
  projectIpc(IPC_CHANNELS.HARNESS_LIST_RECENT_RUNS, async (project) =>
    harnessService.getRecentRuns(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_RUN_HISTORY, async (project, filter: unknown) =>
    harnessService.getRunHistory(project, filter)
  )
  projectIpc(IPC_CHANNELS.HARNESS_AGENT_USAGE, async (project) =>
    harnessService.getAgentUsage(project)
  )
  projectIpc(IPC_CHANNELS.HARNESS_EXPORT_RUN_HISTORY, async (project, filter: unknown) => {
    const text = await harnessService.getRunHistoryCsv(project, filter)
    const choice = await dialog.showSaveDialog(getMainWindow()!, {
      title: t('errors:runHistory.exportTitle'),
      defaultPath: `${safeFileName(t('errors:runHistory.exportFileName', { project: project.name }))}.csv`,
      filters: [{ name: 'CSV (comma separated)', extensions: ['csv'] }]
    })
    if (choice.canceled || !choice.filePath) return null
    const filePath = /\.csv$/i.test(choice.filePath) ? choice.filePath : `${choice.filePath}.csv`
    fs.writeFileSync(filePath, text, 'utf8')
    return filePath
  })
  handleIpc(IPC_CHANNELS.GET_PROJECT_AUTO_DISPATCH_CONFIG, async (_event, projectId: string) =>
    configStore.getProjectAutoDispatchConfig(projectId)
  )
  mutatingIpc(
    IPC_CHANNELS.UPDATE_PROJECT_AUTO_DISPATCH_CONFIG,
    (project, updates: Partial<ProjectAutoDispatchConfig>) =>
      configStore.updateProjectAutoDispatchConfig(project.id, updates)
  )
  mutatingIpc(IPC_CHANNELS.HARNESS_SET_TASK_HOLD, (project, taskId: string, hold: boolean) =>
    harnessService.setTaskHold(project, taskId, hold)
  )
  mutatingIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_RUN_MODEL,
    async (project, taskId: string, choice: unknown) =>
      harnessService.setTaskRunModel(
        project,
        taskId,
        await validateAgentRunChoice(configStore.get(), project, choice)
      )
  )
  projectIpc(IPC_CHANNELS.HARNESS_GET_SESSION_TRANSCRIPT, async (project, sessionId: string) => {
    const live = await openCodeRunnerService?.getLiveTranscript(sessionId)
    if (live && live.length > 0) {
      return live
    }
    return harnessService.getSessionTranscript(project, sessionId)
  })
}
