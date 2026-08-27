import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'

/**
 * Developer-only trace of every outgoing Nexus-internal AI call and its
 * response, in full -- the complete prompt/messages sent and the complete
 * text that came back, not a summary. Exists purely to answer "what did
 * Nexus actually send/receive" while debugging provider issues (e.g. the
 * embedded-harness 500s this was built to chase down). Never read by the
 * app itself and never surfaced in the GUI -- writes to logs/ai-calls.log
 * at the repo root, which is gitignored, and only in dev (NODE_ENV
 * development / ELECTRON_RENDERER_URL set, the same check main.ts uses)
 * since a packaged build has no sensible "repo root" to write into.
 */
const isDev = process.env.NODE_ENV === 'development' || !!process.env['ELECTRON_RENDERER_URL']
const LOG_DIR = join(process.cwd(), 'logs')
const LOG_FILE = join(LOG_DIR, 'ai-calls.log')

export interface AiCallLogEntry {
  /** Which provider class/path made the call, e.g. 'openai-compatible', 'openai-responses', 'anthropic', 'google', 'embedded-harness'. */
  kind: string
  provider?: string
  baseUrl: string
  model: string
  endpoint: string
  /** The exact outgoing request body/payload -- full prompt/messages, not truncated. */
  request: unknown
  /** The exact response: full accumulated text for a stream, or the parsed/raw body otherwise. */
  response?: unknown
  responseStatus?: number
  error?: string
  durationMs: number
}

let dirEnsured = false
function ensureDir(): void {
  if (dirEnsured) return
  try {
    mkdirSync(LOG_DIR, { recursive: true })
  } catch {
    // Best-effort: a logging failure must never affect the real AI call.
  }
  dirEnsured = true
}

export function logAiCall(entry: AiCallLogEntry): void {
  if (!isDev) return
  try {
    ensureDir()
    appendFileSync(LOG_FILE, `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`)
  } catch {
    // Best-effort: a logging failure must never affect the real AI call.
  }
}
