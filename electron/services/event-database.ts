import Database from 'better-sqlite3'
import * as fs from 'fs'
import {
  WatchEvent,
  EventQuery,
  EventStats,
  GitCommit,
  AIConversation,
  AIMessage,
  SessionTranscript,
  DatabaseStats
} from '@shared/nexus-api'
import { ChatRepository } from './database/chat-repository'
import { HarnessRepository, type HarnessEventRecord } from './database/harness-repository'
import { WatchEventRepository } from './database/watch-event-repository'
import { GitEventRepository } from './database/git-event-repository'
import { KnowledgeRepository } from './database/knowledge-repository'
import { ConversationRepository } from './database/conversation-repository'

type HarnessEventRow = HarnessEventRecord

interface CountRow {
  count: number
}

interface MinTimeRow {
  minTime: number | null
}

export class EventDatabase {
  private db: Database.Database
  private dbPath: string
  private readonly chatRepository: ChatRepository
  private readonly harnessRepository: HarnessRepository
  private readonly watchEventRepository: WatchEventRepository
  private readonly gitEventRepository: GitEventRepository
  private readonly knowledgeRepository: KnowledgeRepository
  private readonly conversationRepository: ConversationRepository

  /**
   * Initializes the event database
   * @param dbPath Path to the SQLite database file
   */
  constructor(dbPath: string) {
    this.dbPath = dbPath
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.migrate()
    this.chatRepository = new ChatRepository(this.db)
    this.harnessRepository = new HarnessRepository(this.db)
    this.watchEventRepository = new WatchEventRepository(this.db)
    this.gitEventRepository = new GitEventRepository(this.db)
    this.knowledgeRepository = new KnowledgeRepository(this.db)
    this.conversationRepository = new ConversationRepository(this.db)
  }

