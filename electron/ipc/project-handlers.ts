import { app, dialog, type BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BRAND } from '@shared/brand'
import { IPC_CHANNELS, assertValidDesktopUpdate } from '@shared/ostler-api'
import type {
  EventQuery,
  ExportOptions,
  NewProjectRequest,
  RendererConfigUpdate,
  SaveProjectTemplateInput,
  DemoProjectsStatus,
  RendererProjectUpdate,
  WatchedProject
} from '@shared/ostler-api'
import type { ConfigStore } from '../config-store'
import type { EventDatabase } from '../services/event-database'
import type { FileWatcherService } from '../services/file-watcher'
import type { GitReaderService } from '../services/git-reader'
import type { HarnessHttpServer } from '../services/harness-http-server'
import type { AutomationHttpServer } from '../services/automation-http-server'
import {
  assertAgentsCanTurnOff,
  showAgentColumnsWhereNeeded,
  syncHttpServers
} from '../services/agents-switch'
import type { HarnessService } from '../services/harness-service'
import type { ProjectRemovalService } from '../services/project-removal-service'
import type { ProjectScaffoldService } from '../services/project-scaffold-service'
import type { ProjectPackageService } from '../services/project-package-service'
import type { ProjectPackage } from '@shared/project-package'
import type { ProjectRuntimeController } from '../services/project-runtime-controller'
import { ProjectFolderService } from '../services/project-folder-service'
import { handleIpc } from './handle-ipc'
import { safeFileName } from '../app/file-names'
import { projectFolder } from '@shared/project-folder'
import { isDemoProjectName } from '@shared/templates/template-text'
import { applyNativeTheme, assertValidAppearanceUpdate } from '../app/appearance'
import {
  fromRendererConfigUpdate,
  fromRendererProjectUpdate,
  toRendererConfig,
  toRendererProject
} from '@shared/renderer-config'
import { t } from '@shared/i18n'

