import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { join, resolve } from 'path'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  AIDecisionApproval,
  AIMasterPlanApproval,
  AINextTaskApproval,
  AIPlanningSuggestionApproval,
  AIPlanTaskNode,
  AITaskSplitApproval,
  AgentConversationReport,
  AgentConversationReportAnnotation,
  CreatePlanningDecisionInput,
  CreatePlanningBoardPresetInput,
  CreatePlanningGoalInput,
  CreatePlanningMilestoneInput,
  CreatePlanningWorkItemInput,
  EventQuery,
  ExportOptions,
  GitCommit,
  NexusConfigUpdate,
  PlanningPriority,
  PlanningReadinessReport,
  PlanningVerificationStatus,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  HarnessTask,
  UpdatePlanningDecisionInput,
  UpdatePlanningBoardPresetInput,
  UpdatePlanningGoalInput,
  UpdatePlanningMilestoneInput,
  UpdatePlanningWorkItemInput,
  WatchedProject,
  ProjectAutoDispatchConfig
} from '@shared/nexus-api'
import { ConfigStore } from './config-store'
import { EventDatabase } from './services/event-database'
import { FileWatcherService } from './services/file-watcher'
import { GitReaderService } from './services/git-reader'
import {
  HarnessService,
  formatHarnessReportMarkdown,
  normalizeRelativePath
} from './services/harness-service'
import { HarnessHttpServer } from './services/harness-http-server'
import { OpenCodeRunnerService } from './services/opencode-runner-service'
import { DispatcherService } from './services/dispatcher-service'
import { AutomationHttpServer } from './services/automation-http-server'
import { PlanningService } from './services/planning-service'
import { AIPlanningService } from './services/ai-planning-service'
import { buildReadinessReport } from '../src/shared/planning-readiness'
import { ProjectKnowledgeService } from './services/project-knowledge-service'
import { AgentConversationService } from './services/agent-conversation-service'
import {
  assertDestinationProjectOutput,
  containsNexusSelfManagement
} from './services/ai-project-boundary'
import { isWatchedProject, isWithinRoot } from './paths'
import { NotificationService } from './services/notification-service'
import { registerSystemHandlers } from './ipc/system-handlers'
import { registerCodeWorkspaceHandlers } from './ipc/code-workspace-handlers'
import * as fs from 'fs'

