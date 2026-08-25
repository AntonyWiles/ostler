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
import type { NexusConfig, WatchedProject } from '../../src/shared/nexus-api'
import { DEFAULT_CONFIG } from '../../src/shared/nexus-api'

/**
 * Fakes the opencode HTTP surface OpenCodeRunnerService actually calls:
 * health check (/doc), session creation (POST /session), sending the first
 * message (POST /session/:id/message), and message-count polling
 * (GET /session/:id/message). No real process or network I/O happens - the
 * Low-IL launcher is also faked so this test never spawns anything.
 */
function fakeFetch(messageCounts: number[]): typeof fetch {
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

  it('starts an embedded session, records its runtime, and completes it once idle', async () => {
    const task = harnessService.addTask(project, 'Fix the bug', 'Do the thing')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    expect(session.provenance).toBe('embedded')
    expect(session.workspace).not.toBeNull()

    const launch = vi.fn().mockResolvedValue({ pid: 4242 })
    const killProcess = vi.fn().mockResolvedValue(undefined)
    const runner = new OpenCodeRunnerService(harnessService, () => config, path.join(tempDir, 'data'), {
      launch,
      fetchImpl: fakeFetch([1, 1, 1, 1]), // stable message count -> goes idle
      resolveBinary: () => 'C:\\fake\\opencode.exe',
      killProcess,
      choosePort: async () => 42011,
      pollIntervalMs: 1,
      idleStablePolls: 2,
      maxPolls: 50,
      healthCheckTimeoutMs: 1000
    })

    harnessService.touchSessionConnection(project, session.id)
    const claimedTask = harnessService
      .getState(project)
      .taskQueue.find((item) => item.id === task.id)!

    await runner.start(project, session, claimedTask)

    expect(launch).toHaveBeenCalledTimes(1)
    const [command, args, cwd] = launch.mock.calls[0]
    expect(command).toBe('C:\\fake\\opencode.exe')
    expect(args).toEqual(['serve', '--port', '42011', '--hostname', '127.0.0.1'])
    expect(cwd).toBe(session.workspace!.worktreePath)

    const stateAfterStart = harnessService.getState(project)
    const runningSession = [
      ...stateAfterStart.activeSessions,
      ...stateAfterStart.reviewSessions
    ].find((item) => item.id === session.id)
    expect(runningSession?.embeddedRuntime).toEqual({
      kind: 'opencode',
      version: '1.18.23',
      processPort: 42011,
      openCodeSessionId: 'oc-session-1'
    })
    expect(runner.isRunning(session.id)).toBe(true)

    // Let the polling loop run to completion.
    await vi.waitFor(
      () => {
        expect(runner.isRunning(session.id)).toBe(false)
      },
      { timeout: 2000, interval: 5 }
    )

    expect(killProcess).toHaveBeenCalledWith(4242)
    const finalState = harnessService.getState(project)
    const finished = [...finalState.activeSessions, ...finalState.reviewSessions].find(
      (item) => item.id === session.id
    )
    expect(finished?.status).toBe('done')
  })

  it('redirects XDG/HOME env vars into the slot and never reuses the server password across launches', async () => {
    const taskA = harnessService.addTask(project, 'Task A', 'A')
    const taskB = harnessService.addTask(project, 'Task B', 'B')
    const sessionA = await harnessService.startEmbeddedSessionForTask(project, taskA.id)
    const sessionB = await harnessService.startEmbeddedSessionForTask(project, taskB.id)

    const launch = vi.fn().mockResolvedValue({ pid: 111 })
    const runner = new OpenCodeRunnerService(harnessService, () => config, path.join(tempDir, 'data'), {
      launch,
      fetchImpl: fakeFetch([1, 1, 1, 1]),
      resolveBinary: () => 'C:\\fake\\opencode.exe',
      killProcess: vi.fn().mockResolvedValue(undefined),
      choosePort: async () => 43000,
      pollIntervalMs: 100000, // never actually poll during this test
      idleStablePolls: 100,
      maxPolls: 1,
      healthCheckTimeoutMs: 1000
    })

    harnessService.touchSessionConnection(project, sessionA.id)
    harnessService.touchSessionConnection(project, sessionB.id)
    const claimedA = harnessService.getState(project).taskQueue.find((t) => t.id === taskA.id)!
    const claimedB = harnessService.getState(project).taskQueue.find((t) => t.id === taskB.id)!

    await runner.start(project, sessionA, claimedA)
    await runner.start(project, sessionB, claimedB)

    const envA = launch.mock.calls[0][3].environment as Record<string, string>
    const envB = launch.mock.calls[1][3].environment as Record<string, string>

    expect(envA.XDG_DATA_HOME.startsWith(sessionA.workspace!.worktreePath)).toBe(true)
    expect(envA.HOME.startsWith(sessionA.workspace!.worktreePath)).toBe(true)
    expect(envA.USERPROFILE.startsWith(sessionA.workspace!.worktreePath)).toBe(true)
    expect(envB.XDG_DATA_HOME.startsWith(sessionB.workspace!.worktreePath)).toBe(true)

    expect(envA.OPENCODE_SERVER_PASSWORD).not.toBe(envB.OPENCODE_SERVER_PASSWORD)

    await runner.stop(sessionA.id)
    await runner.stop(sessionB.id)
  })

  it('refuses to start opencode for a non-embedded (external) session', async () => {
    const task = harnessService.addTask(project, 'Task', 'details')
    const session = await harnessService.startSessionForTask(project, task.id)
    expect(session.provenance).toBe('external')

    const runner = new OpenCodeRunnerService(harnessService, () => config, path.join(tempDir, 'data'), {
      ...DEFAULT_OPENCODE_RUNNER_DEPS,
      launch: vi.fn(),
      resolveBinary: () => 'C:\\fake\\opencode.exe'
    })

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
