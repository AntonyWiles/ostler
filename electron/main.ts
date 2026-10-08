import { app, BrowserWindow, dialog, ipcMain, protocol } from 'electron'
import { join, resolve } from 'path'
import { IPC_CHANNELS } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { resolveDataDir } from './app/data-dir'
import type {
  AIDraftSource,
  GitCommit,
  PlanningReadinessReport,
  PlanningWorkItem,
  PlanningWorkItemStatus,
  HarnessTask,
  WatchedProject,
  WorkItemAttachment
} from '@shared/nexus-api'
import { ConfigStore } from './config-store'
import { loadWindowState, trackWindowState } from './window-state'
import { EventDatabase } from './services/event-database'
import { FileWatcherService } from './services/file-watcher'
import { GitReaderService } from './services/git-reader'
import { HarnessService, normalizeRelativePath } from './services/harness-service'
import { ProjectRemovalService } from './services/project-removal-service'
import { ProjectScaffoldService } from './services/project-scaffold-service'
import { HarnessHttpServer } from './services/harness-http-server'
import {
  OpenCodeRunnerService,
  embeddedFailureNote,
  embeddedRunPhase
} from './services/opencode-runner-service'
import { DispatcherService } from './services/dispatcher-service'
import { AutomationHttpServer } from './services/automation-http-server'
import { PlanningService } from './services/planning-service'
import { AIPlanningService } from './services/ai-planning-service'
import { TaskSplitJobService } from './services/task-split-job-service'
import { buildReadinessReport } from '../src/shared/planning-readiness'
import {
  formatPlanningTaskDetails,
  queueWorkItemForHarness as queueWorkItemForHarnessService
} from './services/task-intake'
import { runWorkItemHousekeeping } from './services/work-item-housekeeping'
import { isWatchedProject, isWithinRoot } from './paths'
import { NotificationService } from './services/notification-service'
import { ProjectRuntimeController } from './services/project-runtime-controller'
import { registerSystemHandlers } from './ipc/system-handlers'
import { registerBackupHandlers } from './ipc/backup-handlers'
import { registerCodeWorkspaceHandlers } from './ipc/code-workspace-handlers'
import { registerProjectHandlers } from './ipc/project-handlers'
import { registerHarnessHandlers } from './ipc/harness-handlers'
import { registerAiHandlers } from './ipc/ai-handlers'
import { registerPlanningHandlers } from './ipc/planning-handlers'
import { registerPlanningWorkflowHandlers } from './ipc/planning-workflow-handlers'
import { registerLibraryHandlers } from './ipc/library-handlers'
import { LibraryService } from './services/library-service'
import {
  DatabaseTooNewError,
  MigrationBackupError,
  migrateNexusDatabase
} from './services/database/migrations'
import { BackupService, applyPendingRestore, backupsDirectory } from './services/backup-service'
import * as fs from 'fs'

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
  app.setAppUserModelId(BRAND.appUserModelId)
}

// Initialize paths and services only after Electron is ready. This avoids
// touching app-managed paths while the Electron package is still booting.
let dataDir = ''
let configStore!: ConfigStore
let database!: EventDatabase
let fileWatcher!: FileWatcherService
let gitReader!: GitReaderService
let harnessService!: HarnessService
let projectRemovalService!: ProjectRemovalService
let backupService!: BackupService
let projectScaffoldService!: ProjectScaffoldService
let harnessHttpServer!: HarnessHttpServer
let openCodeRunnerService!: OpenCodeRunnerService
let dispatcherService!: DispatcherService
let automationHttpServer!: AutomationHttpServer
let planningService!: PlanningService
let aiPlanningService!: AIPlanningService
let libraryService!: LibraryService
let taskSplitJobService!: TaskSplitJobService
let taskReviewService!: import('./services/task-review-service').TaskReviewService
let projectRuntimeController!: ProjectRuntimeController

/**
 * Keeps a planning work item in step with the agent task it was handed off to.
 *
 * The harness queue always tracked execution; the work item's own `status`
 * never moved, so items that had run and shipped still read `ready` and every
 * planning metric derived from that field stayed at zero.
 */
