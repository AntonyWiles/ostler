import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { ConfigStore } from '../../electron/config-store'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import { OpenCodeRunnerService } from '../../electron/services/opencode-runner-service'
import { PlanningService } from '../../electron/services/planning-service'
import { DispatcherService } from '../../electron/services/dispatcher-service'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'

function fakeFetch(): typeof fetch {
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
      return new Response(JSON.stringify([]), { status: 200 })
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`)
  }) as unknown as typeof fetch
}

describe('dispatcher-service.ts', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let configStore: ConfigStore
  let harnessService: HarnessService
  let openCodeRunnerService: OpenCodeRunnerService
  let planningService: PlanningService
  let dispatcherService: DispatcherService
  let project: WatchedProject

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-dispatcher-test-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'app.ts'), 'console.log("hello")\n')
    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')

    const dbPath = await createMigratedDatabase(tempDir)
    database = new EventDatabase(dbPath)
    configStore = new ConfigStore(path.join(tempDir, 'config.json'))
    project = configStore.registerProject({ folder: projectDir, name: 'Test project' })

    harnessService = new HarnessService(path.join(tempDir, 'data'), database)
    planningService = new PlanningService(dbPath, () => configStore.getProjects().map((p) => p.id))

    openCodeRunnerService = new OpenCodeRunnerService(
      harnessService,
      () => configStore.get(),
      path.join(tempDir, 'data'),
      {
        launch: vi.fn().mockResolvedValue({ pid: 1234 }),
        fetchImpl: fakeFetch(),
        resolveBinary: () => 'C:\\fake\\opencode.exe',
        killProcess: vi.fn().mockResolvedValue(undefined),
        choosePort: async () => 43001,
        pollIntervalMs: 100000,
        idleStablePolls: 10,
        maxPolls: 50,
        healthCheckTimeoutMs: 1000
      }
    )
    vi.spyOn(openCodeRunnerService, 'start').mockResolvedValue(undefined)

    dispatcherService = new DispatcherService(
      harnessService,
      openCodeRunnerService,
      planningService,
      configStore,
      () => {}
    )
  })

  afterEach(async () => {
    try {
      const state = harnessService.getState(project)
      for (const session of state.activeSessions) {
        await openCodeRunnerService.stop(session.id)
      }
    } catch {
      // Best-effort cleanup
    }
    database.close()
    planningService.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('defaults to disabled (off) and concurrency 0 for every project', () => {
    const config = configStore.getProjectAutoDispatchConfig(project.id)
    expect(config.enabled).toBe(false)
    expect(config.maxConcurrentEmbeddedSessions).toBe(0)
    expect(config.projectId).toBe(project.id)
  })

  it('does not dispatch when auto-dispatch is disabled', async () => {
    harnessService.addTask(project, 'Task 1', 'Details 1')
    const dispatched = await dispatcherService.evaluate(project.id)
    expect(dispatched).toHaveLength(0)

    const state = harnessService.getState(project)
    expect(state.activeSessions).toHaveLength(0)
    expect(state.taskQueue[0].status).toBe('pending')
    expect(state.taskQueue[0].claimedBy).toBeNull()
  })

  it('dispatches one eligible task when enabled with concurrency 1', async () => {
    configStore.updateProjectAutoDispatchConfig(project.id, {
      enabled: true,
      maxConcurrentEmbeddedSessions: 1
    })

    const task = harnessService.addTask(project, 'Auto task 1', 'Details')
    const dispatched = await dispatcherService.evaluate(project.id)

    expect(dispatched).toHaveLength(1)
    expect(dispatched[0].provenance).toBe('embedded')

    const state = harnessService.getState(project)
    expect(state.activeSessions).toHaveLength(1)
    expect(state.activeSessions[0].id).toBe(dispatched[0].id)
    expect(state.taskQueue.find((t) => t.id === task.id)?.claimedBy).toBe(dispatched[0].id)
  })

  it('respects concurrency limit: does not start a second session while first is active', async () => {
    configStore.updateProjectAutoDispatchConfig(project.id, {
      enabled: true,
      maxConcurrentEmbeddedSessions: 1
    })

    const task1 = harnessService.addTask(project, 'Task 1', 'Details 1')
    const task2 = harnessService.addTask(project, 'Task 2', 'Details 2')

    const firstRun = await dispatcherService.evaluate(project.id)
    expect(firstRun).toHaveLength(1)
    expect(firstRun[0].provenance).toBe('embedded')

    const stateAfterFirst = harnessService.getState(project)
    expect(stateAfterFirst.activeSessions).toHaveLength(1)
    expect(stateAfterFirst.taskQueue.find((t) => t.id === task1.id)?.claimedBy).toBe(firstRun[0].id)
    expect(stateAfterFirst.taskQueue.find((t) => t.id === task2.id)?.claimedBy).toBeNull()

    // Second evaluation while first session is still active: no new session
    const secondRun = await dispatcherService.evaluate(project.id)
    expect(secondRun).toHaveLength(0)

    // Complete the first session to free capacity
    harnessService.completeSessionWithAutoContinuation(
      project,
      firstRun[0].id,
      'Done with task 1',
      task1.id
    )

    // Third evaluation after capacity freed: dispatches task 2
    const thirdRun = await dispatcherService.evaluate(project.id)
    expect(thirdRun).toHaveLength(1)
    expect(thirdRun[0].provenance).toBe('embedded')

    const stateAfterThird = harnessService.getState(project)
    expect(stateAfterThird.taskQueue.find((t) => t.id === task2.id)?.claimedBy).toBe(thirdRun[0].id)
  })

  it('skips tasks on hold (task.hold === true) and dispatches them once resumed', async () => {
    configStore.updateProjectAutoDispatchConfig(project.id, {
      enabled: true,
      maxConcurrentEmbeddedSessions: 2
    })

    const heldTask = harnessService.addTask(project, 'Held task', 'Paused details')
    harnessService.setTaskHold(project, heldTask.id, true)

    const normalTask = harnessService.addTask(project, 'Normal task', 'Normal details')

    const dispatched = await dispatcherService.evaluate(project.id)
    expect(dispatched).toHaveLength(1)

    const state = harnessService.getState(project)
    expect(state.taskQueue.find((t) => t.id === normalTask.id)?.claimedBy).toBe(dispatched[0].id)
    expect(state.taskQueue.find((t) => t.id === heldTask.id)?.claimedBy).toBeNull()

    // Release hold on heldTask
    harnessService.setTaskHold(project, heldTask.id, false)
    const secondDispatch = await dispatcherService.evaluate(project.id)
    expect(secondDispatch).toHaveLength(1)

    const updatedState = harnessService.getState(project)
    expect(updatedState.taskQueue.find((t) => t.id === heldTask.id)?.claimedBy).toBe(
      secondDispatch[0].id
    )
  })

  it('gates dispatch on PlanningService dependency completion for linked tasks', async () => {
    configStore.updateProjectAutoDispatchConfig(project.id, {
      enabled: true,
      maxConcurrentEmbeddedSessions: 2
    })

    // Create prerequisite work item A
    const itemA = planningService.createWorkItem(
      project.id,
      {
        title: 'Prerequisite item A',
        status: 'ready'
      },
      { kind: 'human' }
    )

    // Create dependent work item B that depends on A
    const itemB = planningService.createWorkItem(
      project.id,
      {
        title: 'Dependent item B',
        status: 'ready',
        dependencyIds: [itemA.id]
      },
      { kind: 'human' }
    )

    // Add harness task linked to B
    const harnessTaskB = harnessService.addTask(
      project,
      itemB.title,
      'details',
      undefined,
      'medium',
      itemB.id
    )

    // Evaluate: item B is blocked because dependency item A is not 'done'
    expect(planningService.isWorkItemEligibleForDispatch(project.id, itemB.id)).toBe(false)
    const dispatchedBlocked = await dispatcherService.evaluate(project.id)
    expect(dispatchedBlocked).toHaveLength(0)

    // Complete dependency item A in planning
    planningService.updateWorkItem(itemA.id, { status: 'done' }, { kind: 'human' })
    expect(planningService.isWorkItemEligibleForDispatch(project.id, itemB.id)).toBe(true)

    // Evaluate again: now eligible and dispatched
    const dispatchedReady = await dispatcherService.evaluate(project.id)
    expect(dispatchedReady).toHaveLength(1)

    const state = harnessService.getState(project)
    expect(state.taskQueue.find((t) => t.id === harnessTaskB.id)?.claimedBy).toBe(
      dispatchedReady[0].id
    )
  })

  it('allows manual trigger to start embedded session independently of auto-dispatch setting', async () => {
    // Auto-dispatch is disabled
    expect(configStore.getProjectAutoDispatchConfig(project.id).enabled).toBe(false)

    const task = harnessService.addTask(project, 'Manual trigger task', 'Details')
    const session = await harnessService.startEmbeddedSessionForTask(project, task.id)
    harnessService.touchSessionConnection(project, session.id)

    expect(session.provenance).toBe('embedded')
    const state = harnessService.getState(project)
    expect(state.activeSessions).toHaveLength(1)
    expect(state.taskQueue.find((t) => t.id === task.id)?.claimedBy).toBe(session.id)
  })

  describe('autoAcceptNoChangeSessions', () => {
    /**
     * Finishes a session the way the runner does, with whatever report the test
     * wants to hand it, and returns the task it was working.
     */
    function finishWith(
      sessionId: string,
      taskId: string,
      report: Parameters<typeof harnessService.updateSession>[4]
    ) {
      harnessService.updateSession(project, sessionId, 'Embedded session finished.', true, report)
      return harnessService.getState(project).taskQueue.find((t) => t.id === taskId)
    }

    async function dispatchOne(title: string) {
      configStore.updateProjectAutoDispatchConfig(project.id, {
        enabled: true,
        maxConcurrentEmbeddedSessions: 1,
        autoAcceptNoChangeSessions: true
      })
      const task = harnessService.addTask(project, title, 'Details')
      const [session] = await dispatcherService.evaluate(project.id)
      return { task, session }
    }

    it('accepts a session whose agent reported, in its own structured report, that nothing needed changing', async () => {
      const { task, session } = await dispatchOne('Nothing to do')
      finishWith(session.id, task.id, {
        filesChanged: [],
        summary: 'Already implemented upstream; no change required.',
        submittedAt: new Date().toISOString(),
        missing: false,
        structured: true,
        blockers: 'None',
        outcome: 'reported'
      })

      await dispatcherService.evaluate(project.id)

      // The slot is released and the task settled, with no merge of any commits.
      expect(
        harnessService.getState(project).reviewSessions.find((s) => s.id === session.id)
      ).toBeUndefined()
    })

    it('leaves a session for a human when the agent never submitted a report, even though its branch is empty', async () => {
      // The regression this guards: an agent that quit after one turn and an
      // agent that correctly found nothing to do produce the identical empty
      // diff. Auto-accepting the first silently marks real work done.
      const { task, session } = await dispatchOne('Quit early')
      finishWith(session.id, task.id, {
        filesChanged: [],
        summary: 'INCOMPLETE - the agent stopped without calling nexus_complete_task.',
        submittedAt: new Date().toISOString(),
        missing: true,
        structured: false,
        outcome: 'abandoned'
      })

      await dispatcherService.evaluate(project.id)

      expect(
        harnessService.getState(project).reviewSessions.find((s) => s.id === session.id)
      ).toBeDefined()
    })

    it('leaves a reported no-change session for a human when it still has blockers outstanding', async () => {
      const { task, session } = await dispatchOne('Blocked')
      finishWith(session.id, task.id, {
        filesChanged: [],
        summary: 'Could not proceed.',
        submittedAt: new Date().toISOString(),
        missing: false,
        structured: true,
        blockers: 'Needs a decision on which auth provider to use.',
        outcome: 'reported'
      })

      await dispatcherService.evaluate(project.id)

      expect(
        harnessService.getState(project).reviewSessions.find((s) => s.id === session.id)
      ).toBeDefined()
    })
  })
})
