import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import {
  DEFAULT_OPENCODE_RUNNER_DEPS,
  OpenCodeRunnerService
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

  it('starts an embedded session, injects plugin and tool files, and records embedded runtime', async () => {
    const task = harnessService.addTask(project, 'Fix the bug', 'Do the thing')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    expect(session.provenance).toBe('embedded')
    expect(session.workspace).not.toBeNull()

    const launch = vi.fn().mockResolvedValue({ pid: 4242 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(
      harnessService,
      () => config,
      path.join(tempDir, 'data'),
      {
        launch,
        fetchImpl: fakeFetch([1, 1, 1, 1]),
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

    // Verify injected plugin and tool files in slot
    const slotPath = session.workspace!.worktreePath
    const pluginPath = path.join(slotPath, '.opencode', 'plugins', 'nexus-plugin.js')
    const toolPath = path.join(slotPath, '.opencode', 'tools', 'nexus_ask_question.ts')
    const configPath = path.join(
      slotPath,
      '.nexus-opencode-home',
      'config',
      'opencode',
      'opencode.json'
    )

    expect(fs.existsSync(pluginPath)).toBe(true)
    expect(fs.existsSync(toolPath)).toBe(true)
    expect(fs.existsSync(configPath)).toBe(true)

    const pluginContent = fs.readFileSync(pluginPath, 'utf8')
    expect(pluginContent).toContain('tool.execute.before')
    expect(pluginContent).toContain('isWithinSlot')

    const toolContent = fs.readFileSync(toolPath, 'utf8')
    expect(toolContent).toContain('export default tool')
    expect(toolContent).toContain('/ask')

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
})
