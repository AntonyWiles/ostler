import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import {
  DEFAULT_OPENCODE_RUNNER_DEPS,
  OpenCodeRunnerService,
  resolveOpenCodeTarget
} from '../../electron/services/opencode-runner-service'
import {
  isPathWithinSlot,
  assertPathWithinSlot
} from '../../electron/services/opencode/slot-path-check'
import type { NexusConfig, WatchedProject } from '../../src/shared/nexus-api'
import { DEFAULT_CONFIG } from '../../src/shared/nexus-api'

/**
 * Fakes the opencode HTTP surface OpenCodeRunnerService actually calls:
 * health check (/doc), session creation (POST /session), sending the first
 * message (POST /session/:id/message), and message-count polling
 * (GET /session/:id/message). No real process or network I/O happens - the
 * Low-IL launcher is also faked so this test never spawns anything.
 */
function fakeFetch(messageCounts: number[] = [1]): typeof fetch {
  let pollIndex = -1
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.endsWith('/doc')) {
      return new Response(null, { status: 200 })
    }
    if (method === 'POST' && url.endsWith('/session')) {
      return new Response(JSON.stringify({ id: 'oc-session-1' }), { status: 200 })
    }
    if (method === 'POST' && url.endsWith('/message')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    if (method === 'GET' && url.endsWith('/message')) {
      pollIndex += 1
      const count = messageCounts[Math.min(pollIndex, messageCounts.length - 1)]
      return new Response(JSON.stringify(new Array(count).fill({})), { status: 200 })
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`)
  }) as unknown as typeof fetch
}

describe('opencode-runner-service.ts', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let harnessService: HarnessService
  let project: WatchedProject
  let config: NexusConfig

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-opencode-runner-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'app.ts'), 'original\n')
    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial')

    database = new EventDatabase(path.join(tempDir, 'nexus.db'))
    harnessService = new HarnessService(path.join(tempDir, 'data'), database)
    project = {
      id: 'project-1',
      name: 'Test project',
      path: projectDir,
      color: '#fff',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'test-token'
    }
    config = { ...DEFAULT_CONFIG, ai: { ...DEFAULT_CONFIG.ai, apiKey: '' } }
  })

  afterEach(() => {
    database.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  describe('defense-in-depth path validation', () => {
    it('allows paths within the slot directory', () => {
      const slot = 'C:\\nexus\\slots\\slot-1'
      expect(isPathWithinSlot(slot, 'C:\\nexus\\slots\\slot-1\\file.ts')).toBe(true)
      expect(isPathWithinSlot(slot, 'C:\\nexus\\slots\\slot-1\\src\\sub\\file.ts')).toBe(true)
      expect(isPathWithinSlot(slot, 'file.ts')).toBe(true)
      expect(isPathWithinSlot(slot, 'src/sub/file.ts')).toBe(true)
      expect(() => assertPathWithinSlot(slot, 'src/file.ts', 'write')).not.toThrow()
    })

    it('blocks paths escaping the slot directory', () => {
      const slot = 'C:\\nexus\\slots\\slot-1'
      expect(isPathWithinSlot(slot, 'C:\\nexus\\slots\\slot-2\\file.ts')).toBe(false)
      expect(isPathWithinSlot(slot, 'C:\\Windows\\System32\\calc.exe')).toBe(false)
      expect(isPathWithinSlot(slot, '..\\..\\secret.txt')).toBe(false)
      expect(isPathWithinSlot(slot, '../../secret.txt')).toBe(false)
      expect(() => assertPathWithinSlot(slot, '../../secret.txt', 'write')).toThrow(
        /Nexus defense-in-depth: write execution outside workspace slot is blocked/
      )
    })
  })

  it('uses a project provider/model only when its explicit override is enabled', () => {
    config.ai.provider = 'openai'
    config.ai.model = 'gpt-global'
    project.autoDispatch = {
      projectId: project.id,
      enabled: true,
      maxConcurrentEmbeddedSessions: 2,
      aiOverrideEnabled: false,
      defaultProvider: 'anthropic',
      defaultModel: 'claude-project',
      autoQueueReadyWork: false,
      autoAcceptNoChangeSessions: false
    }

    expect(resolveOpenCodeTarget(config, project)).toMatchObject({
      providerID: 'openai',
      modelID: 'gpt-global'
    })

    project.autoDispatch.aiOverrideEnabled = true
    expect(resolveOpenCodeTarget(config, project)).toMatchObject({
      providerID: 'anthropic',
      modelID: 'claude-project'
    })
  })

  it('starts an embedded session, injects plugin and tool files, and records embedded runtime', async () => {
    const task = harnessService.addTask(project, 'Fix the bug', 'Do the thing')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    expect(session.provenance).toBe('embedded')
    expect(session.workspace).not.toBeNull()

    const launch = vi.fn().mockResolvedValue({ pid: 4242 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const fetchImpl = fakeFetch([1, 1, 1, 1])
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl,
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42011,
        pollIntervalMs: 100000,
        idleStablePolls: 10,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    expect(launch).toHaveBeenCalledTimes(1)
    const [command, args, cwd, options] = launch.mock.calls[0]
    expect(command).toBe('C:\\fake\\opencode.exe')
    expect(args).toEqual(['serve', '--port', '42011', '--hostname', '127.0.0.1'])
    expect(cwd).toBe(session.workspace!.worktreePath)
    expect(options.environment.NEXUS_BRIDGE_PORT).toBeDefined()
    expect(options.environment.NEXUS_BRIDGE_SECRET).toBeDefined()
    expect(options.environment.NEXUS_SESSION_ID).toBe(session.id)

    const messageRequest = vi
      .mocked(fetchImpl)
      .mock.calls.find(
        ([input, init]) =>
          init?.method === 'POST' && String(input).endsWith('/session/oc-session-1/message')
      )
    const prompt = JSON.parse(String(messageRequest?.[1]?.body)) as {
      parts: Array<{ text: string }>
    }
    expect(prompt.parts[0].text).toContain('nexus_complete_task')

    // The turn-long POST must carry a dispatcher with the header/body timeouts
    // disabled. undici's 300s headersTimeout default otherwise overrides
    // sendMessageTimeoutMs and kills any agent turn past five minutes --
    // observed live, mid-edit, before the agent could commit.
    const messageInit = messageRequest?.[1] as (RequestInit & { dispatcher?: unknown }) | undefined
    expect(messageInit?.dispatcher).toBeDefined()
    // The report is structured now: it arrives through the nexus_complete_task
    // tool, so the prompt names the tool and its required fields rather than
    // asking for prose sections in the final message.
    expect(prompt.parts[0].text).toContain('changed files, verification, and blockers')
    expect(prompt.parts[0].text).toContain('nexus_ask_question')

    // Verify injected plugin and tool files in slot
    const slotPath = session.workspace!.worktreePath
    const runtimeHome = path.join(
      path.dirname(path.dirname(slotPath)),
      'runtime',
      path.basename(slotPath),
      'opencode-home'
    )
    const pluginPath = path.join(runtimeHome, 'plugins', 'nexus-plugin.js')
    const toolPath = path.join(runtimeHome, 'config', 'opencode', 'tool', 'nexus_ask_question.ts')
    const completionToolPath = path.join(
      runtimeHome,
      'config',
      'opencode',
      'tool',
      'nexus_complete_task.ts'
    )
    const configPath = path.join(runtimeHome, 'config', 'opencode', 'opencode.json')

    expect(fs.existsSync(pluginPath)).toBe(true)
    expect(fs.existsSync(toolPath)).toBe(true)
    expect(fs.existsSync(completionToolPath)).toBe(true)
    expect(fs.existsSync(configPath)).toBe(true)
    expect(fs.existsSync(path.join(slotPath, '.nexus-opencode-home'))).toBe(false)
    expect(fs.existsSync(path.join(slotPath, '.opencode'))).toBe(false)
    // Legacy plural `tools` directories are not scanned by opencode: writing
    // there is what silently stripped the agent of nexus_complete_task.
    expect(fs.existsSync(path.join(runtimeHome, 'tools'))).toBe(false)
    expect(fs.existsSync(path.join(slotPath, '.opencode', 'tools'))).toBe(false)

    const pluginContent = fs.readFileSync(pluginPath, 'utf8')
    expect(pluginContent).toContain('tool.execute.before')
    expect(pluginContent).toContain('isWithinSlot')

    const toolContent = fs.readFileSync(toolPath, 'utf8')
    expect(toolContent).toContain('export default tool')
    expect(toolContent).toContain('/ask')
    expect(fs.readFileSync(completionToolPath, 'utf8')).toContain('/complete')

    await runner.stop(session.id)
  })

  it('completes session via event bridge on session.idle / session.status: idle without waiting for polling', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 5050 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42012,
        pollIntervalMs: 100000, // polling will NOT fire in this test
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET

    expect(runner.isRunning(session.id)).toBe(true)

    // Send session.status idle event to the bridge
    const eventRes = await fetch(`http://127.0.0.1:${bridgePort}/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        event: {
          id: 'evt_1',
          type: 'session.status',
          properties: { sessionID: 'oc-session-1', status: { type: 'idle' } }
        }
      })
    })

    expect(eventRes.status).toBe(200)
    expect(runner.isRunning(session.id)).toBe(false)
    expect(killProcess).toHaveBeenCalledWith(5050)

    const state = harnessService.getState(project)
    const finished = [...state.activeSessions, ...state.reviewSessions].find(
      (item) => item.id === session.id
    )
    expect(finished?.status).toBe('done')
    const completedTask = state.taskQueue.find((item) => item.id === task.id)
    expect(completedTask?.report).toMatchObject({
      filesChanged: [],
      toolsRun: [],
      missing: true
    })
    expect(completedTask?.report?.summary).toContain('Required completion report was not captured')
  })

  it('uses a structured completion report submitted through the authenticated bridge', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    const launch = vi.fn().mockResolvedValue({ pid: 5052 })
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess: vi.fn().mockResolvedValue(undefined),
        choosePort: async () => 42013,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )
    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!
    await runner.start(project, session, claimedTask)
    const env = launch.mock.calls[0][3].environment
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.NEXUS_BRIDGE_SECRET}`
    }

    const completeRes = await fetch(`http://127.0.0.1:${env.NEXUS_BRIDGE_PORT}/complete`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        summary: 'Audited the API surface.',
        filesChanged: ['docs/audit.md'],
        verification: 'npm test',
        blockers: 'None'
      })
    })
    expect(completeRes.status).toBe(200)

    await fetch(`http://127.0.0.1:${env.NEXUS_BRIDGE_PORT}/event`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        event: { id: 'evt_structured', type: 'session.idle', properties: {} }
      })
    })

    const completedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)
    expect(completedTask?.report).toMatchObject({
      filesChanged: ['docs/audit.md'],
      missing: false
    })
    expect(completedTask?.report?.summary).toContain('Audited the API surface.')
    expect(completedTask?.report?.summary).toContain('Verification: npm test')
  })

  it('updates file presence when file.edited event is received via bridge', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 5051 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42013,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET
    const slotPath = session.workspace!.worktreePath

    // Send file.edited event
    const editedFile = path.join(slotPath, 'src', 'components', 'Button.tsx')
    const eventRes = await fetch(`http://127.0.0.1:${bridgePort}/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        event: {
          id: 'evt_2',
          type: 'file.edited',
          properties: { file: editedFile }
        }
      })
    })

    expect(eventRes.status).toBe(200)

    const state = harnessService.getState(project)
    const presence = state.filePresence.find((f) => f.path === 'src/components/Button.tsx')
    expect(presence).toBeDefined()
    expect(presence?.agentSession).toBe(session.id)
    expect(presence?.type).toBe('checkout')

    await runner.stop(session.id)
  })

  it('blocks question bridge until human answers via onQuestionAnswered', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 5052 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42014,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET

    // Initiate question via bridge (runs in background because it blocks until answered)
    let askResponse: Response | null = null
    const askPromise = fetch(`http://127.0.0.1:${bridgePort}/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        question: 'Should I use SQLite or PostgreSQL?'
      })
    }).then((res) => {
      askResponse = res
      return res.json()
    })

    // Allow the bridge to process the ask request
    await new Promise((r) => setTimeout(r, 50))

    // Verify session state is blocked and question is registered
    const stateWithQuestion = harnessService.getState(project)
    const blockedSession = stateWithQuestion.activeSessions.find((s) => s.id === session.id)
    expect(blockedSession?.status).toBe('blocked')

    const pendingQuestion = stateWithQuestion.questions.find((q) => q.sessionId === session.id)
    expect(pendingQuestion).toBeDefined()
    expect(pendingQuestion?.question).toBe('Should I use SQLite or PostgreSQL?')
    expect(pendingQuestion?.status).toBe('pending')
    expect(askResponse).toBeNull() // Still blocked

    // Human answers the question via HarnessService + onQuestionAnswered
    const answeredQuestion = harnessService.answerQuestion(
      project,
      pendingQuestion!.id,
      'Use SQLite.'
    )
    runner.onQuestionAnswered(answeredQuestion)

    // Await the unblocked HTTP response
    const result = await askPromise
    expect(result).toEqual({ ok: true, answer: 'Use SQLite.' })

    const finalState = harnessService.getState(project)
    const unblockedSession = finalState.activeSessions.find((s) => s.id === session.id)
    expect(unblockedSession?.status).toBe('active')

    await runner.stop(session.id)
  })

  it('refuses to start opencode for a non-embedded (external) session', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startSessionForTask(project, task.id)
    expect(session.provenance).toBe('external')

    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        ...DEFAULT_OPENCODE_RUNNER_DEPS,
        launch: vi.fn(),
        resolveBinary: () => 'C:\\fake\\opencode.exe'
      }
    )

    await expect(
      runner.start(project, session, {
        id: task.id,
        title: task.title,
        status: 'claimed',
        claimedBy: session.id,
        reservedBy: null,
        details: task.details,
        priority: task.priority,
        planningWorkItemId: null,
        autoContinue: false
      })
    ).rejects.toThrow(/not an embedded session/)
  })

  it('passes provider API key as environment variable only and never writes it to disk anywhere', async () => {
    const secretApiKey = 'sk-ant-SUPER-SECRET-API-KEY-NEVER-PERSIST-TO-DISK-12345'
    const customConfig: NexusConfig = {
      ...DEFAULT_CONFIG,
      ai: {
        ...DEFAULT_CONFIG.ai,
        provider: 'anthropic',
        apiKey: secretApiKey
      }
    }

    const task = harnessService.addTask(project, 'Secret Task', 'Work with secret key')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 6060 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => customConfig,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42015,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    // Verify key was passed strictly in environment options to launcher
    expect(launch).toHaveBeenCalledTimes(1)
    const launchEnv = launch.mock.calls[0][3].environment
    expect(launchEnv.ANTHROPIC_API_KEY).toBe(secretApiKey)

    // Recursively check all files under tempDir (including slot directory, .opencode, .nexus-opencode-home, dataDir, logs)
    function getAllFiles(dir: string): string[] {
      const entries = fs.readdirSync(dir, { withFileTypes: true })
      const files: string[] = []
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          files.push(...getAllFiles(full))
        } else if (entry.isFile()) {
          files.push(full)
        }
      }
      return files
    }

    const allWrittenFiles = getAllFiles(tempDir)
    expect(allWrittenFiles.length).toBeGreaterThan(0)

    for (const filePath of allWrittenFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      expect(content).not.toContain(secretApiKey)
    }

    await runner.stop(session.id)
  })

  it('stops session when the tool-call rate limit is exceeded, flags for review, and generates report alert', async () => {
    const task = harnessService.addTask(project, 'Capped Task', 'Run runaway tools')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 7070 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42016,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000,
        maxToolCallsPerMinute: 2 // rate limit: 2 calls per rolling 60s window
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET

    expect(runner.isRunning(session.id)).toBe(true)

    // First tool call: within the per-minute limit (1 < 2)
    const call1Res = await fetch(`http://127.0.0.1:${bridgePort}/tool-call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        tool: 'read_file'
      })
    })
    const call1Data = await call1Res.json()
    expect(call1Data).toEqual({ ok: true })
    expect(runner.isRunning(session.id)).toBe(true)

    // Second tool call within the same minute: hits the rate limit (2 >= 2)
    const call2Res = await fetch(`http://127.0.0.1:${bridgePort}/tool-call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        tool: 'bash'
      })
    })
    const call2Data = await call2Res.json()
    expect(call2Data.blocked).toBe(true)
    expect(call2Data.error).toContain('configured tool-call rate limit of 2 calls/minute')

    // Runner stopped the session and killed child process
    expect(runner.isRunning(session.id)).toBe(false)
    expect(killProcess).toHaveBeenCalledWith(7070)

    // State verification: session is done and in reviewSessions awaiting human review
    const state = harnessService.getState(project)
    const stoppedSession = state.reviewSessions.find((s) => s.id === session.id)
    expect(stoppedSession).toBeDefined()
    expect(stoppedSession?.status).toBe('done')
    expect(stoppedSession?.statusNote).toContain(
      'Stopped for human review: exceeded the tool-call rate limit'
    )
    expect(stoppedSession?.embeddedRuntime?.stoppedForReview).toBe(true)
    expect(stoppedSession?.embeddedRuntime?.stopReason).toBe('tool_call_rate_exceeded')
    expect(stoppedSession?.embeddedRuntime?.toolCallCount).toBe(2)
    expect(stoppedSession?.embeddedRuntime?.maxToolCallsPerMinute).toBe(2)

    // Report alert verification
    const report = harnessService.getReport(project)
    expect(report.healthStatus).toBe('warning')
    const cappedAlert = report.alerts.find((a) => a.code === 'embedded_session_capped')
    expect(cappedAlert).toBeDefined()
    expect(cappedAlert?.severity).toBe('warning')
    expect(cappedAlert?.title).toContain('1 embedded session stopped at the tool-call rate limit')
    expect(cappedAlert?.detail).toContain('stopped for review')
    expect(cappedAlert?.detail).toContain('Spend tracking is currently token/turn-capped')
  })

  it('does not overwrite a rate-limited stop with a false "failed to start" when the in-flight sendMessage rejects', async () => {
    // Reproduces the real-world race: opencode's POST /message stays pending for
    // the whole agent turn. If a tool call trips the rate limit mid-turn, stopForRateLimit()
    // kills the process, which makes that same pending sendMessage() reject --
    // but the session was already correctly stopped for review, not "failed".
    const task = harnessService.addTask(project, 'Runaway Task', 'Run wild tools')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    let rejectMessage: (error: Error) => void = () => {}
    const messagePromise = new Promise<Response>((_, reject) => {
      rejectMessage = reject
    })
    const killProcess = vi.fn(async () => {
      rejectMessage(new TypeError('fetch failed'))
    })
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/doc')) return new Response(null, { status: 200 })
      if (method === 'POST' && url.endsWith('/session')) {
        return new Response(JSON.stringify({ id: 'oc-session-1' }), { status: 200 })
      }
      if (method === 'POST' && url.endsWith('/message')) return messagePromise
      if (method === 'GET' && url.endsWith('/message')) {
        return new Response(JSON.stringify([]), { status: 200 })
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`)
    }) as unknown as typeof fetch

    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch: vi.fn().mockResolvedValue({ pid: 9090 }),
        fetchImpl,
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42017,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000,
        maxToolCallsPerMinute: 1 // trips on the first call while sendMessage is still pending
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    const startPromise = runner.start(project, session, claimedTask)
    await vi.waitFor(() => expect(runner.isRunning(session.id)).toBe(true))

    const launchMock = (
      runner as unknown as {
        deps: { launch: ReturnType<typeof vi.fn> }
      }
    ).deps.launch
    const bridgePort = launchMock.mock.calls[0][3].environment.NEXUS_BRIDGE_PORT
    const bridgeSecret = launchMock.mock.calls[0][3].environment.NEXUS_BRIDGE_SECRET

    const toolCallRes = await fetch(`http://127.0.0.1:${bridgePort}/tool-call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({ sessionId: session.id, projectId: project.id, tool: 'bash' })
    })
    const toolCallData = await toolCallRes.json()
    expect(toolCallData.blocked).toBe(true)

    // The old bug: this rejected with the "fetch failed" error, which the
    // caller (main.ts) turned into "Embedded opencode session failed to
    // start", stomping the correct cap-stop note. It must resolve instead.
    await expect(startPromise).resolves.toBeUndefined()

    const state = harnessService.getState(project)
    const stoppedSession = state.reviewSessions.find((s) => s.id === session.id)
    expect(stoppedSession?.statusNote).toContain(
      'Stopped for human review: exceeded the tool-call rate limit'
    )
    expect(stoppedSession?.statusNote).not.toContain('failed to start')
  })

  it('records assistant turn counts and best-effort usage from events', async () => {
    const task = harnessService.addTask(project, 'Spend Task', 'Track usage')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 8080 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42017,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET

    // Send message.created event with usage
    await fetch(`http://127.0.0.1:${bridgePort}/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        event: {
          id: 'evt_msg_1',
          type: 'message.created',
          properties: {
            usage: {
              inputTokens: 120,
              outputTokens: 45,
              totalTokens: 165
            }
          }
        }
      })
    })

    const state = harnessService.getState(project)
    const active = state.activeSessions.find((s) => s.id === session.id)
    expect(active?.embeddedRuntime?.turnCount).toBe(1)
    expect(active?.embeddedRuntime?.usage).toEqual({
      inputTokens: 120,
      outputTokens: 45,
      totalTokens: 165
    })

    await runner.stop(session.id)
  })

  it('records live transcript entries during execution and persists on session stop', async () => {
    const task = harnessService.addTask(
      project,
      'Build Auth System',
      'Create authentication tokens'
    )
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)

    const launch = vi.fn().mockResolvedValue({ pid: 8081 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42018,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    const env = launch.mock.calls[0][3].environment
    const bridgePort = env.NEXUS_BRIDGE_PORT
    const bridgeSecret = env.NEXUS_BRIDGE_SECRET

    // Send a tool call
    await fetch(`http://127.0.0.1:${bridgePort}/tool-call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeSecret}`
      },
      body: JSON.stringify({
        sessionId: session.id,
        projectId: project.id,
        tool: 'read_file',
        args: { path: 'app.ts' }
      })
    })

    // Check live transcript while session is running
    const liveEntries = await runner.getLiveTranscript(session.id)
    expect(liveEntries).not.toBeNull()
    expect(liveEntries?.length).toBeGreaterThanOrEqual(2)
    expect(
      liveEntries?.some((e) => e.role === 'user' && e.content.includes('Build Auth System'))
    ).toBe(true)
    expect(liveEntries?.some((e) => e.role === 'tool' && e.content.includes('read_file'))).toBe(
      true
    )

    // Stop runner and verify persisted transcript in EventDatabase
    await runner.stop(session.id)

    const stored = database.getSessionTranscript(project.id, session.id)
    expect(stored).not.toBeNull()
    expect(stored?.entries.length).toBeGreaterThanOrEqual(2)
    expect(stored?.entries.some((e) => e.role === 'tool' && e.content.includes('read_file'))).toBe(
      true
    )
  })

  it('stop() marks the session done with a note instead of leaving it silently active', async () => {
    const task = harnessService.addTask(project, 'Stoppable task', 'Do the thing')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch: vi.fn().mockResolvedValue({ pid: 5151 }),
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess: vi.fn().mockResolvedValue(undefined),
        choosePort: async () => 42021,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )
    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService.getState(project).taskQueue.find((t) => t.id === task.id)!
    await runner.start(project, session, claimedTask)

    await runner.stop(session.id, 'Stopped: force-released by human.')

    const state = harnessService.getState(project)
    const stopped = state.reviewSessions.find((s) => s.id === session.id)
    expect(stopped?.status).toBe('done')
    expect(stopped?.statusNote).toBe('Stopped: force-released by human.')
  })

  it('stopAll() stops every tracked session, e.g. when Nexus itself is shutting down', async () => {
    const taskA = harnessService.addTask(project, 'Task A', 'A')
    const taskB = harnessService.addTask(project, 'Task B', 'B')
    const sessionA = await harnessService.startEmbeddedSessionForTask(project, taskA.id)
    const sessionB = await harnessService.startEmbeddedSessionForTask(project, taskB.id)
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch: vi.fn().mockResolvedValue({ pid: 6161 }),
        fetchImpl: fakeFetch([1]),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess,
        choosePort: async () => 42022,
        pollIntervalMs: 100000,
        idleStablePolls: 100,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )
    harnessService.touchSessionConnection(project, sessionA.id)
    harnessService.touchSessionConnection(project, sessionB.id)
    await runner.start(
      project,
      sessionA,
      harnessService.getState(project).taskQueue.find((t) => t.id === taskA.id)!
    )
    await runner.start(
      project,
      sessionB,
      harnessService.getState(project).taskQueue.find((t) => t.id === taskB.id)!
    )
    expect(runner.isRunning(sessionA.id)).toBe(true)
    expect(runner.isRunning(sessionB.id)).toBe(true)

    await runner.stopAll()

    expect(runner.isRunning(sessionA.id)).toBe(false)
    expect(runner.isRunning(sessionB.id)).toBe(false)
    expect(killProcess).toHaveBeenCalledTimes(2)
    const state = harnessService.getState(project)
    for (const id of [sessionA.id, sessionB.id]) {
      const stopped = state.reviewSessions.find((s) => s.id === id)
      expect(stopped?.status).toBe('done')
      expect(stopped?.statusNote).toContain('Nexus Dashboard was closed')
    }
  })
})
