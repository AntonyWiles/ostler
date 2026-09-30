import { BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import type {
  AIMessage,
  AIConversation,
  NexusConfig,
  AIStreamChunk,
  AIConnectionTest,
  AIModelInfo
} from '@shared/nexus-api'
import {
  appendSessionTranscriptEvidence,
  buildProjectChatAddendum,
  NEXUS_AI_CHAT_FALLBACK_SYSTEM_PROMPT,
  type ProjectChatPlanningSnapshot
} from '@shared/nexus-api'
import { IPC_CHANNELS } from '@shared/nexus-api'
import { createProvider, listProviderModels } from './ai-provider'
import { AIContextBuilder } from './ai-context-builder'
import { EventDatabase } from './event-database'
import { getRuntimeApiKey } from './runtime-credentials'

/**
 * Built-in AI is intentionally a text-only reporting surface. It must not
 * import or invoke harness control-plane services; external harness agents
 * remain the sole control plane for sessions and workspaces.
 */

export class AIService {
  private contextBuilder: AIContextBuilder

  constructor(
    private getConfig: () => NexusConfig,
    private database: EventDatabase,
    private mainWindow: BrowserWindow | null,
    private getPlanningSnapshot?: (projectId: string) => ProjectChatPlanningSnapshot
  ) {
    this.contextBuilder = new AIContextBuilder()
  }

  public setMainWindow(win: BrowserWindow | null): void {
    this.mainWindow = win
  }

  async sendMessage(
    conversationId: string,
    userMessage: string,
    projectScope: string | null
  ): Promise<void> {
    // Held outside the try so a failure part-way through a reply can still
    // save what the model had already produced.
    let conversation: AIConversation | null = null
    let assistantMsgObj: AIMessage | null = null
    try {
      const conv = this.database.getConversation(conversationId)
      if (!conv) throw new Error('Conversation not found')

      const config = this.getConfig()
      const apiKey = getRuntimeApiKey(config)
      if (!config.ai.provider || !apiKey) {
        throw new Error('AI Provider or API Key not configured')
      }

      const userMsgObj: AIMessage = {
        role: 'user',
        content: userMessage,
        timestamp: Date.now()
      }
      conv.messages.push(userMsgObj)
      this.database.updateConversationMessages(conversationId, conv.messages)
      conversation = conv

      const model = config.ai.model || 'gpt-4o'
      const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)

      const filteredProjects = config.projects.filter(
        (project) => project.enabled && (!projectScope || project.id === projectScope)
      )
      if (projectScope && filteredProjects.length === 0) {
        throw new Error('Project is disabled or unavailable')
      }

      // Keep prompt size bounded while retaining the full commit messages in
      // the local database for later retrieval and future UI views.
      const commitHistory = new Map(
        filteredProjects.map((project) => [
          project.id,
          this.database.getGitEvents(project.id, 20).map((commit) => ({
            hash: commit.abbreviatedHash,
            subject: commit.message,
            body: commit.body,
            author: commit.author,
            date: commit.date
          }))
        ])
      )
      const transcriptEvidence = filteredProjects
        .flatMap((project) =>
          this.database
            .getRecentSessionTranscripts(project.id, 10)
            .flatMap((transcript) =>
              transcript.entries.map(
                (entry) =>
                  `[${project.name} / session ${transcript.sessionId} / ${entry.role}] ${entry.content}`
              )
            )
        )
        .slice(0, 100)

      const context = this.contextBuilder.buildContext(
        filteredProjects,
        new Map(),
        new Map(),
        new Map(),
        commitHistory
      )
      let systemPrompt = appendSessionTranscriptEvidence(
        this.contextBuilder.buildSystemPrompt(
          context,
          config.ai.systemPrompt || NEXUS_AI_CHAT_FALLBACK_SYSTEM_PROMPT
        ),
        transcriptEvidence
      )

      // Only the project notes chat knows it is in Nexus and may propose
      // planning records. It goes last so it outranks a user-edited base prompt.
      const notesProject = projectScope && conv.projectId === projectScope ? filteredProjects[0] : null
      if (notesProject && this.getPlanningSnapshot) {
        systemPrompt += `\n\n${buildProjectChatAddendum({
          projectName: notesProject.name,
          planning: this.getPlanningSnapshot(notesProject.id)
        })}`
      }

      const messagesForAI = [
        { role: 'system', content: systemPrompt },
        ...conv.messages.map((m) => ({ role: m.role, content: m.content }))
      ]

      const stream = provider.chat(messagesForAI, {
        model,
        // `??`, not `||`: a deliberate temperature of 0 is the setting people
        // reach for when they want repeatable answers, and `||` silently
        // turned it into 0.7.
        maxTokens: config.ai.maxTokens ?? 4096,
        temperature: config.ai.temperature ?? 0.7,
        stream: true
      })

      const assistantMessage: AIMessage = {
        role: 'assistant',
        content: '',
        timestamp: Date.now()
      }
      assistantMsgObj = assistantMessage

      for await (const chunk of stream) {
        assistantMessage.content += chunk
        const streamChunk: AIStreamChunk = {
          conversationId,
          content: chunk,
          done: false
        }
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send(IPC_CHANNELS.ON_AI_STREAM_CHUNK, streamChunk)
        }
      }

      conv.messages.push(assistantMessage)
      this.database.updateConversationMessages(conversationId, conv.messages)

      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.ON_AI_STREAM_CHUNK, {
          conversationId,
          content: '',
          done: true
        })
      }
    } catch (error) {
      console.error('AI Error:', error)
      const errMessage = error instanceof Error ? error.message : String(error)
      // The reader watched this text stream in; dropping it on the floor left
      // the stored conversation ending on an unanswered user message, which
      // the next turn would then send back to the model as-is.
      if (conversation && assistantMsgObj && assistantMsgObj.content) {
        try {
          assistantMsgObj.content += `\n\n**Error:** ${errMessage}`
          conversation.messages.push(assistantMsgObj)
          this.database.updateConversationMessages(conversationId, conversation.messages)
        } catch (saveError) {
          console.error('Failed to save the partial AI reply:', saveError)
        }
      }
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send(IPC_CHANNELS.ON_AI_STREAM_CHUNK, {
          conversationId,
          content: `\n\n**Error:** ${errMessage}`,
          done: true
        })
      }
      throw error
    }
  }

  async testConnection(): Promise<AIConnectionTest> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!apiKey) {
      throw new Error('API Key is missing')
    }
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(
      config.ai.provider || 'openai',
      config.ai.baseUrl || '',
      apiKey,
      model
    )
    return provider.testConnection(model)
  }

  async listModels(): Promise<AIModelInfo[]> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!apiKey) {
      throw new Error('API Key is missing')
    }
    return listProviderModels(config.ai.provider || 'openai', config.ai.baseUrl || '', apiKey)
  }

  async createConversation(
    title?: string,
    projectId: string | null = null
  ): Promise<AIConversation> {
    const id = uuidv4()
    const finalTitle = title || 'New Conversation'
    this.database.createConversation(id, finalTitle, projectId)
    const conv = this.database.getConversation(id)
    if (!conv) {
      return {
        id,
        timestamp: Date.now(),
        projectId,
        title: finalTitle,
        messages: []
      }
    }
    return conv
  }

  async deleteConversation(id: string): Promise<void> {
    this.database.deleteConversation(id)
  }

  async getConversations(): Promise<AIConversation[]> {
    return this.database.getConversations()
  }

  async getConversation(id: string): Promise<AIConversation | null> {
    return this.database.getConversation(id)
  }
}
