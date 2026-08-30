import type Database from 'better-sqlite3'

/** Persistence for indexed project knowledge, folders, and review exclusions. */
export class KnowledgeRepository {
  constructor(private readonly db: Database.Database) {}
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
}
