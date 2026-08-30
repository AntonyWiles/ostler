import type { BrowserWindow } from 'electron'
import { handleIpc } from './handle-ipc'
import {
  IPC_CHANNELS,
  type HarnessTask,
  type PlanningWorkItem,
  type WatchedProject
} from '@shared/nexus-api'
import type { ConfigStore } from '../config-store'
import type { EventDatabase } from '../services/event-database'
import type { ImprovementReviewService } from '../services/improvement-review-service'
import type { PlanningService } from '../services/planning-service'
import type { TaskReviewService } from '../services/task-review-service'
export interface AiHandlerDependencies {
  dataDir: string
  configStore: ConfigStore
  database: EventDatabase
  improvementReviewService: ImprovementReviewService
  planningService: PlanningService
  taskReviewService: TaskReviewService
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
}
/** Registers reporting-only AI chat, improvement review, and task-review IPC. */
export function registerAiHandlers({
  dataDir,
  configStore,
  database,
  improvementReviewService,
  planningService,
  taskReviewService,
  getMainWindow,
  getProject,
  queueWorkItemForHarness,
  notifyHarnessState
}: AiHandlerDependencies): void {
  let aiService: import('../services/ai-service').AIService | null = null
  let projectNotesService: import('../services/project-notes-service').ProjectNotesService | null =
    null // --- AI Chat ---
  handleIpc(
    IPC_CHANNELS.SEND_MESSAGE,
    async (_event, conversationId: string, message: string, projectScope: string | null) => {
      if (projectScope) getProject(projectScope)
      if (!aiService) {
        const { AIService } = await import('../services/ai-service')
        aiService = new AIService(() => configStore.get(), database, getMainWindow()!)
      }
      await aiService.sendMessage(conversationId, message, projectScope)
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
      if (projectId) getProject(projectId)
      if (!aiService) {
        const { AIService } = await import('../services/ai-service')
        aiService = new AIService(() => configStore.get(), database, getMainWindow()!)
      }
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
      const path = projectNotesService.saveStatusNote(project, content)
      // The latest approved response is also the project's visible current
      // status. The complete dated history remains in status.md.
      configStore.updateProject(projectId, { notes: content.trim() })
      return path
    }
  )
  handleIpc(IPC_CHANNELS.DELETE_CONVERSATION, async (_event, id: string) => {
    database.deleteConversation(id)
    return undefined
  })
  handleIpc(IPC_CHANNELS.TEST_AI_CONNECTION, async () => {
    if (!aiService) {
      const { AIService } = await import('../services/ai-service')
      aiService = new AIService(() => configStore.get(), database, getMainWindow()!)
    }
    const result = await aiService.testConnection()
    return result
  })
  // --- Scheduled AI improvement reviews ---
  handleIpc(IPC_CHANNELS.GET_IMPROVEMENT_REVIEW, async (_event, projectId: string) => {
    getProject(projectId)
    return improvementReviewService.getReview(projectId)
  })
  handleIpc(IPC_CHANNELS.REFRESH_IMPROVEMENT_REVIEW, async (_event, projectId: string) => {
    const project = getProject(projectId)
    return await improvementReviewService.refresh(project, 'manual')
  })
  handleIpc(
    IPC_CHANNELS.ANNOTATE_IMPROVEMENT_SUGGESTION,
    async (_event, projectId: string, suggestionId: string, annotation: string) => {
      getProject(projectId)
      return improvementReviewService.annotate(projectId, suggestionId, annotation)
    }
  )
  handleIpc(
    IPC_CHANNELS.PREPARE_IMPROVEMENT_TASK_DRAFT,
    async (
      _event,
      projectId: string,
      suggestionId: string,
      taskName: string,
      taskDescription: string
    ) => {
      getProject(projectId)
      return improvementReviewService.prepareTaskDraft(
        projectId,
        suggestionId,
        taskName,
        taskDescription
      )
    }
  )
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
      if (item.projectId !== projectId) throw new Error('Work item does not belong to this project')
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
