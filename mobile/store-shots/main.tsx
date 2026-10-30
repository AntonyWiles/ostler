// The harness page: loads sql.js, brings the database up with the desktop's migrations, fills it
// with the demo projects and renders the phone app's own App.
import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { AppRegistry } from 'react-native'
import { useSqlJsDatabase } from './stubs/op-sqlite'
import { migrate, openDatabase } from '../src/db/database'
import { seedDemo } from './seed'

async function start(): Promise<void> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl })
  useSqlJsDatabase(new SQL.Database())
  const db = openDatabase()
  migrate(db)
  seedDemo(db)
  const { default: App } = await import('../App')
  AppRegistry.registerComponent('Ostler', () => App)
  AppRegistry.runApplication('Ostler', { rootTag: document.getElementById('root') })
  ;(window as unknown as { ostlerReady: boolean }).ostlerReady = true
}

start().catch((error: unknown) => {
  document.body.textContent = `Harness failed: ${error instanceof Error ? error.stack : String(error)}`
  ;(window as unknown as { ostlerFailed: string }).ostlerFailed = String(error)
})