  /**
   * Creates necessary tables and indexes if they don't exist
   */
  private migrate(): void {
    try {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          path TEXT NOT NULL UNIQUE,
          color TEXT,
          enabled INTEGER DEFAULT 1,
          notes TEXT DEFAULT '',
          tags TEXT DEFAULT '[]',
          added_at INTEGER NOT NULL,
          last_activity INTEGER
        );

        CREATE TABLE IF NOT EXISTS watch_events (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          type TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          extension TEXT DEFAULT '',
          size_bytes INTEGER,
          category TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS git_events (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          hash TEXT NOT NULL,
          abbreviated_hash TEXT DEFAULT '',
          author TEXT DEFAULT '',
          message TEXT DEFAULT '',
          body TEXT DEFAULT '',
          date TEXT DEFAULT '',
          files_changed INTEGER DEFAULT 0,
          insertions INTEGER DEFAULT 0,
          deletions INTEGER DEFAULT 0,
          branch TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS harness_events (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          agent_session_id TEXT DEFAULT '',
          agent_title TEXT DEFAULT '',
          details TEXT DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS ai_conversations (
          id TEXT PRIMARY KEY,
          timestamp INTEGER NOT NULL,
          project_id TEXT,
          title TEXT DEFAULT 'New conversation',
          messages TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE IF NOT EXISTS session_transcripts (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          session_id TEXT NOT NULL,
          received_at INTEGER NOT NULL,
          entries TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS project_knowledge (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          extension TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          modified_at INTEGER NOT NULL,
          indexed_at INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'needs-review',
          feedback TEXT NOT NULL DEFAULT '',
          UNIQUE(project_id, relative_path)
        );
        CREATE INDEX IF NOT EXISTS idx_project_knowledge_project ON project_knowledge(project_id, relative_path);

        CREATE TABLE IF NOT EXISTS project_knowledge_ignores (
          project_id TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          ignored_at INTEGER NOT NULL,
          PRIMARY KEY(project_id, relative_path)
        );

        CREATE TABLE IF NOT EXISTS project_knowledge_folders (
          project_id TEXT NOT NULL,
          path TEXT NOT NULL,
          added_at INTEGER NOT NULL,
          PRIMARY KEY(project_id, path)
        );

        CREATE TABLE IF NOT EXISTS agent_conversation_sources (
          project_id TEXT NOT NULL,
          path TEXT NOT NULL,
          added_at INTEGER NOT NULL,
          last_imported_at INTEGER,
          PRIMARY KEY(project_id, path)
        );

        CREATE TABLE IF NOT EXISTS agent_conversations (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          source_path TEXT NOT NULL,
          source_file TEXT NOT NULL,
          provider TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          message_count INTEGER NOT NULL,
          modified_at INTEGER NOT NULL,
          imported_at INTEGER NOT NULL,
          UNIQUE(project_id, source_file)
        );
        CREATE INDEX IF NOT EXISTS idx_agent_conversations_project ON agent_conversations(project_id, modified_at DESC);

        CREATE TABLE IF NOT EXISTS agent_conversation_reports (
          project_id TEXT PRIMARY KEY,
          report TEXT NOT NULL,
          generated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_conversation_report_history (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          report TEXT NOT NULL,
          generated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_conversation_report_history_project
          ON agent_conversation_report_history(project_id, generated_at DESC);

        CREATE TABLE IF NOT EXISTS agent_conversation_report_annotations (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          annotation TEXT NOT NULL,
          ai_response TEXT,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_conversation_report_annotations_report
          ON agent_conversation_report_annotations(report_id, created_at ASC);

        CREATE INDEX IF NOT EXISTS idx_watch_events_project_time ON watch_events(project_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_watch_events_category ON watch_events(category, timestamp);
        CREATE INDEX IF NOT EXISTS idx_git_events_project_time ON git_events(project_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_harness_events_project ON harness_events(project_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_ai_conversations_time ON ai_conversations(timestamp);
        CREATE INDEX IF NOT EXISTS idx_session_transcripts_project_session ON session_transcripts(project_id, session_id, received_at);
      `)
      // Existing installations predate commit bodies and allowed duplicate observations
      // across application restarts. Keep the newest record before enforcing identity.
      const columns = this.db.prepare('PRAGMA table_info(git_events)').all() as { name: string }[]
      if (!columns.some((column) => column.name === 'body')) {
        this.db.exec("ALTER TABLE git_events ADD COLUMN body TEXT DEFAULT ''")
      }
      this.db.exec(`
        DELETE FROM git_events
        WHERE rowid NOT IN (
          SELECT MAX(rowid) FROM git_events GROUP BY project_id, hash
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_git_events_project_hash ON git_events(project_id, hash);
      `)
    } catch (error) {
      console.error('Failed to run database migrations:', error)
      throw error
    }
  }

  insertSessionTranscript(transcript: SessionTranscript): void {
    this.harnessRepository.insertTranscript(transcript)
  }

  getSessionTranscript(projectId: string, sessionId: string): SessionTranscript | null {
    return this.harnessRepository.getTranscript(projectId, sessionId)
  }

  getRecentSessionTranscripts(projectId: string, limit = 20): SessionTranscript[] {
    return this.harnessRepository.listTranscripts(projectId, limit)
  }

  replaceProjectKnowledge: KnowledgeRepository['replaceProjectKnowledge'] = (...args) =>
    this.knowledgeRepository.replaceProjectKnowledge(...args)
  getProjectKnowledge: KnowledgeRepository['getProjectKnowledge'] = (...args) =>
    this.knowledgeRepository.getProjectKnowledge(...args)
  getProjectKnowledgeFolders: KnowledgeRepository['getProjectKnowledgeFolders'] = (...args) =>
    this.knowledgeRepository.getProjectKnowledgeFolders(...args)
  addProjectKnowledgeFolder: KnowledgeRepository['addProjectKnowledgeFolder'] = (...args) =>
    this.knowledgeRepository.addProjectKnowledgeFolder(...args)
  removeProjectKnowledgeFolder: KnowledgeRepository['removeProjectKnowledgeFolder'] = (...args) =>
    this.knowledgeRepository.removeProjectKnowledgeFolder(...args)
  clearProjectKnowledge: KnowledgeRepository['clearProjectKnowledge'] = (...args) =>
    this.knowledgeRepository.clearProjectKnowledge(...args)
  updateProjectKnowledge: KnowledgeRepository['updateProjectKnowledge'] = (...args) =>
    this.knowledgeRepository.updateProjectKnowledge(...args)
  getProjectKnowledgeIgnores: KnowledgeRepository['getProjectKnowledgeIgnores'] = (...args) =>
    this.knowledgeRepository.getProjectKnowledgeIgnores(...args)
  ignoreProjectKnowledgeFile: KnowledgeRepository['ignoreProjectKnowledgeFile'] = (...args) =>
    this.knowledgeRepository.ignoreProjectKnowledgeFile(...args)
  restoreProjectKnowledgeFile: KnowledgeRepository['restoreProjectKnowledgeFile'] = (...args) =>
    this.knowledgeRepository.restoreProjectKnowledgeFile(...args)
  getAgentConversationSources: ConversationRepository['getAgentConversationSources'] = (...args) =>
    this.conversationRepository.getAgentConversationSources(...args)
  addAgentConversationSource: ConversationRepository['addAgentConversationSource'] = (...args) =>
    this.conversationRepository.addAgentConversationSource(...args)
  removeAgentConversationSource: ConversationRepository['removeAgentConversationSource'] = (
    ...args
  ) => this.conversationRepository.removeAgentConversationSource(...args)
  replaceAgentConversationsForSource: ConversationRepository['replaceAgentConversationsForSource'] =
    (...args) => this.conversationRepository.replaceAgentConversationsForSource(...args)
  getAgentConversations: ConversationRepository['getAgentConversations'] = (...args) =>
    this.conversationRepository.getAgentConversations(...args)
  saveAgentConversationReport: ConversationRepository['saveAgentConversationReport'] = (...args) =>
    this.conversationRepository.saveAgentConversationReport(...args)
  getAgentConversationReport: ConversationRepository['getAgentConversationReport'] = (...args) =>
    this.conversationRepository.getAgentConversationReport(...args)
  getAgentConversationReportHistory: ConversationRepository['getAgentConversationReportHistory'] = (
    ...args
  ) => this.conversationRepository.getAgentConversationReportHistory(...args)
  deleteAgentConversationReport: ConversationRepository['deleteAgentConversationReport'] = (
    ...args
  ) => this.conversationRepository.deleteAgentConversationReport(...args)
  saveAgentConversationReportAnnotation: ConversationRepository['saveAgentConversationReportAnnotation'] =
    (...args) => this.conversationRepository.saveAgentConversationReportAnnotation(...args)
  insertWatchEvent(event: WatchEvent): void {
    this.watchEventRepository.insert(event)
  }

  getRecentEvents(query: EventQuery): WatchEvent[] {
    return this.watchEventRepository.list(query)
  }

  getEventStats(projectId: string, windowMs: number): EventStats {
    return this.watchEventRepository.getStats(projectId, windowMs)
  }
  insertGitEvent(projectId: string, commit: GitCommit & { branch: string }): void {
    this.gitEventRepository.insert(projectId, commit)
  }

  getLatestGitHash(projectId: string): string | null {
    return this.gitEventRepository.getLatestHash(projectId)
  }

  getGitEvents(projectId: string, limit: number): GitCommit[] {
    return this.gitEventRepository.list(projectId, limit)
  }
  /**
   * Inserts a test harness agent event
   */
  insertHarnessEvent(event: {
    id: string
    projectId: string
    timestamp: number
    eventType: string
    agentSessionId: string
    agentTitle: string
    details: string
  }): void {
    try {
      this.harnessRepository.insertEvent(event)
    } catch (error) {
      console.error('Failed to insert harness event:', error)
    }
  }

  /**
   * Retrieves recent harness events for a project
   */
  getHarnessEvents(projectId: string, limit: number): HarnessEventRow[] {
    try {
      return this.harnessRepository.listEvents(projectId, limit)
    } catch (error) {
      console.error('Failed to get harness events:', error)
      return []
    }
  }

  /**
   * Creates a new AI conversation
   */
  createConversation(id: string, title: string, projectId: string | null): void {
    try {
      this.chatRepository.create(id, title, projectId)
    } catch (error) {
      console.error('Failed to create conversation:', error)
    }
  }

  /**
   * Retrieves all AI conversations
   */
  getConversations(): AIConversation[] {
    try {
      return this.chatRepository.list()
    } catch (error) {
      console.error('Failed to get conversations:', error)
      return []
    }
  }

  /**
   * Retrieves a single AI conversation by ID
   */
  getConversation(id: string): AIConversation | null {
    try {
      return this.chatRepository.get(id)
    } catch (error) {
      console.error('Failed to get conversation:', error)
      return null
    }
  }

  /**
   * Updates the messages in an AI conversation
   */
  updateConversationMessages(id: string, messages: AIMessage[]): void {
    try {
      this.chatRepository.updateMessages(id, messages)
    } catch (error) {
      console.error('Failed to update conversation messages:', error)
    }
  }

  /**
   * Deletes an AI conversation
   */
  deleteConversation(id: string): void {
    try {
      this.chatRepository.delete(id)
    } catch (error) {
      console.error('Failed to delete conversation:', error)
    }
  }

  /**
   * Prunes old events from the database
   */
  prune(olderThanDays: number): { deletedCount: number } {
    try {
      const threshold = Date.now() - olderThanDays * 24 * 60 * 60 * 1000
      let deletedCount = 0

      this.db.transaction(() => {
        const watchResult = this.db
          .prepare('DELETE FROM watch_events WHERE timestamp < ?')
          .run(threshold)
        const gitResult = this.db
          .prepare('DELETE FROM git_events WHERE timestamp < ?')
          .run(threshold)
        const harnessResult = this.db
          .prepare('DELETE FROM harness_events WHERE timestamp < ?')
          .run(threshold)

        deletedCount = watchResult.changes + gitResult.changes + harnessResult.changes
      })()

      return { deletedCount }
    } catch (error) {
      console.error('Failed to prune database:', error)
      return { deletedCount: 0 }
    }
  }

  /**
   * Gets database statistics
   */
  getStats(): DatabaseStats {
    try {
      const watchCount = (
        this.db.prepare('SELECT COUNT(*) as count FROM watch_events').get() as CountRow
      ).count
      const gitCount = (
        this.db.prepare('SELECT COUNT(*) as count FROM git_events').get() as CountRow
      ).count
      const harnessCount = (
        this.db.prepare('SELECT COUNT(*) as count FROM harness_events').get() as CountRow
      ).count
      const conversationsCount = (
        this.db.prepare('SELECT COUNT(*) as count FROM ai_conversations').get() as CountRow
      ).count

      const oldestWatch = (
        this.db.prepare('SELECT MIN(timestamp) as minTime FROM watch_events').get() as
          MinTimeRow | undefined
      )?.minTime
      const oldestGit = (
        this.db.prepare('SELECT MIN(timestamp) as minTime FROM git_events').get() as
          MinTimeRow | undefined
      )?.minTime
      const oldestEvent = Math.min(oldestWatch ?? Infinity, oldestGit ?? Infinity)

      let sizeBytes = 0
      try {
        if (fs.existsSync(this.dbPath)) {
          sizeBytes = fs.statSync(this.dbPath).size
        }
      } catch {
        sizeBytes = 0
      }

      return {
        sizeBytes,
        watchEventCount: watchCount,
        gitEventCount: gitCount,
        harnessEventCount: harnessCount,
        conversationCount: conversationsCount,
        oldestEvent: oldestEvent === Infinity ? null : oldestEvent
      }
    } catch (error) {
      console.error('Failed to get database stats:', error)
      return {
        sizeBytes: 0,
        watchEventCount: 0,
        gitEventCount: 0,
        harnessEventCount: 0,
        conversationCount: 0,
        oldestEvent: null
      }
    }
  }

  /**
   * Closes the database connection
   */
  close(): void {
    try {
      this.db.close()
    } catch (error) {
      console.error('Failed to close database:', error)
    }
  }
}