function formatAgentConversationReportMarkdown(
  report: AgentConversationReport,
  annotations: AgentConversationReportAnnotation[],
  projectName: string
): string {
  const sections = [
    '# Agent conversation report',
    `Project: ${projectName}`,
    `Generated: ${report.generatedAt}`,
    `Provider: ${report.provider} / ${report.model}`,
    `Source conversations: ${report.sourceConversationCount}`,
    report.summary.trim()
  ]
  for (const [label, items] of [
    ['Decisions', report.decisions],
    ['Open questions', report.openQuestions],
    ['Suggested tasks', report.suggestedTasks],
    ['Warnings', report.warnings]
  ] as [string, string[]][]) {
    if (items.length) sections.push(`## ${label}\n\n${items.map((item) => `- ${item}`).join('\n')}`)
  }
  if (annotations.length) {
    sections.push(
      `## Annotations\n\n${annotations
        .map((annotation) => {
          const response = annotation.aiResponse
            ? `\n\nAI response:\n\n${annotation.aiResponse}`
            : ''
          return `### ${annotation.createdAt}\n\n${annotation.text}${response}`
        })
        .join('\n\n')}`
    )
  }
  return `${sections.join('\n\n')}\n`
}

// ─── Globals ────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null
let notificationService: NotificationService
// Tracks each project's currently-active harness sessions (id -> title) so the
// harness monitor loop can detect start/end transitions to notify on.
const trackedHarnessSessions = new Map<string, Map<string, string>>()

const isDev = process.env.NODE_ENV === 'development' || !!process.env['ELECTRON_RENDERER_URL']
const isSmokeTest = process.env['NEXUS_SMOKE_TEST'] === '1'

// Required for Windows to route Notification API toasts to this app instead of
// silently dropping them (unpackaged/dev builds have no shortcut-derived AUMID).
if (process.platform === 'win32') {
  app.setAppUserModelId('com.nexus.dashboard')
}

// Initialize paths and services only after Electron is ready. This avoids
// touching app-managed paths while the Electron package is still booting.
let dataDir = ''
let configStore!: ConfigStore
let database!: EventDatabase
let fileWatcher!: FileWatcherService
let gitReader!: GitReaderService
let harnessService!: HarnessService
let harnessHttpServer!: HarnessHttpServer
let openCodeRunnerService!: OpenCodeRunnerService
let dispatcherService!: DispatcherService
let automationHttpServer!: AutomationHttpServer
let planningService!: PlanningService
let aiPlanningService!: AIPlanningService
let projectKnowledgeService!: ProjectKnowledgeService
let agentConversationService!: AgentConversationService
let improvementReviewService!: import('./services/improvement-review-service').ImprovementReviewService
let taskReviewService!: import('./services/task-review-service').TaskReviewService
let projectKnowledgeScanTimer: ReturnType<typeof setInterval> | null = null

// Lazy-loaded AI service (needs mainWindow)
let aiService: import('./services/ai-service').AIService | null = null
let projectNotesService: import('./services/project-notes-service').ProjectNotesService | null =
  null

// ─── Window ─────────────────────────────────────────────────────────────────

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 900,
    minHeight: 600,
    title: 'Nexus Dashboard',
    titleBarStyle: 'default',
    backgroundColor: '#0f172a',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Prevents Chromium's internal focus state from desyncing while the
      // window is backgrounded, which otherwise leaves native controls
      // (e.g. <select> dropdowns) unresponsive to clicks until the window
      // receives a real OS focus event (such as Alt-Tab).
      backgroundThrottling: false
    }
  })

  // Show when ready to prevent flash
  win.on('ready-to-show', () => {
    win.show()
    win.focus()
  })

  // Resync Chromium's focus state whenever the OS hands focus back to the
  // window, so native popups (e.g. <select>) respond immediately instead of
  // requiring an Alt-Tab to "wake up".
  win.on('focus', () => {
    win.webContents.focus()
  })

  // Prevent new window creation
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' as const }))

  // Prevent navigation away from the app
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // Load the renderer
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

// ─── Service Initialization ─────────────────────────────────────────────────

function startServices(): void {
  const config = configStore.get()

  // Start file watchers for all enabled projects
  for (const project of config.projects) {
    if (!project.enabled) continue

    // File watcher
    fileWatcher.startWatching(project, config.watcher.ignorePatterns, config.watcher.debounceMs)

    // Git reader
    if (config.git.enabled) {
      gitReader
        .startMonitoring(project, config.git.pollIntervalMs, (_projectId, commits) =>
          handleNewGitCommits(project, commits)
        )
        .then(() => syncProjectGitHistory(project))
        .catch((err) => console.error(`Git monitoring error for ${project.name}:`, err))
    }

    // Nexus-managed harness
    if (config.harness.enabled) {
      startHarnessMonitoring(project)
    }
  }

  if (config.harness.enabled) {
    harnessHttpServer.start(config.harness.port)
  }
  if (config.automationApi.enabled) automationHttpServer.start(config.automationApi.port)
  startImprovementReviews()

  // Forward file watcher events to renderer and database
  fileWatcher.on('watch-event', (event) => {
    database.insertWatchEvent(event)
    mainWindow?.webContents.send(IPC_CHANNELS.ON_WATCH_EVENT, event)
  })

  fileWatcher.on('watcher-error', (err) => {
    console.error('Watcher error:', err)
  })
}

async function stopServices(): Promise<void> {
  // Must run before harnessHttpServer/database shut down -- it still needs
  // both to record each stopped session's final state.
  await openCodeRunnerService?.stopAll()
  fileWatcher.stopAll()
  gitReader.stopAll()
  harnessService.stopAll()
  harnessHttpServer.stop()
  automationHttpServer.stop()
  improvementReviewService.stop()
  planningService.close()
  database.close()
}

// ─── IPC Handlers ───────────────────────────────────────────────────────────

function registerHandlers(): void {
  // --- Projects ---
  ipcMain.handle(IPC_CHANNELS.GET_PROJECTS, async () => {
    try {
      return { ok: true, value: configStore.getProjects() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.ADD_PROJECT, async (_event, path: string, name: string) => {
    try {
      const project = configStore.addProject(path, name)
      const config = configStore.get()
      fileWatcher.startWatching(project, config.watcher.ignorePatterns, config.watcher.debounceMs)
      if (config.git.enabled) {
        await gitReader.startMonitoring(project, config.git.pollIntervalMs, (_projectId, commits) =>
          handleNewGitCommits(project, commits)
        )
        await syncProjectGitHistory(project)
      }
      if (config.harness.enabled) {
        startHarnessMonitoring(project)
      }
      startImprovementReviews()
      return { ok: true, value: project }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.REMOVE_PROJECT, async (_event, id: string) => {
    try {
      const project = configStore.getProjects().find((item) => item.id === id)
      fileWatcher.stopWatching(id)
      gitReader.stopMonitoring(id)
      harnessService.stopMonitoring(id)
      trackedHarnessSessions.delete(id)
      // Unregister our worktrees from the project's repository first: once the
      // project is out of the config, Nexus no longer knows where to find them
      // and they linger in `git worktree list` pointing at a data directory
      // nothing tracks any more.
      const retainedBranches = project ? await harnessService.releaseProjectWorktrees(project) : []
      configStore.removeProject(id)
      return { ok: true, value: { retainedBranches } }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PROJECT,
    async (_event, id: string, updates: Record<string, unknown>) => {
      try {
        const previous = configStore.getProjects().find((item) => item.id === id)
        if (!previous) throw new Error('Project not found')
        const project = configStore.updateProject(id, updates)
        // Live agent workspaces read their commit policy from Nexus user data,
        // so an edit takes effect before the agent's next `git commit`.
        harnessService.syncCommitRules(project)
        if (previous.enabled !== project.enabled) {
          if (project.enabled) startProjectMonitoring(project)
          else stopProjectMonitoring(project.id)
          startImprovementReviews()
        }
        return { ok: true, value: project }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.BROWSE_FOR_FOLDER, async () => {
    try {
      const result = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openDirectory'],
        title: 'Select Project Folder'
      })
      return { ok: true, value: result.canceled ? null : result.filePaths[0] }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  // --- Watcher ---
  ipcMain.handle(IPC_CHANNELS.GET_WATCHER_STATUS, async () => {
    try {
      return { ok: true, value: fileWatcher.getStatus() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PAUSE_WATCHER, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      fileWatcher.pauseProject(projectId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.RESUME_WATCHER, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      const config = configStore.get()
      fileWatcher.resumeProject(
        projectId,
        project,
        config.watcher.ignorePatterns,
        config.watcher.debounceMs
      )
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  // --- Events ---
  ipcMain.handle(IPC_CHANNELS.GET_RECENT_EVENTS, async (_event, options: EventQuery) => {
    try {
      if (options.projectId) getProject(options.projectId)
      const enabledProjectIds = new Set(
        configStore
          .getProjects()
          .filter((project) => project.enabled)
          .map((project) => project.id)
      )
      return {
        ok: true,
        value: database
          .getRecentEvents(options)
          .filter((event) => enabledProjectIds.has(event.projectId))
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GET_EVENT_STATS,
    async (_event, projectId: string, windowMs: number) => {
      try {
        getProject(projectId)
        return { ok: true, value: database.getEventStats(projectId, windowMs) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.EXPORT_EVENTS, async (_event, options: ExportOptions) => {
    try {
      if (options.projectId) getProject(options.projectId)
      const enabledProjectIds = new Set(
        configStore
          .getProjects()
          .filter((project) => project.enabled)
          .map((project) => project.id)
      )
      const events = database
        .getRecentEvents({
          projectId: options.projectId,
          since: options.since,
          until: options.until,
          limit: 100000
        })
        .filter((event) => enabledProjectIds.has(event.projectId))
      const saveResult = await dialog.showSaveDialog(mainWindow!, {
        title: 'Export Events',
        defaultPath: `nexus-events-${Date.now()}.${options.format}`,
        filters: [
          options.format === 'json'
            ? { name: 'JSON', extensions: ['json'] }
            : { name: 'CSV', extensions: ['csv'] }
        ]
      })
      if (saveResult.canceled || !saveResult.filePath) {
        return { ok: true, value: '' }
      }
      const { writeFileSync } = await import('fs')
      if (options.format === 'json') {
        writeFileSync(saveResult.filePath, JSON.stringify(events, null, 2))
      } else {
        const header = 'id,projectId,timestamp,type,relativePath,extension,sizeBytes,category\n'
        const rows = events
          .map(
            (e) =>
              `${e.id},${e.projectId},${e.timestamp},${e.type},"${e.relativePath}",${e.extension},${e.sizeBytes ?? ''},${e.category}`
          )
          .join('\n')
        writeFileSync(saveResult.filePath, header + rows)
      }
      return { ok: true, value: saveResult.filePath }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  // --- Git ---
  ipcMain.handle(IPC_CHANNELS.GET_GIT_STATE, async (_event, projectId: string) => {
    try {
      const config = configStore.get()
      const project = getProject(projectId)
      const state = await gitReader.getState(projectId, project.path, config.git.maxCommitsToFetch)
      return { ok: true, value: state }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_GIT_LOG, async (_event, projectId: string, limit: number) => {
    try {
      getProject(projectId)
      const commits = await gitReader.getLog(projectId, limit)
      return { ok: true, value: commits }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GET_GIT_FILE_DIFF,
    async (_event, projectId: string, commitHash: string, filePath: string) => {
      try {
        const project = getProject(projectId)
        const safeRelativePath = validateProjectRelativePath(project, filePath)
        const diff = await gitReader.getFileDiff(
          projectId,
          project.path,
          commitHash,
          safeRelativePath
        )
        return { ok: true, value: diff }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GET_GIT_BRANCH_GRAPH,
    async (_event, projectId: string, maxCount: number) => {
      try {
        const project = getProject(projectId)
        const graph = await gitReader.getBranchGraph(projectId, project.path, maxCount)
        return { ok: true, value: graph }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- Harness ---
  ipcMain.handle(IPC_CHANNELS.GET_HARNESS_STATE, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      const state = harnessService.getState(project)
      return { ok: true, value: state }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_START_SESSION,
    async (_event, projectId: string, title: string, overview: string) => {
      try {
        const project = getProject(projectId)
        const session = await harnessService.startSession(project, title, overview)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_START_TASK_SESSION,
    async (_event, projectId: string, taskId: string) => {
      try {
        const project = getProject(projectId)
        const session = await harnessService.startSessionForTask(project, taskId)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // Manual trigger only (H1) - never called automatically. Provisions a slot
  // exactly like HARNESS_START_TASK_SESSION, then hands it to
  // OpenCodeRunnerService instead of waiting for an external agent.
  ipcMain.handle(
    IPC_CHANNELS.HARNESS_START_EMBEDDED_SESSION,
    async (_event, projectId: string, taskId: string) => {
      try {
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
              `Embedded opencode session failed to start: ${
                error instanceof Error ? error.message : String(error)
              }`,
              true
            )
          } finally {
            notifyHarnessState(project)
          }
        })
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_UPDATE_SESSION,
    async (_event, projectId: string, sessionId: string, note: string, done: boolean) => {
      try {
        const project = getProject(projectId)
        const session = harnessService.updateSession(project, sessionId, note, done)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_ADD_TASK,
    async (
      _event,
      projectId: string,
      title: string,
      details: string,
      priority: PlanningPriority = 'medium'
    ) => {
      try {
        const project = getProject(projectId)
        const task = harnessService.addTask(project, title, details, undefined, priority)
        notifyHarnessState(project)
        return { ok: true, value: task }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_UPDATE_TASK,
    async (
      _event,
      projectId: string,
      taskId: string,
      action: 'claim' | 'release' | 'complete',
      sessionId: string
    ) => {
      try {
        const project = getProject(projectId)
        const task = harnessService.updateTask(project, taskId, action, sessionId)
        notifyHarnessState(project)
        return { ok: true, value: task }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_SET_FILE_PRESENCE,
    async (
      _event,
      projectId: string,
      relativePath: string,
      sessionId: string,
      type: 'checkout' | 'lock' | 'clear'
    ) => {
      try {
        const project = getProject(projectId)
        const safeRelativePath = validateProjectRelativePath(project, relativePath)
        harnessService.setFilePresence(project, safeRelativePath, sessionId, type)
        notifyHarnessState(project)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_CREATE_SNAPSHOT,
    async (_event, projectId: string, relativePath: string) => {
      try {
        const project = getProject(projectId)
        const safeRelativePath = validateProjectRelativePath(project, relativePath)
        const snapshot = harnessService.createSnapshot(project, safeRelativePath)
        notifyHarnessState(project)
        return { ok: true, value: snapshot }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_RESTORE_SNAPSHOT,
    async (_event, projectId: string, snapshotId: string, confirmed: boolean) => {
      try {
        const project = getProject(projectId)
        const recovery = harnessService.restoreSnapshot(project, snapshotId, confirmed)
        notifyHarnessState(project)
        return { ok: true, value: recovery }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_HARNESS_REPORT, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      return { ok: true, value: harnessService.getReport(project) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.EXPORT_HARNESS_REPORT,
    async (_event, projectId: string, format: 'json' | 'markdown') => {
      try {
        const project = getProject(projectId)
        const report = harnessService.getReport(project)
        const extension = format === 'json' ? 'json' : 'md'
        const saveResult = await dialog.showSaveDialog(mainWindow!, {
          title: 'Export Harness Report',
          defaultPath: `nexus-harness-report-${project.name.replace(/[^a-z0-9_-]+/gi, '-')}.${extension}`,
          filters: [
            format === 'json'
              ? { name: 'JSON', extensions: ['json'] }
              : { name: 'Markdown', extensions: ['md'] }
          ]
        })
        if (saveResult.canceled || !saveResult.filePath) {
          return { ok: true, value: '' }
        }
        const output =
          format === 'json'
            ? JSON.stringify(report, null, 2)
            : formatHarnessReportMarkdown(report, project.name)
        fs.writeFileSync(saveResult.filePath, output, 'utf8')
        return { ok: true, value: saveResult.filePath }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_ANSWER_QUESTION,
    async (_event, projectId: string, questionId: string, answer: string) => {
      try {
        const project = getProject(projectId)
        const question = harnessService.answerQuestion(project, questionId, answer)
        openCodeRunnerService.onQuestionAnswered(question)
        notifyHarnessState(project)
        return { ok: true, value: question }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.HARNESS_REGENERATE_TOKEN, async (_event, projectId: string) => {
    try {
      const project = configStore.regenerateHarnessToken(projectId)
      return { ok: true, value: project }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  ipcMain.handle(IPC_CHANNELS.AUTOMATION_GENERATE_TOKEN, async (_event, projectId: string) => {
    try {
      return { ok: true, value: configStore.generateAutomationToken(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  ipcMain.handle(IPC_CHANNELS.AUTOMATION_REVOKE_TOKEN, async (_event, projectId: string) => {
    try {
      return { ok: true, value: configStore.revokeAutomationToken(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_FORCE_RELEASE_TASK,
    async (_event, projectId: string, taskId: string) => {
      try {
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
        return { ok: true, value: task }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_CANCEL_TASK,
    async (_event, projectId: string, taskId: string) => {
      try {
        const project = getProject(projectId)
        const linkedWorkItem = planningService
          .listWorkItems(projectId)
          .find((item) => item.linkedHarnessTaskId === taskId)
        const task = harnessService.cancelTask(project, taskId, linkedWorkItem?.id ?? null)
        const workItem = linkedWorkItem
          ? planningService.clearHarnessHandoff(projectId, linkedWorkItem.id, taskId)
          : null
        notifyHarnessState(project)
        return { ok: true, value: { task, workItem } }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_REORDER_TASKS,
    async (_event, projectId: string, orderedTaskIds: string[]) => {
      try {
        const project = getProject(projectId)
        const tasks = harnessService.reorderPendingTasks(project, orderedTaskIds)
        notifyHarnessState(project)
        return { ok: true, value: tasks }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_SET_TASK_PRIORITY,
    async (_event, projectId: string, taskId: string, priority: PlanningPriority) => {
      try {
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
        return { ok: true, value: { task, workItem } }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_SET_TASK_AUTO_CONTINUE,
    async (_event, projectId: string, taskId: string, enabled: boolean) => {
      try {
        const project = getProject(projectId)
        const task = harnessService.setTaskAutoContinue(project, taskId, enabled)
        const linked = planningService
          .listWorkItems(projectId)
          .find((item) => item.linkedHarnessTaskId === taskId)
        const workItem = linked
          ? planningService.updateWorkItem(linked.id, { autoQueue: enabled })
          : null
        notifyHarnessState(project)
        return { ok: true, value: { task, workItem } }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_FORCE_END_SESSION,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const session = harnessService.forceEndSession(project, sessionId)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_GET_SESSION_DIFF,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const diff = await harnessService.getSessionDiff(project, sessionId)
        return { ok: true, value: diff }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_GET_SESSION_BRANCH_COMPARISON,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const comparison = await harnessService.getSessionBranchComparison(project, sessionId)
        return { ok: true, value: comparison }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_GET_WORKSPACE_COMPARISON,
    async (_event, projectId: string) => {
      try {
        return {
          ok: true,
          value: await harnessService.getWorkspaceComparison(getProject(projectId))
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.HARNESS_GET_PROJECT_DRIFT, async (_event, projectId: string) => {
    try {
      return {
        ok: true,
        value: await harnessService.getProjectDriftOverview(getProject(projectId))
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_CHECK_SESSION_DRIFT_CONFLICTS,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const result = await harnessService.checkSessionDriftConflicts(project, sessionId)
        return { ok: true, value: result }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.HARNESS_IMPORT_HUMAN_CHECKOUT, async (_event, projectId: string) => {
    try {
      return {
        ok: true,
        value: await harnessService.importHumanCheckoutIntoControl(getProject(projectId))
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_MERGE_SESSION_WORKSPACE,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const session = await harnessService.mergeSessionWorkspace(project, sessionId)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_DISCARD_SESSION_WORKSPACE,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const session = await harnessService.discardSessionWorkspace(project, sessionId)
        notifyHarnessState(project)
        return { ok: true, value: session }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_PREPARE_MERGE_REVIEW,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        return { ok: true, value: await harnessService.prepareMergeReview(project, sessionId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_FORCE_CLEAR_FILE,
    async (_event, projectId: string, relativePath: string) => {
      try {
        const project = getProject(projectId)
        const safeRelativePath = validateProjectRelativePath(project, relativePath)
        harnessService.forceClearFilePresence(project, safeRelativePath)
        notifyHarnessState(project)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GET_PROJECT_AUTO_DISPATCH_CONFIG,
    async (_event, projectId: string) => {
      try {
        const config = configStore.getProjectAutoDispatchConfig(projectId)
        return { ok: true, value: config }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PROJECT_AUTO_DISPATCH_CONFIG,
    async (_event, projectId: string, updates: Partial<ProjectAutoDispatchConfig>) => {
      try {
        const config = configStore.updateProjectAutoDispatchConfig(projectId, updates)
        const project = getProject(projectId)
        notifyHarnessState(project)
        return { ok: true, value: config }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_SET_TASK_HOLD,
    async (_event, projectId: string, taskId: string, hold: boolean) => {
      try {
        const project = getProject(projectId)
        const task = harnessService.setTaskHold(project, taskId, hold)
        notifyHarnessState(project)
        return { ok: true, value: task }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.HARNESS_GET_SESSION_TRANSCRIPT,
    async (_event, projectId: string, sessionId: string) => {
      try {
        const project = getProject(projectId)
        const live = await openCodeRunnerService?.getLiveTranscript(sessionId)
        if (live && live.length > 0) {
          return { ok: true, value: live }
        }
        const entries = harnessService.getSessionTranscript(project, sessionId)
        return { ok: true, value: entries }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- AI Chat ---
  ipcMain.handle(
    IPC_CHANNELS.SEND_MESSAGE,
    async (_event, conversationId: string, message: string, projectScope: string | null) => {
      try {
        if (projectScope) getProject(projectScope)
        if (!aiService) {
          const { AIService } = await import('./services/ai-service')
          aiService = new AIService(() => configStore.get(), database, mainWindow!)
        }
        await aiService.sendMessage(conversationId, message, projectScope)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_CONVERSATIONS, async () => {
    try {
      return { ok: true, value: database.getConversations() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_CONVERSATION, async (_event, id: string) => {
    try {
      return { ok: true, value: database.getConversation(id) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_CONVERSATION,
    async (_event, title?: string, projectId: string | null = null) => {
      try {
        if (projectId) getProject(projectId)
        if (!aiService) {
          const { AIService } = await import('./services/ai-service')
          aiService = new AIService(() => configStore.get(), database, mainWindow!)
        }
        const conv = await aiService.createConversation(title, projectId)
        return { ok: true, value: conv }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.SAVE_PROJECT_STATUS_NOTE,
    async (_event, projectId: string, content: string) => {
      try {
        const project = getProject(projectId)
        if (!projectNotesService) {
          const { ProjectNotesService } = await import('./services/project-notes-service')
          projectNotesService = new ProjectNotesService(dataDir)
        }
        const path = projectNotesService.saveStatusNote(project, content)
        // The latest approved response is also the project's visible current
        // status. The complete dated history remains in status.md.
        configStore.updateProject(projectId, { notes: content.trim() })
        return { ok: true, value: path }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.DELETE_CONVERSATION, async (_event, id: string) => {
    try {
      database.deleteConversation(id)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.TEST_AI_CONNECTION, async () => {
    try {
      if (!aiService) {
        const { AIService } = await import('./services/ai-service')
        aiService = new AIService(() => configStore.get(), database, mainWindow!)
      }
      const result = await aiService.testConnection()
      return { ok: true, value: result }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  // --- Scheduled AI improvement reviews ---
  ipcMain.handle(IPC_CHANNELS.GET_IMPROVEMENT_REVIEW, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: improvementReviewService.getReview(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.REFRESH_IMPROVEMENT_REVIEW, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      return { ok: true, value: await improvementReviewService.refresh(project, 'manual') }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.ANNOTATE_IMPROVEMENT_SUGGESTION,
    async (_event, projectId: string, suggestionId: string, annotation: string) => {
      try {
        getProject(projectId)
        return {
          ok: true,
          value: improvementReviewService.annotate(projectId, suggestionId, annotation)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.PREPARE_IMPROVEMENT_TASK_DRAFT,
    async (
      _event,
      projectId: string,
      suggestionId: string,
      taskName: string,
      taskDescription: string
    ) => {
      try {
        getProject(projectId)
        return {
          ok: true,
          value: improvementReviewService.prepareTaskDraft(
            projectId,
            suggestionId,
            taskName,
            taskDescription
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- AI Task Review ---
  ipcMain.handle(IPC_CHANNELS.TASK_REVIEW_GET, async (_event, workItemId: string) => {
    try {
      const item = planningService.getWorkItem(workItemId)
      return { ok: true, value: taskReviewService.getHistory(item.projectId, workItemId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.TASK_REVIEW_REFRESH,
    async (_event, projectId: string, workItemId: string) => {
      try {
        const project = getProject(projectId)
        const item = planningService.getWorkItem(workItemId)
        if (item.projectId !== projectId) throw new Error('Work item does not belong to this project')
        return { ok: true, value: await taskReviewService.refresh(project, item, 'manual') }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.TASK_REVIEW_ANNOTATE,
    async (_event, reviewId: string, workItemId: string, humanComment: string) => {
      try {
        const item = planningService.getWorkItem(workItemId)
        return {
          ok: true,
          value: taskReviewService.annotate(item.projectId, workItemId, reviewId, humanComment)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.TASK_REVIEW_ACCEPT,
    async (_event, reviewId: string, workItemId: string) => {
      try {
        const item = planningService.getWorkItem(workItemId)
        return { ok: true, value: taskReviewService.accept(item.projectId, workItemId, reviewId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.TASK_REVIEW_DISMISS,
    async (_event, reviewId: string, workItemId: string) => {
      try {
        const item = planningService.getWorkItem(workItemId)
        return { ok: true, value: taskReviewService.dismiss(item.projectId, workItemId, reviewId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.TASK_REVIEW_RESOLVE,
    async (_event, reviewId: string, workItemId: string, includeComment: boolean) => {
      try {
        const item = planningService.getWorkItem(workItemId)
        const project = getProject(item.projectId)
        const result = await taskReviewService.resolve(
          item.projectId,
          workItemId,
          reviewId,
          includeComment
        )
        const queued = queueWorkItemForHarness(project, result.createdWorkItem.id)
        notifyHarnessState(project)
        return { ok: true, value: { review: result.review, createdWorkItem: queued.workItem } }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- Planning ---
  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_GOALS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listGoals(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_PLANNING_GOAL,
    async (_event, projectId: string, input: CreatePlanningGoalInput) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.createGoal(projectId, input) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PLANNING_GOAL,
    async (_event, goalId: string, updates: UpdatePlanningGoalInput) => {
      try {
        return { ok: true, value: planningService.updateGoal(goalId, updates) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_MILESTONES, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listMilestones(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_PLANNING_MILESTONE,
    async (_event, projectId: string, input: CreatePlanningMilestoneInput) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.createMilestone(projectId, input) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PLANNING_MILESTONE,
    async (_event, milestoneId: string, updates: UpdatePlanningMilestoneInput) => {
      try {
        return { ok: true, value: planningService.updateMilestone(milestoneId, updates) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_WORK_ITEMS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listWorkItems(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GET_PLANNING_WORK_ITEM_METRICS,
    async (_event, workItemId: string) => {
      try {
        return { ok: true, value: planningService.getWorkItemMetrics(workItemId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )
  ipcMain.handle(
    IPC_CHANNELS.GET_PLANNING_STATUS_TRANSITIONS,
    async (_event, workItemId: string) => {
      try {
        return { ok: true, value: planningService.listStatusTransitions(workItemId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )
  ipcMain.handle(
    IPC_CHANNELS.GET_PLANNING_MILESTONE_METRICS,
    async (_event, milestoneId: string) => {
      try {
        return { ok: true, value: planningService.getMilestoneMetrics(milestoneId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )
  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_READINESS, async (_event, milestoneId: string) => {
    try {
      const milestone = configStore
        .get()
        .projects.flatMap((project) => planningService.listMilestones(project.id))
        .find((candidate) => candidate.id === milestoneId)
      if (!milestone) throw new Error('Milestone was not found')
      const items = planningService
        .listWorkItems(milestone.projectId)
        .filter((item) => item.milestoneId === milestoneId)
      const harness = harnessService.getState(getProject(milestone.projectId))
      const git = await gitReader.getState(
        milestone.projectId,
        getProject(milestone.projectId).path,
        configStore.get().git.maxCommitsToFetch
      )
      const metrics = new Map(
        items.map((item) => [item.id, planningService.getWorkItemMetrics(item.id)])
      )
      return {
        ok: true,
        value: buildReadinessReport(milestoneId, {
          items,
          metrics,
          reviewCount: harness.reviewSessions.length,
          pendingQuestionCount: harness.questions.filter(
            (question) => question.status === 'pending'
          ).length,
          gitDirty:
            git.workingTreeStatus.modified +
              git.workingTreeStatus.untracked +
              git.workingTreeStatus.staged >
            0,
          gitConflicted: git.workingTreeStatus.conflicted
        })
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_PROJECT_METRICS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.getProjectMetrics(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, input: CreatePlanningWorkItemInput) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.createWorkItem(projectId, input) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PLANNING_WORK_ITEM,
    async (_event, workItemId: string, updates: UpdatePlanningWorkItemInput) => {
      try {
        const workItem = planningService.updateWorkItem(workItemId, updates)
        if (updates.priority && workItem.linkedHarnessTaskId) {
          const project = getProject(workItem.projectId)
          const linkedTask = harnessService
            .getState(project)
            .taskQueue.find((task) => task.id === workItem.linkedHarnessTaskId)
          if (linkedTask && linkedTask.status !== 'cancelled') {
            harnessService.setTaskPriority(project, linkedTask.id, updates.priority, workItem.id)
            notifyHarnessState(project)
          }
        }
        // Eagerly re-evaluate the dispatch queue instead of waiting for the next
        // poll tick — a status flip to 'done' may unblock other plan tasks now.
        if (updates.status === 'done') {
          try {
            notifyHarnessState(getProject(workItem.projectId))
          } catch {
            // Project may not have active harness monitoring; dispatch still
            // gets picked up on the next poll tick.
          }
        }
        return { ok: true, value: workItem }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.DELETE_PLANNING_WORK_ITEM, async (_event, workItemId: string) => {
    try {
      const item = planningService.getWorkItem(workItemId)
      if (item.linkedHarnessTaskId) {
        const project = getProject(item.projectId)
        const linkedTask = harnessService
          .getState(project)
          .taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
        if (linkedTask && linkedTask.status !== 'cancelled') {
          throw new Error('Active or queued agent work cannot be deleted; cancel it first')
        }
        planningService.clearHarnessHandoff(item.projectId, item.id, item.linkedHarnessTaskId)
      }
      planningService.deleteWorkItem(workItemId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_DECISIONS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listDecisions(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_PLANNING_DECISION,
    async (_event, projectId: string, input: CreatePlanningDecisionInput) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.createDecision(projectId, input) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PLANNING_DECISION,
    async (_event, decisionId: string, updates: UpdatePlanningDecisionInput) => {
      try {
        return { ok: true, value: planningService.updateDecision(decisionId, updates) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.DELETE_PLANNING_DECISION, async (_event, decisionId: string) => {
    try {
      planningService.deleteDecision(decisionId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_WIP_LIMITS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.getWipLimits(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.SET_PLANNING_WIP_LIMIT,
    async (_event, projectId: string, status: PlanningWorkItemStatus, limit: number | null) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.setWipLimit(projectId, status, limit) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_PLANNING_BOARD_PRESETS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listBoardPresets(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CREATE_PLANNING_BOARD_PRESET,
    async (_event, projectId: string, input: CreatePlanningBoardPresetInput) => {
      try {
        getProject(projectId)
        return { ok: true, value: planningService.createBoardPreset(projectId, input) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PLANNING_BOARD_PRESET,
    async (_event, presetId: string, updates: UpdatePlanningBoardPresetInput) => {
      try {
        return { ok: true, value: planningService.updateBoardPreset(presetId, updates) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.DELETE_PLANNING_BOARD_PRESET, async (_event, presetId: string) => {
    try {
      planningService.deleteBoardPreset(presetId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.QUEUE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, workItemId: string) => {
      try {
        const project = getProject(projectId)
        const result = queueWorkItemForHarness(project, workItemId)
        notifyHarnessState(project)
        return { ok: true, value: result }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GET_PLANNING_AGENT_HANDOFF,
    async (_event, projectId: string, workItemId: string) => {
      try {
        const project = getProject(projectId)
        const item = planningService.getWorkItem(workItemId)
        if (item.projectId !== projectId)
          throw new Error('Planning work item belongs to another project')
        if (item.origin === 'ai-approved') {
          assertDestinationProjectOutput({
            title: item.title,
            description: item.description,
            acceptanceCriteria: item.acceptanceCriteria
          })
        }
        if (!item.linkedHarnessTaskId)
          throw new Error('Queue this work item before copying an agent handoff')
        const task = harnessService
          .getState(project)
          .taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
        if (!task || task.status === 'cancelled')
          throw new Error('The linked harness task is not available')
        if (task.status !== 'pending' || task.reservedBy || task.claimedBy)
          throw new Error('The linked task has already been assigned to an agent')
        return {
          ok: true,
          value: formatPlanningAgentHandoff(project, item, task, configStore.get().harness.port)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.BREAK_DOWN_PLANNING_GOAL,
    async (_event, projectId: string, goalId: string) => {
      try {
        const project = getProject(projectId)
        const goal = planningService.getGoal(goalId)
        if (goal.projectId !== projectId)
          throw new Error('Planning goal belongs to another project')
        return {
          ok: true,
          value: await aiPlanningService.breakDownGoal(
            projectId,
            project.name,
            goal,
            planningService.listWorkItems(projectId)
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.APPROVE_AI_PLANNING_DRAFT,
    async (
      _event,
      projectId: string,
      goalId: string,
      suggestions: AIPlanningSuggestionApproval[]
    ) => {
      try {
        getProject(projectId)
        const goal = planningService.getGoal(goalId)
        if (goal.projectId !== projectId)
          throw new Error('Planning goal belongs to another project')
        if (!Array.isArray(suggestions) || suggestions.length === 0) {
          throw new Error('Select at least one AI suggestion')
        }
        assertDestinationProjectOutput(suggestions)
        const draft = aiPlanningService.getDraft(projectId, goalId)
        const indices = suggestions.map((suggestion) => suggestion.suggestionIndex)
        if (
          indices.length > draft.suggestions.length ||
          new Set(indices).size !== indices.length ||
          indices.some(
            (index) => !Number.isInteger(index) || index < 0 || index >= draft.suggestions.length
          )
        ) {
          throw new Error('Invalid AI planning suggestion selection')
        }
        return {
          ok: true,
          value: planningService.createAIApprovedWorkItems(
            projectId,
            suggestions.map((suggestion) => {
              return {
                title: suggestion.title,
                description: suggestion.description,
                priority: suggestion.priority,
                acceptanceCriteria: suggestion.acceptanceCriteria,
                labels: ['ai-draft']
              }
            })
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GENERATE_AI_NEXT_TASKS, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      const windowDays = 14
      const since = Date.now() - windowDays * 24 * 60 * 60 * 1000
      const goals = planningService.listGoals(projectId).slice(0, 25)
      const milestones = planningService.listMilestones(projectId).slice(0, 25)
      const workItems = planningService
        .listWorkItems(projectId)
        .filter(
          (item) =>
            item.origin !== 'ai-approved' ||
            !containsNexusSelfManagement({
              title: item.title,
              description: item.description,
              acceptanceCriteria: item.acceptanceCriteria
            })
        )
        .slice(0, 100)
      const watchEvents = database.getRecentEvents({ projectId, since, limit: 50 })
      const gitCommits = database
        .getGitEvents(projectId, 40)
        .filter((commit) => Date.parse(commit.date) >= since)
        .slice(0, 20)
      const harnessEvents = database
        .getHarnessEvents(projectId, 80)
        .filter((event) => event.timestamp >= since)
        .slice(0, 40)
      const agentConversations = database.getAgentConversations(projectId, 12)
      const watchStats = database.getEventStats(projectId, windowDays * 24 * 60 * 60 * 1000)
      return {
        ok: true,
        value: await aiPlanningService.generateNextTasks(
          projectId,
          project.name,
          {
            planningGoals: goals.map(({ id, title, outcome, status }) => ({
              id,
              title,
              outcome: outcome.slice(0, 1200),
              status
            })),
            planningMilestones: milestones.map(
              ({ id, name, outcome, status, targetDate, successCriteria }) => ({
                id,
                name,
                outcome: outcome.slice(0, 1200),
                status,
                targetDate,
                successCriteria: successCriteria.slice(0, 10)
              })
            ),
            planningWorkItems: workItems.map(
              ({
                id,
                title,
                description,
                status,
                priority,
                labels,
                acceptanceCriteria,
                milestoneId,
                updatedAt
              }) => ({
                id,
                title,
                description: description.slice(0, 800),
                status,
                priority,
                labels: labels.slice(0, 10),
                acceptanceCriteria: acceptanceCriteria.slice(0, 10),
                milestoneId,
                updatedAt
              })
            ),
            recentWatchEvents: watchEvents.map(({ timestamp, type, relativePath, category }) => ({
              timestamp,
              type,
              relativePath: relativePath.slice(0, 500),
              category
            })),
            recentGitCommits: gitCommits.map(
              ({ abbreviatedHash, message, date, filesChanged, insertions, deletions }) => ({
                abbreviatedHash,
                message: message.slice(0, 500),
                date,
                filesChanged,
                insertions,
                deletions
              })
            ),
            recentHarnessEvents: harnessEvents.map((event) => ({
              timestamp: event.timestamp,
              eventType: event.event_type,
              agentTitle: event.agent_title.slice(0, 200),
              details: event.details.slice(0, 500)
            })),
            importedAgentConversations: agentConversations.map((conversation) => ({
              provider: conversation.provider,
              title: conversation.title,
              source: conversation.sourceFile,
              excerpt: conversation.content.slice(0, 3_000)
            })),
            watchStats: {
              totalEvents: watchStats.totalEvents,
              eventsByCategory: watchStats.eventsByCategory,
              eventsByType: watchStats.eventsByType,
              hotFiles: watchStats.hotFiles.map(({ path, count }) => ({
                path: path.slice(0, 500),
                count
              }))
            }
          },
          {
            goals: goals.length,
            milestones: milestones.length,
            workItems: workItems.length,
            watchEvents: watchEvents.length,
            gitCommits: gitCommits.length,
            harnessEvents: harnessEvents.length,
            windowDays
          }
        )
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.APPROVE_AI_NEXT_TASKS,
    async (_event, projectId: string, draftId: string, suggestions: AINextTaskApproval[]) => {
      try {
        getProject(projectId)
        if (!Array.isArray(suggestions) || suggestions.length === 0) {
          throw new Error('Select at least one AI next-task suggestion')
        }
        assertDestinationProjectOutput(suggestions)
        const draft = aiPlanningService.getNextTasksDraft(projectId, draftId)
        const indices = suggestions.map((suggestion) => suggestion.suggestionIndex)
        if (
          suggestions.length > 5 ||
          new Set(indices).size !== indices.length ||
          indices.some(
            (index) => !Number.isInteger(index) || index < 0 || index >= draft.suggestions.length
          )
        ) {
          throw new Error('Invalid AI next-task suggestion selection')
        }
        if (suggestions.some(({ status }) => status !== 'backlog' && status !== 'ready')) {
          throw new Error('AI next tasks must be approved to Backlog or Ready')
        }
        const approvalLabel = `ai-next:${draft.draftId}`
        const existingApproval = planningService
          .listWorkItems(projectId)
          .filter((item) => item.labels.includes(approvalLabel))
        if (existingApproval.length > 0) {
          return { ok: true, value: existingApproval }
        }
        return {
          ok: true,
          value: planningService.createAIApprovedWorkItems(
            projectId,
            suggestions.map((suggestion) => ({
              title: suggestion.title,
              description: suggestion.description,
              priority: suggestion.priority,
              acceptanceCriteria: suggestion.acceptanceCriteria,
              milestoneId: suggestion.milestoneId,
              status: suggestion.status,
              labels: ['ai-next-five', approvalLabel]
            }))
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GENERATE_AI_PROJECT_BRIEF, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      const goals = planningService.listGoals(projectId)
      const milestones = planningService.listMilestones(projectId)
      const workItems = planningService.listWorkItems(projectId)
      const harness = harnessService.getState(project)
      const knowledge = database
        .getProjectKnowledge(projectId)
        .filter((item) => item.status !== 'rejected')
      const agentConversations = database.getAgentConversations(projectId, 12)
      return {
        ok: true,
        value: await aiPlanningService.generateProjectBrief(projectId, project.name, {
          goals: goals.slice(0, 25).map(({ title, outcome, status }) => ({
            title,
            outcome,
            status
          })),
          milestones: milestones.slice(0, 25).map(({ name, outcome, status, targetDate }) => ({
            name,
            outcome,
            status,
            targetDate
          })),
          workItems: workItems.slice(0, 100).map(({ title, status, priority, targetDate }) => ({
            title,
            status,
            priority,
            targetDate
          })),
          execution: {
            activeSessions: harness.activeSessions.length,
            workspacesAwaitingReview: harness.reviewSessions.length,
            pendingTasks: harness.taskQueue.filter((task) => task.status === 'pending').length,
            unansweredQuestions: harness.questions.filter(
              (question) => question.status === 'pending'
            ).length,
            workspaceCapacity: harness.workspaceCapacity
          },
          indexedDocuments: knowledge.slice(0, 40).map((item) => ({
            source: item.relativePath,
            reviewStatus: item.status,
            humanFeedback: item.feedback,
            excerpt: item.content.slice(0, 2500)
          })),
          importedAgentConversations: agentConversations.map((conversation) => ({
            provider: conversation.provider,
            title: conversation.title,
            source: conversation.sourceFile,
            excerpt: conversation.content.slice(0, 3_000)
          }))
        })
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_AI_PROJECT_BRIEF, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: aiPlanningService.getProjectBrief(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.REVIEW_AI_PROJECT_BRIEF_ACTION,
    async (
      _event,
      projectId: string,
      actionId: string,
      reviewStatus: 'approved' | 'rejected',
      reviewNotes: string
    ) => {
      try {
        getProject(projectId)
        if (reviewStatus !== 'approved' && reviewStatus !== 'rejected')
          throw new Error('Invalid review status')
        return {
          ok: true,
          value: aiPlanningService.updateProjectBriefActionReview(
            projectId,
            actionId,
            reviewStatus,
            reviewNotes
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.REGENERATE_AI_PROJECT_BRIEF_ACTION,
    async (_event, projectId: string, actionId: string, reviewNotes: string) => {
      try {
        const project = getProject(projectId)
        return {
          ok: true,
          value: await aiPlanningService.regenerateProjectBriefAction(
            projectId,
            project.name,
            actionId,
            reviewNotes
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.RECORD_AI_PROJECT_BRIEF_ACTION_CREATION,
    async (
      _event,
      projectId: string,
      actionId: string,
      type: 'goal' | 'milestone' | 'work-item',
      recordId: string
    ) => {
      try {
        getProject(projectId)
        const recordProjectId =
          type === 'goal'
            ? planningService.getGoal(recordId).projectId
            : type === 'milestone'
              ? planningService.listMilestones(projectId).find((item) => item.id === recordId)
                  ?.projectId
              : planningService.getWorkItem(recordId).projectId
        if (recordProjectId !== projectId) throw new Error('Created planning record was not found')
        return {
          ok: true,
          value: aiPlanningService.recordProjectBriefActionCreation(
            projectId,
            actionId,
            type,
            recordId
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.UNDO_AI_PROJECT_BRIEF_ACTION_CREATION,
    async (_event, projectId: string, actionId: string) => {
      try {
        const project = getProject(projectId)
        const brief = aiPlanningService.getProjectBrief(projectId)
        const action = brief?.nextActions.find((candidate) => candidate.id === actionId)
        if (!action?.creation) throw new Error('This recommendation has not been created')
        const { type, recordId } = action.creation
        if (type === 'goal') {
          if (planningService.getGoal(recordId).projectId !== projectId)
            throw new Error('Created goal was not found')
          planningService.deleteGoal(recordId)
        } else if (type === 'milestone') {
          const milestone = planningService
            .listMilestones(projectId)
            .find((candidate) => candidate.id === recordId)
          if (!milestone) throw new Error('Created milestone was not found')
          planningService.deleteMilestone(recordId)
        } else {
          const item = planningService.getWorkItem(recordId)
          if (item.projectId !== projectId) throw new Error('Created task was not found')
          if (item.linkedHarnessTaskId) {
            const linkedTask = harnessService
              .getState(project)
              .taskQueue.find((task) => task.id === item.linkedHarnessTaskId)
            if (linkedTask && linkedTask.status !== 'cancelled') {
              harnessService.cancelTask(project, linkedTask.id, item.id)
              notifyHarnessState(project)
            }
            planningService.clearHarnessHandoff(projectId, item.id, item.linkedHarnessTaskId)
          }
          planningService.deleteWorkItem(recordId)
        }
        return {
          ok: true,
          value: aiPlanningService.clearProjectBriefActionCreation(projectId, actionId)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      const documents = database.getProjectKnowledge(projectId)
      return {
        ok: true,
        value: {
          documents,
          folders: database.getProjectKnowledgeFolders(projectId),
          lastScanAt: documents.length
            ? Math.max(...documents.map((item) => item.indexedAt))
            : null,
          summary: aiPlanningService.getProjectBrief(projectId)
        }
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.ADD_PROJECT_KNOWLEDGE_FOLDER, async (_event, projectId: string) => {
    try {
      const project = getProject(projectId)
      const result = await dialog.showOpenDialog(mainWindow!, {
        defaultPath: project.path,
        properties: ['openDirectory'],
        title: 'Add document folder'
      })
      if (result.canceled || !result.filePaths[0]) return { ok: true, value: null }
      const folderPath = fs.realpathSync.native(result.filePaths[0])
      if (!isWithinRoot(folderPath, project.path))
        throw new Error('Document folders must be inside the watched project.')
      database.addProjectKnowledgeFolder(projectId, folderPath)
      return { ok: true, value: await projectKnowledgeService.scan(project) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.REMOVE_PROJECT_KNOWLEDGE_FOLDER,
    async (_event, projectId: string, folderPath: string) => {
      try {
        getProject(projectId)
        const folder = database
          .getProjectKnowledgeFolders(projectId)
          .find((candidate) => candidate.path === folderPath)
        if (!folder) throw new Error('Document folder not found')
        database.removeProjectKnowledgeFolder(projectId, folder.path)
        await projectKnowledgeService.scan(getProject(projectId))
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.CLEAR_PROJECT_KNOWLEDGE, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      database.clearProjectKnowledge(projectId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PROJECT_KNOWLEDGE,
    async (
      _event,
      projectId: string,
      documentId: string,
      updates: {
        status?: 'accepted' | 'needs-review' | 'rejected'
        feedback?: string
        content?: string
      }
    ) => {
      try {
        getProject(projectId)
        return { ok: true, value: database.updateProjectKnowledge(projectId, documentId, updates) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GENERATE_KNOWLEDGE_PROMPT,
    async (_event, projectId: string, documentId: string) => {
      try {
        const project = getProject(projectId)
        const item = database
          .getProjectKnowledge(projectId)
          .find((candidate) => candidate.id === documentId)
        if (!item) throw new Error('Knowledge document not found')
        const prompt = [
          `Project: ${project.name}`,
          `Source: ${item.relativePath}`,
          `Review status: ${item.status}`,
          item.feedback ? `Nexus review feedback: ${item.feedback}` : '',
          'Engineering task:',
          `Review and implement the validated intent below. Treat rejected claims as explicitly out of scope.`,
          item.content
        ]
          .filter(Boolean)
          .join('\n\n')
        return { ok: true, value: prompt }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.REGENERATE_PROJECT_KNOWLEDGE,
    async (_event, projectId: string, documentId: string, instruction: string) => {
      try {
        getProject(projectId)
        const item = database
          .getProjectKnowledge(projectId)
          .find((candidate) => candidate.id === documentId)
        if (!item) throw new Error('Knowledge document not found')
        const content = await aiPlanningService.regenerateKnowledge(item.content, instruction)
        return {
          ok: true,
          value: database.updateProjectKnowledge(projectId, documentId, {
            content,
            feedback: instruction,
            status: 'needs-review'
          })
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE_IGNORES, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: database.getProjectKnowledgeIgnores(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.IGNORE_PROJECT_KNOWLEDGE_FILE,
    async (_event, projectId: string, documentId: string) => {
      try {
        getProject(projectId)
        return { ok: true, value: database.ignoreProjectKnowledgeFile(projectId, documentId) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.RESTORE_PROJECT_KNOWLEDGE_FILE,
    async (_event, projectId: string, relativePath: string) => {
      try {
        const project = getProject(projectId)
        validateProjectRelativePath(project, relativePath)
        database.restoreProjectKnowledgeFile(projectId, relativePath)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.GET_AGENT_CONVERSATIONS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      const sources = database.getAgentConversationSources(projectId)
      const conversations = database.getAgentConversations(projectId)
      return {
        ok: true,
        value: {
          sources,
          conversations,
          lastImportedAt: sources.reduce<number | null>(
            (latest, source) =>
              source.lastImportedAt && (!latest || source.lastImportedAt > latest)
                ? source.lastImportedAt
                : latest,
            null
          ),
          latestReport: database.getAgentConversationReport(projectId),
          reportHistory: database.getAgentConversationReportHistory(projectId)
        }
      }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.ADD_AGENT_CONVERSATION_SOURCE, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      const result = await dialog.showOpenDialog(mainWindow!, {
        defaultPath: app.getPath('home'),
        properties: ['openDirectory'],
        title: 'Add agent conversation folder'
      })
      if (result.canceled || !result.filePaths[0]) return { ok: true, value: null }
      const folderPath = fs.realpathSync.native(result.filePaths[0])
      database.addAgentConversationSource(projectId, folderPath)
      return { ok: true, value: await agentConversationService.scan(getProject(projectId)) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.REMOVE_AGENT_CONVERSATION_SOURCE,
    async (_event, projectId: string, folderPath: string) => {
      try {
        getProject(projectId)
        const source = database
          .getAgentConversationSources(projectId)
          .find((candidate) => candidate.path === folderPath)
        if (!source) throw new Error('Agent conversation folder not found')
        database.removeAgentConversationSource(projectId, source.path)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.IMPORT_AGENT_CONVERSATIONS, async (_event, projectId: string) => {
    try {
      return { ok: true, value: await agentConversationService.scan(getProject(projectId)) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GENERATE_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string) => {
      try {
        getProject(projectId)
        const report = await aiPlanningService.generateAgentConversationReport(
          projectId,
          database.getAgentConversations(projectId)
        )
        return { ok: true, value: database.saveAgentConversationReport(report) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DELETE_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string) => {
      try {
        getProject(projectId)
        database.deleteAgentConversationReport(projectId, reportId)
        return { ok: true, value: undefined }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EXPORT_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string) => {
      try {
        const project = getProject(projectId)
        const entry = database
          .getAgentConversationReportHistory(projectId)
          .find((candidate) => candidate.report.reportId === reportId)
        if (!entry) throw new Error('Conversation report was not found for this project')
        const saveResult = await dialog.showSaveDialog(mainWindow!, {
          title: 'Export Agent Conversation Report',
          defaultPath: `nexus-agent-report-${project.name.replace(/[^a-z0-9_-]+/gi, '-')}.md`,
          filters: [{ name: 'Markdown', extensions: ['md'] }]
        })
        if (saveResult.canceled || !saveResult.filePath) {
          return { ok: true, value: '' }
        }
        fs.writeFileSync(
          saveResult.filePath,
          formatAgentConversationReportMarkdown(entry.report, entry.annotations, project.name),
          'utf8'
        )
        return { ok: true, value: saveResult.filePath }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.ANNOTATE_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string, annotation: string) => {
      try {
        getProject(projectId)
        const report = database
          .getAgentConversationReportHistory(projectId)
          .find((entry) => entry.report.reportId === reportId)?.report
        if (!report) throw new Error('Conversation report was not found for this project')
        const aiResponse = await aiPlanningService.annotateAgentConversationReport(
          projectId,
          report,
          annotation
        )
        return {
          ok: true,
          value: database.saveAgentConversationReportAnnotation(
            projectId,
            reportId,
            annotation.trim().slice(0, 8_000),
            aiResponse
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.IMPROVE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, workItemId: string) => {
      try {
        const project = getProject(projectId)
        const item = planningService.getWorkItem(workItemId)
        if (item.projectId !== projectId) {
          throw new Error('Planning work item belongs to another project')
        }
        return {
          ok: true,
          value: await aiPlanningService.improveWorkItem(
            projectId,
            project.name,
            item,
            planningService.listWorkItems(projectId)
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DRAFT_AI_DECISION,
    async (_event, projectId: string, workItemId?: string) => {
      try {
        const project = getProject(projectId)
        const windowDays = 14
        const since = Date.now() - windowDays * 24 * 60 * 60 * 1000
        const goals = planningService.listGoals(projectId).slice(0, 15)
        const milestones = planningService.listMilestones(projectId).slice(0, 15)
        const workItems = planningService.listWorkItems(projectId).slice(0, 50)
        const decisions = planningService.listDecisions(projectId).slice(0, 20)
        const watchStats = database.getEventStats(projectId, windowDays * 24 * 60 * 60 * 1000)
        const gitCommits = database
          .getGitEvents(projectId, 30)
          .filter((commit) => Date.parse(commit.date) >= since)
          .slice(0, 15)
        const targetWorkItem = workItemId ? planningService.getWorkItem(workItemId) : null
        if (targetWorkItem && targetWorkItem.projectId !== projectId) {
          throw new Error('Planning work item belongs to another project')
        }
        const evidence = {
          projectName: project.name,
          projectNotes: project.notes || '',
          targetWorkItem: targetWorkItem
            ? {
                id: targetWorkItem.id,
                title: targetWorkItem.title,
                description: targetWorkItem.description,
                status: targetWorkItem.status,
                priority: targetWorkItem.priority,
                acceptanceCriteria: targetWorkItem.acceptanceCriteria
              }
            : null,
          existingDecisions: decisions.map((d) => ({
            id: d.id,
            title: d.title,
            decision: d.decision,
            date: d.date
          })),
          planningSummary: {
            goals: goals.map((g) => ({ id: g.id, title: g.title, outcome: g.outcome })),
            milestones: milestones.map((m) => ({ id: m.id, name: m.name, outcome: m.outcome })),
            recentWorkItems: workItems.map((w) => ({
              id: w.id,
              title: w.title,
              status: w.status,
              priority: w.priority
            }))
          },
          recentActivity: {
            fileChanges: watchStats.totalEvents,
            recentCommits: gitCommits.map((c) => ({
              hash: c.abbreviatedHash,
              message: c.message
            }))
          }
        }
        return {
          ok: true,
          value: await aiPlanningService.draftDecision(projectId, project.name, evidence)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.APPROVE_AI_DECISION,
    async (_event, projectId: string, draftId: string, approval: AIDecisionApproval) => {
      try {
        getProject(projectId)
        const draft = aiPlanningService.getDecisionDraft(projectId, draftId)
        if (draft.projectId !== projectId) {
          throw new Error('AI decision draft belongs to another project')
        }
        assertDestinationProjectOutput({
          title: approval.title,
          context: approval.context,
          decision: approval.decision,
          alternativesConsidered: approval.alternativesConsidered,
          consequences: approval.consequences
        })
        const decision = planningService.createDecision(projectId, approval, 'ai-approved')
        return { ok: true, value: decision }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- Agent Plan & Split workflow ---

  ipcMain.handle(
    IPC_CHANNELS.GENERATE_AI_MASTER_PLAN,
    async (_event, projectId: string, goalId: string) => {
      try {
        const project = getProject(projectId)
        const goal = planningService.getGoal(goalId)
        if (goal.projectId !== projectId)
          throw new Error('Planning goal belongs to another project')
        return {
          ok: true,
          value: await aiPlanningService.draftMasterPlan(
            projectId,
            project.name,
            goal,
            planningService.listWorkItems(projectId)
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.APPROVE_AI_MASTER_PLAN,
    async (
      _event,
      projectId: string,
      goalId: string,
      draftId: string,
      approval: AIMasterPlanApproval
    ) => {
      try {
        getProject(projectId)
        const draft = aiPlanningService.getMasterPlanDraft(projectId, draftId)
        if (draft.goalId !== goalId) throw new Error('AI master plan draft belongs to another goal')
        const includedPhases = approval.phases.filter((phase) => phase.included)
        if (includedPhases.length === 0) throw new Error('Approve at least one phase')
        assertDestinationProjectOutput({
          summary: approval.summary,
          phases: includedPhases
        })
        return {
          ok: true,
          value: {
            ...draft,
            summary: approval.summary,
            auditFindings: approval.auditFindings,
            nonNegotiableRules: approval.nonNegotiableRules,
            phases: includedPhases.map(({ code, name, objective }) => ({ code, name, objective }))
          }
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GENERATE_AI_TASK_SPLIT,
    async (_event, projectId: string, goalId: string, masterPlanDraftId: string) => {
      try {
        const project = getProject(projectId)
        const masterPlan = aiPlanningService.getMasterPlanDraft(projectId, masterPlanDraftId)
        if (masterPlan.goalId !== goalId)
          throw new Error('AI master plan draft belongs to another goal')
        return {
          ok: true,
          value: await aiPlanningService.draftTaskSplit(
            projectId,
            project.name,
            goalId,
            masterPlanDraftId,
            masterPlan.summary,
            masterPlan.nonNegotiableRules,
            masterPlan.phases
          )
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CREATE_AGENT_PLAN_TASKS,
    async (
      _event,
      projectId: string,
      goalId: string,
      taskSplitDraftId: string,
      milestoneId: string | null,
      approval: AITaskSplitApproval
    ) => {
      try {
        const project = getProject(projectId)
        const draft = aiPlanningService.getTaskSplitDraft(projectId, taskSplitDraftId)
        if (draft.goalId !== goalId) throw new Error('AI task split draft belongs to another goal')
        assertDestinationProjectOutput({
          nodes: approval.nodes.filter((node) => node.included)
        })

        const includedCodes = new Set(
          approval.nodes.filter((node) => node.included).map((node) => node.code)
        )
        const editByCode = new Map(approval.nodes.map((node) => [node.code, node]))

        const applyApproval = (node: AIPlanTaskNode): AIPlanTaskNode | null => {
          if (!includedCodes.has(node.code)) return null
          const edit = editByCode.get(node.code)
          const subtasks = node.subtasks
            .map((child) => applyApproval(child))
            .filter((child): child is AIPlanTaskNode => child !== null)
          return {
            ...node,
            title: edit?.title ?? node.title,
            context: edit?.context ?? node.context,
            task: edit?.task ?? node.task,
            constraints: edit?.constraints ?? node.constraints,
            acceptanceCriteria: edit?.acceptanceCriteria ?? node.acceptanceCriteria,
            outOfScope: edit?.outOfScope ?? node.outOfScope,
            // A relies-on reference to a rejected (unchecked) node is dropped, not created dangling.
            reliesOn: (edit?.reliesOn ?? node.reliesOn).filter((code) => includedCodes.has(code)),
            priority: edit?.priority ?? node.priority,
            subtasks
          }
        }

        const phases = draft.phases
          .map((phase) => ({
            code: phase.code,
            name: phase.name,
            tasks: phase.tasks
              .map((task) => applyApproval(task))
              .filter((task): task is AIPlanTaskNode => task !== null)
          }))
          .filter((phase) => phase.tasks.length > 0)

        const created = planningService.createAgentPlanTasks(
          projectId,
          milestoneId,
          phases,
          `ai-plan-split:${taskSplitDraftId}`
        )

        // Queue every leaf node (no children) whose dependencies are already
        // satisfied. Parent/container nodes are never queued directly.
        for (const item of created) {
          if (item.status !== 'ready' || item.linkedHarnessTaskId) continue
          if (!planningService.isWorkItemEligibleForDispatch(projectId, item.id)) continue
          try {
            const handedOff = planningService.prepareHarnessHandoff(projectId, item.id)
            const taskId = handedOff.linkedHarnessTaskId
            if (!taskId) continue
            harnessService.addTask(
              project,
              handedOff.title,
              formatPlanningTaskDetails(handedOff),
              taskId,
              handedOff.priority,
              handedOff.id,
              handedOff.autoQueue
            )
          } catch (error) {
            console.error(`Failed to auto-queue agent plan task ${item.id}:`, error)
          }
        }
        notifyHarnessState(project)

        return {
          ok: true,
          value: created.map((item) => planningService.getWorkItem(item.id))
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.LIST_OPEN_BLOCKERS, async (_event, projectId: string) => {
    try {
      getProject(projectId)
      return { ok: true, value: planningService.listOpenBlockers(projectId) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.REPORT_BLOCKER,
    async (_event, workItemId: string, description: string, resolutionOptions: string[]) => {
      try {
        return {
          ok: true,
          value: planningService.reportBlocker(workItemId, description, 'human', resolutionOptions)
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.RESOLVE_BLOCKER,
    async (_event, blockerId: string, choice: string, note: string) => {
      try {
        const blocker = planningService.resolveBlocker(blockerId, choice, note, 'human')
        const item = planningService.getWorkItem(blocker.workItemId)
        try {
          notifyHarnessState(getProject(item.projectId))
        } catch {
          // Project may not have active harness monitoring; dispatch still
          // gets picked up on the next poll tick.
        }
        return { ok: true, value: blocker }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.REVIEW_TASK_STATUS,
    async (_event, projectId: string, workItemIds: string[]) => {
      try {
        const project = getProject(projectId)
        if (!Array.isArray(workItemIds) || workItemIds.length === 0) {
          throw new Error('Select at least one work item to review')
        }
        const items = workItemIds.slice(0, 20).map((workItemId) => {
          const item = planningService.getWorkItem(workItemId)
          if (item.projectId !== projectId)
            throw new Error('Planning work item belongs to another project')
          let sessionEvidence = ''
          if (item.linkedHarnessTaskId) {
            const task = harnessService
              .getState(project)
              .taskQueue.find((candidate) => candidate.id === item.linkedHarnessTaskId)
            const sessionId = task?.claimedBy
            if (sessionId) {
              try {
                sessionEvidence = harnessService
                  .getSessionTranscript(project, sessionId)
                  .map((entry) => `[${entry.role}] ${entry.content}`)
                  .join('\n')
                  .slice(0, 12000)
              } catch {
                sessionEvidence = ''
              }
            }
          }
          const blockers = planningService
            .listBlockersForWorkItem(workItemId)
            .map((blocker) => `${blocker.status}: ${blocker.description}`)
          return {
            workItemId: item.id,
            title: item.title,
            status: item.status,
            verificationStatus: item.verificationStatus,
            sessionEvidence,
            blockers
          }
        })
        return { ok: true, value: await aiPlanningService.reviewTaskStatus(projectId, items) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.ACCEPT_TASK_STATUS_REVIEW,
    async (
      _event,
      workItemId: string,
      verificationStatus: PlanningVerificationStatus,
      verificationNotes: string
    ) => {
      try {
        return {
          ok: true,
          value: planningService.updateVerification(workItemId, {
            verificationStatus,
            verifiedBy: 'ai-review',
            verificationNotes
          })
        }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- Config ---
  ipcMain.handle(IPC_CHANNELS.GET_CONFIG, async () => {
    try {
      return { ok: true, value: configStore.get() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_CONFIG, async (_event, updates: NexusConfigUpdate) => {
    try {
      const config = configStore.update(updates)
      if (updates.harness) {
        for (const project of config.projects) {
          if (config.harness.enabled && project.enabled) startHarnessMonitoring(project)
          else harnessService.stopMonitoring(project.id)
        }
        if (config.harness.enabled) {
          harnessHttpServer.start(config.harness.port)
        } else {
          harnessHttpServer.stop()
        }
      }
      if (updates.projects) {
        for (const project of config.projects) {
          if (project.enabled) startProjectMonitoring(project)
          else stopProjectMonitoring(project.id)
        }
      }
      if (updates.ai || updates.projects) startImprovementReviews()
      return { ok: true, value: config }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  registerSystemHandlers({ configStore, database })
  registerCodeWorkspaceHandlers({
    assertWorkspaceRoot: assertCodeWorkspaceRoot,
    sendCommandOutput: (output) => {
      mainWindow?.webContents.send(IPC_CHANNELS.ON_CODE_COMMAND_OUTPUT, output)
    },
    notifyCommandFailure: (projectId, command, exitCode) => {
      const project = configStore.getProjects().find((item) => item.id === projectId)
      notificationService.notify(
        'build_failure',
        'Command failed',
        `"${command}" exited with code ${exitCode}${project ? ` — ${project.name}` : ''}`,
        projectId
      )
    }
  })
}

/**
 * A Code tab root is either the project's own checkout or one of that
 * project's harness-managed worktrees (session workspaces, merge-review
 * worktrees) under dataDir/harness/<projectId>. Anything else is rejected
 * before it reaches the filesystem.
 */
function assertCodeWorkspaceRoot(projectId: string, rootPath: string): void {
  const project = getProject(projectId)
  const harnessRoot = harnessService.getProjectWorkspaceRoot(projectId)
  if (!isWithinRoot(rootPath, project.path) && !isWithinRoot(rootPath, harnessRoot)) {
    throw new Error('Workspace root is not part of this project')
  }
}

function getProject(projectId: string): WatchedProject {
  const project = configStore.getProjects().find((item) => item.id === projectId)
  if (!project) throw new Error('Project not found')
  if (!project.enabled) throw new Error('Project is disabled')
  return project
}

/** Starts every runtime service that is permitted for an enabled project. */
function startProjectMonitoring(project: WatchedProject): void {
  if (!project.enabled) return
  const config = configStore.get()
  fileWatcher.startWatching(project, config.watcher.ignorePatterns, config.watcher.debounceMs)
  if (config.git.enabled) {
    void gitReader
      .startMonitoring(project, config.git.pollIntervalMs, (_projectId, commits) =>
        handleNewGitCommits(project, commits)
      )
      .then(() => syncProjectGitHistory(project))
      .catch((err) => console.error(`Git monitoring error for ${project.name}:`, err))
  }
  if (config.harness.enabled) startHarnessMonitoring(project)
}

/** Stops observation and scheduled work without deleting the project's stored history. */
function stopProjectMonitoring(projectId: string): void {
  fileWatcher.stopWatching(projectId)
  gitReader.stopMonitoring(projectId)
  harnessService.stopMonitoring(projectId)
  trackedHarnessSessions.delete(projectId)
}

function startHarnessMonitoring(project: WatchedProject): void {
  const harnessConfig = configStore.get().harness
  harnessService.startMonitoring(
    project,
    harnessConfig.pollIntervalMs,
    (projectId, state) => {
      notifyHarnessSessionChanges(project, state.activeSessions)
      mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
        projectId,
        field: 'harness',
        data: state
      })
      void dispatcherService?.evaluate(projectId).catch((err) => {
        console.error(`Auto-dispatcher evaluation failed for project ${projectId}:`, err)
      })
    },
    {
      reportIntervalMs: harnessConfig.reportIntervalMs,
      staleSessionThresholdMs: harnessConfig.staleSessionThresholdMs,
      reportRetentionDays: harnessConfig.reportRetentionDays,
      maxToolCallsPerMinute: harnessConfig.maxToolCallsPerMinute
    }
  )
}

function validateProjectRelativePath(project: WatchedProject, relativePath: string): string {
  const safeRelativePath = normalizeRelativePath(relativePath)
  if (!isWatchedProject(resolve(project.path, safeRelativePath), [project.path])) {
    throw new Error('Path is outside the watched project')
  }
  return safeRelativePath
}

function handleNewGitCommits(project: WatchedProject, commits: GitCommit[]): void {
  for (const commit of commits) {
    database.insertGitEvent(project.id, { ...commit, branch: '' })
  }

  const threshold = configStore.get().notifications.largeChangesetThreshold
  for (const commit of commits) {
    if (commit.filesChanged >= threshold) {
      notificationService.notify(
        'large_changeset',
        'Large changeset detected',
        `${commit.filesChanged} files changed in "${commit.message.slice(0, 80)}" — ${project.name}`,
        project.id
      )
    }
  }

  mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
    projectId: project.id,
    field: 'git',
    data: null
  })
}

function notifyHarnessSessionChanges(
  project: WatchedProject,
  activeSessions: { id: string; title: string }[]
): void {
  const previous = trackedHarnessSessions.get(project.id) ?? new Map<string, string>()
  const current = new Map<string, string>()
  for (const session of activeSessions) {
    current.set(session.id, session.title)
    if (!previous.has(session.id)) {
      notificationService.notify(
        'agent_session_start',
        'Agent session started',
        `${session.title} — ${project.name}`,
        project.id
      )
    }
  }
  for (const [sessionId, title] of previous) {
    if (!current.has(sessionId)) {
      notificationService.notify(
        'agent_session_end',
        'Agent session ended',
        `${title} — ${project.name}`,
        project.id
      )
    }
  }
  trackedHarnessSessions.set(project.id, current)
}

function notifyHarnessState(project: WatchedProject): void {
  harnessService.refreshReport(project)
  mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
    projectId: project.id,
    field: 'harness',
    data: harnessService.getState(project)
  })
  void dispatcherService?.evaluate(project.id).catch((err) => {
    console.error(`Auto-dispatcher evaluation failed for project ${project.id}:`, err)
  })
}

/** Reserves a harness handoff for a planning work item and adds/reprioritizes its queue entry. */
function queueWorkItemForHarness(
  project: WatchedProject,
  workItemId: string
): { workItem: PlanningWorkItem; task: HarnessTask } {
  const sourceItem = planningService.getWorkItem(workItemId)
  if (sourceItem.origin === 'ai-approved') {
    assertDestinationProjectOutput({
      title: sourceItem.title,
      description: sourceItem.description,
      acceptanceCriteria: sourceItem.acceptanceCriteria
    })
  }
  const workItem = planningService.prepareHarnessHandoff(project.id, workItemId)
  const taskId = workItem.linkedHarnessTaskId
  if (!taskId) throw new Error('Planning work item handoff reservation failed')
  const existing = harnessService.getState(project).taskQueue.find((task) => task.id === taskId)
  if (existing?.status === 'cancelled') {
    throw new Error('Cancelled execution must return to Ready before it can be queued again')
  }
  const task = existing
    ? harnessService.setTaskPriority(project, existing.id, workItem.priority, workItem.id)
    : harnessService.addTask(
        project,
        workItem.title,
        formatPlanningTaskDetails(workItem),
        taskId,
        workItem.priority,
        workItem.id,
        workItem.autoQueue
      )
  return { workItem, task }
}

function formatPlanningTaskDetails(item: PlanningWorkItem): string {
  const sections = [item.description]
  if (item.acceptanceCriteria.length > 0) {
    sections.push(
      `Acceptance criteria:\n${item.acceptanceCriteria.map((criterion) => `- ${criterion}`).join('\n')}`
    )
  }
  if (item.targetDate) sections.push(`Target date: ${item.targetDate}`)
  sections.push(`Nexus planning work item: ${item.id}`)
  return sections.filter(Boolean).join('\n\n')
}

function formatPlanningAgentHandoff(
  project: WatchedProject,
  item: PlanningWorkItem,
  task: HarnessTask,
  port: number
): string {
  const baseUrl = `http://127.0.0.1:${port}/harness/${project.id}`
  return [
    'You are an external engineering agent connecting to the Nexus project harness.',
    `Base URL: ${baseUrl}`,
    `Authorization: Bearer ${project.harnessToken}`,
    '',
    'FIRST ACTION — REQUIRED BEFORE STARTING WORK:',
    'Run this command now:',
    `curl.exe -fsS -H "Authorization: Bearer ${project.harnessToken}" "${baseUrl}/help"`,
    '',
    'Do not inspect files or begin the task until that request succeeds. Follow the returned API contract.',
    'Create exactly one session with POST /session/start, save the returned session ID, then claim only the assigned task below using POST /tasks/:taskId/claim. Do not create another task.',
    '',
    `Assigned harness task ID: ${task.id}`,
    `Planning work item ID: ${item.id}`,
    `Title: ${task.title}`,
    `Priority: ${task.priority}`,
    `Saved execution scope:\n${task.details || 'No additional execution scope.'}`,
    '',
    'Work only in the isolated workspace returned by session/start. Use the harness question route if blocked. REQUIRED HANDOFF DOCUMENTATION: before reporting completion, update the appropriate project documentation with what you changed, verification performed, issues or risks found, work that remains incomplete, and clear instructions or context for the next agent. Commit that documentation with your work.',
    '',
    'REQUIRED COMPLETION REPORT: when you report completion through the session update route, always include a `report` field: `filesChanged` (the relative paths you changed) and `summary` (a short, plain-language paragraph — one or two sentences — of what you did). Write it in your own words as if reporting directly to the human who assigned this; it is shown to them labeled as your own report, not generated by Nexus.'
  ].join('\n')
}