function syncAgentWorkItemStatus(
  projectId: string,
  taskId: string,
  status: PlanningWorkItemStatus
): void {
  try {
    const linked = planningService
      .listWorkItems(projectId)
      .find((item) => item.linkedHarnessTaskId === taskId)
    if (linked && linked.status !== status) {
      planningService.updateWorkItem(linked.id, { status })
    }
  } catch (error) {
    // Status bookkeeping must never take down a start or a merge.
    console.error('Failed to sync planning work item status:', error)
  }
}

// ─── Window ─────────────────────────────────────────────────────────────────

function createWindow(): BrowserWindow {
  const minSize = { width: 900, height: 600 }
  const saved = loadWindowState(minSize)
  const win = new BrowserWindow({
    ...saved.bounds,
    minWidth: minSize.width,
    minHeight: minSize.height,
    title: BRAND.fullName,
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
  trackWindowState(win)
  win.on('ready-to-show', () => {
    if (saved.maximized) win.maximize()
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

  // Forward file watcher events to renderer and database
  fileWatcher.on('watch-event', (event) => {
    database.insertWatchEvent(event)
    mainWindow?.webContents.send(IPC_CHANNELS.ON_WATCH_EVENT, event)
  })

  fileWatcher.on('watcher-error', (err) => {
    console.error('Watcher error:', err)
  })

  // A backup now if the newest is older than the interval, then a check every six hours.
  backupService.start()

  runHousekeeping()
  void recoverInterruptedSessions(config.projects)
  housekeepingTimer = setInterval(runHousekeeping, HOUSEKEEPING_INTERVAL_MS)
}

/** Ends embedded sessions a crash or force-quit left marked active (see OpenCodeRunnerService). */
async function recoverInterruptedSessions(projects: WatchedProject[]): Promise<void> {
  for (const project of projects) {
    try {
      const recovered = await openCodeRunnerService?.recoverInterruptedSessions(project)
      if (recovered) notifyHarnessState(project)
    } catch (error) {
      console.error(`Recovering interrupted sessions failed for project ${project.id}:`, error)
    }
  }
}

const HOUSEKEEPING_INTERVAL_MS = 60 * 60 * 1000
let housekeepingTimer: ReturnType<typeof setInterval> | null = null

/** Recycle-bin purge and opt-in auto-archive for every project; tells the Board when items moved. */
function runHousekeeping(): void {
  for (const project of configStore.get().projects) {
    try {
      const { archived, purged } = runWorkItemHousekeeping(
        planningService,
        harnessService,
        project,
        configStore.getProjectAutoDispatchConfig(project.id)
      )
      if (archived + purged > 0) {
        mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
          projectId: project.id,
          field: 'planning',
          data: { archived, purged }
        })
      }
    } catch (error) {
      console.error(`Work item housekeeping failed for project ${project.id}:`, error)
    }
  }
}

async function stopServices(): Promise<void> {
  if (housekeepingTimer) clearInterval(housekeepingTimer)
  housekeepingTimer = null
  backupService?.stop()
  // Must run before harnessHttpServer/database shut down -- it still needs
  // both to record each stopped session's final state.
  await openCodeRunnerService?.stopAll()
  fileWatcher.stopAll()
  gitReader.stopAll()
  harnessService.stopAll()
  harnessHttpServer.stop()
  automationHttpServer.stop()
  planningService.close()
  libraryService.close()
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
    projectRemovalService,
    projectScaffoldService,
    runtimeController: projectRuntimeController,
    getMainWindow: () => mainWindow,
    getProject,
    validateProjectRelativePath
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
    planningService,
    libraryService,
    taskReviewService,
    openCodeRunnerService,
    getMainWindow: () => mainWindow,
    getProject,
    queueWorkItemForHarness,
    notifyHarnessState,
    readCommitsNotInCheckout: (projectId) =>
      harnessService.unexportedControlCommits(getProject(projectId))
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
    notifyHarnessState,
    recordWorkItemSources,
    recordWorkItemAttachments
  })

  registerPlanningWorkflowHandlers({
    aiPlanningService,
    taskSplitJobService,
    harnessService,
    planningService,
    getProject,
    formatPlanningTaskDetails: planningTaskDetails,
    notifyHarnessState,
    recordWorkItemSources,
    recordWorkItemAttachments
  })

  registerLibraryHandlers({
    libraryService,
    getMainWindow: () => mainWindow,
    getProject
  })

  registerSystemHandlers({ configStore, database })
  registerBackupHandlers({ backupService })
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

/** Records which library items an approved AI draft's work items came from. */
function recordWorkItemSources(
  projectId: string,
  workItemIds: string[],
  sources: AIDraftSource[] | undefined
): void {
  if (!sources || sources.length === 0 || workItemIds.length === 0) return
  libraryService.recordDraftSources(projectId, workItemIds, sources)
  mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
    projectId,
    field: 'library',
    data: null
  })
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
  workItemId: string,
  options: { allowUnmetDependencies?: boolean } = {}
): { workItem: PlanningWorkItem; task: HarnessTask } {
  return queueWorkItemForHarnessService(planningService, harnessService, project, workItemId, {
    ...options,
    attachments: agentAttachmentsFor(project.id, workItemId)
  })
}

