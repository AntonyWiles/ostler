import Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import * as fs from 'fs'
import {
  WatchEvent,
  EventQuery,
  EventStats,
  GitCommit,
  AIConversation,
  AIMessage,
  AgentConversation,
  AgentConversationReportAnnotation,
  AgentConversationReportHistory,
  AgentConversationReport,
  AgentConversationSource,
  SessionTranscript,
  DatabaseStats,
  FileCategory,
  FileChangeType
} from '@shared/nexus-api'

const ALL_CATEGORIES: FileCategory[] = [
  'source',
  'style',
  'markup',
  'config',
  'documentation',
  'build',
  'test',
  'media',
  'dependency',
  'other'
]

const ALL_TYPES: FileChangeType[] = ['add', 'change', 'unlink', 'addDir', 'unlinkDir']

interface WatchEventRow {
  id: string
  project_id: string
  timestamp: number
  type: string
  relative_path: string
  extension: string
  size_bytes: number | null
  category: string
}

interface GitEventRow {
  id: string
  project_id: string
  timestamp: number
  hash: string
  abbreviated_hash: string
  author: string
  message: string
  body: string
  date: string
  files_changed: number
  insertions: number
  deletions: number
  branch: string
}

interface HarnessEventRow {
  id: string
  project_id: string
  timestamp: number
  event_type: string
  agent_session_id: string
  agent_title: string
  details: string
}

interface AIConversationRow {
  id: string
  timestamp: number
  project_id: string | null
  title: string
  messages: string
}

interface CountRow {
  count: number
}

interface MinTimeRow {
  minTime: number | null
}

export class EventDatabase {
  private db: Database.Database
  private dbPath: string

  /**
   * Initializes the event database
   * @param dbPath Path to the SQLite database file
   */
  constructor(dbPath: string) {
    this.dbPath = dbPath
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.migrate()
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
    this.db
      .prepare(
        'INSERT INTO session_transcripts (id, project_id, session_id, received_at, entries) VALUES (?, ?, ?, ?, ?)'
      )
      .run(
        uuidv4(),
        transcript.projectId,
        transcript.sessionId,
        Date.parse(transcript.receivedAt),
        JSON.stringify(transcript.entries)
      )
  }

  getSessionTranscript(projectId: string, sessionId: string): SessionTranscript | null {
    const row = this.db
      .prepare(
        'SELECT project_id, session_id, received_at, entries FROM session_transcripts WHERE project_id = ? AND session_id = ? ORDER BY received_at DESC LIMIT 1'
      )
      .get(projectId, sessionId) as
      | {
          project_id: string
          session_id: string
          received_at: number
          entries: string
        }
      | undefined

    if (!row) return null
    try {
      const entries = JSON.parse(row.entries) as SessionTranscript['entries']
      return {
        projectId: row.project_id,
        sessionId: row.session_id,
        receivedAt: new Date(row.received_at).toISOString(),
        entries
      }
    } catch {
      return null
    }
  }

  getRecentSessionTranscripts(projectId: string, limit = 20): SessionTranscript[] {
    const rows = this.db
      .prepare(
        'SELECT project_id, session_id, received_at, entries FROM session_transcripts WHERE project_id = ? ORDER BY received_at DESC LIMIT ?'
      )
      .all(projectId, limit) as {
      project_id: string
      session_id: string
      received_at: number
      entries: string
    }[]
    return rows.flatMap((row) => {
      try {
        const entries = JSON.parse(row.entries) as SessionTranscript['entries']
        return [
          {
            projectId: row.project_id,
            sessionId: row.session_id,
            receivedAt: new Date(row.received_at).toISOString(),
            entries
          }
        ]
      } catch {
        return []
      }
    })
  }