function startImprovementReviews(): void {
  improvementReviewService.start(configStore.getProjects())
}

/**
 * Imports a bounded, read-only history when a project is first monitored.
 * Repeated syncs are safe because git_events is keyed by project and commit SHA.
 */
async function syncProjectGitHistory(project: WatchedProject): Promise<void> {
  const commits = await gitReader.getLog(project.id, 500)
  for (const commit of commits) {
    database.insertGitEvent(project.id, { ...commit, branch: '' })
  }
}

function startProjectKnowledgeScanning(): void {
  const scanAll = () => {
    for (const project of configStore.getProjects()) {
      if (!project.enabled) continue
      void projectKnowledgeService
        .scan(project)
        .catch((error) =>
          console.error(`Scheduled document scan failed for ${project.name}:`, error)
        )
      void agentConversationService
        .scan(project)
        .catch((error) =>
          console.error(`Scheduled conversation import failed for ${project.name}:`, error)
        )
    }
  }
  projectKnowledgeScanTimer = setInterval(scanAll, 15 * 60 * 1000)
}

// ─── App Lifecycle ──────────────────────────────────────────────────────────

app.whenReady().then(async () => {
  dataDir = process.env.NEXUS_USER_DATA || app.getPath('userData')
  fs.mkdirSync(dataDir, { recursive: true })
  app.setPath('userData', dataDir)

  configStore = new ConfigStore(join(dataDir, 'config.json'))
  const databasePath = join(dataDir, 'nexus.db')
  database = new EventDatabase(databasePath)
  planningService = new PlanningService(databasePath, () =>
    configStore.getProjects().map((project) => project.id)
  )
  aiPlanningService = new AIPlanningService(dataDir, () => configStore.get())
  projectKnowledgeService = new ProjectKnowledgeService(database)
  agentConversationService = new AgentConversationService(database, () => configStore.getProjects())
  fileWatcher = new FileWatcherService()
  gitReader = new GitReaderService()
  harnessService = new HarnessService(dataDir, database)
  openCodeRunnerService = new OpenCodeRunnerService(
    harnessService,
    () => configStore.get(),
    dataDir
  )
  dispatcherService = new DispatcherService(
    harnessService,
    openCodeRunnerService,
    planningService,
    configStore,
    (project) => notifyHarnessState(project)
  )
  const { ImprovementReviewService } = await import('./services/improvement-review-service')
  improvementReviewService = new ImprovementReviewService(
    dataDir,
    database,
    () => configStore.get(),
    (projectId) => {
      mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
        projectId,
        field: 'improvementReview',
        data: null
      })
    },
    (project) => {
      const harness = harnessService.getState(project)
      return {
        planning: {
          goals: planningService
            .listGoals(project.id)
            .map(({ id, title, outcome, status, updatedAt }) => ({
              id,
              title,
              outcome,
              status,
              updatedAt
            })),
          milestones: planningService
            .listMilestones(project.id)
            .map(({ id, name, outcome, status, targetDate, updatedAt }) => ({
              id,
              name,
              outcome,
              status,
              targetDate,
              updatedAt
            })),
          workItems: planningService
            .listWorkItems(project.id)
            .filter(
              (item) =>
                item.origin !== 'ai-approved' ||
                !containsNexusSelfManagement({
                  title: item.title,
                  description: item.description,
                  acceptanceCriteria: item.acceptanceCriteria
                })
            )
            .map(
              ({ id, title, description, status, priority, updatedAt, linkedHarnessTaskId }) => ({
                id,
                title,
                description,
                status,
                priority,
                updatedAt,
                linkedHarnessTaskId
              })
            )
        },
        // Knowledge excerpts quote the project's own files and are supplied
        // through the separate project-content callback below, so only a
        // review the user explicitly asked for can send them.
        knowledgeDocumentCount: database
          .getProjectKnowledge(project.id)
          .filter((item) => item.status !== 'rejected').length,
        execution: {
          activeSessions: harness.activeSessions.length,
          reviewSessions: harness.reviewSessions.length,
          queuedTasks: harness.taskQueue.filter((task) => task.status === 'pending').length,
          unansweredQuestions: harness.questions.filter((question) => question.status === 'pending')
            .length
        }
      }
    },
    (project) => ({
      knowledge: database
        .getProjectKnowledge(project.id)
        .filter((item) => item.status !== 'rejected')
        .map(({ relativePath, modifiedAt, status, feedback, content }) => ({
          relativePath,
          modifiedAt,
          status,
          feedback,
          excerpt: content.slice(0, 1500)
        }))
    })
  )
  const { TaskReviewService } = await import('./services/task-review-service')
  taskReviewService = new TaskReviewService(
    dataDir,
    database,
    planningService,
    harnessService,
    () => configStore.get(),
    (projectId) => {
      mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
        projectId,
        field: 'taskReview',
        data: null
      })
    }
  )
  harnessHttpServer = new HarnessHttpServer(
    () => configStore.getProjects(),
    harnessService,
    (project) => notifyHarnessState(project),
    dataDir,
    planningService
  )
  automationHttpServer = new AutomationHttpServer(
    () => configStore.getProjects(),
    dataDir,
    undefined,
    planningService,
    harnessService,
    (project) => notifyHarnessState(project),
    async (project): Promise<PlanningReadinessReport[]> => {
      const harness = harnessService.getState(project)
      const git = await gitReader.getState(
        project.id,
        project.path,
        configStore.get().git.maxCommitsToFetch
      )
      return planningService.listMilestones(project.id).map((milestone) => {
        const items = planningService
          .listWorkItems(project.id)
          .filter((item) => item.milestoneId === milestone.id)
        const metrics = new Map(
          items.map((item) => [item.id, planningService.getWorkItemMetrics(item.id)])
        )
        return buildReadinessReport(milestone.id, {
          items,
          metrics,
          reviewCount: harness.reviewSessions.length,
          pendingQuestionCount: harness.questions.filter(
            (question) => question.status === 'pending'
          ).length,
          gitDirty:
            git.workingTreeStatus.modified +
              git.workingTreeStatus.untracked +
              git.workingTreeStatus.staged >
            0,
          gitConflicted: git.workingTreeStatus.conflicted
        })
      })
    }
  )

  registerHandlers()
  mainWindow = createWindow()
  notificationService = new NotificationService(() => configStore.get(), mainWindow)
  startServices()
  startProjectKnowledgeScanning()

  if (isSmokeTest) {
    console.log('NEXUS_READY')
    setTimeout(() => app.quit(), 100)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  void stopServices().finally(() => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
})

app.on('before-quit', () => {
  if (projectKnowledgeScanTimer) clearInterval(projectKnowledgeScanTimer)
})