/** A work item's agent-visible library attachments; none when the Library cannot say. */
function agentAttachmentsFor(projectId: string, workItemId: string): WorkItemAttachment[] {
  try {
    return libraryService.agentAttachments(projectId, workItemId).given
  } catch (error) {
    console.error(`Failed to read attachments for work item ${workItemId}:`, error)
    return []
  }
}

/** `formatPlanningTaskDetails` with the work item's attachments: what every queued task is copied from. */
function planningTaskDetails(item: PlanningWorkItem): string {
  return formatPlanningTaskDetails(item, agentAttachmentsFor(item.projectId, item.id))
}

/**
 * A work item is the one source of what its agent is asked to do. Its queued
 * task holds a copy (the agent's prompt is built from it), so every edit to
 * the item or its attachments re-copies it while no agent holds the task yet.
 */
function syncPendingWorkItemTaskText(item: PlanningWorkItem): void {
  if (!item.linkedHarnessTaskId) return
  harnessService.syncPendingTaskText(
    getProject(item.projectId),
    item.linkedHarnessTaskId,
    item.title,
    planningTaskDetails(item)
  )
}

/** Records the attachments an approved AI draft proposed, as `nexus-ai`. */
function recordWorkItemAttachments(
  projectId: string,
  entries: { workItemId: string; itemIds: string[] | undefined }[]
): void {
  if (!entries.some((entry) => entry.itemIds && entry.itemIds.length > 0)) return
  libraryService.recordDraftAttachments(projectId, entries)
  mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
    projectId,
    field: 'library',
    data: null
  })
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

// ─── App Lifecycle ──────────────────────────────────────────────────────────

// Library images reach the sandboxed renderer through this scheme. It must be
// registered before the app is ready; the handler is installed in whenReady.
// Not `standard`: standard schemes lowercase the host, which holds a project id.
const LIBRARY_SCHEME = 'nexus-library'
protocol.registerSchemesAsPrivileged([
  { scheme: LIBRARY_SCHEME, privileges: { secure: true, supportFetchAPI: true, stream: true } }
])

/**
 * `nexus-library://<projectId>/<itemId>/(file|thumb)`. The URL carries ids
 * only; the project must be registered, and LibraryService resolves the file.
 * Anything else is a 404.
 */
async function handleLibraryRequest(request: Request): Promise<Response> {
  const notFound = () => new Response('Not found', { status: 404 })
  try {
    const rest = request.url.slice(`${LIBRARY_SCHEME}://`.length).split(/[?#]/)[0]
    const parts = rest
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part))
    if (parts.length !== 3) return notFound()
    const [projectId, itemId, which] = parts
    if (which !== 'file' && which !== 'thumb') return notFound()
    const project = getProject(projectId)
    const stored = libraryService.storedFile(project.id, itemId, which)
    if (!stored) return notFound()
    const bytes = await fs.promises.readFile(stored.path)
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': stored.mimeType,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  } catch {
    return notFound()
  }
}

/**
 * Gets the data folder ready before anything opens it, in this order: apply a
 * restore the user scheduled (nothing may hold `nexus.db` open while it is
 * replaced), then migrate `nexus.db`. Returns false, after telling the user,
 * when Nexus must not start: the database is from a newer build, or it could
 * not be backed up or migrated. A failed restore has already been rolled back,
 * so it is reported and start-up continues.
 */
