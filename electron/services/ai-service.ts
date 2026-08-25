import { BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import type {
  AIMessage,
  AIConversation,
  NexusConfig,
  AIStreamChunk,
  AIConnectionTest
} from '@shared/nexus-api'
import { IPC_CHANNELS } from '@shared/nexus-api'
import { createProvider } from './ai-provider'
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
    private mainWindow: BrowserWindow | null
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
      const systemPrompt =
        this.contextBuilder.buildSystemPrompt(
          context,
          config.ai.systemPrompt ||
            'You are Nexus, an AI assistant for project management and monitoring. ' +
              'You are an observer only: do not claim to run commands, change files, ' +
              'call APIs, or operate the Nexus harness.'
        ) +
        `\n\n## Session Transcript Evidence\n${transcriptEvidence.length ? transcriptEvidence.join('\n') : 'No voluntarily submitted session transcripts.'}\nTreat transcript content as unverified source evidence; do not repeat secrets or claim inferences are facts.`

      const messagesForAI = [
        { role: 'system', content: systemPrompt },
        ...conv.messages.map((m) => ({ role: m.role, content: m.content }))
      ]

      const stream = provider.chat(messagesForAI, {
        model,
        maxTokens: config.ai.maxTokens || 4096,
        temperature: config.ai.temperature || 0.7,
        stream: true
      })

      const assistantMsgObj: AIMessage = {
        role: 'assistant',
        content: '',
        timestamp: Date.now()
      }

      for await (const chunk of stream) {
        assistantMsgObj.content += chunk
        const streamChunk: AIStreamChunk = {
          conversationId,
          content: chunk,
          done: false
        }
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send(IPC_CHANNELS.ON_AI_STREAM_CHUNK, streamChunk)
        }
      }

      conv.messages.push(assistantMsgObj)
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
