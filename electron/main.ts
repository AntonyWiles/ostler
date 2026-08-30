import { app, BrowserWindow } from 'electron'
import { join, resolve } from 'path'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  AgentConversationReport,
  AgentConversationReportAnnotation,
  GitCommit,
  PlanningReadinessReport,
  PlanningWorkItem,
  HarnessTask,
  WatchedProject
} from '@shared/nexus-api'
import { ConfigStore } from './config-store'
import { EventDatabase } from './services/event-database'
import { FileWatcherService } from './services/file-watcher'
import { GitReaderService } from './services/git-reader'
import { HarnessService, normalizeRelativePath } from './services/harness-service'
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
import { ProjectRuntimeController } from './services/project-runtime-controller'
import { registerSystemHandlers } from './ipc/system-handlers'
import { registerCodeWorkspaceHandlers } from './ipc/code-workspace-handlers'
import { registerProjectHandlers } from './ipc/project-handlers'
import { registerHarnessHandlers } from './ipc/harness-handlers'
import { registerAiHandlers } from './ipc/ai-handlers'
import { registerPlanningHandlers } from './ipc/planning-handlers'
import { registerKnowledgeHandlers } from './ipc/knowledge-handlers'
import { registerPlanningWorkflowHandlers } from './ipc/planning-workflow-handlers'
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
let projectRuntimeController!: ProjectRuntimeController
let projectKnowledgeScanTimer: ReturnType<typeof setInterval> | null = null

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

  // Start every per-project runtime through the same lifecycle path used by IPC updates.
  for (const project of config.projects) {
    projectRuntimeController.start(project)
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
  registerProjectHandlers({
    configStore,
    database,
    fileWatcher,
    gitReader,
    harnessService,
    harnessHttpServer,
    runtimeController: projectRuntimeController,
    getMainWindow: () => mainWindow,
    getProject,
    validateProjectRelativePath,
    startImprovementReviews
  })

  registerHarnessHandlers({
    configStore,
    harnessService,
    openCodeRunnerService,
    planningService,
    getMainWindow: () => mainWindow,
    getProject,
    validateProjectRelativePath,
    notifyHarnessState
  })

  registerAiHandlers({
    dataDir,
    configStore,
    database,
    improvementReviewService,
    planningService,
    taskReviewService,
    getMainWindow: () => mainWindow,
    getProject,
    queueWorkItemForHarness,
    notifyHarnessState
  })

  registerPlanningHandlers({
    configStore,
    database,
    aiPlanningService,
    gitReader,
    harnessService,
    planningService,
    getProject,
    queueWorkItemForHarness,
    formatPlanningAgentHandoff,
    notifyHarnessState
  })

  registerKnowledgeHandlers({
    database,
    agentConversationService,
    aiPlanningService,
    planningService,
    projectKnowledgeService,
    getMainWindow: () => mainWindow,
    getProject,
    validateProjectRelativePath,
    formatAgentConversationReportMarkdown
  })

  registerPlanningWorkflowHandlers({
    aiPlanningService,
    harnessService,
    planningService,
    getProject,
    formatPlanningTaskDetails,
    notifyHarnessState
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
    },
    async (project, taskId) => {
      const session = await harnessService.startEmbeddedSessionForTask(project, taskId)
      harnessService.touchSessionConnection(project, session.id)
      notifyHarnessState(project)
      const task = harnessService
        .getState(project)
        .taskQueue.find((item) => item.claimedBy === session.id)
      if (!task) throw new Error('Reserved task could not be located after session start')
      void openCodeRunnerService.start(project, session, task).catch((error) => {
        console.error(`Embedded session ${session.id} failed to start:`, error)
        try {
          harnessService.failSession(
            project,
            session.id,
            `Embedded opencode session failed to start: ${error instanceof Error ? error.message : String(error)}`
          )
        } finally {
          notifyHarnessState(project)
        }
      })
      return session
    }
  )

  projectRuntimeController = new ProjectRuntimeController({
    getConfig: () => configStore.get(),
    fileWatcher,
    gitReader,
    harnessService,
    startHarnessMonitoring,
    clearTrackedHarnessSessions: (projectId) => trackedHarnessSessions.delete(projectId),
    handleNewGitCommits,
    syncProjectGitHistory,
    logError: (message, error) => console.error(message, error)
  })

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
