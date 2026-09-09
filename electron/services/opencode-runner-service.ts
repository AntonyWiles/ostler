import { createServer as createNetServer } from 'net'
import {
  createServer as createHttpServer,
  IncomingMessage,
  ServerResponse,
  Server as HttpServer
} from 'http'
import { randomBytes } from 'crypto'
import { Agent } from 'undici'
import * as path from 'path'
import { execFile, spawn } from 'child_process'
import {
  readFileSync,
  appendFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  statSync,
  openSync,
  rmSync
} from 'fs'
import type {
  HarnessQuestion,
  HarnessSession,
  HarnessTask,
  HarnessTaskReport,
  NexusConfig,
  SessionTranscriptEntry,
  WatchedProject
} from '@shared/nexus-api'
import type { HarnessService } from './harness-service'
import { isSandboxSupported } from './sandbox-service'
import { getRuntimeApiKey } from './runtime-credentials'
import {
  resolveCustomProviderEndpointStyle,
  resolveCustomProviderModelId,
  type CustomProviderEndpointStyle
} from './ai-provider'
import { logAiCall } from './ai-call-logger'
import {
  generateNexusPluginJs,
  generateNexusAskQuestionToolTs,
  generateNexusCompleteTaskToolTs
} from './opencode/nexus-plugin-template'

/**
 * Phase 2 (H2) embedded-session runner: owns the lifecycle of one opencode
 * `serve` process launched inside a session's already-provisioned worktree
 * slot, at normal (Medium) integrity -- see the `launch` doc comment on
 * `OpenCodeRunnerDeps` below for why this is no longer Low-IL sandboxed.
 *
 * Provides an event-driven plugin bridge via a loopback HTTP server:
 * 1. Session/task lifecycle events: hooks opencode's `session.status`,
 *    `session.idle`, `session.error`, `session.updated` events.
 * 2. File-presence tracking: hooks `file.edited` events and calls
 *    `HarnessService.setFilePresence`.
 * 3. Defense-in-depth path validation: hooks `tool.execute.before` to ensure
 *    file tools operate strictly inside the session workspace slot.
 * 4. Question bridge: registers `nexus_ask_question` tool and bridges questions
 *    to `HarnessService.askQuestion` / `answerQuestion`, blocking until human input.
 */

export const OPENCODE_VERSION = '1.18.23'

/** Provider -> the environment variable opencode's own auth resolution reads. Per H0, env-sourced keys are never persisted to opencode's on-disk config. */
const PROVIDER_ENV_VAR: Partial<Record<NexusConfig['ai']['provider'], string>> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY'
}

/**
 * providerID synthesized into the slot's opencode.json for a "custom"
 * Nexus AI provider (see writeCustomProviderConfig). Distinct from
 * opencode's own built-in "opencode-go" identity, which points at
 * opencode's separate hosted zen marketplace and requires its own
 * device-login credential that Nexus never provisions into the sandboxed
 * slot -- routing a user's actual configured baseUrl/apiKey through it
 * silently fell back to whatever opencode-go's free tier allowed and
 * failed (HTTP 500) on anything else, even though the exact same
 * baseUrl/model/key work fine everywhere else in Nexus (AI Chat, the
 * connection test, task drafting).
 */
export const CUSTOM_PROVIDER_ID = 'nexus-custom'
export const CUSTOM_PROVIDER_API_KEY_ENV = 'NEXUS_CUSTOM_PROVIDER_API_KEY'

export function resolveOpenCodeTarget(
  config: NexusConfig,
  project: WatchedProject
): { providerID: string; modelID: string; provider: NexusConfig['ai']['provider'] } {
  const override = project.autoDispatch
  const provider =
    override?.aiOverrideEnabled && override.defaultProvider
      ? (override.defaultProvider as NexusConfig['ai']['provider'])
      : config.ai.provider
  const model =
    override?.aiOverrideEnabled && override.defaultModel ? override.defaultModel : config.ai.model

  switch (provider) {
    case 'openai':
      return { providerID: 'openai', modelID: model, provider }
    case 'anthropic':
      return { providerID: 'anthropic', modelID: model, provider }
    case 'google':
      return { providerID: 'google', modelID: model, provider }
    default: {
      if (config.ai.baseUrl && model) {
        return {
          providerID: CUSTOM_PROVIDER_ID,
          modelID: resolveCustomProviderModelId(config.ai.baseUrl, model),
          provider
        }
      }
      // No custom endpoint configured at all: fall back to opencode's own
      // free-tier catalog rather than failing outright.
      return { providerID: 'opencode-go', modelID: model || 'hy3-free', provider }
    }
  }
}

function customProviderNpmPackage(style: CustomProviderEndpointStyle): string {
  switch (style) {
    case 'responses':
      return '@ai-sdk/openai'
    case 'messages':
      return '@ai-sdk/anthropic'
    default:
      return '@ai-sdk/openai-compatible'
  }
}

/**
 * Writes a `provider` block into the slot's opencode.json so the local
 * opencode server routes the CUSTOM_PROVIDER_ID target at the user's
 * actual configured baseUrl, using the same wire-format detection
 * (chat-completions/responses/messages) ai-provider.ts already uses for
 * direct calls. The API key is referenced via `{env:...}` and supplied
 * through the process environment only -- per H0, it is never written to
 * disk here either.
 */
function buildCustomProviderConfig(baseUrl: string, modelID: string): Record<string, unknown> {
  const style = resolveCustomProviderEndpointStyle(baseUrl, modelID)
  return {
    [CUSTOM_PROVIDER_ID]: {
      npm: customProviderNpmPackage(style),
      name: 'Nexus Custom Provider',
      options: {
        baseURL: baseUrl,
        apiKey: `{env:${CUSTOM_PROVIDER_API_KEY_ENV}}`
      },
      models: {
        [modelID]: {}
      }
    }
  }
}

export interface OpenCodeLaunchHandle {
  pid: number
  port: number
  password: string
  openCodeSessionId: string
}

export interface OpenCodeProcessLaunchOptions {
  /** Optional diagnostic file to redirect the child's stdout/stderr into. */
  outputPath?: string
  /** Per-child environment overrides. */
  environment?: Readonly<Record<string, string>>
}

export interface OpenCodeProcessLaunchResult {
  pid: number
}

