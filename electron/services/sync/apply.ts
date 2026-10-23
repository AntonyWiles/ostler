/*
 * Applies changes received from another PC to this PC's database
 * (docs/plans/integrations/shared-folder-sync.md, "Apply"). Each field keeps the
 * stamp of its last change, and a change to a field wins only when its stamp is
 * later than that field's stored stamp, so the later edit of each field wins and
 * edits to different fields of one row all survive. A delete writes the row's
 * tombstone (`'*'` in sync_field_stamps): an older change loses to it, and a
 * newer change re-creates the row. A change whose parent row has not arrived yet
 * waits in sync_pending and is retried after each batch.
 *
 * Only raw SQL runs here. Nothing applied is captured again (`withSyncApplying`),
 * recorded as undo (no change context), or runs rules or notifications: those
 * side effects stay on the PC that made the change.
 */
import type Database from 'better-sqlite3'
import { compareStamps } from '@shared/sync/clock'
import { quote, tableShape, type TableShape } from '../change-history/recorder'
import { observeRemoteStamp, withSyncApplying } from './capture'
import type { SyncChange } from './change-file'
import { SYNCED_TABLES, type SyncedTable } from './synced-tables'

export interface ApplyResult {
  /** Changes that wrote at least one field (or deleted a row). */
  applied: number
  /** Changes that lost to newer local stamps, or that were not for this project. */
  skipped: number
  /** Changes left waiting in sync_pending after this call. */
  pending: number
}

/** A change as it is applied: a pending row keeps no actor, and none is needed to apply. */
type Change = Omit<SyncChange, 'actor'>

/** `applied` or `skipped`, or the `waiting_for` a change that could not be applied yet waits on. */
type Outcome = 'applied' | 'skipped' | 'parent' | 'conflict'

interface Context {
  db: Database.Database
  shareId: string
  projectId: string
  shapes: Map<string, TableShape | null>
}

/** The existing row for a change's key: its rowid, and the value of the column that links it to its project. */
interface Found {
  rid: number
  link: unknown
}

interface PendingRow {
  id: number
  table_name: string
  row_key: string
  op: 'upsert' | 'delete'
  columns: string
  stamp: string
}

export function applyChanges(
  db: Database.Database,
  shareId: string,
  changes: readonly SyncChange[]
): ApplyResult {
  const share = db
    .prepare('SELECT project_id FROM sync_shares WHERE share_id = @shareId')
    .get({ shareId }) as { project_id: string } | undefined
  if (!share) throw new Error('Unknown share')
  // Cannot change inside a transaction, so it is set before the one below opens.
  db.pragma('foreign_keys = ON')

  const ctx: Context = { db, shareId, projectId: share.project_id, shapes: new Map() }
  const sorted = [...changes].sort((a, b) => compareStamps(a.stamp, b.stamp))
  let applied = 0
  let skipped = 0

  withSyncApplying(() =>
    db.transaction(() => {
      for (const change of sorted) {
        observeRemoteStamp(change.stamp)
        const outcome = attempt(ctx, change)
        if (outcome === 'applied') applied++
        else if (outcome === 'skipped') skipped++
        else toPending(ctx, change, outcome)
      }
      const retried = retryPending(ctx)
      applied += retried.applied
      skipped += retried.skipped
    })()
  )

  return { applied, skipped, pending: countPending(ctx) }
}

/** Applies one change in its own savepoint. A constraint error leaves the change to wait instead of failing the batch. */
function attempt(ctx: Context, change: Change): Outcome {
  try {
    return ctx.db.transaction(() => applyOne(ctx, change))()
  } catch (error) {
    const code = errorCode(error)
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || code === 'SQLITE_CONSTRAINT_NOTNULL') {
      return 'parent'
    }
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      return 'conflict'
    }
    throw error
  }
}

function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : null
}

