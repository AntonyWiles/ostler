import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const LOCK = path.join(os.tmpdir(), 'nexus-e2e-clipboard.lock')
/** A lock older than this was left by a worker that died holding it. */
const STALE_MS = 60_000

/**
 * Runs `copyAndRead` (copy a prompt in Nexus, then read it back) while no other
 * e2e worker does the same. Each Nexus under test copies to the one system
 * clipboard, so two specs in parallel workers could read each other's prompt
 * and send the other session's token: the harness then refused the call.
 * The lock is a folder, made atomically, shared by every worker on the machine.
 */
export async function withClipboard<T>(copyAndRead: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 2 * STALE_MS
  for (;;) {
    try {
      fs.mkdirSync(LOCK)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      try {
        if (Date.now() - fs.statSync(LOCK).mtimeMs > STALE_MS) fs.rmSync(LOCK, { recursive: true })
      } catch {
        // Released meanwhile: try again.
      }
      if (Date.now() > deadline) throw new Error(`The clipboard lock ${LOCK} was never released`)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  try {
    return await copyAndRead()
  } finally {
    fs.rmSync(LOCK, { recursive: true, force: true })
  }
}
