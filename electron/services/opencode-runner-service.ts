import { createServer } from 'net'
import { randomBytes } from 'crypto'
import * as path from 'path'
import { execFile } from 'child_process'
import { readFileSync, appendFileSync, mkdirSync } from 'fs'
import type { HarnessSession, HarnessTask, NexusConfig, WatchedProject } from '@shared/nexus-api'
import type { HarnessService } from './harness-service'
import { launchUnderSlotIdentity, isSandboxSupported } from './sandbox-service'
import { getRuntimeApiKey } from './runtime-credentials'

/**
 * Phase 1 (H1) embedded-session runner: owns the lifecycle of one opencode
 * `serve` process launched inside a session's already-provisioned, Low-IL
 * sandboxed slot. This is the manual-trigger path only - no plugin bridge,
 * no event stream subscription (that is H2). Completion is detected by
 * simple polling for the opencode session going idle, which is a documented
 * Phase 1 limitation, not the final design.
 *
 * This service only ever talks *outbound* to opencode's local HTTP API. It
 * never extends `HarnessHttpServer` (which is agent-facing, i.e. things call
 * into Nexus) and it never touches `HarnessService.startSession`'s existing
 * external-token issuance path - it only calls the new, additive
 * `startEmbeddedSessionForTask`/`setEmbeddedRuntime` methods.
 */

export const OPENCODE_VERSION = '1.18.23'

/** Provider -> the environment variable opencode's own auth resolution reads. Per H0, env-sourced keys are never persisted to opencode's on-disk config. */
const PROVIDER_ENV_VAR: Partial<Record<NexusConfig['ai']['provider'], string>> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY'
  // 'custom' has no fixed env var name; embedded sessions fall back to
  // opencode's own built-in free-tier provider in that case (see H0 spike).
}

/**
 * opencode's message endpoint expects an explicit `providerID`/`modelID` (H0
 * confirmed this via a real round trip); without them the request has no
 * routable target and opencode never responds, hanging until timeout. For
 * Nexus's `openai`/`anthropic`/`google` providers this maps straight through
 * using the configured model. For `custom` - an arbitrary OpenAI-compatible
 * base URL Nexus has no generic way to register with opencode as a new
 * provider in Phase 1 - this falls back to opencode's own free-tier
 * `opencode-go/hy3-free`, the exact pairing H0's spike verified working with
 * zero credentials. That means a configured `custom` provider's credentials
 * are not actually used by embedded sessions yet; proper custom-provider
 * wiring (registering the base URL + key with opencode, likely via a
 * slot-local config file that references the key by env-var name rather than
 * embedding it) is a known Phase 1 gap, not implemented here.
 */
function resolveOpenCodeTarget(config: NexusConfig): { providerID: string; modelID: string } {
  switch (config.ai.provider) {
    case 'openai':
      return { providerID: 'openai', modelID: config.ai.model }
    case 'anthropic':
      return { providerID: 'anthropic', modelID: config.ai.model }
    case 'google':
      return { providerID: 'google', modelID: config.ai.model }
    default:
      return { providerID: 'opencode-go', modelID: 'hy3-free' }
  }
}

export interface OpenCodeLaunchHandle {
  pid: number
  port: number
  password: string
  openCodeSessionId: string
}

