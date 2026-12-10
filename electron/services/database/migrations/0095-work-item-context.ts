import type { Migration } from './types'

/**
 * Where a task's work happens: the git branch or worktree it belongs to, the project file that
 * owns it, and which agent says it is working on it now (with its checkout and what it uses, such
 * as a dev server or a game window). Kept per device and never synced: branches and checkouts
 * belong to this computer.
 */
export const workItemContext: Migration = {
  version: 95,
  name: 'work-item-context',
  up(db) {
    db.exec(`
      CREATE TABLE work_item_context (
        work_item_id TEXT PRIMARY KEY REFERENCES planning_work_items(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL,
        branch TEXT NOT NULL DEFAULT '',
        doc_path TEXT NOT NULL DEFAULT '',
        agent TEXT,
        checkout TEXT NOT NULL DEFAULT '',
        uses TEXT NOT NULL DEFAULT '',
        claimed_at INTEGER,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_work_item_context_project ON work_item_context(project_id);
    `)
  }
}
