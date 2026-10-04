import { BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import type {
  AIMessage,
  AIMessageAttachment,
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
  visionEnabled,
  type ProjectChatPlanningSnapshot
} from '@shared/nexus-api'
import { IPC_CHANNELS } from '@shared/nexus-api'
import {
  chatWithImageFallback,
  createProvider,
  listProviderModels,
  type AIChatMessage
} from './ai-provider'
import {
  contentWithImages,
  libraryContextHasContent,
  libraryImageParts,
  type LibraryAiReader
} from './library-ai-parts'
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
    private getPlanningSnapshot?: (projectId: string) => ProjectChatPlanningSnapshot,
    private getLibrary: () => LibraryAiReader | null = () => null,
    /** Read-only: how much merged agent work the owner's checkout is missing. */
    private readCommitsNotInCheckout?: (projectId: string) => Promise<number | null>
  ) {
    this.contextBuilder = new AIContextBuilder()
  }

  public setMainWindow(win: BrowserWindow | null): void {
    this.mainWindow = win
  }

  async sendMessage(
    conversationId: string,
    userMessage: string,
    projectScope: string | null,
    selectedItemIds: string[] = []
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

      // Only the project notes chat reads the library, and an attachment is
      // stored by id and revision only: image data never enters the history.
      const library = this.getLibrary()
      const libraryProjectId = projectScope && conv.projectId === projectScope ? projectScope : null
      const attachments: AIMessageAttachment[] = []
      if (library && libraryProjectId) {
        for (const id of selectedItemIds) {
          const item = library.aiVisibleItem(libraryProjectId, id)
          if (item && !attachments.some((entry) => entry.libraryItemId === item.id)) {
            attachments.push({ libraryItemId: item.id, revision: item.revision })
          }
        }
      }
      const userMsgObj: AIMessage = {
        role: 'user',
        content: userMessage,
        timestamp: Date.now(),
        ...(attachments.length > 0 ? { attachments } : {})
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
      const notesProject =
        projectScope && conv.projectId === projectScope ? filteredProjects[0] : null

      // The library context for this turn. Attachments are selected newest
      // first -- this message's, then earlier ones -- so the one builder
      // re-attaches the most recent images up to its per-request cap and
      // lists the older ones as text lines.
      const libraryContext =
        notesProject && library
          ? library.buildLibraryAiContext(notesProject.id, {
              selectedItemIds: [...conv.messages]
                .reverse()
                .flatMap((m) => (m.attachments ?? []).map((entry) => entry.libraryItemId))
            })
          : null
      const useLibrary =
        notesProject && library && libraryContext && libraryContextHasContent(libraryContext)
          ? { library, context: libraryContext, projectId: notesProject.id }
          : null

      if (notesProject && this.getPlanningSnapshot) {
        let commitsNotInCheckout: number | null = null
        try {
          commitsNotInCheckout = (await this.readCommitsNotInCheckout?.(notesProject.id)) ?? null
        } catch {
          // Unknown is fine: the chat simply does not mention it.
        }
        systemPrompt += `\n\n${buildProjectChatAddendum({
          projectName: notesProject.name,
          planning: this.getPlanningSnapshot(notesProject.id),
          library: useLibrary ? useLibrary.context.markdown : undefined,
          commitsNotInCheckout
        })}`
      }

      // Images go with the newest user message, after its text.
      const imageParts = useLibrary
        ? libraryImageParts(useLibrary.library, useLibrary.projectId, useLibrary.context)
        : []
      const lastUserIndex = conv.messages.map((m) => m.role).lastIndexOf('user')
      const messagesForAI: AIChatMessage[] = [
        { role: 'system', content: systemPrompt },
        ...conv.messages.map((m, index) => ({
          role: m.role,
          content: index === lastUserIndex ? contentWithImages(m.content, imageParts) : m.content
        }))
      ]

      let visionWarning: string | undefined
      const stream = chatWithImageFallback(
        provider,
        messagesForAI,
        {
          model,
          // `??`, not `||`: a deliberate temperature of 0 is the setting people
          // reach for when they want repeatable answers, and `||` silently
          // turned it into 0.7.
          maxTokens: config.ai.maxTokens ?? 4096,
          temperature: config.ai.temperature ?? 0.7,
          stream: true
        },
        {
          vision: visionEnabled(config.ai.vision),
          onWarning: (warning) => {
            visionWarning = warning
          }
        }
      )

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
        const doneChunk: AIStreamChunk = {
          conversationId,
          content: '',
          done: true,
          ...(visionWarning ? { warning: visionWarning } : {})
        }
        this.mainWindow.webContents.send(IPC_CHANNELS.ON_AI_STREAM_CHUNK, doneChunk)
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