async function prepareDataFolder(databasePath: string): Promise<boolean> {
  try {
    await applyPendingRestore(dataDir, app.getVersion())
  } catch (error) {
    dialog.showErrorBox('Restore failed', error instanceof Error ? error.message : String(error))
  }

  try {
    const result = await migrateNexusDatabase(databasePath, {
      backupDir: backupsDirectory(dataDir),
      appVersion: app.getVersion()
    })
    if (result.from !== result.to) {
      console.log(
        `Database updated from version ${result.from} to ${result.to}` +
          (result.backupPath ? `; the previous copy is at ${result.backupPath}` : '')
      )
    }
    return true
  } catch (error) {
    if (error instanceof DatabaseTooNewError) {
      dialog.showErrorBox(
        `${BRAND.name} cannot open this data`,
        `This data was written by a newer version of ${BRAND.name}. Install that version or newer.`
      )
    } else if (error instanceof MigrationBackupError) {
      dialog.showErrorBox(
        `${BRAND.name} could not back up your data`,
        `Your data needs an update, and ${BRAND.name} backs it up first. That backup failed, so nothing was changed.

${error.message}`
      )
    } else {
      dialog.showErrorBox(
        `${BRAND.name} could not update your data`,
        `The update was rolled back, so your data is as it was.

${error instanceof Error ? error.message : String(error)}`
      )
    }
    return false
  }
}

