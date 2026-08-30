import type Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import type {
  AgentConversation,
  AgentConversationReport,
  AgentConversationReportAnnotation,
  AgentConversationReportHistory,
  AgentConversationSource
} from '@shared/nexus-api'

/** Persistence for imported agent conversations and generated review reports. */
export class ConversationRepository {
  constructor(private readonly db: Database.Database) {}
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
}
