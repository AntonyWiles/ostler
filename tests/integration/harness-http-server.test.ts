import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import { HarnessHttpServer } from '../../electron/services/harness-http-server'
import { PlanningService } from '../../electron/services/planning-service'
import { DEFAULT_CONFIG, type WatchedProject } from '../../src/shared/nexus-api'
import { syncHttpServers } from '../../electron/services/agents-switch'
import { createMigratedDatabase } from '../helpers/database'
import { resolveProjectConventions } from '../../electron/services/project-conventions'

const PORT = 18934

describe('harness-http-server.ts', () => {
  let root: string
  let project: WatchedProject
  let database: EventDatabase
  let harnessService: HarnessService
  let server: HarnessHttpServer

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-http-'))
    const projectPath = path.join(root, 'project')
    fs.mkdirSync(projectPath, { recursive: true })
    project = {
      id: 'http-project',
      name: 'HTTP project',
      path: projectPath,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'agent-secret-token'
    }
    database = new EventDatabase(await createMigratedDatabase(root))
    harnessService = new HarnessService(path.join(root, 'data'), database)
    server = new HarnessHttpServer(
      () => [project],
      harnessService,
      () => {},
      path.join(root, 'data')
    )
    server.start(PORT)
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  afterEach(() => {
    server.stop()
    database.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  function call(method: string, urlPath: string, body?: unknown, token = project.harnessToken) {
    return fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    })
  }

  it('stops listening while harness.enabled is false, and listens again when it is on', async () => {
    const config = (enabled: boolean) => ({
      harness: { ...DEFAULT_CONFIG.harness, enabled, port: PORT },
      automationApi: { enabled: false, port: PORT + 1 }
    })
    const automation = { start: () => {}, stop: () => {} }

    syncHttpServers(config(true), config(false), { harness: server, automation })
    await new Promise((resolve) => setTimeout(resolve, 50))
    await expect(call('GET', `/harness/${project.id}/status`)).rejects.toThrow()

    syncHttpServers(config(false), config(true), { harness: server, automation })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect((await call('GET', `/harness/${project.id}/status`)).status).toBe(200)
  })

  it('rejects requests with a missing or wrong token', async () => {
    const noAuth = await call('GET', `/harness/${project.id}/status`, undefined, '')
    expect(noAuth.status).toBe(401)

    const wrongAuth = await call('GET', `/harness/${project.id}/status`, undefined, 'wrong')
    expect(wrongAuth.status).toBe(401)
  })

  it('rejects an unknown project', async () => {
    const res = await call('GET', `/harness/unknown-project/status`)
    expect(res.status).toBe(404)
  })

  it('rejects all harness access for a disabled project', async () => {
    project.enabled = false

    const res = await call('GET', `/harness/${project.id}/help`)
    expect(res.status).toBe(403)
    await expect(res.json()).resolves.toMatchObject({ ok: false, error: 'Project is disabled' })
  })

  it('accepts bounded voluntary transcript evidence from an active session', async () => {
    const start = await call('POST', `/harness/${project.id}/session/start`, {
      title: 'Claude Code',
      overview: 'Transcript capture test'
    })
    const session = (await start.json()) as { value: { id: string } }

    const upload = await call(
      'POST',
      `/harness/${project.id}/session/${session.value.id}/transcript`,
      {
        entries: [
          {
            role: 'user',
            content: 'Please investigate the failing test.',
            timestamp: new Date().toISOString()
          },
          {
            role: 'assistant',
            content: 'I will inspect the test output.',
            timestamp: new Date().toISOString()
          }
        ]
      }
    )
    expect(upload.status).toBe(200)
    await expect(upload.json()).resolves.toMatchObject({ ok: true, value: { accepted: 2 } })
    expect(database.getRecentSessionTranscripts(project.id)[0].entries).toHaveLength(2)
  })

  it('audits every request without recording authentication tokens or request bodies', async () => {
    const response = await call('POST', `/harness/${project.id}/tasks`, {
      title: 'Sensitive task title',
      details: 'Sensitive task details'
    })
    expect(response.status).toBe(200)

    const auditLog = fs.readFileSync(path.join(root, 'data', 'logs', 'harness-audit.log'), 'utf8')
    expect(auditLog).toContain('"endpoint":"/harness/:project/tasks"')
    expect(auditLog).toContain('"authentication":"valid"')
    expect(auditLog).toContain('"status":200')
    expect(auditLog).not.toContain(project.harnessToken)
    expect(auditLog).not.toContain('Sensitive task title')
    expect(auditLog).not.toContain('Sensitive task details')
  })

  it('serves a self-describing help response an agent can bootstrap from', async () => {
    const res = await call('GET', `/harness/${project.id}/help`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok: boolean
      value: { instructions: string; routes: { method: string; path: string }[] }
    }
    expect(body.ok).toBe(true)
    expect(body.value.instructions).toContain('/session/start')
    expect(body.value.routes.some((r) => r.method === 'POST' && r.path === '/session/start')).toBe(
      true
    )
    expect(body.value.routes.some((r) => r.path === '/session/:sessionId/ask')).toBe(true)
    expect(body.value.routes.some((r) => r.path === '/commit-rules')).toBe(true)
  })

  it('answers work routes 409 workspace_preparing until the workspace setup has finished', async () => {
    const git = simpleGit(project.path!)
    await git.init()
    await git.raw(['config', 'user.email', 'setup@example.test'])
    await git.raw(['config', 'user.name', 'Setup Test'])
    fs.writeFileSync(path.join(project.path!, 'README.md'), '# project\n')
    await git.add('README.md')
    await git.commit('initial commit')
    project.agentSetup = { mode: 'custom', command: 'node -e "setTimeout(()=>{},1500)"' }

    const start = await call('POST', `/harness/${project.id}/session/start`, {
      title: 'Preparing session',
      overview: 'Setup takes a moment'
    })
    expect(start.status).toBe(200)
    const started = (await start.json()) as {
      value: { id: string; token: string; workspace: { setup: { status: string } } }
    }
    expect(started.value.workspace.setup.status).toBe('running')

    const blocked = await call(
      'POST',
      `/harness/${project.id}/files/checkout`,
      { sessionId: started.value.id, path: 'README.md' },
      started.value.token
    )
    expect(blocked.status).toBe(409)
    await expect(blocked.json()).resolves.toEqual({
      error: 'workspace_preparing',
      retryAfterSeconds: 10
    })

    const status = await call(
      'GET',
      `/harness/${project.id}/session/${started.value.id}`,
      undefined,
      started.value.token
    )
    const current = (await status.json()) as { value: { workspace: { setup: { status: string } } } }
    expect(current.value.workspace.setup.status).toBe('running')

    await new Promise((resolve) => setTimeout(resolve, 2500))
    const ready = await call(
      'POST',
      `/harness/${project.id}/files/checkout`,
      { sessionId: started.value.id, path: 'README.md' },
      started.value.token
    )
    expect(ready.status).toBe(200)
  }, 30_000)

  it('lists the effective agent commit rules over the self-service API', async () => {
    project.harnessCommitRules = [
      {
        id: 'tests-required',
        enabled: true,
        kind: 'require-path',
        pathPattern: 'tests/**',
        errorMessage: 'Include a test with this change.'
      }
    ]

    const res = await call('GET', `/harness/${project.id}/commit-rules`)
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toMatchObject({
      ok: true,
      value: [{ id: 'tests-required', kind: 'require-path' }]
    })
  })

  it('drives a full session/task/file/question workflow over HTTP', async () => {
    const startRes = await call('POST', `/harness/${project.id}/session/start`, {
      title: 'Agent session',
      overview: 'Working the queue'
    })
    expect(startRes.status).toBe(200)
    const startBody = (await startRes.json()) as {
      ok: boolean
      value: { id: string; workspace: unknown }
    }
    expect(startBody.ok).toBe(true)
    expect(startBody.value.workspace).toBeNull()
    const sessionId = startBody.value.id

    const taskRes = await call('POST', `/harness/${project.id}/tasks`, {
      title: 'Ship the feature',
      details: 'Implement and test',
      priority: 'high'
    })
    const taskBody = (await taskRes.json()) as {
      ok: boolean
      value: { id: string; priority: string }
    }
    expect(taskBody.value.priority).toBe('high')
    const taskId = taskBody.value.id

    const claimRes = await call('POST', `/harness/${project.id}/tasks/${taskId}/claim`, {
      sessionId
    })
    expect(claimRes.status).toBe(200)
    expect(harnessService.getState(project).activeSessions[0].lastSeenAt).toBeTruthy()

    const conflictRes = await call('POST', `/harness/${project.id}/tasks/${taskId}/claim`, {
      sessionId: 'other-session'
    })
    expect(conflictRes.status).toBe(400)

    const lockRes = await call('POST', `/harness/${project.id}/files/lock`, {
      path: 'src/app.ts',
      sessionId
    })
    expect(lockRes.status).toBe(200)

    const askRes = await call('POST', `/harness/${project.id}/session/${sessionId}/ask`, {
      question: 'Which environment should I deploy to?'
    })
    expect(askRes.status).toBe(200)

    const statusRes = await call('GET', `/harness/${project.id}/status`)
    const statusBody = (await statusRes.json()) as {
      ok: boolean
      value: { state: { activeSessions: { blocked: boolean }[]; filePresence: { path: string }[] } }
    }
    expect(statusBody.value.state.activeSessions[0].blocked).toBe(true)
    expect(statusBody.value.state.filePresence[0].path).toBe('src/app.ts')
  })

  it('lets a session authenticate with its own token, independent of the project token', async () => {
    const session = await harnessService.startSession(project, 'Sandboxed agent', '')
    expect(session.token).toBeTruthy()
    expect(session.token).not.toBe(project.harnessToken)

    // The session's own token works for ordinary API calls...
    const statusRes = await call('GET', `/harness/${project.id}/status`, undefined, session.token)
    expect(statusRes.status).toBe(200)

    // ...and a project token rotation (e.g. from "Regenerate token") never touches it.
    project.harnessToken = 'rotated-project-token'
    const stillWorks = await call('GET', `/harness/${project.id}/status`, undefined, session.token)
    expect(stillWorks.status).toBe(200)

    // A random/unknown token is still rejected.
    const rejected = await call(
      'GET',
      `/harness/${project.id}/status`,
      undefined,
      'not-a-real-token'
    )
    expect(rejected.status).toBe(401)
  })

  it('hands a session the project conventions from the one resolver, and nothing when there are none', async () => {
    project.agentConventions = '# House rules\n\nUse tabs.'
    const expected = resolveProjectConventions(project)
    const session = await harnessService.startSession(project, 'External agent', '')
    const task = harnessService.addTask(project, 'Fix it', '')

    const claim = await call(
      'POST',
      `/harness/${project.id}/tasks/${task.id}/claim`,
      { sessionId: session.id },
      session.token
    )
    expect(
      ((await claim.json()) as { value: Record<string, unknown> }).value.projectConventions
    ).toBe(expected)
    const own = await call(
      'GET',
      `/harness/${project.id}/session/${session.id}`,
      undefined,
      session.token
    )
    expect(
      ((await own.json()) as { value: Record<string, unknown> }).value.projectConventions
    ).toBe(expected)
    const conventions = await call(
      'GET',
      `/harness/${project.id}/conventions`,
      undefined,
      session.token
    )
    await expect(conventions.json()).resolves.toEqual({
      ok: true,
      value: { projectConventions: expected }
    })
    // The bootstrap token holds no session, so it gets none.
    expect((await call('GET', `/harness/${project.id}/conventions`)).status).toBe(403)

    project.agentConventions = '   '
    const empty = await call(
      'GET',
      `/harness/${project.id}/session/${session.id}`,
      undefined,
      session.token
    )
    expect((await empty.json()) as { value: Record<string, unknown> }).not.toHaveProperty(
      'value.projectConventions'
    )
    const none = await call('GET', `/harness/${project.id}/conventions`, undefined, session.token)
    await expect(none.json()).resolves.toEqual({ ok: true, value: { projectConventions: null } })
  })

  it('tells an agent when it retries with a completed session token', async () => {
    const session = await harnessService.startSession(project, 'Completed agent', '')
    harnessService.updateSession(project, session.id, 'Finished', true)

    const res = await call(
      'POST',
      `/harness/${project.id}/session/${session.id}/update`,
      { note: 'Retry', done: true },
      session.token
    )

    expect(res.status).toBe(410)
    const body = (await res.json()) as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('already complete')
    expect(body.error).toContain('Stop retrying')
  })

  it('atomically completes a session and its claimed task through the agent HTTP route', async () => {
    const task = harnessService.addTask(project, 'Agent-owned task', 'Complete through HTTP')
    const session = await harnessService.startSessionForTask(project, task.id)

    const res = await call(
      'POST',
      `/harness/${project.id}/session/${session.id}/update`,
      { note: 'Finished and verified', done: true },
      session.token
    )

    expect(res.status).toBe(200)
    const state = harnessService.getState(project)
    expect(state.activeSessions).toHaveLength(0)
    expect(state.taskQueue.find((item) => item.id === task.id)).toMatchObject({
      status: 'complete',
      claimedBy: session.id
    })
  })

  it('turns a direct task-complete call into a session review instead of orphaning its workspace', async () => {
    fs.writeFileSync(path.join(project.path!, 'README.md'), '# HTTP test\n')
    const git = simpleGit(project.path!)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')
    const task = harnessService.addTask(project, 'Reviewable task', 'Preserve the workspace')
    const session = await harnessService.startSessionForTask(project, task.id)
    // Since 67f29ad a completion with no work on the branch is refused, so the
    // agent commits real work first: that is the workspace that must survive.
    const worktree = simpleGit(session.workspace!.worktreePath)
    await worktree.addConfig('user.email', 'agent@example.com')
    await worktree.addConfig('user.name', 'Agent')
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'README.md'), '# Agent work\n')
    await worktree.add('.')
    await worktree.commit('agent change')

    const res = await call(
      'POST',
      `/harness/${project.id}/tasks/${task.id}/complete`,
      {
        sessionId: session.id,
        note: 'Finished',
        report: { filesChanged: ['README.md'], summary: 'Rewrote the README heading.' }
      },
      session.token
    )

    expect(res.status).toBe(200)
    const state = harnessService.getState(project)
    expect(state.taskQueue.find((item) => item.id === task.id)).toMatchObject({
      status: 'complete',
      claimedBy: session.id,
      report: { filesChanged: ['README.md'], summary: 'Rewrote the README heading.' }
    })
    expect(state.reviewSessions).toMatchObject([{ id: session.id, status: 'done' }])
    expect(state.reviewSessions[0].workspace).not.toBeNull()
  })

  it('keeps the token usage an agent reports with its completion, marked as reported (R5.3)', async () => {
    fs.writeFileSync(path.join(project.path!, 'README.md'), '# HTTP test\n')
    const git = simpleGit(project.path!)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')
    const task = harnessService.addTask(project, 'Reported usage', 'Report tokens')
    const session = await harnessService.startSessionForTask(project, task.id)
    const worktree = simpleGit(session.workspace!.worktreePath)
    await worktree.addConfig('user.email', 'agent@example.com')
    await worktree.addConfig('user.name', 'Agent')
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'README.md'), '# Agent work\n')
    await worktree.add('.')
    await worktree.commit('agent change')

    const res = await call(
      'POST',
      `/harness/${project.id}/tasks/${task.id}/complete`,
      {
        sessionId: session.id,
        report: {
          filesChanged: ['README.md'],
          summary: 'Done.',
          usage: { inputTokens: 1200, outputTokens: 300, model: 'gpt-5', extra: 'ignored' }
        }
      },
      session.token
    )

    expect(res.status).toBe(200)
    const state = harnessService.getState(project)
    expect(state.taskQueue.find((item) => item.id === task.id)?.report?.usage).toEqual({
      inputTokens: 1200,
      outputTokens: 300,
      model: 'gpt-5'
    })
    const history = await harnessService.getRunHistory(project)
    expect(history.runs).toMatchObject([
      { sessionId: session.id, inputTokens: 1200, outputTokens: 300, usageReported: true }
    ])
    expect(history.totals.includesReportedUsage).toBe(true)
  })

  it('records when a session last connected, keyed off its own token', async () => {
    const session = await harnessService.startSession(project, 'Sandboxed agent', '')
    expect(session.lastSeenAt).toBeNull()

    await call('GET', `/harness/${project.id}/status`, undefined, session.token)

    const statusRes = await call('GET', `/harness/${project.id}/status`)
    const statusBody = (await statusRes.json()) as {
      value: { state: { activeSessions: { id: string; lastSeenAt: string | null }[] } }
    }
    const updated = statusBody.value.state.activeSessions.find((s) => s.id === session.id)
    expect(updated?.lastSeenAt).toBeTruthy()
  })

  it('hands a fresh agent session a real, isolated worktree over HTTP when the project is a Git repo', async () => {
    fs.mkdirSync(path.join(project.path!, 'src'), { recursive: true })
    fs.writeFileSync(path.join(project.path!, 'src', 'app.ts'), 'original\n')
    const git = simpleGit(project.path!)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')

    const startRes = await call('POST', `/harness/${project.id}/session/start`, {
      title: 'Agent session',
      overview: 'Implement the feature in isolation'
    })
    expect(startRes.status).toBe(200)
    const startBody = (await startRes.json()) as {
      ok: boolean
      value: {
        id: string
        workspace: { branchName: string; worktreePath: string; baseBranch: string } | null
      }
    }
    const workspace = startBody.value.workspace
    expect(workspace).not.toBeNull()
    expect(workspace!.branchName).toBe(`nexus/session/${startBody.value.id}`)

    // The agent, working entirely from what the HTTP response told it, edits its worktree.
    fs.writeFileSync(path.join(workspace!.worktreePath, 'src', 'app.ts'), 'edited by agent\n')

    // The real project working tree the human sees is untouched.
    expect(fs.readFileSync(path.join(project.path!, 'src', 'app.ts'), 'utf8')).toBe('original\n')
  })

  describe('agent-reported blockers', () => {
    let planningService: PlanningService

    beforeEach(async () => {
      planningService = new PlanningService(
        await createMigratedDatabase(root, 'planning.db'),
        () => [project.id]
      )
      server.stop()
      server = new HarnessHttpServer(
        () => [project],
        harnessService,
        () => {},
        path.join(root, 'data'),
        planningService
      )
      server.start(PORT)
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    afterEach(() => planningService.close())

    it("lets an active session report a blocker on its task's linked planning work item", async () => {
      const item = planningService.createWorkItem(
        project.id,
        {
          title: 'Agent-owned work',
          status: 'ready'
        },
        { kind: 'human' }
      )
      const task = harnessService.addTask(
        project,
        item.title,
        'Do the work',
        undefined,
        'medium',
        item.id
      )
      const session = await harnessService.startSessionForTask(project, task.id)

      const res = await call('POST', `/harness/${project.id}/tasks/${task.id}/blocker`, {
        sessionId: session.id,
        description: 'Waiting on a design decision.',
        resolutionOptions: ['Proceed with option A', 'Cancel']
      })
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        ok: boolean
        value: { workItemId: string; reportedBy: string; status: string }
      }
      expect(body.value).toMatchObject({
        workItemId: item.id,
        reportedBy: 'agent',
        status: 'open'
      })

      expect(planningService.isWorkItemEligibleForDispatch(project.id, item.id)).toBe(false)
    })

    it('rejects a blocker report from an inactive session and a task with no linked work item', async () => {
      const task = harnessService.addTask(project, 'Standalone task', 'No planning link')

      const noSession = await call('POST', `/harness/${project.id}/tasks/${task.id}/blocker`, {
        sessionId: 'not-a-real-session',
        description: 'Should be rejected'
      })
      expect(noSession.status).toBe(400)

      const session = await harnessService.startSessionForTask(project, task.id)
      const unlinked = await call('POST', `/harness/${project.id}/tasks/${task.id}/blocker`, {
        sessionId: session.id,
        description: 'This task has no planning work item'
      })
      expect(unlinked.status).toBe(400)
    })
  })

  it('answers folder routes with 409 for a project without a folder, and the rest as usual', async () => {
    project.path = null
    const start = await call('POST', `/harness/${project.id}/session/start`, {
      title: 'Agent',
      overview: ''
    })
    expect(start.status).toBe(409)
    expect(((await start.json()) as { error: string }).error).toBe(
      "Starting an agent session needs a linked folder. Link one in the project's settings."
    )
    const snapshot = await call('POST', `/harness/${project.id}/snapshot`, { path: 'a.txt' })
    expect(snapshot.status).toBe(409)
    const lock = await call('POST', `/harness/${project.id}/files/lock`, { path: 'a.txt' })
    expect(lock.status).toBe(409)
    expect(harnessService.getState(project).activeSessions).toEqual([])

    expect((await call('GET', `/harness/${project.id}/status`)).status).toBe(200)
    expect((await call('GET', `/harness/${project.id}/tasks`)).status).toBe(200)
    const help = (await (await call('GET', `/harness/${project.id}/help`)).json()) as {
      value: { instructions: string }
    }
    expect(help.value.instructions).toContain('HTTP 409')
  })
})