function applyOne(ctx: Context, change: Change): Outcome {
  if (!Object.prototype.hasOwnProperty.call(SYNCED_TABLES, change.table)) return 'skipped'
  const entry = SYNCED_TABLES[change.table]
  const shape = shapeOf(ctx, change.table)
  if (!shape) return 'skipped'
  const keyColumns = entry.keyColumns ?? shape.keyColumns
  if (!isKeyOf(change.rowKey, keyColumns.length)) return 'skipped'

  const link = 'column' in entry.project ? entry.project.column : entry.project.via.column
  if (!shape.columns.includes(link)) return 'skipped'
  const found = findRow(ctx, shape.table, keyColumns, change.rowKey, link)

  // Nothing local to delete, so no project to check; the tombstone only blocks older upserts for this key.
  if (change.op === 'delete' && found === null) {
    return applyDelete(ctx, change, shape.table, null, storedStamps(ctx, change))
  }

  const owner = belongs(ctx, entry, link, change, found)
  if (owner === 'parent') return 'parent'
  if (owner === 'other') return 'skipped'

  const stamps = storedStamps(ctx, change)
  return change.op === 'delete'
    ? applyDelete(ctx, change, shape.table, found, stamps)
    : applyUpsert(ctx, change, shape, keyColumns, found, stamps)
}

function shapeOf(ctx: Context, table: string): TableShape | null {
  if (!ctx.shapes.has(table)) ctx.shapes.set(table, tableShape(ctx.db, table))
  return ctx.shapes.get(table) ?? null
}

function isKeyOf(rowKey: string, count: number): boolean {
  try {
    const key: unknown = JSON.parse(rowKey)
    return Array.isArray(key) && key.length === count
  } catch {
    return false
  }
}

function findRow(
  ctx: Context,
  table: string,
  keyColumns: readonly string[],
  rowKey: string,
  link: string
): Found | null {
  const where = keyColumns
    .map((column, index) => `${quote(column)} IS json_extract(@key, '$[${index}]')`)
    .join(' AND ')
  const row = ctx.db
    .prepare(
      `SELECT rowid AS rid, ${quote(link)} AS link FROM ${quote(table)} WHERE ${where} LIMIT 1`
    )
    .get({ key: rowKey }) as Found | undefined
  return row ?? null
}

/**
 * Whether the change is for this project. `parent` means the row's parent (for a
 * `via` table) is not here yet, so the change waits.
 */
function belongs(
  ctx: Context,
  entry: SyncedTable,
  link: string,
  change: Change,
  found: Found | null
): 'ok' | 'other' | 'parent' {
  const value = Object.prototype.hasOwnProperty.call(change.columns, link)
    ? change.columns[link]
    : found?.link

  if ('column' in entry.project) return value === ctx.projectId ? 'ok' : 'other'

  if (typeof value !== 'string') return 'parent'
  const parent = ctx.db
    .prepare(`SELECT project_id FROM ${quote(entry.project.via.table)} WHERE id = @id`)
    .get({ id: value }) as { project_id: unknown } | undefined
  if (!parent) return 'parent'
  return parent.project_id === ctx.projectId ? 'ok' : 'other'
}

/** The stored stamps of one row's fields, keyed by column name; `'*'` is the tombstone. */
function storedStamps(ctx: Context, change: Change): Map<string, string> {
  const rows = ctx.db
    .prepare(
      `SELECT column_name, stamp FROM sync_field_stamps
       WHERE table_name = @table AND row_key = @key`
    )
    .all({ table: change.table, key: change.rowKey }) as {
    column_name: string
    stamp: string
  }[]
  return new Map(rows.map((row) => [row.column_name, row.stamp]))
}

function applyDelete(
  ctx: Context,
  change: Change,
  table: string,
  found: Found | null,
  stamps: Map<string, string>
): Outcome {
  const tombstone = stamps.get('*')
  if (tombstone !== undefined && compareStamps(tombstone, change.stamp) >= 0) return 'skipped'
  writeStamp(ctx, change, '*', change.stamp)

  if (found) {
    // A field edited later than this delete keeps the row.
    const newerEdit = Array.from(stamps).some(
      ([column, stamp]) => column !== '*' && compareStamps(stamp, change.stamp) > 0
    )
    if (!newerEdit) {
      ctx.db.prepare(`DELETE FROM ${quote(table)} WHERE rowid = @rid`).run({ rid: found.rid })
    }
  }
  return 'applied'
}