  replaceProjectKnowledge(
    projectId: string,
    documents: import('@shared/nexus-api').ProjectKnowledgeDocument[]
  ): void {
    const upsert = this.db.prepare(`INSERT INTO project_knowledge
      (id, project_id, relative_path, extension, title, content, size_bytes, modified_at, indexed_at, status, feedback)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, relative_path) DO UPDATE SET extension=excluded.extension, title=excluded.title,
      content=excluded.content, size_bytes=excluded.size_bytes, modified_at=excluded.modified_at, indexed_at=excluded.indexed_at`)
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM project_knowledge WHERE project_id = ?').run(projectId)
      for (const item of documents)
        upsert.run(
          item.id,
          projectId,
          item.relativePath,
          item.extension,
          item.title,
          item.content,
          item.sizeBytes,
          item.modifiedAt,
          item.indexedAt,
          item.status,
          item.feedback
        )
    })()
  }

  getProjectKnowledge(projectId: string): import('@shared/nexus-api').ProjectKnowledgeDocument[] {
    const rows = this.db
      .prepare('SELECT * FROM project_knowledge WHERE project_id = ? ORDER BY relative_path')
      .all(projectId) as Record<string, unknown>[]
    return rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      relativePath: String(row.relative_path),
      extension: String(row.extension),
      title: String(row.title),
      content: String(row.content),
      sizeBytes: Number(row.size_bytes),
      modifiedAt: Number(row.modified_at),
      indexedAt: Number(row.indexed_at),
      status: String(row.status) as import('@shared/nexus-api').KnowledgeItemStatus,
      feedback: String(row.feedback)
    }))
  }

  getProjectKnowledgeFolders(
    projectId: string
  ): import('@shared/nexus-api').ProjectKnowledgeFolder[] {
    const rows = this.db
      .prepare(
        'SELECT project_id, path, added_at FROM project_knowledge_folders WHERE project_id = ? ORDER BY path'
      )
      .all(projectId) as { project_id: string; path: string; added_at: number }[]
    return rows.map((row) => ({ projectId: row.project_id, path: row.path, addedAt: row.added_at }))
  }

  addProjectKnowledgeFolder(projectId: string, folderPath: string): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO project_knowledge_folders (project_id, path, added_at) VALUES (?, ?, ?)'
      )
      .run(projectId, folderPath, Date.now())
  }

  removeProjectKnowledgeFolder(projectId: string, folderPath: string): void {
    this.db
      .prepare('DELETE FROM project_knowledge_folders WHERE project_id = ? AND path = ?')
      .run(projectId, folderPath)
  }

  clearProjectKnowledge(projectId: string): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM project_knowledge WHERE project_id = ?').run(projectId)
      this.db.prepare('DELETE FROM project_knowledge_ignores WHERE project_id = ?').run(projectId)
      this.db.prepare('DELETE FROM project_knowledge_folders WHERE project_id = ?').run(projectId)
    })()
  }

  updateProjectKnowledge(
    projectId: string,
    documentId: string,
    updates: {
      status?: import('@shared/nexus-api').KnowledgeItemStatus
      feedback?: string
      content?: string
    }
  ): import('@shared/nexus-api').ProjectKnowledgeDocument {
    const current = this.getProjectKnowledge(projectId).find((item) => item.id === documentId)
    if (!current) throw new Error('Knowledge document not found')
    const next = { ...current, ...updates }
    this.db
      .prepare(
        'UPDATE project_knowledge SET status = ?, feedback = ?, content = ? WHERE id = ? AND project_id = ?'
      )
      .run(next.status, next.feedback, next.content, documentId, projectId)
    return next
  }

  getProjectKnowledgeIgnores(
    projectId: string
  ): import('@shared/nexus-api').ProjectKnowledgeIgnore[] {
    const rows = this.db
      .prepare(
        'SELECT project_id, relative_path, ignored_at FROM project_knowledge_ignores WHERE project_id = ? ORDER BY relative_path'
      )
      .all(projectId) as { project_id: string; relative_path: string; ignored_at: number }[]
    return rows.map((row) => ({
      projectId: row.project_id,
      relativePath: row.relative_path,
      ignoredAt: row.ignored_at
    }))
  }

  ignoreProjectKnowledgeFile(
    projectId: string,
    documentId: string
  ): import('@shared/nexus-api').ProjectKnowledgeIgnore {
    const document = this.getProjectKnowledge(projectId).find((item) => item.id === documentId)
    if (!document) throw new Error('Knowledge document not found')
    const ignoredAt = Date.now()
    this.db.transaction(() => {
      this.db
        .prepare(
          'INSERT OR REPLACE INTO project_knowledge_ignores (project_id, relative_path, ignored_at) VALUES (?, ?, ?)'
        )
        .run(projectId, document.relativePath, ignoredAt)
      this.db
        .prepare('DELETE FROM project_knowledge WHERE project_id = ? AND id = ?')
        .run(projectId, documentId)
    })()
    return { projectId, relativePath: document.relativePath, ignoredAt }
  }

  restoreProjectKnowledgeFile(projectId: string, relativePath: string): void {
    this.db
      .prepare('DELETE FROM project_knowledge_ignores WHERE project_id = ? AND relative_path = ?')
      .run(projectId, relativePath)
  }

  getAgentConversationSources(projectId: string): AgentConversationSource[] {
    return (
      this.db
        .prepare(
          'SELECT project_id, path, added_at, last_imported_at FROM agent_conversation_sources WHERE project_id = ? ORDER BY path'
        )
        .all(projectId) as {
        project_id: string
        path: string
        added_at: number
        last_imported_at: number | null
      }[]
    ).map((row) => ({
      projectId: row.project_id,
      path: row.path,
      addedAt: row.added_at,
      lastImportedAt: row.last_imported_at
    }))
  }

  addAgentConversationSource(projectId: string, folderPath: string): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO agent_conversation_sources (project_id, path, added_at) VALUES (?, ?, ?)'
      )
      .run(projectId, folderPath, Date.now())
  }

  removeAgentConversationSource(projectId: string, folderPath: string): void {
    this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM agent_conversation_sources WHERE project_id = ? AND path = ?')
        .run(projectId, folderPath)
      this.db
        .prepare('DELETE FROM agent_conversations WHERE project_id = ? AND source_path = ?')
        .run(projectId, folderPath)
    })()
  }

  replaceAgentConversationsForSource(
    projectId: string,
    sourcePath: string,
    conversations: AgentConversation[]
  ): void {
    this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM agent_conversations WHERE project_id = ? AND source_path = ?')
        .run(projectId, sourcePath)
      const insert = this.db.prepare(`
        INSERT INTO agent_conversations
          (id, project_id, source_path, source_file, provider, title, content, message_count, modified_at, imported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const conversation of conversations) {
        insert.run(
          conversation.id,
          conversation.projectId,
          conversation.sourcePath,
          conversation.sourceFile,
          conversation.provider,
          conversation.title,
          conversation.content,
          conversation.messageCount,
          conversation.modifiedAt,
          conversation.importedAt
        )
      }
      this.db
        .prepare(
          'UPDATE agent_conversation_sources SET last_imported_at = ? WHERE project_id = ? AND path = ?'
        )
        .run(Date.now(), projectId, sourcePath)
    })()
  }

  getAgentConversations(projectId: string, limit = 100): AgentConversation[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM agent_conversations WHERE project_id = ? ORDER BY modified_at DESC LIMIT ?'
      )
      .all(projectId, limit) as Record<string, unknown>[]
    return rows.map((row) => ({
      id: String(row.id),
      projectId: String(row.project_id),
      sourcePath: String(row.source_path),
      sourceFile: String(row.source_file),
      provider: String(row.provider) as AgentConversation['provider'],
      title: String(row.title),
      content: String(row.content),
      messageCount: Number(row.message_count),
      modifiedAt: Number(row.modified_at),
      importedAt: Number(row.imported_at)
    }))
  }

  saveAgentConversationReport(report: AgentConversationReport): AgentConversationReport {
    const savedReport: AgentConversationReport = {
      ...report,
      reportId: report.reportId || uuidv4()
    }
    const generatedAt = Date.parse(savedReport.generatedAt) || Date.now()
    this.db.transaction(() => {
      this.db
        .prepare(
          'INSERT OR REPLACE INTO agent_conversation_reports (project_id, report, generated_at) VALUES (?, ?, ?)'
        )
        .run(savedReport.projectId, JSON.stringify(savedReport), generatedAt)
      this.db
        .prepare(
          'INSERT OR REPLACE INTO agent_conversation_report_history (id, project_id, report, generated_at) VALUES (?, ?, ?, ?)'
        )
        .run(savedReport.reportId, savedReport.projectId, JSON.stringify(savedReport), generatedAt)
    })()
    return savedReport
  }

  getAgentConversationReport(projectId: string): AgentConversationReport | null {
    const row = this.db
      .prepare('SELECT report FROM agent_conversation_reports WHERE project_id = ?')
      .get(projectId) as { report: string } | undefined
    if (!row) return null
    try {
      return JSON.parse(row.report) as AgentConversationReport
    } catch {
      return null
    }
  }

  getAgentConversationReportHistory(
    projectId: string,
    limit = 50
  ): AgentConversationReportHistory[] {
    const rows = this.db
      .prepare(
        'SELECT id, report FROM agent_conversation_report_history WHERE project_id = ? ORDER BY generated_at DESC LIMIT ?'
      )
      .all(projectId, limit) as { id: string; report: string }[]
    return rows.flatMap((row) => {
      try {
        const report = { ...(JSON.parse(row.report) as AgentConversationReport), reportId: row.id }
        const annotations = this.getAgentConversationReportAnnotations(row.id, projectId)
        return [{ report, annotations }]
      } catch {
        return []
      }
    })
  }

  deleteAgentConversationReport(projectId: string, reportId: string): void {
    const report = this.db
      .prepare('SELECT id FROM agent_conversation_report_history WHERE id = ? AND project_id = ?')
      .get(reportId, projectId) as { id: string } | undefined
    if (!report) throw new Error('Conversation report was not found for this project')

    this.db.transaction(() => {
      this.db
        .prepare(
          'DELETE FROM agent_conversation_report_annotations WHERE report_id = ? AND project_id = ?'
        )
        .run(reportId, projectId)
      this.db
        .prepare('DELETE FROM agent_conversation_report_history WHERE id = ? AND project_id = ?')
        .run(reportId, projectId)

      const latest = this.db
        .prepare(
          'SELECT report FROM agent_conversation_report_history WHERE project_id = ? ORDER BY generated_at DESC LIMIT 1'
        )
        .get(projectId) as { report: string } | undefined
      if (latest) {
        const generatedAt = (() => {
          try {
            return Date.parse((JSON.parse(latest.report) as AgentConversationReport).generatedAt)
          } catch {
            return Date.now()
          }
        })()
        this.db
          .prepare(
            'INSERT OR REPLACE INTO agent_conversation_reports (project_id, report, generated_at) VALUES (?, ?, ?)'
          )
          .run(projectId, latest.report, Number.isFinite(generatedAt) ? generatedAt : Date.now())
      } else {
        this.db
          .prepare('DELETE FROM agent_conversation_reports WHERE project_id = ?')
          .run(projectId)
      }
    })()
  }

  private getAgentConversationReportAnnotations(
    reportId: string,
    projectId: string
  ): AgentConversationReportAnnotation[] {
    const rows = this.db
      .prepare(
        'SELECT id, report_id, project_id, annotation, ai_response, created_at FROM agent_conversation_report_annotations WHERE report_id = ? AND project_id = ? ORDER BY created_at ASC'
      )
      .all(reportId, projectId) as {
      id: string
      report_id: string
      project_id: string
      annotation: string
      ai_response: string | null
      created_at: number
    }[]
    return rows.map((row) => ({
      id: row.id,
      reportId: row.report_id,
      projectId: row.project_id,
      createdAt: new Date(row.created_at).toISOString(),
      text: row.annotation,
      aiResponse: row.ai_response
    }))
  }

  saveAgentConversationReportAnnotation(
    projectId: string,
    reportId: string,
    text: string,
    aiResponse: string | null
  ): AgentConversationReportAnnotation {
    const report = this.db
      .prepare('SELECT id FROM agent_conversation_report_history WHERE id = ? AND project_id = ?')
      .get(reportId, projectId) as { id: string } | undefined
    if (!report) throw new Error('Conversation report was not found for this project')
    const annotation: AgentConversationReportAnnotation = {
      id: uuidv4(),
      reportId,
      projectId,
      createdAt: new Date().toISOString(),
      text,
      aiResponse
    }
    this.db
      .prepare(
        'INSERT INTO agent_conversation_report_annotations (id, report_id, project_id, annotation, ai_response, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        annotation.id,
        annotation.reportId,
        annotation.projectId,
        annotation.text,
        annotation.aiResponse,
        Date.parse(annotation.createdAt)
      )
    return annotation
  }

  /**
   * Inserts a file system watch event
   */
  insertWatchEvent(event: WatchEvent): void {
    try {
      const stmt = this.db.prepare(`
        INSERT INTO watch_events (id, project_id, timestamp, type, relative_path, extension, size_bytes, category)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      stmt.run(
        event.id,
        event.projectId,
        event.timestamp,
        event.type,
        event.relativePath,
        event.extension || '',
        event.sizeBytes || null,
        event.category
      )
    } catch (error) {
      console.error('Failed to insert watch event:', error)
    }
  }

  /**
   * Retrieves recent watch events based on query parameters
   */
  getRecentEvents(query: EventQuery): WatchEvent[] {
    try {
      const conditions: string[] = []
      const params: (string | number)[] = []

      if (query.projectId) {
        conditions.push('project_id = ?')
        params.push(query.projectId)
      }
      if (query.category) {
        conditions.push('category = ?')
        params.push(query.category)
      }
      if (query.type) {
        conditions.push('type = ?')
        params.push(query.type)
      }
      if (query.since) {
        conditions.push('timestamp >= ?')
        params.push(query.since)
      }
      if (query.until) {
        conditions.push('timestamp <= ?')
        params.push(query.until)
      }
      if (query.search) {
        conditions.push('relative_path LIKE ?')
        params.push(`%${query.search}%`)
      }

      let sql = 'SELECT * FROM watch_events'
      if (conditions.length > 0) {
        sql += ' WHERE ' + conditions.join(' AND ')
      }

      sql += ' ORDER BY timestamp DESC'

      if (query.limit) {
        sql += ' LIMIT ?'
        params.push(query.limit)
        if (query.offset) {
          sql += ' OFFSET ?'
          params.push(query.offset)
        }
      } else {
        sql += ' LIMIT 100'
      }

      const stmt = this.db.prepare(sql)
      const rows = stmt.all(...params) as WatchEventRow[]

      return rows.map((row) => ({
        id: row.id,
        projectId: row.project_id,
        timestamp: row.timestamp,
        type: row.type as FileChangeType,
        relativePath: row.relative_path,
        extension: row.extension,
        sizeBytes: row.size_bytes,
        category: row.category as FileCategory
      }))
    } catch (error) {
      console.error('Failed to get recent events:', error)
      return []
    }
  }

  /**
   * Gets aggregated statistics for file events within a time window
   */
  getEventStats(projectId: string, windowMs: number): EventStats {
    const defaultStats: EventStats = {
      totalEvents: 0,
      eventsByCategory: ALL_CATEGORIES.reduce(
        (acc, cat) => {
          acc[cat] = 0
          return acc
        },
        {} as Record<FileCategory, number>
      ),
      eventsByType: ALL_TYPES.reduce(
        (acc, type) => {
          acc[type] = 0
          return acc
        },
        {} as Record<FileChangeType, number>
      ),
      hotFiles: [],
      eventsPerHour: []
    }

    try {
      const now = Date.now()
      const since = now - windowMs

      // Category breakdown
      const catStmt = this.db.prepare(`
        SELECT category, COUNT(*) as count
        FROM watch_events
        WHERE project_id = ? AND timestamp >= ?
        GROUP BY category
      `)
      const catRows = catStmt.all(projectId, since) as { category: string; count: number }[]
      const eventsByCategory = { ...defaultStats.eventsByCategory }
      let totalEvents = 0
      for (const row of catRows) {
        if (row.category in eventsByCategory) {
          eventsByCategory[row.category as FileCategory] = row.count
        }
        totalEvents += row.count
      }

      // Type breakdown
      const typeStmt = this.db.prepare(`
        SELECT type, COUNT(*) as count
        FROM watch_events
        WHERE project_id = ? AND timestamp >= ?
        GROUP BY type
      `)
      const typeRows = typeStmt.all(projectId, since) as { type: string; count: number }[]
      const eventsByType = { ...defaultStats.eventsByType }
      for (const row of typeRows) {
        if (row.type in eventsByType) {
          eventsByType[row.type as FileChangeType] = row.count
        }
      }

      // Hot files
      const hotStmt = this.db.prepare(`
        SELECT relative_path as path, COUNT(*) as count
        FROM watch_events
        WHERE project_id = ? AND timestamp >= ?
        GROUP BY relative_path
        ORDER BY count DESC
        LIMIT 10
      `)
      const hotFiles = (hotStmt.all(projectId, since) as { path: string; count: number }[]).map(
        (r) => ({
          path: r.path,
          count: r.count
        })
      )

      // Events per hour (last 24h)
      const hourStmt = this.db.prepare(`
        SELECT ((timestamp / 3600000) % 24) as hour, COUNT(*) as count
        FROM watch_events
        WHERE project_id = ? AND timestamp >= ?
        GROUP BY hour
        ORDER BY hour ASC
      `)
      const eventsPerHour = (
        hourStmt.all(projectId, since) as { hour: number; count: number }[]
      ).map((r) => ({
        hour: r.hour,
        count: r.count
      }))

      return {
        totalEvents,
        eventsByCategory,
        eventsByType,
        hotFiles,
        eventsPerHour
      }
    } catch (error) {
      console.error('Failed to get event stats:', error)
      return defaultStats
    }
  }

  /**
   * Inserts a git commit event
   */
  insertGitEvent(projectId: string, commit: GitCommit & { branch: string }): void {
    try {
      const stmt = this.db.prepare(`
        INSERT INTO git_events (id, project_id, timestamp, hash, abbreviated_hash, author, message, body, date, files_changed, insertions, deletions, branch)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, hash) DO UPDATE SET
          timestamp=excluded.timestamp,
          abbreviated_hash=excluded.abbreviated_hash,
          author=excluded.author,
          message=excluded.message,
          body=excluded.body,
          date=excluded.date,
          files_changed=excluded.files_changed,
          insertions=excluded.insertions,
          deletions=excluded.deletions,
          branch=excluded.branch
      `)
      stmt.run(
        uuidv4(),
        projectId,
        Date.parse(commit.date) || Date.now(),
        commit.hash,
        commit.abbreviatedHash || commit.hash.substring(0, 7),
        commit.author,
        commit.message,
        commit.body || '',
        commit.date,
        commit.filesChanged || 0,
        commit.insertions || 0,
        commit.deletions || 0,
        commit.branch
      )
    } catch (error) {
      console.error('Failed to insert git event:', error)
    }
  }

  /**
   * Retrieves the latest commit hash for a project
   */
  getLatestGitHash(projectId: string): string | null {
    try {
      const stmt = this.db.prepare(`
        SELECT hash FROM git_events
        WHERE project_id = ?
        ORDER BY timestamp DESC
        LIMIT 1
      `)
      const row = stmt.get(projectId) as { hash: string } | undefined
      return row ? row.hash : null
    } catch (error) {
      console.error('Failed to get latest git hash:', error)
      return null
    }
  }

  /**
   * Retrieves recent git events for a project
   */
  getGitEvents(projectId: string, limit: number): GitCommit[] {
    try {
      const stmt = this.db.prepare(`
        SELECT * FROM git_events
        WHERE project_id = ?
        ORDER BY timestamp DESC
        LIMIT ?
      `)
      const rows = stmt.all(projectId, limit) as GitEventRow[]
      return rows.map((row) => ({
        hash: row.hash,
        abbreviatedHash: row.abbreviated_hash || (row.hash ? row.hash.substring(0, 7) : ''),
        message: row.message,
        body: row.body || '',
        author: row.author,
        date: row.date || new Date(row.timestamp).toISOString(),
        filesChanged: row.files_changed,
        insertions: row.insertions,
        deletions: row.deletions
      }))
    } catch (error) {
      console.error('Failed to get git events:', error)
      return []
    }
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
      const stmt = this.db.prepare(`
        INSERT INTO harness_events (id, project_id, timestamp, event_type, agent_session_id, agent_title, details)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      stmt.run(
        event.id,
        event.projectId,
        event.timestamp,
        event.eventType,
        event.agentSessionId,
        event.agentTitle,
        event.details
      )
    } catch (error) {
      console.error('Failed to insert harness event:', error)
    }
  }

  /**
   * Retrieves recent harness events for a project
   */
  getHarnessEvents(projectId: string, limit: number): HarnessEventRow[] {
    try {
      const stmt = this.db.prepare(`
        SELECT * FROM harness_events
        WHERE project_id = ?
        ORDER BY timestamp DESC
        LIMIT ?
      `)
      const rows = stmt.all(projectId, limit) as HarnessEventRow[]
      return rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        timestamp: row.timestamp,
        event_type: row.event_type,
        agent_session_id: row.agent_session_id,
        agent_title: row.agent_title,
        details: row.details
      }))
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
      const stmt = this.db.prepare(`
        INSERT INTO ai_conversations (id, timestamp, project_id, title, messages)
        VALUES (?, ?, ?, ?, ?)
      `)
      stmt.run(id, Date.now(), projectId, title, '[]')
    } catch (error) {
      console.error('Failed to create conversation:', error)
    }
  }

  /**
   * Retrieves all AI conversations
   */
  getConversations(): AIConversation[] {
    try {
      const stmt = this.db.prepare(`
        SELECT * FROM ai_conversations
        ORDER BY timestamp DESC
      `)
      const rows = stmt.all() as AIConversationRow[]
      return rows.map((row) => ({
        id: row.id,
        timestamp: row.timestamp,
        projectId: row.project_id,
        title: row.title,
        messages: JSON.parse(row.messages || '[]') as AIMessage[]
      }))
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
      const stmt = this.db.prepare(`
        SELECT * FROM ai_conversations
        WHERE id = ?
      `)
      const row = stmt.get(id) as AIConversationRow | undefined
      if (!row) return null

      return {
        id: row.id,
        timestamp: row.timestamp,
        projectId: row.project_id,
        title: row.title,
        messages: JSON.parse(row.messages || '[]') as AIMessage[]
      }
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
      const stmt = this.db.prepare(`
        UPDATE ai_conversations
        SET messages = ?, timestamp = ?
        WHERE id = ?
      `)
      stmt.run(JSON.stringify(messages), Date.now(), id)
    } catch (error) {
      console.error('Failed to update conversation messages:', error)
    }
  }

  /**
   * Deletes an AI conversation
   */
  deleteConversation(id: string): void {
    try {
      const stmt = this.db.prepare(`
        DELETE FROM ai_conversations
        WHERE id = ?
      `)
      stmt.run(id)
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
