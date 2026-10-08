import { dialog, type BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  EventQuery,
  ExportOptions,
  NewProjectRequest,
  RendererConfigUpdate,
  RendererProjectUpdate,
  WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import type { EventDatabase } from '../services/event-database'
import type { FileWatcherService } from '../services/file-watcher'
import type { GitReaderService } from '../services/git-reader'
import type { HarnessHttpServer } from '../services/harness-http-server'
import type { HarnessService } from '../services/harness-service'
import type { ProjectRemovalService } from '../services/project-removal-service'
import type { ProjectScaffoldService } from '../services/project-scaffold-service'
import type { ProjectRuntimeController } from '../services/project-runtime-controller'
import { handleIpc } from './handle-ipc'
import { applyNativeTheme, assertValidAppearanceUpdate } from '../app/appearance'
import {
  fromRendererConfigUpdate,
  fromRendererProjectUpdate,
  toRendererConfig,
  toRendererProject
} from '@shared/renderer-config'

export interface ProjectHandlerDependencies {
  configStore: ConfigStore
  database: EventDatabase
  fileWatcher: FileWatcherService
  gitReader: GitReaderService
  harnessService: HarnessService
  harnessHttpServer: HarnessHttpServer
  projectRemovalService: ProjectRemovalService
  projectScaffoldService: ProjectScaffoldService
  runtimeController: ProjectRuntimeController
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  validateProjectRelativePath(project: WatchedProject, relativePath: string): string
}

/** Registers projects, watcher, event, Git, and runtime-configuration IPC. */
export function registerProjectHandlers(dependencies: ProjectHandlerDependencies): void {
  const {
    configStore,
    database,
    fileWatcher,
    gitReader,
    harnessService,
    harnessHttpServer,
    projectRemovalService,
    projectScaffoldService,
    runtimeController,
    getMainWindow,
    getProject,
    validateProjectRelativePath
  } = dependencies

  handleIpc(IPC_CHANNELS.GET_PROJECTS, () => configStore.getProjects().map(toRendererProject))

  handleIpc(IPC_CHANNELS.ADD_PROJECT, (_event, projectPath: string, name: string) => {
    const project = configStore.addProject(projectPath, name)
    runtimeController.start(project)
    return toRendererProject(project)
  })

  handleIpc(IPC_CHANNELS.GET_NEW_PROJECT_DEFAULTS, () => projectScaffoldService.getDefaults())
  handleIpc(
    IPC_CHANNELS.CHECK_NEW_PROJECT_LOCATION,
    (_event, parentPath: string, folderName: string) =>
      projectScaffoldService.checkLocation(parentPath, folderName)
  )
  handleIpc(IPC_CHANNELS.CREATE_PROJECT, async (_event, request: NewProjectRequest) => {
    const result = await projectScaffoldService.create(request)
    runtimeController.start(result.project)
    return { ...result, project: toRendererProject(result.project) }
  })

  handleIpc(IPC_CHANNELS.GET_PROJECT_REMOVAL_INVENTORY, async (_event, id: string) => {
    return await projectRemovalService.buildInventory(getProject(id))
  })
  handleIpc(IPC_CHANNELS.ARCHIVE_PROJECT_DATA, async (_event, id: string) => {
    return await projectRemovalService.writeArchive(getProject(id))
  })
  handleIpc(IPC_CHANNELS.PURGE_PROJECT_DATA, async (_event, id: string) => {
    const project = getProject(id)
    runtimeController.stop(id)
    const purge = await projectRemovalService.purge(project)
    configStore.removeProject(id)
    return purge
  })
  handleIpc(IPC_CHANNELS.REMOVE_PROJECT, async (_event, id: string) => {
    const project = configStore.getProjects().find((item) => item.id === id)
    runtimeController.stop(id)
    const retainedBranches = project ? await harnessService.releaseProjectWorktrees(project) : []
    configStore.removeProject(id)
    return { retainedBranches }
  })

  handleIpc(IPC_CHANNELS.UPDATE_PROJECT, (_event, id: string, updates: RendererProjectUpdate) => {
    const previous = configStore.getProjects().find((item) => item.id === id)
    if (!previous) throw new Error('Project not found')
    const project = configStore.updateProject(id, fromRendererProjectUpdate(updates))
    harnessService.syncCommitRules(project)
    if (previous.enabled !== project.enabled) {
      if (project.enabled) runtimeController.start(project)
      else runtimeController.stop(project.id)
    }
    return toRendererProject(project)
  })

  handleIpc(IPC_CHANNELS.BROWSE_FOR_FOLDER, async (_event, title?: string) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) throw new Error('Main window is not available')
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: typeof title === 'string' && title.trim() ? title.trim() : 'Select Project Folder'
    })
    return result.canceled ? null : result.filePaths[0]
  })

  handleIpc(IPC_CHANNELS.GET_WATCHER_STATUS, () => fileWatcher.getStatus())
  handleIpc(IPC_CHANNELS.PAUSE_WATCHER, (_event, projectId: string) => {
    getProject(projectId)
    fileWatcher.pauseProject(projectId)
  })
  handleIpc(IPC_CHANNELS.RESUME_WATCHER, (_event, projectId: string) => {
    const project = getProject(projectId)
    const config = configStore.get()
    fileWatcher.resumeProject(
      projectId,
      project,
      config.watcher.ignorePatterns,
      config.watcher.debounceMs
    )
  })

  handleIpc(IPC_CHANNELS.GET_RECENT_EVENTS, (_event, options: EventQuery) => {
    if (options.projectId) getProject(options.projectId)
    const enabledProjectIds = new Set(
      configStore
        .getProjects()
        .filter((project) => project.enabled)
        .map((project) => project.id)
    )
    return database
      .getRecentEvents(options)
      .filter((event) => enabledProjectIds.has(event.projectId))
  })

  handleIpc(IPC_CHANNELS.GET_EVENT_STATS, (_event, projectId: string, windowMs: number) => {
    getProject(projectId)
    return database.getEventStats(projectId, windowMs)
  })

  handleIpc(IPC_CHANNELS.EXPORT_EVENTS, async (_event, options: ExportOptions) => {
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
    const mainWindow = getMainWindow()
    if (!mainWindow) throw new Error('Main window is not available')
    const saveResult = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Events',
      defaultPath: `nexus-events-${Date.now()}.${options.format}`,
      filters: [
        options.format === 'json'
          ? { name: 'JSON', extensions: ['json'] }
          : { name: 'CSV', extensions: ['csv'] }
      ]
    })
    if (saveResult.canceled || !saveResult.filePath) return ''
    if (options.format === 'json') {
      writeFileSync(saveResult.filePath, JSON.stringify(events, null, 2))
    } else {
      const header = 'id,projectId,timestamp,type,relativePath,extension,sizeBytes,category\n'
      const rows = events
        .map(
          (event) =>
            `${event.id},${event.projectId},${event.timestamp},${event.type},"${event.relativePath}",${event.extension},${event.sizeBytes ?? ''},${event.category}`
        )
        .join('\n')
      writeFileSync(saveResult.filePath, header + rows)
    }
    return saveResult.filePath
  })

  handleIpc(IPC_CHANNELS.GET_GIT_STATE, async (_event, projectId: string) => {
    const config = configStore.get()
    const project = getProject(projectId)
    return gitReader.getState(projectId, project.path, config.git.maxCommitsToFetch)
  })
  handleIpc(IPC_CHANNELS.GET_GIT_LOG, (_event, projectId: string, limit: number) => {
    getProject(projectId)
    return gitReader.getLog(projectId, limit)
  })
  handleIpc(
    IPC_CHANNELS.GET_GIT_FILE_DIFF,
    (_event, projectId: string, commitHash: string, filePath: string) => {
      const project = getProject(projectId)
      return gitReader.getFileDiff(
        projectId,
        project.path,
        commitHash,
        validateProjectRelativePath(project, filePath)
      )
    }
  )
  handleIpc(IPC_CHANNELS.GET_GIT_BRANCH_GRAPH, (_event, projectId: string, maxCount: number) => {
    const project = getProject(projectId)
    return gitReader.getBranchGraph(projectId, project.path, maxCount)
  })

  // The renderer never sees the AI key or a project token (renderer-config.ts).
  handleIpc(IPC_CHANNELS.GET_CONFIG, () => toRendererConfig(configStore.get()))
  handleIpc(IPC_CHANNELS.CLEAR_AI_API_KEY, () =>
    toRendererConfig(configStore.update({ ai: { apiKey: '' } }))
  )
  handleIpc(IPC_CHANNELS.UPDATE_CONFIG, (_event, rendererUpdates: RendererConfigUpdate) => {
    const updates = fromRendererConfigUpdate(rendererUpdates)
    assertValidAppearanceUpdate(updates.ui)
    const previous = configStore.get()
    const config = configStore.update(updates)
    if (updates.ui) applyNativeTheme(config.ui)
    runtimeController.reconfigure(previous, config)
    if (updates.harness) {
      if (config.harness.enabled) harnessHttpServer.start(config.harness.port)
      else harnessHttpServer.stop()
    }
    return toRendererConfig(config)
  })
}