export interface OpenCodeRunnerDeps {
  /** Defaults to the real Low-IL launcher. Overridable so tests never spawn a real process. */
  launch: typeof launchUnderSlotIdentity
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
  /** Budget for the near-instant admin calls (create session, list messages). */
  requestTimeoutMs: number
  /** Budget for accepting the first task message, longer since opencode may still be warming up its provider connection. */
  sendMessageTimeoutMs: number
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
    const server = createServer()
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

export const DEFAULT_OPENCODE_RUNNER_DEPS: OpenCodeRunnerDeps = {
  launch: launchUnderSlotIdentity,
  fetchImpl: fetch,
  resolveBinary: defaultResolveBinary,
  killProcess: defaultKillProcess,
  choosePort: defaultChoosePort,
  pollIntervalMs: 5000,
  idleStablePolls: 3,
  maxPolls: 240, // ~20 minutes at the default interval
  healthCheckTimeoutMs: 20000,
  requestTimeoutMs: 15000,
  // opencode's message endpoint is synchronous - it doesn't respond until the
  // assistant's entire first turn (every tool call, edit, etc.) finishes, not
  // just once the message is accepted. A real task can run for minutes, so
  // this needs a budget closer to the poll-based completion window, not a
  // "just confirm receipt" timeout.
  sendMessageTimeoutMs: 15 * 60 * 1000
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
}

function buildTaskPrompt(task: HarnessTask): string {
  return [
    `Task: ${task.title}`,
    task.details ? `Details:\n${task.details}` : '',
    '',
    'This is a Nexus-embedded agent session. Work the task to completion inside this workspace, committing your changes as you go. There is no external harness callback in this phase - your work will be reviewed and merged by a human from the Nexus UI once you stop making changes.'
  ]
    .filter(Boolean)
    .join('\n')
}

/** Builds the slot-local XDG/HOME redirection the H0 spike found mandatory under Low IL. */
function buildSlotEnvironment(slotPath: string, password: string): Record<string, string> {
  const home = path.join(slotPath, '.nexus-opencode-home')
  return {
    XDG_DATA_HOME: path.join(home, 'data'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_STATE_HOME: path.join(home, 'state'),
    HOME: home,
    USERPROFILE: home,
    OPENCODE_SERVER_PASSWORD: password,
    OPENCODE_SERVER_USERNAME: 'nexus'
  }
}

export class OpenCodeRunnerService {
  private readonly deps: OpenCodeRunnerDeps
  private readonly running = new Map<string, RunningEmbeddedSession>()

  constructor(
    private readonly harnessService: HarnessService,
    private readonly getConfig: () => NexusConfig,
    private readonly dataDir: string,
    deps: Partial<OpenCodeRunnerDeps> = {}
  ) {
    this.deps = { ...DEFAULT_OPENCODE_RUNNER_DEPS, ...deps }
  }

  /**
   * Diagnostic trail independent of process stdout - electron-vite's
   * dev-mode Electron child does not reliably forward console output to the
   * `npm run dev` log, so this is the only durable record of a launch's
   * progress through health-check / session-create / send-message.
   */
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

  /**
   * Starts the opencode process for an already-provisioned embedded
   * session (`HarnessService.startEmbeddedSessionForTask`), creates its
   * opencode session, and sends the task as the first message. Returns once
   * the session is confirmed ready and the message has been accepted;
   * completion is then tracked asynchronously via polling.
   */
  async start(project: WatchedProject, session: HarnessSession, task: HarnessTask): Promise<void> {
    if (!isSandboxSupported) {
      throw new Error('Embedded opencode sessions require Windows Low-Integrity sandboxing')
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

    const slotPath = session.workspace.worktreePath
    const binaryPath = this.deps.resolveBinary()
    const port = await this.deps.choosePort()
    const password = randomBytes(24).toString('hex')
    const environment = buildSlotEnvironment(slotPath, password)
    this.log(`${session.id}: resolved binary ${binaryPath}, chose port ${port}, slot ${slotPath}`)

    const config = this.getConfig()
    const providerEnvVar = PROVIDER_ENV_VAR[config.ai.provider]
    const apiKey = getRuntimeApiKey(config)
    if (providerEnvVar && apiKey) {
      environment[providerEnvVar] = apiKey
    }
    this.log(
      `${session.id}: provider=${config.ai.provider} envVar=${providerEnvVar ?? '(none)'} apiKeyPresent=${Boolean(apiKey)}`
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

      const target = resolveOpenCodeTarget(config)
      this.log(
        `${session.id}: sending initial task message (providerID=${target.providerID}, modelID=${target.modelID})`
      )
      await this.sendMessage(baseUrl, authHeader, openCodeSessionId, buildTaskPrompt(task), target)
      this.log(`${session.id}: initial task message accepted`)

      const running: RunningEmbeddedSession = {
        project,
        sessionId: session.id,
        taskId: task.id,
        pid,
        port,
        password,
        openCodeSessionId,
        pollTimer: null,
        stopped: false
      }
      this.running.set(session.id, running)
      this.schedulePollWithCounters(running, 0, 0)
    } catch (error) {
      this.log(
        `${session.id}: failed before completion, killing pid=${pid}: ${
          error instanceof Error ? (error.stack ?? error.message) : String(error)
        }`
      )
      await this.deps.killProcess(pid)
      throw error
    }
  }

  /** Explicit stop, e.g. a human force-ending the session from the UI. */
  async stop(sessionId: string): Promise<void> {
    const running = this.running.get(sessionId)
    if (!running) return
    running.stopped = true
    if (running.pollTimer) clearTimeout(running.pollTimer)
    this.running.delete(sessionId)
    await this.deps.killProcess(running.pid)
  }

  /**
   * Phase 1 completion detection: poll the opencode session's message list
   * and treat it as complete once the message count stops growing for
   * `idleStablePolls` consecutive checks. This is a coarse heuristic
   * (documented Phase 1 limitation) - it cannot distinguish "genuinely
   * finished" from "opencode is just thinking slowly", and it is replaced
   * by the event-driven plugin bridge in H2.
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
      await this.finish(running, nextPollCount >= this.deps.maxPolls ? 'timed out' : 'went idle')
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
      void this.poll(running, stableCount, pollCount)
    }, this.deps.pollIntervalMs)
  }

  private async finish(running: RunningEmbeddedSession, reason: string): Promise<void> {
    if (running.stopped) return
    running.stopped = true
    this.running.delete(running.sessionId)
    try {
      this.harnessService.completeSessionWithAutoContinuation(
        running.project,
        running.sessionId,
        `Embedded opencode session ${reason} (polling-based detection, Phase 1).`,
        running.taskId
      )
    } finally {
      await this.deps.killProcess(running.pid)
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
      signal: AbortSignal.timeout(this.deps.requestTimeoutMs)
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
    // opencode does not respond to this call until the assistant's entire
    // first turn finishes (confirmed by direct testing: a trivial prompt
    // returns in ~3s carrying the full final answer, not just an ack), so
    // this needs a much longer budget than the other, near-instant calls.
    const response = await this.deps.fetchImpl(`${baseUrl}/session/${openCodeSessionId}/message`, {
      method: 'POST',
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerID: target.providerID,
        modelID: target.modelID,
        parts: [{ type: 'text', text: prompt }]
      }),
      signal: AbortSignal.timeout(this.deps.sendMessageTimeoutMs)
    })
    if (!response.ok) {
      throw new Error(`Failed to send the initial task message: HTTP ${response.status}`)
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
