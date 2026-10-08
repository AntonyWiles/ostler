import type { BrowserWindow } from 'electron'
import { handleIpc } from './handle-ipc'
import {
  IPC_CHANNELS,
  stripProposalBlocks,
  type AIHaltState,
  type HarnessTask,
  type PlanningWorkItem,
  type WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import { isAiHalted, setAiHalted } from '../services/ai-halt'
import { abortAllAiRequests, activeAiRequestCount } from '../services/ai-provider'
import type { EventDatabase } from '../services/event-database'
import { libraryItemIds, type LibraryAiReader } from '../services/library-ai-parts'
import type { OpenCodeRunnerService } from '../services/opencode-runner-service'
import type { PlanningService } from '../services/planning-service'
import type { TaskReviewService } from '../services/task-review-service'
import type { ProjectAiSettingsService } from '../services/project-ai-settings'
import { assertProjectAiAccess, normalizeConnectionDraft } from '../services/ai-access'
import { findLocalAiProvider } from '../services/ai-local-detect'
import { buildAiPrivacyStatement } from '../services/ai-privacy'
import { aiPreset } from '@shared/ai-presets'
import { openExternalUrl } from '../app/security'
export interface AiHandlerDependencies {
  dataDir: string
  configStore: ConfigStore
  database: EventDatabase
  planningService: PlanningService
  /** The notes chat reads the library through its one gate and builder. */
  libraryService: LibraryAiReader
  taskReviewService: TaskReviewService
  openCodeRunnerService: OpenCodeRunnerService
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  queueWorkItemForHarness(
    project: WatchedProject,
    workItemId: string
  ): {
    workItem: PlanningWorkItem
    task: HarnessTask
  }
  notifyHarnessState(project: WatchedProject): void
  /** Read-only count of merged agent commits the project's checkout lacks. */
  readCommitsNotInCheckout(projectId: string): Promise<number | null>
  /** "Nexus AI can read this project" and the project's AI profile. */
  projectAiSettings: ProjectAiSettingsService
}
/** Registers reporting-only AI chat, improvement review, and task-review IPC. */
export function registerAiHandlers({
  dataDir,
  configStore,
  database,
  planningService,
  libraryService,
  taskReviewService,
  openCodeRunnerService,
  getMainWindow,
  getProject,
  queueWorkItemForHarness,
  notifyHarnessState,
  readCommitsNotInCheckout,
  projectAiSettings
}: AiHandlerDependencies): void {
  let aiServiceInstance: import('../services/ai-service').AIService | null = null
  const getAiService = async () => {
    if (!aiServiceInstance) {
      const { AIService } = await import('../services/ai-service')
      aiServiceInstance = new AIService(
        () => configStore.get(),
        database,
        getMainWindow()!,
        // Read-only titles and statuses, so the project chat can avoid proposing
        // what is already tracked. It never receives a way to write.
        (projectId) => ({
          goals: planningService.listGoals(projectId).map((goal) => goal.title),
          milestones: planningService.listMilestones(projectId).map((milestone) => milestone.name),
          workItems: planningService
            .listWorkItems(projectId)
            .map((item) => ({ title: item.title, status: item.status }))
        }),
        () => libraryService,
        readCommitsNotInCheckout,
        (projectId) => projectAiSettings.profile(projectId)
      )
    }
    return aiServiceInstance
  }
  let projectNotesService: import('../services/project-notes-service').ProjectNotesService | null =
    null // --- AI Chat ---
  handleIpc(
    IPC_CHANNELS.SEND_MESSAGE,
    async (
      _event,
      conversationId: string,
      message: string,
      projectScope: string | null,
      selectedItemIds?: string[]
    ) => {
      if (projectScope) getProject(projectScope)
      const aiService = await getAiService()
      await aiService.sendMessage(
        conversationId,
        message,
        projectScope,
        libraryItemIds(selectedItemIds)
      )
      return undefined
    }
  )
  handleIpc(IPC_CHANNELS.GET_CONVERSATIONS, async () => {
    return database.getConversations()
  })
  handleIpc(IPC_CHANNELS.GET_CONVERSATION, async (_event, id: string) => {
    return database.getConversation(id)
  })
  handleIpc(
    IPC_CHANNELS.CREATE_CONVERSATION,
    async (_event, title?: string, projectId: string | null = null) => {
      if (projectId) {
        getProject(projectId)
        // A project kept out of AI gets no chat to begin with.
        assertProjectAiAccess(configStore.get(), projectId)
      }
      const aiService = await getAiService()
      const conv = await aiService.createConversation(title, projectId)
      return conv
    }
  )
  handleIpc(
    IPC_CHANNELS.SAVE_PROJECT_STATUS_NOTE,
    async (_event, projectId: string, content: string) => {
      const project = getProject(projectId)
      if (!projectNotesService) {
        const { ProjectNotesService } = await import('../services/project-notes-service')
        projectNotesService = new ProjectNotesService(dataDir)
      }
      // Proposal blocks are machine-readable UI directives, not status text.
      const note = stripProposalBlocks(content)
      if (!note.trim()) throw new Error('There is no status text to save.')
      const path = projectNotesService.saveStatusNote(project, note)
      // The latest approved response is also the project's visible current
      // status. The complete dated history remains in status.md.
      configStore.updateProject(projectId, { notes: note.trim() })
      return path
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_CONVERSATION, async (_event, id: string) => {
    database.deleteConversation(id)
    return undefined
  })
  handleIpc(IPC_CHANNELS.TEST_AI_CONNECTION, async (_event, draft?: unknown) => {
    const aiService = await getAiService()
    return aiService.testConnection(normalizeConnectionDraft(draft))
  })
  // "Find it" in the guided setup: one local preset's one default address.
  handleIpc(IPC_CHANNELS.FIND_LOCAL_AI, async (_event, presetId: unknown) => {
    if (typeof presetId !== 'string') throw new Error('Choose a local provider')
    return findLocalAiProvider(presetId)
  })
  // The link comes from the preset, never from the renderer, and is https only.
  handleIpc(IPC_CHANNELS.OPEN_AI_PROVIDER_PAGE, async (_event, presetId: unknown) => {
    const preset = typeof presetId === 'string' ? aiPreset(presetId) : null
    if (!preset?.docsUrl.startsWith('https://')) throw new Error('That provider has no page')
    await openExternalUrl(preset.docsUrl)
    return undefined
  })
  handleIpc(IPC_CHANNELS.GET_AI_PRIVACY, async () => buildAiPrivacyStatement(configStore.get()))
  handleIpc(IPC_CHANNELS.GET_PROJECT_AI_SETTINGS, async (_event, projectId: string) => {
    getProject(projectId)
    return projectAiSettings.get(projectId)
  })
  handleIpc(
    IPC_CHANNELS.UPDATE_PROJECT_AI_SETTINGS,
    async (_event, projectId: string, updates: unknown) => {
      getProject(projectId)
      if (!updates || typeof updates !== 'object') throw new Error('Nothing to change')
      return projectAiSettings.update(projectId, updates as Record<string, unknown>)
    }
  )
  // --- Emergency stop ---
  handleIpc(IPC_CHANNELS.EMERGENCY_STOP_AI, async (): Promise<AIHaltState> => {
    // Halt first, so nothing restarts while the rest is being torn down.
    setAiHalted(true)
    abortAllAiRequests()
    const stoppedSessions = await openCodeRunnerService.stopAll(
      'Stopped: the emergency stop was pressed.'
    )
    for (const project of configStore.getProjects()) notifyHarnessState(project)
    return { halted: true, stoppedSessions }
  })
  handleIpc(IPC_CHANNELS.RESUME_AI, async (): Promise<AIHaltState> => {
    setAiHalted(false)
    return { halted: false }
  })
  handleIpc(IPC_CHANNELS.GET_AI_HALT_STATE, async (): Promise<AIHaltState> => ({
    halted: isAiHalted(),
    activeRequests: activeAiRequestCount()
  }))
  handleIpc(IPC_CHANNELS.LIST_AI_MODELS, async (_event, draft?: unknown) => {
    const aiService = await getAiService()
    return aiService.listModels(normalizeConnectionDraft(draft))
  })
  // --- AI Task Review ---
  handleIpc(IPC_CHANNELS.TASK_REVIEW_GET, async (_event, workItemId: string) => {
    const item = planningService.getWorkItem(workItemId)
    return taskReviewService.getHistory(item.projectId, workItemId)
  })
  handleIpc(
    IPC_CHANNELS.TASK_REVIEW_REFRESH,
    async (_event, projectId: string, workItemId: string) => {
      const project = getProject(projectId)
      const item = planningService.getWorkItem(workItemId)
      if (item.projectId !== projectId) throw new Error('That task belongs to a different project.')
      return await taskReviewService.refresh(project, item, 'manual')
    }
  )
  handleIpc(
    IPC_CHANNELS.TASK_REVIEW_ANNOTATE,
    async (_event, reviewId: string, workItemId: string, humanComment: string) => {
      const item = planningService.getWorkItem(workItemId)
      return taskReviewService.annotate(item.projectId, workItemId, reviewId, humanComment)
    }
  )
  handleIpc(
    IPC_CHANNELS.TASK_REVIEW_ACCEPT,
    async (_event, reviewId: string, workItemId: string) => {
      const item = planningService.getWorkItem(workItemId)
      return taskReviewService.accept(item.projectId, workItemId, reviewId)
    }
  )
  handleIpc(
    IPC_CHANNELS.TASK_REVIEW_DISMISS,
    async (_event, reviewId: string, workItemId: string) => {
      const item = planningService.getWorkItem(workItemId)
      return taskReviewService.dismiss(item.projectId, workItemId, reviewId)
    }
  )
  handleIpc(
    IPC_CHANNELS.TASK_REVIEW_RESOLVE,
    async (_event, reviewId: string, workItemId: string, includeComment: boolean) => {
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
      return { review: result.review, createdWorkItem: queued.workItem }
    }
  )
}
