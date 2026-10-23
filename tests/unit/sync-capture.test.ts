import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { attachChangeRecorder } from '../../electron/services/change-history/recorder'
import { withSyncApplying } from '../../electron/services/sync/capture'
import { deleteProjectRows } from '../../electron/services/project-removal-service'
import { createMigratedDatabase } from '../helpers/database'

const SHARED = 'shared-project'
const OTHER = 'other-project'

interface OutboxRow {
  project_id: string
  table_name: string
  row_key: string
  op: 'upsert' | 'delete'
  columns: string
  stamp: string
  actor_kind: string
}

describe('sync capture triggers', () => {
  let tempDir: string
  let db: Database.Database

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-sync-capture-'))
    const dbPath = await createMigratedDatabase(tempDir)
    db = new Database(dbPath)
    db.prepare(
      `INSERT INTO sync_shares (project_id, share_id, folder, member_id, device_id, format_version, created_at)
       VALUES (?, 'share-1', 'x', 'm1', 'dev-a', 1, 1)`
    ).run(SHARED)
    attachChangeRecorder(db)
  })

  afterEach(() => {
    db.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const insertItem = (id: string, projectId: string, title: string) =>
    db
      .prepare(
        `INSERT INTO planning_work_items (id, project_id, title, status, priority, origin, created_at, updated_at)
         VALUES (?, ?, ?, 'ready', 'medium', 'human', 1, 1)`
      )
      .run(id, projectId, title)

  const outbox = (): OutboxRow[] =>
    db.prepare('SELECT * FROM sync_outbox ORDER BY id').all() as OutboxRow[]

  it('captures an insert into the shared project only, as a whole-row upsert', () => {
    insertItem('item-1', SHARED, 'Paint hall')
    const rows = outbox()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      project_id: SHARED,
      table_name: 'planning_work_items',
      row_key: '["item-1"]',
      op: 'upsert',
      actor_kind: 'system'
    })
    expect(rows[0].stamp.endsWith('-dev-a')).toBe(true)
    expect(JSON.parse(rows[0].columns).title).toBe('Paint hall')

    insertItem('item-2', OTHER, 'Not shared')
    expect(outbox()).toHaveLength(1)
  })

  it('captures an update as the changed columns, and a delete as an empty delete', () => {
    insertItem('item-1', SHARED, 'Paint hall')
    db.prepare('UPDATE planning_work_items SET title = ? WHERE id = ?').run(
      'Paint the hall',
      'item-1'
    )
    db.prepare('DELETE FROM planning_work_items WHERE id = ?').run('item-1')

    const [, update, remove] = outbox()
    expect(update.op).toBe('upsert')
    expect(JSON.parse(update.columns)).toEqual({ title: 'Paint the hall' })
    expect(remove).toMatchObject({ op: 'delete', row_key: '["item-1"]', columns: '{}' })
    const stamps = outbox().map((row) => row.stamp)
    expect([...stamps].sort()).toEqual(stamps)
  })

  it('captures nothing inside withSyncApplying', () => {
    insertItem('item-1', SHARED, 'Paint hall')
    const before = outbox().length
    withSyncApplying(() =>
      db
        .prepare('UPDATE planning_work_items SET title = ? WHERE id = ?')
        .run('From another PC', 'item-1')
    )
    expect(outbox()).toHaveLength(before)
  })

  it('captures a dependency in the shared project, found through its work item', () => {
    insertItem('item-1', SHARED, 'First')
    insertItem('item-2', SHARED, 'Second')
    insertItem('item-3', OTHER, 'Elsewhere')
    insertItem('item-4', OTHER, 'Elsewhere too')
    const before = outbox().length
    db.prepare('INSERT INTO planning_dependencies (work_item_id, depends_on_id) VALUES (?, ?)').run(
      'item-2',
      'item-1'
    )
    db.prepare('INSERT INTO planning_dependencies (work_item_id, depends_on_id) VALUES (?, ?)').run(
      'item-4',
      'item-3'
    )
    const added = outbox().slice(before)
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      project_id: SHARED,
      table_name: 'planning_dependencies',
      op: 'upsert'
    })
  })

  it('removes the share and its outbox rows when the project is deleted', () => {
    insertItem('item-1', SHARED, 'Paint hall')
    db.prepare(
      `INSERT INTO sync_members (share_id, member_id, person_id, name, public_key, joined_at)
       VALUES ('share-1', 'm1', NULL, 'Ann', 'key', 1)`
    ).run()

    deleteProjectRows(db, SHARED)

    const count = (sql: string) => (db.prepare(sql).get(SHARED) as { n: number }).n
    expect(count('SELECT COUNT(*) AS n FROM sync_shares WHERE project_id = ?')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM sync_outbox WHERE project_id = ?')).toBe(0)
    expect(
      (
        db.prepare("SELECT COUNT(*) AS n FROM sync_members WHERE share_id = 'share-1'").get() as {
          n: number
        }
      ).n
    ).toBe(0)
  })
})
