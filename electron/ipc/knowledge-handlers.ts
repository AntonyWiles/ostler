import { app, dialog, type BrowserWindow } from 'electron'
import { handleIpc } from './handle-ipc'
import * as fs from 'node:fs'
import { IPC_CHANNELS } from '@shared/nexus-api'
import type {
  AIDecisionApproval,
  AgentConversationReport,
  AgentConversationReportAnnotation,
  WatchedProject
} from '@shared/nexus-api'
import type { AgentConversationService } from '../services/agent-conversation-service'
import type { AIPlanningService } from '../services/ai-planning-service'
import type { EventDatabase } from '../services/event-database'
import type { PlanningService } from '../services/planning-service'
import type { ProjectKnowledgeService } from '../services/project-knowledge-service'
import { isWithinRoot } from '../paths'
import { assertDestinationProjectOutput } from '../services/ai-project-boundary'
export interface KnowledgeHandlerDependencies {
  database: EventDatabase
  agentConversationService: AgentConversationService
  aiPlanningService: AIPlanningService
  planningService: PlanningService
  projectKnowledgeService: ProjectKnowledgeService
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  validateProjectRelativePath(project: WatchedProject, relativePath: string): string
  formatAgentConversationReportMarkdown(
    report: AgentConversationReport,
    annotations: AgentConversationReportAnnotation[],
    projectName: string
  ): string
}
/** Registers project knowledge and imported agent-conversation IPC. */
export function registerKnowledgeHandlers({
  database,
  agentConversationService,
  aiPlanningService,
  planningService,
  projectKnowledgeService,
  getMainWindow,
  getProject,
  validateProjectRelativePath,
  formatAgentConversationReportMarkdown
}: KnowledgeHandlerDependencies): void {
  handleIpc(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE, async (_event, projectId: string) => {
    getProject(projectId)
    const documents = database.getProjectKnowledge(projectId)
    return {
      documents,
      folders: database.getProjectKnowledgeFolders(projectId),
      lastScanAt: documents.length ? Math.max(...documents.map((item) => item.indexedAt)) : null,
      summary: aiPlanningService.getProjectBrief(projectId)
    }
  })
  handleIpc(IPC_CHANNELS.ADD_PROJECT_KNOWLEDGE_FOLDER, async (_event, projectId: string) => {
    const project = getProject(projectId)
    const result = await dialog.showOpenDialog(getMainWindow()!, {
      defaultPath: project.path,
      properties: ['openDirectory'],
      title: 'Add document folder'
    })
    if (result.canceled || !result.filePaths[0]) return null
    const folderPath = fs.realpathSync.native(result.filePaths[0])
    if (!isWithinRoot(folderPath, project.path))
      throw new Error('Document folders must be inside the watched project.')
    database.addProjectKnowledgeFolder(projectId, folderPath)
    return await projectKnowledgeService.scan(project)
  })
  handleIpc(
    IPC_CHANNELS.REMOVE_PROJECT_KNOWLEDGE_FOLDER,
    async (_event, projectId: string, folderPath: string) => {
      getProject(projectId)
      const folder = database
        .getProjectKnowledgeFolders(projectId)
        .find((candidate) => candidate.path === folderPath)
      if (!folder) throw new Error('Document folder not found')
      database.removeProjectKnowledgeFolder(projectId, folder.path)
      await projectKnowledgeService.scan(getProject(projectId))
      return undefined
    }
  )
  handleIpc(IPC_CHANNELS.CLEAR_PROJECT_KNOWLEDGE, async (_event, projectId: string) => {
    getProject(projectId)
    database.clearProjectKnowledge(projectId)
    return undefined
  })
  handleIpc(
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
      getProject(projectId)
      return database.updateProjectKnowledge(projectId, documentId, updates)
    }
  )
  handleIpc(
    IPC_CHANNELS.GENERATE_KNOWLEDGE_PROMPT,
    async (_event, projectId: string, documentId: string) => {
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
      return prompt
    }
  )
  handleIpc(
    IPC_CHANNELS.REGENERATE_PROJECT_KNOWLEDGE,
    async (_event, projectId: string, documentId: string, instruction: string) => {
      getProject(projectId)
      const item = database
        .getProjectKnowledge(projectId)
        .find((candidate) => candidate.id === documentId)
      if (!item) throw new Error('Knowledge document not found')
      const content = await aiPlanningService.regenerateKnowledge(item.content, instruction)
      return database.updateProjectKnowledge(projectId, documentId, {
        content,
        feedback: instruction,
        status: 'needs-review'
      })
    }
  )
  handleIpc(IPC_CHANNELS.GET_PROJECT_KNOWLEDGE_IGNORES, async (_event, projectId: string) => {
    getProject(projectId)
    return database.getProjectKnowledgeIgnores(projectId)
  })
  handleIpc(
    IPC_CHANNELS.IGNORE_PROJECT_KNOWLEDGE_FILE,
    async (_event, projectId: string, documentId: string) => {
      getProject(projectId)
      return database.ignoreProjectKnowledgeFile(projectId, documentId)
    }
  )
  handleIpc(
    IPC_CHANNELS.RESTORE_PROJECT_KNOWLEDGE_FILE,
    async (_event, projectId: string, relativePath: string) => {
      const project = getProject(projectId)
      validateProjectRelativePath(project, relativePath)
      database.restoreProjectKnowledgeFile(projectId, relativePath)
      return undefined
    }
  )
  handleIpc(IPC_CHANNELS.GET_AGENT_CONVERSATIONS, async (_event, projectId: string) => {
    getProject(projectId)
    const sources = database.getAgentConversationSources(projectId)
    const conversations = database.getAgentConversations(projectId)
    return {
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
  })
  handleIpc(IPC_CHANNELS.ADD_AGENT_CONVERSATION_SOURCE, async (_event, projectId: string) => {
    getProject(projectId)
    const result = await dialog.showOpenDialog(getMainWindow()!, {
      defaultPath: app.getPath('home'),
      properties: ['openDirectory'],
      title: 'Add agent conversation folder'
    })
    if (result.canceled || !result.filePaths[0]) return null
    const folderPath = fs.realpathSync.native(result.filePaths[0])
    database.addAgentConversationSource(projectId, folderPath)
    return await agentConversationService.scan(getProject(projectId))
  })
  handleIpc(
    IPC_CHANNELS.REMOVE_AGENT_CONVERSATION_SOURCE,
    async (_event, projectId: string, folderPath: string) => {
      getProject(projectId)
      const source = database
        .getAgentConversationSources(projectId)
        .find((candidate) => candidate.path === folderPath)
      if (!source) throw new Error('Agent conversation folder not found')
      database.removeAgentConversationSource(projectId, source.path)
      return undefined
    }
  )
  handleIpc(IPC_CHANNELS.IMPORT_AGENT_CONVERSATIONS, async (_event, projectId: string) => {
    return await agentConversationService.scan(getProject(projectId))
  })
  handleIpc(IPC_CHANNELS.GENERATE_AGENT_CONVERSATION_REPORT, async (_event, projectId: string) => {
    getProject(projectId)
    const report = await aiPlanningService.generateAgentConversationReport(
      projectId,
      database.getAgentConversations(projectId)
    )
    return database.saveAgentConversationReport(report)
  })
  handleIpc(
    IPC_CHANNELS.DELETE_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string) => {
      getProject(projectId)
      database.deleteAgentConversationReport(projectId, reportId)
      return undefined
    }
  )
  handleIpc(
    IPC_CHANNELS.EXPORT_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string) => {
      const project = getProject(projectId)
      const entry = database
        .getAgentConversationReportHistory(projectId)
        .find((candidate) => candidate.report.reportId === reportId)
      if (!entry) throw new Error('Conversation report was not found for this project')
      const saveResult = await dialog.showSaveDialog(getMainWindow()!, {
        title: 'Export Agent Conversation Report',
        defaultPath: `nexus-agent-report-${project.name.replace(/[^a-z0-9_-]+/gi, '-')}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }]
      })
      if (saveResult.canceled || !saveResult.filePath) {
        return ''
      }
      fs.writeFileSync(
        saveResult.filePath,
        formatAgentConversationReportMarkdown(entry.report, entry.annotations, project.name),
        'utf8'
      )
      return saveResult.filePath
    }
  )
  handleIpc(
    IPC_CHANNELS.ANNOTATE_AGENT_CONVERSATION_REPORT,
    async (_event, projectId: string, reportId: string, annotation: string) => {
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
      return database.saveAgentConversationReportAnnotation(
        projectId,
        reportId,
        annotation.trim().slice(0, 8000),
        aiResponse
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.IMPROVE_PLANNING_WORK_ITEM,
    async (_event, projectId: string, workItemId: string) => {
      const project = getProject(projectId)
      const item = planningService.getWorkItem(workItemId)
      if (item.projectId !== projectId) {
        throw new Error('Planning work item belongs to another project')
      }
      return await aiPlanningService.improveWorkItem(
        projectId,
        project.name,
        item,
        planningService.listWorkItems(projectId)
      )
    }
  )
  handleIpc(
    IPC_CHANNELS.DRAFT_AI_DECISION,
    async (_event, projectId: string, workItemId?: string) => {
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
      return await aiPlanningService.draftDecision(projectId, project.name, evidence)
    }
  )
  handleIpc(
    IPC_CHANNELS.APPROVE_AI_DECISION,
    async (_event, projectId: string, draftId: string, approval: AIDecisionApproval) => {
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
      return decision
    }
  )
}
