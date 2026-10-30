// op-sqlite's `open` over sql.js, for the store-screenshot harness: one in-memory database that
// the app's own adapter (`src/db/database.ts`) wraps exactly as it wraps the phone's file.
import type { Database } from 'sql.js'

let shared: Database | null = null

/** Called once by main.tsx, after sql.js has loaded, before the app opens its database. */
export function useSqlJsDatabase(db: Database): void {
  shared = db
}

type Row = Record<string, unknown>

function executeSync(sql: string, params: unknown[] = []) {
  if (shared === null) throw new Error('sql.js is not loaded yet')
  const db = shared
  let rows: Row[] = []
  if (params.length > 0) {
    const statement = db.prepare(sql)
    try {
      statement.bind(params as never)
      while (statement.step()) rows.push(statement.getAsObject() as Row)
    } finally {
      statement.free()
    }
  } else {
    // Several statements at once (the migrations): the last one's rows, as op-sqlite gives.
    const results = db.exec(sql)
    const last = results[results.length - 1]
    if (last !== undefined) {
      rows = last.values.map((values) =>
        Object.fromEntries(last.columns.map((column, i) => [column, values[i]]))
      )
    }
  }
  const rowsAffected = db.getRowsModified()
  const insertId = db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] as number | undefined
  return { rows, rowsAffected, insertId }
}

export function open(_options: { name: string }) {
  return { executeSync, close() {} }
}

export type DB = ReturnType<typeof open>