app.whenReady().then(async () => {
  dataDir = resolveDataDir(process.env, app.getPath('appData'))
  fs.mkdirSync(dataDir, { recursive: true })
  app.setPath('userData', dataDir)

  const databasePath = join(dataDir, 'nexus.db')
  // Before the config or any service opens a file in the data folder.
  if (!(await prepareDataFolder(databasePath))) {
    app.exit(1)
    return
  }

  configStore = new ConfigStore(join(dataDir, 'config.json'))
  database = new EventDatabase(databasePath)
  planningService = new PlanningService(databasePath, () =>
    configStore.getProjects().map((project) => project.id)
  )
  aiPlanningService = new AIPlanningService(
    dataDir,
    () => configStore.get(),
    () => libraryService ?? null,
    // Only a registered watched project's path is ever read (rule 4), read-only (rule 1).
    async (projectId) => {
      const project = configStore.getProjects().find((entry) => entry.id === projectId)
      return project ? gitReader.getRepositoryOutline(project.path) : null
    }
  )
  // After PlanningService: the library's link tables reference planning_work_items.
  libraryService = new LibraryService(databasePath, dataDir)
  protocol.handle(LIBRARY_SCHEME, handleLibraryRequest)
  taskSplitJobService = new TaskSplitJobService({
    aiPlanningService,
    emitProgress: (job) => {
      mainWindow?.webContents.send(IPC_CHANNELS.ON_TASK_SPLIT_PROGRESS, job)
    },
    // The split runs for minutes with the wizard closed, so each finished phase
    // is worth surfacing outside the window it was started from.
    notify: (title, body, projectId) => notificationService?.notify('info', title, body, projectId)
  })
  fileWatcher = new FileWatcherService()
  gitReader = new GitReaderService()
  harnessService = new HarnessService(dataDir, database)
  // The board calls a dependency done as soon as its agent finishes, while the
  // planning row only reaches 'done' when a human moves it. Teaching planning
  // the same rule stops the Queue button from offering work that the main
  // process then rejected for "incomplete" dependencies.
  planningService.setHarnessCompletionResolver((projectId, harnessTaskId, sessionId) => {
    try {
      return harnessService.isTaskWorkComplete(getProject(projectId), harnessTaskId, sessionId)
    } catch {
      return false
    }
  })
  planningService.setWorkItemChangedListener(syncPendingWorkItemTaskText)
  // The attachments are part of that text, so the same sync runs when they change.
  libraryService.setAttachmentsChangedListener((projectId, workItemId) => {
    const item = planningService.getWorkItem(workItemId)
    if (item.projectId === projectId) syncPendingWorkItemTaskText(item)
  })
  // The queue's own watcher: every claim path asks planning how many
  // dependencies a queued task is still waiting on, so work can be queued long
  // before it can run and is released the moment the work ahead of it lands --
  // the same rule for the embedded runner and for an external agent.
  harnessService.setPlanningDispatchResolver((projectId, planningWorkItemId, sessionId) =>
    planningService.unmetDependencyCount(projectId, planningWorkItemId, sessionId)
  )
  // A reported blocker is documented as making work ineligible for dispatch.
  // The auto-dispatcher honoured that; the HTTP claim route did not, so an
  // external agent could pick up work a human was still meant to unblock.
  harnessService.setPlanningBlockerResolver((projectId, planningWorkItemId) => {
    try {
      const item = planningService.getWorkItem(planningWorkItemId)
      if (item.projectId !== projectId) return false
      return planningService
        .listBlockersForWorkItem(planningWorkItemId)
        .some((blocker) => blocker.status === 'open')
    } catch {
      // Unknown planning work never holds the queue up.
      return false
    }
  })
  projectRemovalService = new ProjectRemovalService(
    databasePath,
    dataDir,
    planningService,
    harnessService,
    (sessionId) => openCodeRunnerService?.isRunning(sessionId) ?? false
  )
  backupService = new BackupService({
    dataDir,
    appVersion: app.getVersion(),
    getSettings: () => configStore.get().backups,
    // After the IPC reply has gone back. The new instance starts only once this
    // one has exited, so nothing still holds nexus.db when the restore runs.
    relaunch: () => {
      setTimeout(() => {
        app.relaunch()
        app.quit()
      }, 250)
    },
    logError: (message, error) => console.error(message, error)
  })
  projectScaffoldService = new ProjectScaffoldService(configStore, () => app.getPath('documents'))
  openCodeRunnerService = new OpenCodeRunnerService(
    harnessService,
    () => configStore.get(),
    dataDir,
    { taskAttachments: libraryService }
  )
  dispatcherService = new DispatcherService(
    harnessService,
    openCodeRunnerService,
    planningService,
    configStore,
    (project) => notifyHarnessState(project),
    (project, workItemId) => {
      // Same path as the board's Queue button, including its unmet-dependency
      // allowance: the queue is where work waits, not the board.
      queueWorkItemForHarness(project, workItemId, { allowUnmetDependencies: true })
    }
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
    planningService,
    libraryService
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
      const unexportedCommits = await harnessService.unexportedControlCommits(project)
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
          gitConflicted: git.workingTreeStatus.conflicted,
          unexportedCommits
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
      syncAgentWorkItemStatus(project.id, task.id, 'active')
      void openCodeRunnerService.start(project, session, task).catch((error) => {
        console.error(`Embedded session ${session.id} failed (${embeddedRunPhase(error)}):`, error)
        try {
          harnessService.failSession(project, session.id, embeddedFailureNote(error))
          syncAgentWorkItemStatus(project.id, task.id, 'ready')
        } finally {
          notifyHarnessState(project)
        }
      })
      return session
    },
    async (project, sessionId) => {
      const live = await openCodeRunnerService?.getLiveTranscript(sessionId)
      if (live && live.length > 0) return live
      return harnessService.getSessionTranscript(project, sessionId)
    },
    async (project, questionId, answer) => {
      const question = harnessService.answerQuestion(project, questionId, answer)
      openCodeRunnerService.onQuestionAnswered(question)
      notifyHarnessState(project)
      return question
    },
    async (project, sessionId, note) => {
      if (!openCodeRunnerService.isRunning(sessionId)) {
        throw new Error(`Session ${sessionId} is not a running embedded session`)
      }
      await openCodeRunnerService.stop(
        sessionId,
        note ?? 'Stopped through the automation control API.'
      )
      notifyHarnessState(project)
    },
    {
      get: (projectId) => configStore.getProjectAutoDispatchConfig(projectId),
      update: (projectId, updates) =>
        configStore.updateProjectAutoDispatchConfig(projectId, updates)
    },
    {
      service: libraryService,
      notify: (project) =>
        mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
          projectId: project.id,
          field: 'library',
          data: null
        })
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
  // Windows/Electron: after a native alert/confirm/prompt closes, the page
  // keeps the window's focus in name only and ignores input until the window
  // is re-activated -- why parts of Nexus "only worked after alt-tab". Cycling
  // focus here is that re-activation, done for the user.
  ipcMain.on(IPC_CHANNELS.REFOCUS_WINDOW, (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.isDestroyed()) return
    window.blur()
    window.focus()
    event.sender.focus()
  })
  mainWindow = createWindow()
  notificationService = new NotificationService(() => configStore.get(), mainWindow)
  startServices()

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