function applyUpsert(
  ctx: Context,
  change: Change,
  shape: TableShape,
  keyColumns: readonly string[],
  found: Found | null,
  stamps: Map<string, string>
): Outcome {
  const tombstone = stamps.get('*')
  // A field wins only when this change is later than its stored stamp and than the row's tombstone.
  const winners = Object.keys(change.columns).filter((column) => {
    if (!shape.columns.includes(column)) return false
    const stored = stamps.get(column)
    if (stored !== undefined && compareStamps(stored, change.stamp) >= 0) return false
    return tombstone === undefined || compareStamps(tombstone, change.stamp) < 0
  })
  if (winners.length === 0) return 'skipped'

  const table = quote(shape.table)
  const values = JSON.stringify(change.columns)
  if (found) {
    const sets = winners.map(
      (column) => `${quote(column)} = json_extract(@values, '$.${quote(column)}')`
    )
    ctx.db
      .prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE rowid = @rid`)
      .run({ values, rid: found.rid })
  } else {
    // The key columns come from the row key; the other winners from the values.
    const columns = [
      ...keyColumns.map((column, index) => ({
        column,
        expr: `json_extract(@key, '$[${index}]')`
      })),
      ...winners
        .filter((column) => !keyColumns.includes(column))
        .map((column) => ({ column, expr: `json_extract(@values, '$.${quote(column)}')` }))
    ]
    ctx.db
      .prepare(
        `INSERT INTO ${table} (${columns.map((c) => quote(c.column)).join(', ')})
         VALUES (${columns.map((c) => c.expr).join(', ')})`
      )
      .run({ key: change.rowKey, values })
  }

  for (const column of winners) writeStamp(ctx, change, column, change.stamp)
  return 'applied'
}

function writeStamp(ctx: Context, change: Change, column: string, stamp: string): void {
  ctx.db
    .prepare(
      `INSERT OR REPLACE INTO sync_field_stamps (table_name, row_key, column_name, stamp, project_id)
       VALUES (@table, @key, @column, @stamp, @project)`
    )
    .run({ table: change.table, key: change.rowKey, column, stamp, project: ctx.projectId })
}

function toPending(ctx: Context, change: Change, waitingFor: 'parent' | 'conflict'): void {
  ctx.db
    .prepare(
      `INSERT INTO sync_pending (share_id, table_name, row_key, op, columns, stamp, waiting_for, received_at)
       VALUES (@shareId, @table, @key, @op, @columns, @stamp, @waitingFor, @now)`
    )
    .run({
      shareId: ctx.shareId,
      table: change.table,
      key: change.rowKey,
      op: change.op,
      columns: JSON.stringify(change.columns),
      stamp: change.stamp,
      waitingFor,
      now: Date.now()
    })
}

/**
 * Retries this share's pending changes that wait for a parent, in stamp order,
 * repeating while a pass applies or skips at least one of them.
 */
function retryPending(ctx: Context): { applied: number; skipped: number } {
  const counts = { applied: 0, skipped: 0 }
  let removed = true
  while (removed) {
    removed = false
    const rows = ctx.db
      .prepare(
        `SELECT id, table_name, row_key, op, columns, stamp FROM sync_pending
         WHERE share_id = @shareId AND waiting_for = 'parent'
         ORDER BY stamp, id`
      )
      .all({ shareId: ctx.shareId }) as PendingRow[]
    for (const row of rows) {
      const change: Change = {
        table: row.table_name,
        rowKey: row.row_key,
        op: row.op,
        columns: JSON.parse(row.columns) as Record<string, unknown>,
        stamp: row.stamp
      }
      const outcome = attempt(ctx, change)
      if (outcome === 'applied' || outcome === 'skipped') {
        ctx.db.prepare('DELETE FROM sync_pending WHERE id = @id').run({ id: row.id })
        counts[outcome]++
        removed = true
      }
    }
  }
  return counts
}

function countPending(ctx: Context): number {
  const row = ctx.db
    .prepare('SELECT COUNT(*) AS n FROM sync_pending WHERE share_id = @shareId')
    .get({ shareId: ctx.shareId }) as { n: number }
  return row.n
}