export interface OpenCodeRunnerDeps {
  /**
   * Defaults to a normal (Medium-integrity) child process launch. Overridable
   * so tests never spawn a real process.
   *
   * Embedded sessions previously launched at Windows Low Integrity as an
   * OS-enforced write boundary (see `sandbox-service.ts`), but Git Bash's
   * MSYS2 runtime cannot run under Low Integrity at all -- it fails creating
   * a required shared-memory object with an Access Denied
   * (`NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0...)`), which broke
   * every bash-tool call an embedded agent made, including `git commit`.
   * Confirmed via a real agent transcript, and a targeted fix (pre-warming
   * that object at Medium integrity first) was implemented and tested
   * directly against the failure -- it did not help. Low Integrity is now
   * deliberately not used for embedded sessions; there is currently no
   * OS-enforced write boundary keeping an embedded agent inside its own
   * worktree, only the isolated git worktree itself and the plugin's
   * defense-in-depth path validation (`slot-path-check.ts`), which is
   * advisory, not OS-enforced. Accepted knowingly by the project owner
   * 2026-08-28 in exchange for embedded agents actually being able to use
   * git; see docs/architecture-decisions/002-embedded-agent-sessions.md.
   */
  launch: (
    command: string,
    args: readonly string[],
    cwd: string,
    options?: OpenCodeProcessLaunchOptions
  ) => Promise<OpenCodeProcessLaunchResult>
  /** Defaults to the global fetch. Overridable for tests. */
  fetchImpl: typeof fetch
  /** Defaults to resolving the vendored opencode-ai package. Overridable for tests. */
  resolveBinary: () => string
  /** Defaults to `taskkill /pid <pid> /f` on Windows. Overridable for tests. */
  killProcess: (pid: number) => Promise<void>
  /** Defaults to binding an ephemeral TCP port via Node's net module. */
  choosePort: () => Promise<number>
  pollIntervalMs: number
  /** How many consecutive stable (no new assistant activity) polls before a session is treated as idle/complete. */
  idleStablePolls: number
  maxPolls: number
  healthCheckTimeoutMs: number
  /** Budget for near-instant admin calls (list messages, etc). */
  requestTimeoutMs: number
  /** Budget for creating the opencode session. Longer than requestTimeoutMs: on a slot that has never run a CUSTOM_PROVIDER_ID session before, opencode installs that provider's ai-sdk adapter package (and its dependency tree) on first use, which this call blocks on -- observed taking 10-15s cold vs under 100ms once a slot's already warm. */
  createSessionTimeoutMs: number
  /** Budget for accepting the first task message, longer since opencode may still be warming up its provider connection. */
  sendMessageTimeoutMs: number
  /** Maximum tool calls allowed within any rolling 60-second window before stopping session for human review. */
  maxToolCallsPerMinute?: number
  /**
   * Dispatcher for the one request that stays open for a whole agent turn.
   *
   * opencode holds the response to POST /session/:id/message until the turn
   * finishes, so no headers arrive until then. undici's default headersTimeout
   * is 300s, which silently capped sendMessageTimeoutMs and killed any turn
   * running longer than five minutes with UND_ERR_HEADERS_TIMEOUT -- mid-edit,
   * before the agent could commit. Disabling the header/body timeouts leaves
   * sendMessageTimeoutMs as the only budget, which is the intent.
   */
  longTurnDispatcher?: unknown
}

const TOOL_CALL_RATE_WINDOW_MS = 60_000

/** See the `launch` doc comment on `OpenCodeRunnerDeps` for why this replaced the Low-Integrity launcher. */
async function defaultLaunch(
  command: string,
  args: readonly string[],
  cwd: string,
  options: OpenCodeProcessLaunchOptions = {}
): Promise<OpenCodeProcessLaunchResult> {
  const output = options.outputPath ? openSync(options.outputPath, 'a') : 'ignore'
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...options.environment },
    stdio: ['ignore', output, output],
    windowsHide: true
  })
  return new Promise((resolvePromise, reject) => {
    child.once('error', reject)
    // 'spawn' fires once the OS has actually created the process and its pid
    // is valid; resolving on it (rather than synchronously on child.pid)
    // avoids a race with a caller using that pid before the process exists.
    child.once('spawn', () => {
      if (!child.pid) {
        reject(new Error('Process spawned without a pid'))
        return
      }
      resolvePromise({ pid: child.pid })
    })
  })
}

function defaultResolveBinary(): string {
  const pkgPath = require.resolve('opencode-ai/package.json')
  const pkgDir = path.dirname(pkgPath)
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin?: Record<string, string> }
  const binRelative = pkg.bin?.opencode ?? './bin/opencode.exe'
  return path.resolve(pkgDir, binRelative)
}

async function defaultKillProcess(pid: number): Promise<void> {
  if (process.platform !== 'win32') {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // Already gone.
    }
    return
  }
  await new Promise<void>((resolve) => {
    execFile('taskkill', ['/pid', String(pid), '/t', '/f'], () => resolve())
  })
}

async function defaultChoosePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('Could not determine an ephemeral port'))
        return
      }
      const { port } = address
      server.close(() => resolve(port))
    })
  })
}

/** See `longTurnDispatcher` on OpenCodeRunnerDeps for why this exists. */
const defaultLongTurnDispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

export const DEFAULT_OPENCODE_RUNNER_DEPS: OpenCodeRunnerDeps = {
  launch: defaultLaunch,
  longTurnDispatcher: defaultLongTurnDispatcher,
  fetchImpl: fetch,
  resolveBinary: defaultResolveBinary,
  killProcess: defaultKillProcess,
  choosePort: defaultChoosePort,
  pollIntervalMs: 5000,
  idleStablePolls: 3,
  maxPolls: 240, // ~20 minutes at the default interval
  healthCheckTimeoutMs: 20000,
  requestTimeoutMs: 15000,
  createSessionTimeoutMs: 60000,
  sendMessageTimeoutMs: 15 * 60 * 1000,
  maxToolCallsPerMinute: 50
}

interface RunningEmbeddedSession {
  project: WatchedProject
  sessionId: string
  taskId: string | null
  pid: number
  port: number
  password: string
  openCodeSessionId: string
  pollTimer: NodeJS.Timeout | null
  stopped: boolean
  lastMessageCount?: number
  slotPath: string
  bridgeSecret: string
  toolCallCount: number
  /** Timestamps (ms) of tool calls within the current rolling rate-limit window, oldest first. */
  toolCallTimestamps: number[]
  turnCount: number
  maxToolCallsPerMinute: number
  /** True while the initial sendMessage() HTTP call is still in flight. A `session.status: idle` event can arrive over the plugin bridge before that call's own HTTP response comes back (they race over the same underlying request), so an idle event received while this is true does not yet mean the turn genuinely succeeded -- see deferredFinishReason. */
  initialMessagePending: boolean
  /** Set instead of calling finish() when an idle/error event arrives while initialMessagePending is still true. Resolved once sendMessage() settles: applied if it succeeded, discarded (in favor of the real failure) if it didn't. */
  deferredFinishReason: string | null
  usage?: {
    inputTokens?: number
    outputTokens?: number
    totalTokens?: number
  }
  completionReport?: {
    summary: string
    filesChanged: string[]
    verification: string
    blockers: string
  }
}

interface PendingQuestion {
  questionId: string
  sessionId: string
  resolve: (answer: string) => void
  reject: (err: Error) => void
}