export interface ProjectHandlerDependencies {
  configStore: ConfigStore
  database: EventDatabase
  fileWatcher: FileWatcherService
  gitReader: GitReaderService
  harnessService: HarnessService
  harnessHttpServer: HarnessHttpServer
  automationHttpServer: AutomationHttpServer
  projectRemovalService: ProjectRemovalService
  projectScaffoldService: ProjectScaffoldService
  projectPackageService: ProjectPackageService
  /** Shows a project's hidden Ready and In review (R2.4); returns the statuses it showed. */
  showAgentColumns(projectId: string): readonly string[]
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
    automationHttpServer,
    projectRemovalService,
    projectScaffoldService,
    projectPackageService,
    runtimeController,
    getMainWindow,
    getProject,
    validateProjectRelativePath
  } = dependencies

  handleIpc(IPC_CHANNELS.GET_PROJECTS, () => configStore.getProjects().map(toRendererProject))

  handleIpc(IPC_CHANNELS.GET_NEW_PROJECT_DEFAULTS, () => projectScaffoldService.getDefaults())
  handleIpc(
    IPC_CHANNELS.CHECK_NEW_PROJECT_LOCATION,
    (_event, parentPath: string, folderName: string) =>
      projectScaffoldService.checkLocation(parentPath, folderName)
  )
  handleIpc(IPC_CHANNELS.CREATE_PROJECT, async (_event, request: NewProjectRequest) => {
    const templateId = request?.templateId
    const result =
      typeof templateId === 'string' && templateId
        ? await projectPackageService.createProjectFromTemplate(templateId, {
            name: request.name,
            color: request.color,
            icon: request.icon,
            notes: request.notes,
            tags: request.tags,
            folder: request.folder,
            stage: request.stage
          })
        : await projectScaffoldService.createProject(request)
    runtimeController.start(result.project)
    return { ...result, project: toRendererProject(result.project) }
  })

  // ─── Templates (P5.8) ──────────────────────────────────────────────────────
  handleIpc(IPC_CHANNELS.LIST_PROJECT_TEMPLATES, () => projectPackageService.listTemplates())
  handleIpc(
    IPC_CHANNELS.SAVE_PROJECT_AS_TEMPLATE,
    (_event, projectId: string, input: SaveProjectTemplateInput) => {
      getProject(projectId)
      return projectPackageService.saveProjectAsTemplate(projectId, input)
    }
  )
  handleIpc(IPC_CHANNELS.RENAME_PROJECT_TEMPLATE, (_event, templateId: string, name: string) =>
    projectPackageService.renameTemplate(templateId, name)
  )
  handleIpc(IPC_CHANNELS.DELETE_PROJECT_TEMPLATE, (_event, templateId: string) =>
    projectPackageService.deleteTemplate(templateId)
  )
  handleIpc(
    IPC_CHANNELS.RESTORE_PROJECT_TEMPLATE,
    (_event, templateId: string, pkg: ProjectPackage) =>
      projectPackageService.restoreTemplate(templateId, pkg)
  )
  handleIpc(IPC_CHANNELS.EXPORT_PROJECT_TEMPLATE_FILE, async (_event, templateId: string) => {
    const { name, text } = projectPackageService.templateFileText(templateId)
    const mainWindow = getMainWindow()
    if (!mainWindow) throw new Error('Main window is not available')
    // A file the person names, outside every project: never a watched folder's.
    const choice = await dialog.showSaveDialog(mainWindow, {
      title: t('errors:projectHandlers.exportTemplate', { name }),
      buttonLabel: 'Export',
      defaultPath: join(app.getPath('documents'), `${safeFileName(name)}.json`),
      filters: [{ name: `${BRAND.name} template`, extensions: ['json'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation']
    })
    if (choice.canceled || !choice.filePath) return null
    writeFileSync(choice.filePath, text, 'utf8')
    return choice.filePath
  })

  const projectFolders = new ProjectFolderService({
    getProject: (projectId) => {
      const project = configStore.getProjects().find((item) => item.id === projectId)
      if (!project) throw new Error(t('errors:projectHandlers.projectNotFound'))
      return project
    },
    validateProjectFolder: (folderPath, projectId) =>
      configStore.validateProjectFolder(folderPath, projectId),
    setProjectFolder: (projectId, folder) => configStore.setProjectFolder(projectId, folder),
    harness: harnessService,
    runtime: runtimeController
  })
  handleIpc(IPC_CHANNELS.LINK_PROJECT_FOLDER, (_event, id: string, folderPath: string) => {
    const linked = projectFolders.link(id, folderPath)
    showAgentColumnsWhereNeeded(configStore.get(), dependencies.showAgentColumns, id)
    return toRendererProject(linked)
  })
  handleIpc(IPC_CHANNELS.UNLINK_PROJECT_FOLDER, (_event, id: string) =>
    toRendererProject(projectFolders.unlink(id))
  )

  handleIpc(IPC_CHANNELS.GET_PROJECT_REMOVAL_INVENTORY, async (_event, id: string) => {
    return await projectRemovalService.buildInventory(getProject(id))
  })
  handleIpc(IPC_CHANNELS.ARCHIVE_PROJECT_DATA, async (_event, id: string) => {
    const project = getProject(id)
    if (projectFolder(project) !== null) return await projectRemovalService.writeArchive(project)
    // No folder of its own: the human picks where the archive goes.
    const mainWindow = getMainWindow()
    if (!mainWindow) throw new Error('Main window is not available')
    const choice = await dialog.showSaveDialog(mainWindow, {
      title: t('errors:projectHandlers.chooseWhereSaveArchive', { projectName: project.name }),
      buttonLabel: t('errors:projectHandlers.saveArchiveHere'),
      defaultPath: join(
        app.getPath('documents'),
        `${BRAND.name} archives`,
        safeFileName(project.name)
      ),
      properties: ['createDirectory', 'showOverwriteConfirmation']
    })
    if (choice.canceled || !choice.filePath) return null
    return await projectRemovalService.writeArchive(project, choice.filePath)
  })
  handleIpc(IPC_CHANNELS.PURGE_PROJECT_DATA, async (_event, id: string) => {
    const project = getProject(id)
    runtimeController.stop(id)
    const purge = await projectRemovalService.purge(project)
    configStore.removeProject(id)
    return purge
  })
  // The demos go together, with no backup: they come back from their packages.
  handleIpc(IPC_CHANNELS.GET_DEMO_PROJECTS, (): DemoProjectsStatus => {
    const demos = configStore.getProjects().filter((project) => project.demo)
    const added = projectRemovalService.addedSinceMade(demos)
    return {
      projects: demos.map((project) => ({
        id: project.id,
        name: project.name,
        kind: project.demo!,
        enabled: project.enabled
      })),
      ...added,
      untouched:
        demos.every((project) => isDemoProjectName(project.demo!, project.name)) &&
        !projectRemovalService.editedSinceMade(demos)
    }
  })
  handleIpc(IPC_CHANNELS.REMOVE_DEMO_PROJECTS, async () => {
    const demos = configStore.getProjects().filter((project) => project.demo)
    for (const project of demos) {
      runtimeController.stop(project.id)
      await projectRemovalService.purge(project)
      configStore.removeProject(project.id)
    }
    return demos.length
  })
  handleIpc(IPC_CHANNELS.REMOVE_PROJECT, async (_event, id: string) => {
    const project = configStore.getProjects().find((item) => item.id === id)
    runtimeController.stop(id)
    const retainedBranches = project ? await harnessService.releaseProjectCopies(project) : []
    configStore.removeProject(id)
    return { retainedBranches }
  })

  handleIpc(IPC_CHANNELS.UPDATE_PROJECT, (_event, id: string, updates: RendererProjectUpdate) => {
    const previous = configStore.getProjects().find((item) => item.id === id)
    if (!previous) throw new Error(t('errors:projectHandlers.projectNotFound'))
    const project = configStore.updateProject(id, fromRendererProjectUpdate(updates))
    if (previous.enabled !== project.enabled) {
      if (project.enabled) runtimeController.start(project)
      else runtimeController.stop(project.id)
    }
    return toRendererProject(project)
  })

  // Only the order changes; ids are checked against the registered projects.
  handleIpc(IPC_CHANNELS.REORDER_PROJECTS, (_event, orderedIds: unknown) => {
    if (!Array.isArray(orderedIds)) throw new Error('Project order must be a list of project ids')
    return configStore.reorderProjects(orderedIds as string[]).map(toRendererProject)
  })

  // Areas (N5.1): the whole list in one save, checked by the config store.
  handleIpc(IPC_CHANNELS.GET_AREAS, () => configStore.getAreas())
  handleIpc(IPC_CHANNELS.SAVE_AREAS, (_event, areas: unknown, assignments: unknown) =>
    configStore.saveAreas(areas, (assignments ?? {}) as Record<string, string | null>)
  )

  handleIpc(IPC_CHANNELS.BROWSE_FOR_FOLDER, async (_event, title?: string) => {
    const mainWindow = getMainWindow()
    if (!mainWindow) throw new Error('Main window is not available')
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title:
        typeof title === 'string' && title.trim()
          ? title.trim()
          : t('errors:projectHandlers.chooseProjectFolder')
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
      title: t('errors:projectHandlers.exportEvents'),
      defaultPath: `ostler-events-${Date.now()}.${options.format}`,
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
    return gitReader.getState(projectId, projectFolder(project), config.git.maxCommitsToFetch)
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
        projectFolder(project),
        commitHash,
        validateProjectRelativePath(project, filePath)
      )
    }
  )
  handleIpc(IPC_CHANNELS.GET_GIT_BRANCH_GRAPH, (_event, projectId: string, maxCount: number) => {
    const project = getProject(projectId)
    return gitReader.getBranchGraph(projectId, projectFolder(project), maxCount)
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
    assertValidDesktopUpdate(updates.desktop, previous.desktop)
    if (updates.harness?.enabled === false && previous.harness.enabled) {
      assertAgentsCanTurnOff(previous.projects, (project) => harnessService.getState(project))
    }
    const config = configStore.update(updates)
    if (!previous.harness.enabled && config.harness.enabled)
      showAgentColumnsWhereNeeded(config, dependencies.showAgentColumns)
    if (updates.ui) applyNativeTheme(config.ui)
    runtimeController.reconfigure(previous, config)
    syncHttpServers(previous, config, {
      harness: harnessHttpServer,
      automation: automationHttpServer
    })
    return toRendererConfig(config)
  })
}
