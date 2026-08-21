import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron'
import { join } from 'path'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type { EventQuery, ExportOptions } from '@shared/nexus-api'
import { ConfigStore } from './config-store'
import { EventDatabase } from './services/event-database'
import { FileWatcherService } from './services/file-watcher'
import { GitReaderService } from './services/git-reader'
import { HarnessReaderService } from './services/harness-reader'
import { isWatchedProject } from './paths'

// ─── Globals ────────────────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null

const isDev =
  process.env.NODE_ENV === 'development' || !!process.env['ELECTRON_RENDERER_URL']

import * as fs from 'fs'

// A deployment can set NEXUS_USER_DATA to keep live state outside the repository.
const dataDir = process.env.NEXUS_USER_DATA || app.getPath('userData')

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true })
}
try {
  app.setPath('userData', dataDir)
} catch {
  // Ignore if path was already set
}

// Initialize core services
const configStore = new ConfigStore(join(dataDir, 'config.json'))
const database = new EventDatabase(join(dataDir, 'nexus.db'))
const fileWatcher = new FileWatcherService()
const gitReader = new GitReaderService()
const harnessReader = new HarnessReaderService()

// Lazy-loaded AI service (needs mainWindow)
let aiService: import('./services/ai-service').AIService | null = null

// ─── Window ─────────────────────────────────────────────────────────────────

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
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
      webSecurity: true
    }
  })

  // Show when ready to prevent flash
  win.on('ready-to-show', () => win.show())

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
        .startMonitoring(project, config.git.pollIntervalMs, (projectId, commits) => {
          for (const commit of commits) {
            database.insertGitEvent(projectId, {
              ...commit,
              branch: ''
            })
          }
          mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
            projectId,
            field: 'git',
            data: null
          })
        })
        .catch((err) => console.error(`Git monitoring error for ${project.name}:`, err))
    }

    // Harness reader
    if (config.harness.enabled) {
      harnessReader.startMonitoring(project, config.harness.pollIntervalMs, (projectId, state) => {
        mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
          projectId,
          field: 'harness',
          data: state
        })
      })
    }
  }

  // Forward file watcher events to renderer and database
  fileWatcher.on('watch-event', (event) => {
    database.insertWatchEvent(event)
    mainWindow?.webContents.send(IPC_CHANNELS.ON_WATCH_EVENT, event)
  })

  fileWatcher.on('watcher-error', (err) => {
    console.error('Watcher error:', err)
  })
}

function stopServices(): void {
  fileWatcher.stopAll()
  gitReader.stopAll()
  harnessReader.stopAll()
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
        await gitReader.startMonitoring(
          project,
          config.git.pollIntervalMs,
          (projectId, commits) => {
            for (const commit of commits) {
              database.insertGitEvent(projectId, { ...commit, branch: '' })
            }
          }
        )
      }
      if (config.harness.enabled) {
        harnessReader.startMonitoring(
          project,
          config.harness.pollIntervalMs,
          (projectId, state) => {
            mainWindow?.webContents.send(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
              projectId,
              field: 'harness',
              data: state
            })
          }
        )
      }
      return { ok: true, value: project }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.REMOVE_PROJECT, async (_event, id: string) => {
    try {
      fileWatcher.stopWatching(id)
      gitReader.stopMonitoring(id)
      harnessReader.stopMonitoring(id)
      configStore.removeProject(id)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_PROJECT,
    async (_event, id: string, updates: Record<string, unknown>) => {
      try {
        const project = configStore.updateProject(id, updates)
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
      fileWatcher.pauseProject(projectId)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.RESUME_WATCHER, async (_event, projectId: string) => {
    try {
      const project = configStore.getProjects().find((p) => p.id === projectId)
      if (!project) throw new Error('Project not found')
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
      return { ok: true, value: database.getRecentEvents(options) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GET_EVENT_STATS,
    async (_event, projectId: string, windowMs: number) => {
      try {
        return { ok: true, value: database.getEventStats(projectId, windowMs) }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.EXPORT_EVENTS, async (_event, options: ExportOptions) => {
    try {
      const events = database.getRecentEvents({
        projectId: options.projectId,
        since: options.since,
        until: options.until,
        limit: 100000
      })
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
      const project = configStore.getProjects().find((p) => p.id === projectId)
      if (!project) throw new Error('Project not found')
      const state = await gitReader.getState(projectId, project.path, config.git.maxCommitsToFetch)
      return { ok: true, value: state }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.GET_GIT_LOG,
    async (_event, projectId: string, limit: number) => {
      try {
        const commits = await gitReader.getLog(projectId, limit)
        return { ok: true, value: commits }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- Harness ---
  ipcMain.handle(IPC_CHANNELS.GET_HARNESS_STATE, async (_event, projectId: string) => {
    try {
      const project = configStore.getProjects().find((p) => p.id === projectId)
      if (!project) throw new Error('Project not found')
      const state = harnessReader.getState(project)
      return { ok: true, value: state }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  // --- AI Chat ---
  ipcMain.handle(
    IPC_CHANNELS.SEND_MESSAGE,
    async (_event, conversationId: string, message: string, projectScope: string | null) => {
      try {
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

  ipcMain.handle(IPC_CHANNELS.CREATE_CONVERSATION, async (_event, title?: string) => {
    try {
      if (!aiService) {
        const { AIService } = await import('./services/ai-service')
        aiService = new AIService(() => configStore.get(), database, mainWindow!)
      }
      const conv = await aiService.createConversation(title)
      return { ok: true, value: conv }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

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

  // --- Config ---
  ipcMain.handle(IPC_CHANNELS.GET_CONFIG, async () => {
    try {
      return { ok: true, value: configStore.get() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.UPDATE_CONFIG,
    async (_event, updates: Record<string, unknown>) => {
      try {
        const config = configStore.update(updates)
        return { ok: true, value: config }
      } catch (e) {
        return { ok: false, error: String(e) }
      }
    }
  )

  // --- System ---
  ipcMain.handle(IPC_CHANNELS.OPEN_IN_EXPLORER, async (_event, path: string) => {
    try {
      const projectPaths = configStore.getProjects().map((p) => p.path)
      if (!isWatchedProject(path, projectPaths)) {
        throw new Error('Path is not within a watched project')
      }
      shell.showItemInFolder(path)
      return { ok: true, value: undefined }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GET_DATABASE_STATS, async () => {
    try {
      return { ok: true, value: database.getStats() }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC_CHANNELS.PRUNE_DATABASE, async (_event, olderThanDays: number) => {
    try {
      return { ok: true, value: database.prune(olderThanDays) }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
}

// ─── App Lifecycle ──────────────────────────────────────────────────────────

app.whenReady().then(() => {
  registerHandlers()
  mainWindow = createWindow()
  startServices()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  stopServices()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
