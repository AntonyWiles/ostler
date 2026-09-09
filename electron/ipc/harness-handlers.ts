import { dialog, type BrowserWindow } from 'electron'
import { handleIpc } from './handle-ipc'
import * as fs from 'node:fs'
import {
  IPC_CHANNELS,
  type PlanningPriority,
  type ProjectAutoDispatchConfig,
  type WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import { formatHarnessReportMarkdown, type HarnessService } from '../services/harness-service'
import type { OpenCodeRunnerService } from '../services/opencode-runner-service'
import type { PlanningService } from '../services/planning-service'
export interface HarnessHandlerDependencies {
  configStore: ConfigStore
  harnessService: HarnessService
  openCodeRunnerService: OpenCodeRunnerService
  planningService: PlanningService
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  validateProjectRelativePath(project: WatchedProject, relativePath: string): string
  notifyHarnessState(project: WatchedProject): void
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
  notifyHarnessState
}: HarnessHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.GET_HARNESS_STATE, async (_event, projectId: string) => {
    const project = getProject(projectId)
    const state = harnessService.getState(project)
    return state
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_START_SESSION,
    async (_event, projectId: string, title: string, overview: string) => {
      const project = getProject(projectId)
      const session = await harnessService.startSession(project, title, overview)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_START_TASK_SESSION,
    async (_event, projectId: string, taskId: string) => {
      const project = getProject(projectId)
      const session = await harnessService.startSessionForTask(project, taskId)
      notifyHarnessState(project)
      return session
    }
  )
  // Manual trigger only (H1) - never called automatically. Provisions a slot
  // exactly like HARNESS_START_TASK_SESSION, then hands it to
  // OpenCodeRunnerService instead of waiting for an external agent.
  handleIpc(
    IPC_CHANNELS.HARNESS_START_EMBEDDED_SESSION,
    async (_event, projectId: string, taskId: string) => {
      const project = getProject(projectId)
      const session = await harnessService.startEmbeddedSessionForTask(project, taskId)
      // Reuses the same reserved-to-claimed transition an external agent's
      // first authenticated HTTP request triggers via touchSessionConnection
      // - the embedded runner is about to start driving this session, which
      // is the embedded equivalent of "the agent connected."
      harnessService.touchSessionConnection(project, session.id)
      notifyHarnessState(project)
      const task = harnessService
        .getState(project)
        .taskQueue.find((item) => item.claimedBy === session.id)
      if (!task) throw new Error('Reserved task could not be located after session start')
      void openCodeRunnerService.start(project, session, task).catch((error) => {
        console.error(`Embedded session ${session.id} failed to start:`, error)
        try {
          harnessService.updateSession(
            project,
            session.id,
            `Embedded opencode session failed to start: ${error instanceof Error ? error.message : String(error)}`,
            true
          )
        } finally {
          notifyHarnessState(project)
        }
      })
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_UPDATE_SESSION,
    async (_event, projectId: string, sessionId: string, note: string, done: boolean) => {
      const project = getProject(projectId)
      const session = harnessService.updateSession(project, sessionId, note, done)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_ADD_TASK,
    async (
      _event,
      projectId: string,
      title: string,
      details: string,
      priority: PlanningPriority = 'medium'
    ) => {
      const project = getProject(projectId)
      const task = harnessService.addTask(project, title, details, undefined, priority)
      notifyHarnessState(project)
      return task
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_UPDATE_TASK,
    async (
      _event,
      projectId: string,
      taskId: string,
      action: 'claim' | 'release' | 'complete',
      sessionId: string
    ) => {
      const project = getProject(projectId)
      const task = harnessService.updateTask(project, taskId, action, sessionId)
      notifyHarnessState(project)
      return task
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_SET_FILE_PRESENCE,
    async (
      _event,
      projectId: string,
      relativePath: string,
      sessionId: string,
      type: 'checkout' | 'lock' | 'clear'
    ) => {
      const project = getProject(projectId)
      const safeRelativePath = validateProjectRelativePath(project, relativePath)
      harnessService.setFilePresence(project, safeRelativePath, sessionId, type)
      notifyHarnessState(project)
      return undefined
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_CREATE_SNAPSHOT,
    async (_event, projectId: string, relativePath: string) => {
      const project = getProject(projectId)
      const safeRelativePath = validateProjectRelativePath(project, relativePath)
      const snapshot = harnessService.createSnapshot(project, safeRelativePath)
      notifyHarnessState(project)
      return snapshot
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_RESTORE_SNAPSHOT,
    async (_event, projectId: string, snapshotId: string, confirmed: boolean) => {
      const project = getProject(projectId)
      const recovery = harnessService.restoreSnapshot(project, snapshotId, confirmed)
      notifyHarnessState(project)
      return recovery
    }
  )
  handleIpc(IPC_CHANNELS.GET_HARNESS_REPORT, async (_event, projectId: string) => {
    const project = getProject(projectId)
    return harnessService.getReport(project)
  })
  handleIpc(
    IPC_CHANNELS.EXPORT_HARNESS_REPORT,
    async (_event, projectId: string, format: 'json' | 'markdown') => {
      const project = getProject(projectId)
      const report = harnessService.getReport(project)
      const extension = format === 'json' ? 'json' : 'md'
      const saveResult = await dialog.showSaveDialog(getMainWindow()!, {
        title: 'Export Harness Report',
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
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_ANSWER_QUESTION,
    async (_event, projectId: string, questionId: string, answer: string) => {
      const project = getProject(projectId)
      const question = harnessService.answerQuestion(project, questionId, answer)
      openCodeRunnerService.onQuestionAnswered(question)
      notifyHarnessState(project)
      return question
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_REGENERATE_TOKEN, async (_event, projectId: string) => {
    const project = configStore.regenerateHarnessToken(projectId)
    return project
  })
  handleIpc(IPC_CHANNELS.AUTOMATION_GENERATE_TOKEN, async (_event, projectId: string) => {
    return configStore.generateAutomationToken(projectId)
  })
  handleIpc(IPC_CHANNELS.AUTOMATION_REVOKE_TOKEN, async (_event, projectId: string) => {
    return configStore.revokeAutomationToken(projectId)
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_FORCE_RELEASE_TASK,
    async (_event, projectId: string, taskId: string) => {
      const project = getProject(projectId)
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
      notifyHarnessState(project)
      return task
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_CANCEL_TASK, async (_event, projectId: string, taskId: string) => {
    const project = getProject(projectId)
    const linkedWorkItem = planningService
      .listWorkItems(projectId)
      .find((item) => item.linkedHarnessTaskId === taskId)
    const task = harnessService.cancelTask(project, taskId, linkedWorkItem?.id ?? null)
    const workItem = linkedWorkItem
      ? planningService.clearHarnessHandoff(projectId, linkedWorkItem.id, taskId)
      : null
    notifyHarnessState(project)
    return { task, workItem }
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_REORDER_TASKS,
    async (_event, projectId: string, orderedTaskIds: string[]) => {
      const project = getProject(projectId)
      const tasks = harnessService.reorderPendingTasks(project, orderedTaskIds)
      notifyHarnessState(project)
      return tasks
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_PRIORITY,
    async (_event, projectId: string, taskId: string, priority: PlanningPriority) => {
      const project = getProject(projectId)
      const linkedWorkItem = planningService
        .listWorkItems(projectId)
        .find((item) => item.linkedHarnessTaskId === taskId)
      const task = harnessService.setTaskPriority(
        project,
        taskId,
        priority,
        linkedWorkItem?.id ?? null
      )
      const workItem = linkedWorkItem
        ? planningService.updateWorkItem(linkedWorkItem.id, { priority })
        : null
      notifyHarnessState(project)
      return { task, workItem }
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_AUTO_CONTINUE,
    async (_event, projectId: string, taskId: string, enabled: boolean) => {
      const project = getProject(projectId)
      const task = harnessService.setTaskAutoContinue(project, taskId, enabled)
      const linked = planningService
        .listWorkItems(projectId)
        .find((item) => item.linkedHarnessTaskId === taskId)
      const workItem = linked
        ? planningService.updateWorkItem(linked.id, { autoQueue: enabled })
        : null
      notifyHarnessState(project)
      return { task, workItem }
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_EXPORT_CONTROL_TO_CHECKOUT, async (_event, projectId: string) => {
    const project = getProject(projectId)
    return await harnessService.exportControlToCheckout(project)
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_STOP_EMBEDDED_SESSION,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      if (!openCodeRunnerService?.isRunning(sessionId)) {
        throw new Error('That session has no embedded agent running.')
      }
      // Stops the agent where it stands and leaves the session and its
      // worktree alone, so whatever it already committed stays reviewable.
      await openCodeRunnerService.stop(sessionId, 'Stopped by human.')
      notifyHarnessState(project)
      return undefined
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_FORCE_END_SESSION,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      // Ending the session in Nexus's bookkeeping does not stop the agent:
      // its opencode process is detached, so without this it keeps running
      // and keeps spending, invisible to the board that just called it done.
      if (openCodeRunnerService?.isRunning(sessionId)) {
        await openCodeRunnerService.stop(sessionId, 'Stopped: session force-ended by human.')
      }
      const session = harnessService.forceEndSession(project, sessionId)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_GET_SESSION_DIFF,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const diff = await harnessService.getSessionDiff(project, sessionId)
      return diff
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_GET_SESSION_BRANCH_COMPARISON,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const comparison = await harnessService.getSessionBranchComparison(project, sessionId)
      return comparison
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_GET_WORKSPACE_COMPARISON, async (_event, projectId: string) => {
    return await harnessService.getWorkspaceComparison(getProject(projectId))
  })
  handleIpc(IPC_CHANNELS.HARNESS_GET_PROJECT_DRIFT, async (_event, projectId: string) => {
    return await harnessService.getProjectDriftOverview(getProject(projectId))
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_CHECK_SESSION_DRIFT_CONFLICTS,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const result = await harnessService.checkSessionDriftConflicts(project, sessionId)
      return result
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_IMPORT_HUMAN_CHECKOUT, async (_event, projectId: string) => {
    return await harnessService.importHumanCheckoutIntoControl(getProject(projectId))
  })
  handleIpc(IPC_CHANNELS.HARNESS_GET_HUMAN_RECONCILIATION, async (_event, projectId: string) =>
    harnessService.getHumanControlReconciliation(getProject(projectId))
  )
  handleIpc(IPC_CHANNELS.HARNESS_PREPARE_HUMAN_RECONCILIATION, async (_event, projectId: string) =>
    harnessService.prepareHumanControlReconciliation(getProject(projectId))
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_READ_HUMAN_CONFLICT,
    async (_event, projectId: string, relativePath: string) => {
      const project = getProject(projectId)
      return harnessService.readHumanControlConflict(
        project,
        validateProjectRelativePath(project, relativePath)
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_WRITE_HUMAN_RESOLUTION,
    async (_event, projectId: string, relativePath: string, content: string) => {
      const project = getProject(projectId)
      if (typeof content !== 'string' || content.length > 2_000_000)
        throw new Error('Resolution content is invalid or too large.')
      return harnessService.writeHumanControlResolution(
        project,
        validateProjectRelativePath(project, relativePath),
        content
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_ACCEPT_HUMAN_CONFLICT_SIDE,
    async (_event, projectId: string, relativePath: string, side: 'human' | 'nexus' | 'both') => {
      const project = getProject(projectId)
      if (!['human', 'nexus', 'both'].includes(side))
        throw new Error('Invalid reconciliation side.')
      return harnessService.acceptHumanControlConflictSide(
        project,
        validateProjectRelativePath(project, relativePath),
        side
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_MARK_HUMAN_CONFLICT_RESOLVED,
    async (_event, projectId: string, relativePath: string) => {
      const project = getProject(projectId)
      return harnessService.markHumanControlConflictResolved(
        project,
        validateProjectRelativePath(project, relativePath)
      )
    }
  )
  handleIpc(IPC_CHANNELS.HARNESS_APPLY_HUMAN_RECONCILIATION, async (_event, projectId: string) => {
    const project = getProject(projectId)
    const comparison = await harnessService.applyHumanControlReconciliation(project)
    notifyHarnessState(project)
    return comparison
  })
  handleIpc(
    IPC_CHANNELS.HARNESS_DISCARD_HUMAN_RECONCILIATION,
    async (_event, projectId: string) => {
      const project = getProject(projectId)
      await harnessService.discardHumanControlReconciliation(project)
      notifyHarnessState(project)
      return undefined
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_MERGE_SESSION_WORKSPACE,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const session = await harnessService.mergeSessionWorkspace(project, sessionId)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_COMMIT_SESSION_WORKSPACE,
    async (_event, projectId: string, sessionId: string, message: string) => {
      const project = getProject(projectId)
      const session = await harnessService.commitSessionWorkspace(project, sessionId, message)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_DISCARD_SESSION_WORKSPACE,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const session = await harnessService.discardSessionWorkspace(project, sessionId)
      notifyHarnessState(project)
      return session
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_PREPARE_MERGE_REVIEW,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      return await harnessService.prepareMergeReview(project, sessionId)
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_FORCE_CLEAR_FILE,
    async (_event, projectId: string, relativePath: string) => {
      const project = getProject(projectId)
      const safeRelativePath = validateProjectRelativePath(project, relativePath)
      harnessService.forceClearFilePresence(project, safeRelativePath)
      notifyHarnessState(project)
      return undefined
    }
  )
  handleIpc(IPC_CHANNELS.GET_PROJECT_AUTO_DISPATCH_CONFIG, async (_event, projectId: string) => {
    const config = configStore.getProjectAutoDispatchConfig(projectId)
    return config
  })
  handleIpc(
    IPC_CHANNELS.UPDATE_PROJECT_AUTO_DISPATCH_CONFIG,
    async (_event, projectId: string, updates: Partial<ProjectAutoDispatchConfig>) => {
      const config = configStore.updateProjectAutoDispatchConfig(projectId, updates)
      const project = getProject(projectId)
      notifyHarnessState(project)
      return config
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_SET_TASK_HOLD,
    async (_event, projectId: string, taskId: string, hold: boolean) => {
      const project = getProject(projectId)
      const task = harnessService.setTaskHold(project, taskId, hold)
      notifyHarnessState(project)
      return task
    }
  )
  handleIpc(
    IPC_CHANNELS.HARNESS_GET_SESSION_TRANSCRIPT,
    async (_event, projectId: string, sessionId: string) => {
      const project = getProject(projectId)
      const live = await openCodeRunnerService?.getLiveTranscript(sessionId)
      if (live && live.length > 0) {
        return live
      }
      const entries = harnessService.getSessionTranscript(project, sessionId)
      return entries
    }
  )
}