function buildTaskPrompt(task: HarnessTask): string {
  return [
    `Task: ${task.title}`,
    task.details ? `Details:\n${task.details}` : '',
    '',
    'This is a Nexus-embedded agent session. Work the task to completion inside this workspace, committing your changes as you go.',
    'If you encounter an ambiguity or require a human decision, use the `nexus_ask_question` tool to ask the user and receive their answer before proceeding.',
    'After committing your work, call nexus_complete_task as your final action with a concise summary, changed files, verification, and blockers. Do not finish without calling it.',
    'Once you have sent that report and committed your changes, stop making further tool calls.'
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * The argument that says what a call actually did, per tool. "Executed tool:
 * bash" was true of every shell command the agent ever ran and told the reader
 * nothing; the command itself is the thing worth showing.
 */
const TOOL_HEADLINE_ARGS = [
  'command',
  'filePath',
  'path',
  'file',
  'pattern',
  'query',
  'url',
  'description'
]

/** Renders one tool call as `bash · npm test`, falling back to the tool name. */
function describeToolCall(tool: string, args: Record<string, unknown> | undefined): string {
  if (!args || typeof args !== 'object') return tool
  const headline = TOOL_HEADLINE_ARGS.map((key) => args[key]).find(
    (value) => typeof value === 'string' && value.trim()
  )
  const rest = Object.entries(args)
    .filter(([, value]) => value !== headline && typeof value === 'string' && value.trim())
    .map(([key, value]) => `${key}: ${String(value)}`)
  const parts = [headline ? `${tool} · ${String(headline).trim()}` : tool, ...rest]
  return parts.join('\n').slice(0, 4000)
}

interface OpenCodeMessage {
  role?: string
  /** Milliseconds, or `{ created }` in the versions that nest message metadata. */
  time?: number | { created?: number; start?: number }
  info?: OpenCodeMessage
  parts?: { type?: string; text?: string }[]
}

/** The message's own clock, in whichever shape this opencode build reports it. */
function openCodeMessageTime(message: OpenCodeMessage): string {
  const raw = message.time
  const millis =
    typeof raw === 'number'
      ? raw
      : typeof raw?.created === 'number'
        ? raw.created
        : typeof raw?.start === 'number'
          ? raw.start
          : null
  return new Date(millis ?? Date.now()).toISOString()
}

function slotRuntimeHome(slotPath: string): string {
  // Runtime state must never live inside the Git worktree: it can contain
  // caches, provider configuration, and generated files that are not agent
  // deliverables. Keep it beside Nexus's worktree pool instead.
  return path.join(
    path.dirname(path.dirname(slotPath)),
    'runtime',
    path.basename(slotPath),
    'opencode-home'
  )
}

/**
 * Removes tool directories written by earlier Nexus builds. They used a plural
 * `tools` name that opencode never scans, so the files were dead weight that
 * made a broken injection look like a working one on disk.
 */
function removeLegacyToolDirs(slotPath: string): string[] {
  const removed: string[] = []
  for (const dir of [
    path.join(slotRuntimeHome(slotPath), 'tools'),
    path.join(slotPath, '.opencode', 'tools')
  ]) {
    if (!existsSync(dir)) continue
    try {
      rmSync(dir, { recursive: true, force: true })
      removed.push(dir)
    } catch {
      // A stale directory is inert; never fail a launch over cleanup.
    }
  }
  return removed
}

/** Builds the slot-local XDG/HOME redirection the H0 spike found mandatory under Low IL. */
function buildSlotEnvironment(slotPath: string, password: string): Record<string, string> {
  const home = slotRuntimeHome(slotPath)
  return {
    XDG_DATA_HOME: path.join(home, 'data'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_STATE_HOME: path.join(home, 'state'),
    HOME: home,
    USERPROFILE: home,
    OPENCODE_SERVER_PASSWORD: password,
    OPENCODE_SERVER_USERNAME: 'nexus',
    // opencode installs a provider's ai-sdk adapter package (e.g.
    // @ai-sdk/openai-compatible for CUSTOM_PROVIDER_ID) via npm at runtime.
    // Originally required because this process ran at Low Integrity and
    // couldn't write to the real user's %LOCALAPPDATA%\npm-cache at all
    // (that install silently failed with EPERM, and unlike the bundled
    // opencode-go provider, a synthesized custom provider actually needs its
    // adapter package present, so every message send 500'd). Now that the
    // process runs at normal integrity it could use the shared cache, but
    // keeping it slot-local still avoids concurrent sessions racing on or
    // polluting a shared npm cache, so the redirect stays.
    npm_config_cache: path.join(home, 'npm-cache')
  }
}

/**
 * Appends Nexus-owned scratch paths (.opencode, .nexus-opencode-home) to Git exclude
 * so they are never detected by git status or committed into project history.
 */
function excludeNexusPathsFromGit(slotPath: string): void {
  try {
    const gitPath = path.join(slotPath, '.git')
    let infoExcludePath: string | null = null
    if (existsSync(gitPath)) {
      const stat = statSync(gitPath)
      if (stat.isDirectory()) {
        infoExcludePath = path.join(gitPath, 'info', 'exclude')
      } else if (stat.isFile()) {
        const content = readFileSync(gitPath, 'utf8')
        const match = content.match(/^gitdir:\s*(.+)$/m)
        if (match && match[1]) {
          const resolvedGitDir = path.isAbsolute(match[1].trim())
            ? match[1].trim()
            : path.resolve(slotPath, match[1].trim())
          infoExcludePath = path.join(resolvedGitDir, 'info', 'exclude')
        }
      }
    }
    if (infoExcludePath) {
      mkdirSync(path.dirname(infoExcludePath), { recursive: true })
      const existing = existsSync(infoExcludePath) ? readFileSync(infoExcludePath, 'utf8') : ''
      const additions: string[] = []
      if (!existing.includes('.opencode')) additions.push('.opencode')
      if (!existing.includes('.nexus-opencode-home')) additions.push('.nexus-opencode-home')
      if (additions.length > 0) {
        appendFileSync(
          infoExcludePath,
          `\n# Nexus scratch paths\n${additions.join('\n')}\n`,
          'utf8'
        )
      }
    }
  } catch {
    // Best-effort git exclusion hygiene
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw) as Record<string, unknown>
}

export class OpenCodeRunnerService {
  private readonly deps: OpenCodeRunnerDeps
  private readonly running = new Map<string, RunningEmbeddedSession>()
  private readonly pendingQuestions = new Map<string, PendingQuestion>()
  /** What Nexus itself recorded: tool calls and results, the task prompt, questions, answers, security blocks. */
  private readonly liveTranscripts = new Map<string, SessionTranscriptEntry[]>()
  /** Last view of the agent's own messages, read from opencode. Kept apart from the map above so a poll can never rewrite or drop what Nexus recorded. */
  private readonly openCodeTranscripts = new Map<string, SessionTranscriptEntry[]>()
  private bridgeServer: HttpServer | null = null
  private bridgePort: number | null = null

  constructor(
    private readonly harnessService: HarnessService,
    private readonly getConfig: () => NexusConfig,
    private readonly dataDir: string,
    deps: Partial<OpenCodeRunnerDeps> = {}
  ) {
    this.deps = { ...DEFAULT_OPENCODE_RUNNER_DEPS, ...deps }
  }

  private log(message: string): void {
    try {
      const logDirectory = path.join(this.dataDir, 'logs')
      mkdirSync(logDirectory, { recursive: true })
      appendFileSync(
        path.join(logDirectory, 'opencode-runner.log'),
        `[${new Date().toISOString()}] ${message}\n`,
        'utf8'
      )
    } catch {
      // Best-effort diagnostics only; never let logging fail a launch.
    }
  }

  isRunning(sessionId: string): boolean {
    return this.running.has(sessionId)
  }

  private recordTranscript(sessionId: string, entry: SessionTranscriptEntry): void {
    const list = this.liveTranscripts.get(sessionId) ?? []
    list.push(entry)
    if (list.length > 400) {
      list.splice(0, list.length - 400)
    }
    this.liveTranscripts.set(sessionId, list)
  }

  /** Everything known about a session, in the order it happened. */
  private mergedTranscript(sessionId: string): SessionTranscriptEntry[] {
    return [
      ...(this.openCodeTranscripts.get(sessionId) ?? []),
      ...(this.liveTranscripts.get(sessionId) ?? [])
    ].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp))
  }

  async getLiveTranscript(sessionId: string): Promise<SessionTranscriptEntry[] | null> {
    const running = this.running.get(sessionId)
    if (running) {
      try {
        const baseUrl = `http://127.0.0.1:${running.port}`
        const authHeader = `Basic ${Buffer.from(`nexus:${running.password}`).toString('base64')}`
        const response = await this.deps.fetchImpl(
          `${baseUrl}/session/${running.openCodeSessionId}/message`,
          {
            headers: { Authorization: authHeader },
            signal: AbortSignal.timeout(Math.min(2000, this.deps.requestTimeoutMs))
          }
        )
        if (response.ok) {
          const messages = (await response.json()) as OpenCodeMessage[]
          if (Array.isArray(messages) && messages.length > 0) {
            const previous = this.openCodeTranscripts.get(sessionId) ?? []
            const entries: SessionTranscriptEntry[] = []
            for (const message of messages) {
              // opencode nests the message under `info` in some versions and
              // returns it flat in others; read either shape.
              const info = (message?.info ?? message) as OpenCodeMessage
              const parts = Array.isArray(message?.parts)
                ? message.parts
                : Array.isArray(info.parts)
                  ? info.parts
                  : []
              const text = parts
                .filter((part) => part && typeof part.text === 'string' && part.text.trim())
                .map((part) => part.text)
                .join('\n\n')
              if (!text.trim()) continue
              entries.push({
                role:
                  info.role === 'user'
                    ? 'user'
                    : info.role === 'assistant'
                      ? 'assistant'
                      : 'system',
                content: text,
                // Reuse the timestamp this message already had. Re-dating every
                // message to "now" on each 1.5s poll pushed the conversation
                // below every tool line, and with auto-scroll pinned to the
                // bottom that is why tool calls looked like they were missing.
                timestamp: previous[entries.length]?.timestamp ?? openCodeMessageTime(info)
              })
            }
            if (entries.length > 0) this.openCodeTranscripts.set(sessionId, entries)
          }
        }
      } catch {
        // Best-effort live fetch; the last known view still stands.
      }
    }

    const merged = this.mergedTranscript(sessionId)
    return merged.length > 0 ? merged : null
  }

  /**
   * Starts the internal loopback HTTP bridge server if not already running.
   */
  async ensureBridgeServer(): Promise<number> {
    if (this.bridgeServer && this.bridgePort) {
      return this.bridgePort
    }

    return new Promise((resolve, reject) => {
      const server = createHttpServer((req, res) => {
        this.handleBridgeRequest(req, res).catch((err) => {
          this.log(`Bridge server error handling ${req.url}: ${String(err)}`)
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: String(err) }))
          }
        })
      })

      server.unref()
      server.on('error', (err) => {
        this.log(`Bridge server failed to start: ${err.message}`)
        reject(err)
      })

      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (!address || typeof address === 'string') {
          server.close()
          reject(new Error('Could not bind bridge server'))
          return
        }
        this.bridgeServer = server
        this.bridgePort = address.port
        this.log(`Bridge server listening on 127.0.0.1:${address.port}`)
        resolve(address.port)
      })
    })
  }

  private async handleBridgeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const authHeader = req.headers.authorization ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : ''

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }))
      return
    }

    let body: Record<string, unknown> = {}
    try {
      body = await readJsonBody(req)
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'Invalid JSON body' }))
      return
    }

    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    const running = this.running.get(sessionId)
    if (!running || running.bridgeSecret !== token) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized bridge request' }))
      return
    }

    if (url.pathname === '/tool-call') {
      running.toolCallCount += 1
      const now = Date.now()
      running.toolCallTimestamps.push(now)
      const windowStart = now - TOOL_CALL_RATE_WINDOW_MS
      while (running.toolCallTimestamps.length && running.toolCallTimestamps[0] < windowStart) {
        running.toolCallTimestamps.shift()
      }
      const callsInWindow = running.toolCallTimestamps.length
      const tool = String(body.tool ?? 'unknown')
      const args = (body.args ?? undefined) as Record<string, unknown> | undefined
      this.log(
        `${sessionId}: tool call #${running.toolCallCount} (${tool}) intercepted (${callsInWindow}/${running.maxToolCallsPerMinute} in the last minute)`
      )

      this.recordTranscript(sessionId, {
        role: 'tool',
        content: describeToolCall(tool, args),
        timestamp: new Date().toISOString()
      })

      this.harnessService.touchSessionConnection(running.project, running.sessionId)
      this.syncSessionRuntimeStats(running, { toolCallsInLastMinute: callsInWindow })

      if (callsInWindow >= running.maxToolCallsPerMinute) {
        this.log(
          `[RATE LIMIT EXCEEDED] Session ${sessionId} made ${callsInWindow} tool calls in the last minute (limit ${running.maxToolCallsPerMinute}). Stopping for human review.`
        )
        // The agent still gets its "blocked" answer, but only once the session
        // has actually been torn down and marked for review -- and just before
        // its process is killed. Answering first left a window where the
        // caller had been told it was blocked while the session still counted
        // as running.
        await this.stopForRateLimit(running, () => {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              ok: false,
              blocked: true,
              error: `Session exceeded the configured tool-call rate limit of ${running.maxToolCallsPerMinute} calls/minute.`
            })
          )
        })
        return
      }

      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (url.pathname === '/tool-result') {
      const tool = String(body.tool ?? 'unknown')
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const output = typeof body.output === 'string' ? body.output.trim() : ''
      // A call with no output to speak of would only pad the feed between the
      // command and whatever the agent did next.
      if (title || output) {
        this.recordTranscript(sessionId, {
          role: 'tool',
          content: [`${tool} →`, title, output].filter(Boolean).join('\n').slice(0, 4000),
          timestamp: new Date().toISOString()
        })
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (url.pathname === '/event') {
      await this.handlePluginEvent(
        running,
        body.event as { id?: string; type?: string; properties?: Record<string, unknown> }
      )
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (url.pathname === '/ask') {
      const questionText = typeof body.question === 'string' ? body.question.trim() : ''
      if (!questionText) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'Question text is required' }))
        return
      }

      this.log(`${sessionId}: agent asked question via tool: ${questionText}`)
      this.recordTranscript(sessionId, {
        role: 'assistant',
        content: `[Question to human] ${questionText}`,
        timestamp: new Date().toISOString()
      })
      const question = this.harnessService.askQuestion(
        running.project,
        running.sessionId,
        questionText
      )

      try {
        const answer = await new Promise<string>((resolve, reject) => {
          this.pendingQuestions.set(question.id, {
            questionId: question.id,
            sessionId,
            resolve,
            reject
          })
        })

        this.log(`${sessionId}: question ${question.id} answered: ${answer}`)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, answer }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) })
        )
      }
      return
    }

    if (url.pathname === '/complete') {
      const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
      const filesChanged = Array.isArray(body.filesChanged)
        ? body.filesChanged.filter(
            (file): file is string => typeof file === 'string' && file.trim().length > 0
          )
        : []
      const verification = typeof body.verification === 'string' ? body.verification.trim() : ''
      const blockers = typeof body.blockers === 'string' ? body.blockers.trim() : ''
      if (!summary || !verification || !blockers) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({ ok: false, error: 'summary, verification, and blockers are required' })
        )
        return
      }
      running.completionReport = { summary, filesChanged, verification, blockers }
      this.log(`${sessionId}: structured completion report received`)
      this.recordTranscript(sessionId, {
        role: 'assistant',
        content: `[Structured completion] ${summary}\nVerification: ${verification}\nBlockers: ${blockers}`,
        timestamp: new Date().toISOString()
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    if (url.pathname === '/security-violation') {
      const tool = String(body.tool ?? 'unknown')
      const targetPath = String(body.targetPath ?? 'unknown')
      const reason = String(body.reason ?? 'defense-in-depth check failed')
      this.log(
        `[SECURITY VIOLATION] Session ${sessionId} tool ${tool} blocked on target ${targetPath}: ${reason}`
      )
      this.recordTranscript(sessionId, {
        role: 'system',
        content: `[Defense-in-depth blocked] Tool ${tool} on target ${targetPath}: ${reason}`,
        timestamp: new Date().toISOString()
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: 'Unknown bridge endpoint' }))
  }

  private async handlePluginEvent(
    running: RunningEmbeddedSession,
    event?: { id?: string; type?: string; properties?: Record<string, unknown> }
  ): Promise<void> {
    if (!event || !event.type) return

    this.log(`${running.sessionId}: received plugin event ${event.type}`)

    if (event.type === 'message.created' || event.type === 'message.updated') {
      running.turnCount += 1
      this.syncSessionRuntimeStats(running)
    }

    // Extract best-effort token usage if provided by opencode/provider
    const usageObj = (event.properties?.usage || event.properties?.tokenUsage) as
      { inputTokens?: number; outputTokens?: number; totalTokens?: number } | undefined
    if (usageObj && typeof usageObj === 'object') {
      running.usage = {
        inputTokens: usageObj.inputTokens ?? running.usage?.inputTokens,
        outputTokens: usageObj.outputTokens ?? running.usage?.outputTokens,
        totalTokens: usageObj.totalTokens ?? running.usage?.totalTokens
      }
      this.syncSessionRuntimeStats(running)
    }

    if (event.type === 'session.status') {
      const statusObj = event.properties?.status as { type?: string } | undefined
      const statusType = statusObj?.type
      if (statusType === 'busy') {
        this.harnessService.touchSessionConnection(running.project, running.sessionId)
      } else if (statusType === 'idle') {
        await this.finishOrDefer(running, 'went idle (event-driven)')
      }
      return
    }

    if (event.type === 'session.idle') {
      await this.finishOrDefer(running, 'went idle (event-driven)')
      return
    }

    if (event.type === 'session.error') {
      await this.finishOrDefer(running, 'encountered an error (event-driven)')
      return
    }

    if (event.type === 'file.edited') {
      const file = event.properties?.file
      if (typeof file === 'string' && file.trim().length > 0) {
        const relPath = path.relative(running.slotPath, file).replace(/\\/g, '/')
        if (relPath && !relPath.startsWith('..')) {
          this.log(`${running.sessionId}: file.edited -> setFilePresence(${relPath})`)
          this.harnessService.setFilePresence(
            running.project,
            relPath,
            running.sessionId,
            'checkout'
          )
        }
      }
      return
    }
  }

  /**
   * Called when a question is answered in the Nexus UI/IPC handler. Unblocks any waiting agent.
   */
  onQuestionAnswered(question: HarnessQuestion): void {
    const pending = this.pendingQuestions.get(question.id)
    if (pending) {
      this.pendingQuestions.delete(question.id)
      this.recordTranscript(question.sessionId, {
        role: 'user',
        content: `[Human Answer] ${question.answer ?? ''}`,
        timestamp: new Date().toISOString()
      })
      pending.resolve(question.answer ?? '')
    }
  }

  /**
   * Starts the opencode process for an already-provisioned embedded
   * session (`HarnessService.startEmbeddedSessionForTask`), creates its
   * opencode session, injects the Nexus plugin and question tool, and sends
   * the task as the first message.
   */
  async start(project: WatchedProject, session: HarnessSession, task: HarnessTask): Promise<void> {
    if (!isSandboxSupported) {
      throw new Error('Embedded opencode sessions are currently only supported on Windows')
    }
    if (session.provenance !== 'embedded') {
      throw new Error(`Session ${session.id} is not an embedded session`)
    }
    if (!session.workspace) {
      throw new Error(`Session ${session.id} has no sandboxed workspace to run opencode in`)
    }
    if (this.running.has(session.id)) {
      throw new Error(`Session ${session.id} already has a running embedded runner`)
    }

    const taskPrompt = buildTaskPrompt(task)
    this.recordTranscript(session.id, {
      role: 'user',
      content: taskPrompt,
      timestamp: new Date().toISOString()
    })

    const slotPath = session.workspace.worktreePath
    const binaryPath = this.deps.resolveBinary()
    const port = await this.deps.choosePort()
    const password = randomBytes(24).toString('hex')
    const bridgePort = await this.ensureBridgeServer()
    const bridgeSecret = randomBytes(24).toString('hex')

    const environment = buildSlotEnvironment(slotPath, password)
    environment.NEXUS_BRIDGE_PORT = String(bridgePort)
    environment.NEXUS_BRIDGE_SECRET = bridgeSecret
    environment.NEXUS_SESSION_ID = session.id
    environment.NEXUS_PROJECT_ID = project.id
    environment.NEXUS_SLOT_PATH = slotPath

    this.log(
      `${session.id}: resolved binary ${binaryPath}, chose port ${port}, bridgePort ${bridgePort}, slot ${slotPath}`
    )

    const config = this.getConfig()
    const target = resolveOpenCodeTarget(config, project)

    // Inject Nexus Plugin and Question Tool into the slot
    try {
      const runtimeHome = slotRuntimeHome(slotPath)
      const pluginsDir = path.join(runtimeHome, 'plugins')
      const configDir = path.join(runtimeHome, 'config', 'opencode')
      // opencode only discovers custom tools in `<config>/opencode/tool` (singular);
      // anywhere else and the agent silently never sees nexus_ask_question or
      // nexus_complete_task, so completion reports come back missing.
      const toolsDir = path.join(configDir, 'tool')

      for (const stale of removeLegacyToolDirs(slotPath)) {
        this.log(`${session.id}: removed legacy tool directory ${stale}`)
      }

      mkdirSync(pluginsDir, { recursive: true })
      mkdirSync(toolsDir, { recursive: true })
      mkdirSync(configDir, { recursive: true })

      const pluginFile = path.join(pluginsDir, 'nexus-plugin.js')
      const pluginContent = generateNexusPluginJs(
        slotPath,
        bridgePort,
        bridgeSecret,
        session.id,
        project.id
      )
      writeFileSync(pluginFile, pluginContent, 'utf8')

      const toolFile = path.join(toolsDir, 'nexus_ask_question.ts')
      const completionToolFile = path.join(toolsDir, 'nexus_complete_task.ts')
      const toolContent = generateNexusAskQuestionToolTs(
        bridgePort,
        bridgeSecret,
        session.id,
        project.id
      )
      writeFileSync(toolFile, toolContent, 'utf8')
      writeFileSync(
        completionToolFile,
        generateNexusCompleteTaskToolTs(bridgePort, bridgeSecret, session.id, project.id),
        'utf8'
      )

      const opencodeConfig: Record<string, unknown> = {
        plugin: [pluginFile.replace(/\\/g, '/')]
      }
      if (target.providerID === CUSTOM_PROVIDER_ID && config.ai.baseUrl) {
        opencodeConfig.provider = buildCustomProviderConfig(config.ai.baseUrl, target.modelID)
      }
      writeFileSync(
        path.join(configDir, 'opencode.json'),
        JSON.stringify(opencodeConfig, null, 2),
        'utf8'
      )

      excludeNexusPathsFromGit(slotPath)
      this.log(`${session.id}: plugin and question tool injected into slot`)
    } catch (error) {
      this.log(`${session.id}: warning: failed to prepare slot plugin/tools: ${String(error)}`)
    }

    const providerEnvVar = PROVIDER_ENV_VAR[target.provider]
    const apiKey = getRuntimeApiKey(config)
    if (providerEnvVar && apiKey) {
      environment[providerEnvVar] = apiKey
    }
    if (target.providerID === CUSTOM_PROVIDER_ID && apiKey) {
      environment[CUSTOM_PROVIDER_API_KEY_ENV] = apiKey
    }
    this.log(
      `${session.id}: provider=${target.provider} providerID=${target.providerID} envVar=${providerEnvVar ?? (target.providerID === CUSTOM_PROVIDER_ID ? CUSTOM_PROVIDER_API_KEY_ENV : '(none)')} apiKeyPresent=${Boolean(apiKey)} projectOverride=${Boolean(project.autoDispatch?.aiOverrideEnabled)}`
    )

    const { pid } = await this.deps.launch(
      binaryPath,
      ['serve', '--port', String(port), '--hostname', '127.0.0.1'],
      slotPath,
      { environment }
    )
    this.log(`${session.id}: launched opencode pid=${pid}`)

    const baseUrl = `http://127.0.0.1:${port}`
    const authHeader = `Basic ${Buffer.from(`nexus:${password}`).toString('base64')}`

    // Tracked outside the try so the catch block can tell a genuine startup
    // failure apart from a fetch rejection caused by stopForRateLimit()/stop()
    // killing this same process out from under an in-flight sendMessage().
    let runningRef: RunningEmbeddedSession | null = null

    try {
      this.log(`${session.id}: waiting for health at ${baseUrl}`)
      await this.waitForHealthy(baseUrl, authHeader)
      this.log(`${session.id}: healthy, creating opencode session`)
      const openCodeSessionId = await this.createOpenCodeSession(baseUrl, authHeader)
      this.log(`${session.id}: opencode session ${openCodeSessionId} created`)

      this.harnessService.setEmbeddedRuntime(project, session.id, {
        kind: 'opencode',
        version: OPENCODE_VERSION,
        processPort: port,
        openCodeSessionId
      })

      const config = this.getConfig()
      const maxToolCallsPerMinute =
        this.deps.maxToolCallsPerMinute ?? config.harness?.maxToolCallsPerMinute ?? 50

      const running: RunningEmbeddedSession = {
        project,
        sessionId: session.id,
        taskId: task.id,
        pid,
        port,
        password,
        openCodeSessionId,
        pollTimer: null,
        stopped: false,
        slotPath,
        bridgeSecret,
        toolCallCount: 0,
        toolCallTimestamps: [],
        turnCount: 0,
        maxToolCallsPerMinute,
        initialMessagePending: true,
        deferredFinishReason: null
      }
      this.running.set(session.id, running)
      runningRef = running

      this.syncSessionRuntimeStats(running)

      this.log(
        `${session.id}: sending initial task message (providerID=${target.providerID}, modelID=${target.modelID})`
      )
      await this.sendMessage(baseUrl, authHeader, openCodeSessionId, buildTaskPrompt(task), target)
      this.log(`${session.id}: initial task message accepted`)
      running.initialMessagePending = false

      if (running.deferredFinishReason) {
        // An idle/error event beat sendMessage()'s own response back, but
        // now we know the send genuinely succeeded -- honor it for real.
        await this.finish(running, running.deferredFinishReason)
        return
      }

      // Fallback polling safety net (events are primary)
      this.schedulePollWithCounters(running, 0, 0)
    } catch (error) {
      if (runningRef?.stopped) {
        // stopForRateLimit()/stop() already killed this same process out from
        // under our in-flight sendMessage(), which is exactly why it just
        // rejected. That stop already recorded the real outcome (cap
        // exceeded, manual stop, etc.) -- this fetch failure is not a new
        // failure and must not overwrite it with a misleading "failed to
        // start" note.
        this.log(
          `${session.id}: sendMessage rejected after an intentional stop (expected): ${
            error instanceof Error ? error.message : String(error)
          }`
        )
        return
      }
      this.log(
        `${session.id}: failed before completion, killing pid=${pid}: ${
          error instanceof Error ? (error.stack ?? error.message) : String(error)
        }`
      )
      // A deferred idle/error event turned out to be premature: the send
      // that supposedly finished never actually completed successfully.
      // Nothing was done -- don't let a stray deferred reason linger.
      // (running may not exist yet if the failure happened before it was
      // constructed, e.g. during waitForHealthy.)
      const maybeRunning = this.running.get(session.id)
      if (maybeRunning) maybeRunning.deferredFinishReason = null
      this.cleanupPendingQuestions(session.id)
      this.running.delete(session.id)
      await this.deps.killProcess(pid)
      throw error
    }
  }

  private syncSessionRuntimeStats(
    running: RunningEmbeddedSession,
    overrides?: Partial<import('@shared/nexus-api').HarnessEmbeddedRuntime>
  ): void {
    try {
      this.harnessService.setEmbeddedRuntime(running.project, running.sessionId, {
        kind: 'opencode',
        version: OPENCODE_VERSION,
        processPort: running.port,
        openCodeSessionId: running.openCodeSessionId,
        toolCallCount: running.toolCallCount,
        turnCount: running.turnCount,
        maxToolCallsPerMinute: running.maxToolCallsPerMinute,
        usage: running.usage,
        ...overrides
      })
    } catch {
      // Best-effort runtime sync
    }
  }

  private persistLiveTranscript(running: RunningEmbeddedSession): void {
    const entries = this.mergedTranscript(running.sessionId)
    if (entries && entries.length > 0) {
      try {
        // Nexus recorded these itself; the external-submission bound does not
        // apply, and truncating would keep only the start of a long session.
        this.harnessService.recordSessionTranscript(
          running.project,
          running.sessionId,
          entries,
          1000
        )
      } catch {
        // Best-effort transcript persistence
      }
    }
  }

  private async stopForRateLimit(
    running: RunningEmbeddedSession,
    respond?: () => void
  ): Promise<void> {
    if (running.stopped) return
    running.stopped = true
    if (running.pollTimer) clearTimeout(running.pollTimer)
    this.cleanupPendingQuestions(running.sessionId)
    const completionReport = await this.buildCompletionReport(running)
    this.running.delete(running.sessionId)
    this.persistLiveTranscript(running)

    this.syncSessionRuntimeStats(running, {
      stoppedForReview: true,
      stopReason: 'tool_call_rate_exceeded'
    })

    const note = `Stopped for human review: exceeded the tool-call rate limit of ${running.maxToolCallsPerMinute} calls/minute.`
    this.log(`${running.sessionId}: ${note}`)
    try {
      this.harnessService.updateSession(
        running.project,
        running.sessionId,
        note,
        true,
        completionReport
      )
      this.harnessService.refreshReport(running.project)
    } catch (error) {
      this.log(`${running.sessionId}: failed to record rate-limit stop: ${String(error)}`)
    } finally {
      respond?.()
      await this.deps.killProcess(running.pid)
    }
  }

  /**
   * Explicit stop, e.g. a human force-ending a stuck session from the UI, or
   * Nexus itself shutting down while a session was still running. Marks the
   * session done (same "stopped, needs review" outcome as hitting the
   * tool-call cap) so it lands in the review queue instead of silently
   * disappearing while its process is still alive but unmanaged.
   */
  async stop(sessionId: string, note = 'Stopped by request.'): Promise<void> {
    const running = this.running.get(sessionId)
    if (!running) return
    running.stopped = true
    if (running.pollTimer) clearTimeout(running.pollTimer)
    this.cleanupPendingQuestions(sessionId)
    const completionReport = await this.buildCompletionReport(running)
    this.running.delete(sessionId)
    this.persistLiveTranscript(running)
    this.syncSessionRuntimeStats(running, { stopReason: 'manual' })
    this.log(`${sessionId}: ${note}`)
    try {
      this.harnessService.updateSession(running.project, sessionId, note, true, completionReport)
      this.harnessService.refreshReport(running.project)
    } catch (error) {
      this.log(`${sessionId}: failed to record stop: ${String(error)}`)
    }
    await this.deps.killProcess(running.pid)
  }

  /**
   * Stops every embedded session this instance is still tracking. Call this
   * on app shutdown: without it, a session's opencode.exe child process
   * (launched detached under its own sandboxed identity, so it is not a
   * child of the Electron process in the OS process tree) keeps running
   * after Nexus quits -- invisible, unmanaged, and still spending API
   * budget -- until something kills it by hand.
   */
  async stopAll(): Promise<void> {
    const sessionIds = [...this.running.keys()]
    await Promise.all(
      sessionIds.map((sessionId) =>
        this.stop(
          sessionId,
          'Stopped: Nexus Dashboard was closed while this session was running.'
        ).catch((error) =>
          this.log(`${sessionId}: error stopping during shutdown: ${String(error)}`)
        )
      )
    )
  }

  private cleanupPendingQuestions(sessionId: string): void {
    for (const [qid, p] of this.pendingQuestions.entries()) {
      if (p.sessionId === sessionId) {
        this.pendingQuestions.delete(qid)
        p.reject(new Error(`Session ${sessionId} was stopped`))
      }
    }
  }

  /**
   * Fallback completion detection: poll the opencode session's message list
   * as a safety net if event-driven notifications are delayed.
   */
  private async poll(
    running: RunningEmbeddedSession,
    stableCount: number,
    pollCount = 0
  ): Promise<void> {
    if (running.stopped) return
    const baseUrl = `http://127.0.0.1:${running.port}`
    const authHeader = `Basic ${Buffer.from(`nexus:${running.password}`).toString('base64')}`

    let messageCount: number | null = null
    try {
      messageCount = await this.getMessageCount(baseUrl, authHeader, running.openCodeSessionId)
    } catch {
      // Transient fetch failure; keep polling rather than failing the session outright.
    }

    const previousCount = running.lastMessageCount
    const grew =
      previousCount === undefined || messageCount === null || messageCount > previousCount
    running.lastMessageCount = messageCount ?? previousCount

    const nextStableCount = grew ? 0 : stableCount + 1
    const nextPollCount = pollCount + 1

    if (nextStableCount >= this.deps.idleStablePolls || nextPollCount >= this.deps.maxPolls) {
      await this.finish(
        running,
        nextPollCount >= this.deps.maxPolls ? 'timed out' : 'went idle (polling fallback)'
      )
      return
    }

    this.schedulePollWithCounters(running, nextStableCount, nextPollCount)
  }

  private schedulePollWithCounters(
    running: RunningEmbeddedSession,
    stableCount: number,
    pollCount: number
  ): void {
    if (running.stopped) return
    running.pollTimer = setTimeout(() => {
      void this.poll(running, stableCount, pollCount).catch((error) => {
        // Nothing awaits this chain, so an unhandled rejection here would
        // terminate the main process rather than one session's polling.
        this.log(`${running.sessionId}: completion poll failed: ${String(error)}`)
      })
    }, this.deps.pollIntervalMs)
  }

  /**
   * Same as finish(), except while the initial sendMessage() call is still
   * in flight: an idle/error event over the plugin bridge can arrive before
   * that HTTP request's own response comes back, since both race off the
   * same underlying opencode turn. Marking the task "complete" at that
   * point would be premature -- sendMessage() might still go on to fail
   * (observed as HTTP 500 from the provider), in which case nothing was
   * actually done despite the event saying otherwise. Defer instead, and
   * let the code right after `await this.sendMessage(...)` in start()
   * resolve it once we know whether the call really succeeded.
   */
  private async finishOrDefer(running: RunningEmbeddedSession, reason: string): Promise<void> {
    if (running.initialMessagePending) {
      running.deferredFinishReason = reason
      return
    }
    await this.finish(running, reason)
  }

  private async finish(running: RunningEmbeddedSession, reason: string): Promise<void> {
    if (running.stopped) return
    running.stopped = true
    if (running.pollTimer) clearTimeout(running.pollTimer)
    this.cleanupPendingQuestions(running.sessionId)
    const completionReport = await this.buildCompletionReport(running)
    this.running.delete(running.sessionId)
    this.persistLiveTranscript(running)
    this.log(`${running.sessionId}: finishing session: ${reason}`)

    this.syncSessionRuntimeStats(running, {
      stopReason: reason.includes('error')
        ? 'error'
        : reason.includes('timed out')
          ? 'timeout'
          : 'idle'
    })

    try {
      // Deliberately not auto-continuation: this method exists because the
      // opencode process is finished, and it is killed below. Handing this
      // session the next queued task would claim that task for a session with
      // nothing left to run it, stranding the work as permanently "claimed".
      // The next task is dispatched as its own embedded session instead.
      this.harnessService.updateSession(
        running.project,
        running.sessionId,
        `Embedded opencode session ${reason}.`,
        true,
        completionReport
      )
      this.harnessService.refreshReport(running.project)
    } catch (error) {
      // Recording the outcome must not leave the process alive, and must not
      // reject out of the poll timer that usually calls this.
      this.log(`${running.sessionId}: failed to record completion: ${String(error)}`)
    } finally {
      await this.deps.killProcess(running.pid)
    }
  }

  /**
   * Embedded agents finish when OpenCode becomes idle, rather than by calling
   * the external harness completion route. Turn their final response into the
   * same visible task report used elsewhere in Nexus, and add independently
   * observed tool/file evidence alongside it.
   */
  private async buildCompletionReport(running: RunningEmbeddedSession): Promise<HarnessTaskReport> {
    const entries = (await this.getLiveTranscript(running.sessionId)) ?? []
    const finalResponse = [...entries]
      .reverse()
      .find((entry) => entry.role === 'assistant' && !entry.content.startsWith('['))
      ?.content.trim()
    let filesChanged: string[] = []
    try {
      filesChanged = (
        await this.harnessService.getSessionDiff(running.project, running.sessionId)
      ).files
        .map((file) => file.path)
        .slice(0, 200)
    } catch {
      // A report is still useful if the read-only diff cannot be collected.
    }
    const toolsRun = [
      ...new Set(
        entries
          .filter((entry) => entry.role === 'tool')
          .map((entry) => entry.content.replace(/^Executed tool:\s*/, '').trim())
          .filter(Boolean)
      )
    ]
    const structured = running.completionReport
    return {
      filesChanged: structured?.filesChanged.length ? structured.filesChanged : filesChanged,
      toolsRun,
      summary: structured
        ? `${structured.summary}\n\nVerification: ${structured.verification}\nBlockers: ${structured.blockers}`.slice(
            0,
            2000
          )
        : (finalResponse?.slice(0, 2000) ??
          'Required completion report was not captured from the embedded agent. Review the session transcript before accepting this workspace.'),
      submittedAt: new Date().toISOString(),
      missing: !structured && !finalResponse
    }
  }

  private async waitForHealthy(baseUrl: string, authHeader: string): Promise<void> {
    const deadline = Date.now() + this.deps.healthCheckTimeoutMs
    let lastError: unknown
    while (Date.now() < deadline) {
      try {
        const response = await this.deps.fetchImpl(`${baseUrl}/doc`, {
          headers: { Authorization: authHeader },
          signal: AbortSignal.timeout(Math.min(5000, this.deps.healthCheckTimeoutMs))
        })
        if (response.ok) return
        lastError = new Error(`Health check returned HTTP ${response.status}`)
      } catch (error) {
        lastError = error
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    throw new Error(
      `opencode server never became healthy at ${baseUrl}: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`
    )
  }

  private async createOpenCodeSession(baseUrl: string, authHeader: string): Promise<string> {
    const response = await this.deps.fetchImpl(`${baseUrl}/session`, {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(this.deps.createSessionTimeoutMs)
    })
    if (!response.ok) {
      throw new Error(`Failed to create opencode session: HTTP ${response.status}`)
    }
    const body = (await response.json()) as { id?: string }
    if (!body.id) throw new Error('opencode session creation response had no id')
    return body.id
  }

  private async sendMessage(
    baseUrl: string,
    authHeader: string,
    openCodeSessionId: string,
    prompt: string,
    target: { providerID: string; modelID: string }
  ): Promise<void> {
    const requestBody = {
      providerID: target.providerID,
      modelID: target.modelID,
      parts: [{ type: 'text', text: prompt }]
    }
    const started = Date.now()
    try {
      const response = await this.deps.fetchImpl(
        `${baseUrl}/session/${openCodeSessionId}/message`,
        {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(this.deps.sendMessageTimeoutMs),
          // Non-standard but honoured by undici, which backs fetch here.
          ...(this.deps.longTurnDispatcher ? { dispatcher: this.deps.longTurnDispatcher } : {})
        } as RequestInit
      )
      let responseBody: unknown
      try {
        responseBody = await response.clone().text()
      } catch {
        // Best-effort: logging must not affect the real request.
      }
      logAiCall({
        kind: 'embedded-harness',
        provider: target.providerID,
        baseUrl,
        model: target.modelID,
        endpoint: `session/${openCodeSessionId}/message`,
        request: requestBody,
        response: responseBody,
        responseStatus: response.status,
        durationMs: Date.now() - started
      })
      if (!response.ok) {
        throw new Error(`Failed to send the initial task message: HTTP ${response.status}`)
      }
    } catch (error) {
      if (!(
        error instanceof Error &&
        error.message.startsWith('Failed to send the initial task message')
      )) {
        logAiCall({
          kind: 'embedded-harness',
          provider: target.providerID,
          baseUrl,
          model: target.modelID,
          endpoint: `session/${openCodeSessionId}/message`,
          request: requestBody,
          error: error instanceof Error ? error.message : String(error),
          durationMs: Date.now() - started
        })
      }
      throw error
    }
  }

  private async getMessageCount(
    baseUrl: string,
    authHeader: string,
    openCodeSessionId: string
  ): Promise<number> {
    const response = await this.deps.fetchImpl(`${baseUrl}/session/${openCodeSessionId}/message`, {
      headers: { Authorization: authHeader },
      signal: AbortSignal.timeout(this.deps.requestTimeoutMs)
    })
    if (!response.ok) {
      throw new Error(`Failed to list opencode session messages: HTTP ${response.status}`)
    }
    const body = (await response.json()) as unknown[]
    return Array.isArray(body) ? body.length : 0
  }
}
