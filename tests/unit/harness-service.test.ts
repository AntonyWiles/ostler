import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import simpleGit from 'simple-git'
import { EventDatabase } from '../../electron/services/event-database'
import {
  HarnessService,
  isNexusSessionBranch,
  parseWorktreeListing
} from '../../electron/services/harness-service'
import { isPathLowIntegrity } from '../../electron/services/sandbox-service'
import { isWithinRoot, pathsEqual } from '../../electron/paths'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'

describe('harness-service.ts', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let service: HarnessService
  let project: WatchedProject

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'original\n')
    database = new EventDatabase(await createMigratedDatabase(tempDir))
    service = new HarnessService(path.join(tempDir, 'data'), database)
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
  })

  afterEach(() => {
    database.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('stores coordination state outside the watched project', async () => {
    const session = await service.startSession(project, 'Agent one', 'Inspect the app')
    const task = service.addTask(project, 'Review app', 'Check the current behavior')
    service.updateTask(project, task.id, 'claim', session.id)
    service.setFilePresence(project, 'src/app.ts', session.id, 'lock')

    const state = service.getState(project)
    expect(state.hasHarness).toBe(true)
    expect(state.activeSessions[0].id).toBe(session.id)
    expect(session.workspace).toBeNull()
    expect(state.taskQueue[0].status).toBe('claimed')
    expect(state.filePresence[0].type).toBe('lock')
    expect(fs.existsSync(path.join(projectDir, '.agent-harness'))).toBe(false)
    expect(fs.existsSync(path.join(tempDir, 'data', 'harness'))).toBe(true)
  })

  it('atomically continues the same session and token onto the next auto task', async () => {
    const first = service.addTask(project, 'First task', 'Finish this first')
    const next = service.addTask(
      project,
      'Next task',
      'Continue here',
      undefined,
      'medium',
      null,
      true
    )
    const session = await service.startTaskSession(project, first.id)
    service.touchSessionConnection(project, session.id)

    const result = service.completeSessionWithAutoContinuation(
      project,
      session.id,
      'First complete',
      first.id
    )

    expect(result.session).toMatchObject({ id: session.id, token: session.token, status: 'active' })
    expect(result.nextTask).toMatchObject({ id: next.id, status: 'claimed', claimedBy: session.id })
    expect(service.resolveToken(project, session.token).valid).toBe(true)
    expect(service.getState(project).taskQueue.find((task) => task.id === first.id)?.status).toBe(
      'complete'
    )
    expect(() =>
      service.completeSessionWithAutoContinuation(project, session.id, 'Retry', first.id)
    ).toThrow(/Completion task mismatch/)
    expect(service.getState(project).taskQueue.find((task) => task.id === next.id)?.status).toBe(
      'claimed'
    )
  })

  it('ends the session normally when no auto task is waiting', async () => {
    const task = service.addTask(project, 'Only task', '')
    const session = await service.startTaskSession(project, task.id)
    service.touchSessionConnection(project, session.id)
    const result = service.completeSessionWithAutoContinuation(project, session.id, 'Done', task.id)
    expect(result.nextTask).toBeNull()
    expect(result.session.status).toBe('done')
    expect(service.resolveToken(project, session.token).valid).toBe(false)
  })

  it('idempotently reuses a caller-reserved task identifier', () => {
    const first = service.addTask(
      project,
      'Planning handoff',
      'Created from approved planning scope',
      'planning-task-id'
    )
    const retried = service.addTask(
      project,
      'Planning handoff',
      'Created from approved planning scope',
      'planning-task-id'
    )

    expect(retried).toEqual(first)
    expect(service.getState(project).taskQueue).toHaveLength(1)
    expect(() => service.addTask(project, 'Different scope', '', 'planning-task-id')).toThrow(
      'Harness task identifier is already in use'
    )
  })

  it('persists priority and reorders only the unreserved pending queue', async () => {
    const low = service.addTask(project, 'Low priority', '', undefined, 'low')
    const critical = service.addTask(project, 'Critical priority', '', undefined, 'critical')
    const medium = service.addTask(project, 'Medium priority', '')

    const reservedSession = await service.startSessionForTask(project, low.id)
    const reordered = service.reorderPendingTasks(project, [medium.id, critical.id])

    expect(reordered.map((task) => task.id)).toEqual([medium.id, critical.id])
    expect(service.getState(project).taskQueue.map((task) => task.id)).toEqual([
      low.id,
      medium.id,
      critical.id
    ])
    expect(service.getState(project).taskQueue.map((task) => task.priority)).toEqual([
      'low',
      'medium',
      'critical'
    ])
    expect(() => service.reorderPendingTasks(project, [critical.id])).toThrow(
      'Queue order must include every unreserved queued task exactly once'
    )

    service.forceEndSession(project, reservedSession.id)
  })

  it('cancels only unreserved queued work and preserves its planning origin', async () => {
    const queued = service.addTask(
      project,
      'Cancel queued work',
      '',
      'planning-cancel-task',
      'high',
      'planning-work-item'
    )
    const cancelled = service.cancelTask(project, queued.id, 'planning-work-item')

    expect(cancelled).toMatchObject({
      status: 'cancelled',
      priority: 'high',
      planningWorkItemId: 'planning-work-item'
    })
    expect(() => service.updateTask(project, queued.id, 'claim', 'agent-session')).toThrow(
      'Cancelled tasks cannot be updated'
    )
    expect(() => service.setTaskPriority(project, queued.id, 'critical')).toThrow(
      'Cancelled task priority cannot be changed'
    )

    const reserved = service.addTask(project, 'Reserved work', '')
    await service.startSessionForTask(project, reserved.id)
    expect(() => service.cancelTask(project, reserved.id)).toThrow(
      'Only an unreserved queued task can be cancelled'
    )
  })

  it('updates task priority independently of execution ownership', async () => {
    const task = service.addTask(project, 'Adjust priority', '', undefined, 'low')
    const session = await service.startSessionForTask(project, task.id)
    service.touchSessionConnection(project, session.id)

    expect(service.setTaskPriority(project, task.id, 'critical').priority).toBe('critical')
    expect(service.getState(project).taskQueue[0]).toMatchObject({
      status: 'claimed',
      claimedBy: session.id,
      priority: 'critical'
    })
    expect(() => service.setTaskPriority(project, task.id, 'invalid' as never)).toThrow(
      'Invalid task priority'
    )
  })

  it('reserves a queued task until its session makes an authenticated request', async () => {
    const task = service.addTask(project, 'Fix the launch flow', 'Avoid idle polling')

    const session = await service.startSessionForTask(project, task.id)
    const state = service.getState(project)

    expect(session.title).toBe('Fix the launch flow')
    expect(state.taskQueue[0]).toMatchObject({
      id: task.id,
      status: 'pending',
      claimedBy: null,
      reservedBy: session.id
    })

    service.touchSessionConnection(project, session.id)
    expect(service.getState(project).taskQueue[0]).toMatchObject({
      id: task.id,
      status: 'claimed',
      claimedBy: session.id,
      reservedBy: null
    })
  })

  it('completes tasks claimed by a session when that session finishes', async () => {
    const task = service.addTask(project, 'Finish the feature', 'Implement and verify it')
    const session = await service.startSessionForTask(project, task.id)
    service.touchSessionConnection(project, session.id)

    service.updateSession(project, session.id, 'Implemented and tested', true)

    expect(service.getState(project).activeSessions).toHaveLength(0)
    expect(service.getState(project).taskQueue[0]).toMatchObject({
      id: task.id,
      status: 'complete',
      claimedBy: session.id
    })
  })

  it('exposes completed workspaces awaiting human review instead of hiding occupied slots', async () => {
    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')
    const session = await service.startSession(project, 'Review me', 'Await merge or discard')

    service.updateSession(project, session.id, 'Finished', true)
    const state = service.getState(project)

    expect(state.activeSessions).toHaveLength(0)
    expect(state.reviewSessions).toMatchObject([{ id: session.id, status: 'done' }])
    expect(state.workspaceCapacity).toEqual({ used: 1, maximum: 4 })
  })

  it('warns when pending work is blocked by completed workspaces awaiting review', async () => {
    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')
    for (let index = 0; index < 4; index += 1) {
      const session = await service.startSession(project, `Completed ${index}`, '')
      service.updateSession(project, session.id, 'Finished', true)
    }
    service.addTask(project, 'Blocked task', '')

    const report = service.getReport(project)

    expect(report.healthStatus).toBe('warning')
    expect(report.alerts.map((alert) => alert.code)).toContain('workspace_capacity_blocked')
    expect(report.metrics).toMatchObject({ reviewSessions: 4, usedWorkspaceSlots: 4 })
  }, 30_000)

  it('releases a claimed task when a session is force-ended', async () => {
    const task = service.addTask(project, 'Recover stuck work', 'Return it to the queue')
    const session = await service.startSessionForTask(project, task.id)

    service.forceEndSession(project, session.id)

    expect(service.getState(project).taskQueue[0]).toMatchObject({
      id: task.id,
      status: 'pending',
      claimedBy: null
    })
  })

  it('refuses to start a second session for an already claimed task', async () => {
    const task = service.addTask(project, 'Queued work', 'Must remain single-owner')
    service.updateTask(project, task.id, 'claim', 'other-session')

    await expect(service.startSessionForTask(project, task.id)).rejects.toThrow(
      /no longer available/
    )
    expect(service.getState(project).activeSessions).toHaveLength(0)
    expect(service.getState(project).taskQueue[0].claimedBy).toBe('other-session')
  })

  it('exports confirmed snapshot recovery copies without writing to the watched project', () => {
    const snapshot = service.createSnapshot(project, 'src/app.ts')
    const projectEntriesBeforeRecovery = fs.readdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'changed\n')

    expect(() => service.restoreSnapshot(project, snapshot.id, false)).toThrow(
      /confirmation is required/
    )
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')).toBe('changed\n')

    const recovery = service.restoreSnapshot(project, snapshot.id, true)
    expect(recovery.confirmedByUser).toBe(true)
    expect(recovery.artifactPath.startsWith(path.join(tempDir, 'data'))).toBe(true)
    expect(fs.readFileSync(recovery.artifactPath, 'utf8')).toBe('original\n')
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')).toBe('changed\n')
    expect(fs.readdirSync(projectDir, { recursive: true })).toEqual(projectEntriesBeforeRecovery)
  })

  it('rejects traversal paths before touching the project', () => {
    expect(() => service.createSnapshot(project, '../outside.txt')).toThrow(
      /relative project file path/
    )
    expect(() => service.setFilePresence(project, '../outside.txt', 'session', 'checkout')).toThrow(
      /relative project file path/
    )
  })

  it('generates an automated report with queue and ownership findings', () => {
    const task = service.addTask(project, 'Unclaimed work', 'Wait for an agent')
    service.addTask(project, 'Pending work', 'Wait in the queue')
    service.updateTask(project, task.id, 'claim', 'offline-session')
    service.setFilePresence(project, 'src/app.ts', 'offline-session', 'lock')

    const report = service.getReport(project)

    expect(report.projectId).toBe(project.id)
    expect(report.healthStatus).toBe('error')
    expect(report.metrics.claimedTasks).toBe(1)
    expect(report.metrics.lockedFiles).toBe(1)
    expect(report.alerts.map((alert) => alert.code)).toContain('claimed_tasks_without_session')
    expect(report.alerts.map((alert) => alert.code)).toContain('orphaned_file_presence')
    expect(report.summary).toContain('1 pending task')
  })

  it('persists the latest automated report in Nexus data', () => {
    const report = service.getReport(project)
    const reloaded = new HarnessService(path.join(tempDir, 'data'), database).getState(project)

    expect(report.generatedAt).toBeTruthy()
    expect(reloaded.automation?.lastReportAt).toBe(report.generatedAt)
    expect(reloaded.automation?.lastReportHealth).toBe(report.healthStatus)
  })

  it('blocks a session on a question and unblocks it once answered', async () => {
    const session = await service.startSession(project, 'Agent one', 'Inspect the app')
    const question = service.askQuestion(project, session.id, 'Which branch should I target?')

    let state = service.getState(project)
    expect(state.activeSessions[0].blocked).toBe(true)
    expect(state.questions[0].status).toBe('pending')

    const report = service.getReport(project)
    expect(report.alerts.map((alert) => alert.code)).toContain('agent_question_pending')

    const answered = service.answerQuestion(project, question.id, 'Use main')
    expect(answered.status).toBe('answered')
    expect(answered.answer).toBe('Use main')

    state = service.getState(project)
    expect(state.activeSessions[0].blocked).toBe(false)
    expect(state.questions[0].status).toBe('answered')
  })

  it('allows emergency overrides to bypass ownership', async () => {
    const session = await service.startSession(project, 'Agent one', 'Inspect the app')
    const task = service.addTask(project, 'Review app', 'Check the current behavior')
    service.updateTask(project, task.id, 'claim', session.id)
    service.setFilePresence(project, 'src/app.ts', session.id, 'lock')

    const releasedTask = service.forceReleaseTask(project, task.id)
    expect(releasedTask.status).toBe('pending')
    expect(releasedTask.claimedBy).toBeNull()

    service.forceClearFilePresence(project, 'src/app.ts')
    expect(service.getState(project).filePresence).toHaveLength(0)

    const endedSession = service.forceEndSession(project, session.id)
    expect(endedSession.statusNote).toBe('Force-ended by user')
    expect(service.getState(project).activeSessions).toHaveLength(0)
  })
})

describe('harness-service.ts session workspaces', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let service: HarnessService
  let project: WatchedProject

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-workspace-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'original\n')

    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')

    database = new EventDatabase(await createMigratedDatabase(tempDir))
    service = new HarnessService(path.join(tempDir, 'data'), database)
    project = {
      id: 'workspace-project',
      name: 'Workspace project',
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
  })

  afterEach(() => {
    database.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  // Sessions branch from, and merge back into, Nexus's private control clone.
  // The watched checkout is never a merge target, so anything about branches,
  // merges or worktrees has to be asserted there, not against projectDir.
  const controlDir = () => path.join(service.getProjectWorkspaceRoot(project.id), 'control')

  it('keeps Nexus session refs in a private control repository, not the watched checkout', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')

    expect(session.workspace).not.toBeNull()
    const workspace = session.workspace!
    expect(workspace.branchName).toBe(`nexus/session/${session.id}`)
    expect(workspace.baseBranch).toBe('nexus/control')
    expect(workspace.worktreePath).not.toBe(projectDir)

    expect(fs.existsSync(workspace.worktreePath)).toBe(true)
    // Windows Git may normalize line endings on checkout (core.autocrlf) - content match matters, not the exact bytes.
    expect(fs.readFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'utf8').trim()).toBe(
      'original'
    )

    const worktreeGit = simpleGit(workspace.worktreePath)
    const branchSummary = await worktreeGit.branch()
    expect(branchSummary.current).toBe(workspace.branchName)

    const projectGit = simpleGit(projectDir)
    expect((await projectGit.branch()).all).not.toContain(workspace.branchName)
    expect((await worktreeGit.getRemotes()).map((remote) => remote.name)).not.toContain('origin')
  })

  it('compares the private Nexus control branch to origin without adding origin to agents', async () => {
    const projectGit = simpleGit(projectDir)
    const sourceBranch = (await projectGit.branch()).current
    const originPath = path.join(tempDir, 'origin.git')
    await simpleGit().raw(['init', '--bare', originPath])
    await projectGit.addRemote('origin', originPath)
    await projectGit.push('origin', sourceBranch)

    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const equal = await service.getWorkspaceComparison(project)
    expect(equal).toMatchObject({ available: true, relationship: 'equal', ahead: 0, behind: 0 })
    expect(equal.lastEqualAt).not.toBeNull()

    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    const workspaceGit = simpleGit(session.workspace!.worktreePath)
    await workspaceGit.add('.')
    await workspaceGit.commit('agent edit')
    await service.mergeSessionWorkspace(project, session.id)

    const ahead = await service.getWorkspaceComparison(project)
    expect(ahead).toMatchObject({ available: true, relationship: 'ahead', behind: 0 })
    expect(ahead.ahead).toBeGreaterThanOrEqual(1)
  }, 30_000)

  it('computes ahead/behind for a finished session branch against the default branch and never executes the generated commands', async () => {
    const projectGit = simpleGit(projectDir)
    const sourceBranch = (await projectGit.branch()).current
    const originPath = path.join(tempDir, 'origin.git')
    await simpleGit().raw(['init', '--bare', originPath])
    await projectGit.addRemote('origin', originPath)
    await projectGit.push('origin', sourceBranch)

    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    const workspaceGit = simpleGit(session.workspace!.worktreePath)
    await workspaceGit.add('.')
    await workspaceGit.commit('agent edit')
    await workspaceGit.raw(['commit', '--allow-empty', '-m', 'second agent commit'])

    const comparison = await service.getSessionBranchComparison(project, session.id)

    expect(comparison.available).toBe(true)
    expect(comparison.sessionBranch).toBe(session.workspace!.branchName)
    expect(comparison.defaultBranch).toBe(sourceBranch)
    expect(comparison.relationship).toBe('ahead')
    expect(comparison.ahead).toBe(2)
    expect(comparison.behind).toBe(0)
    expect(comparison.usedRemoteFetch).toBe(true)
    expect(comparison.fetchCommand).toContain(session.workspace!.branchName)
    expect(comparison.diffCommand).toBe(
      `git diff ${sourceBranch}...${session.workspace!.branchName}`
    )
    expect(comparison.prCommand).toContain(`--base ${sourceBranch}`)
    expect(comparison.prCommand).toContain(`--head ${session.workspace!.branchName}`)

    // Read-only: neither the human checkout nor its branch/status moved.
    expect((await projectGit.branch()).current).toBe(sourceBranch)
    expect((await projectGit.status()).isClean()).toBe(true)
    expect((await projectGit.branch()).all).not.toContain(session.workspace!.branchName)
  })

  it('falls back to the local control snapshot when the project has no origin remote', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspaceGit = simpleGit(session.workspace!.worktreePath)
    await workspaceGit.raw(['commit', '--allow-empty', '-m', 'agent commit'])

    const comparison = await service.getSessionBranchComparison(project, session.id)

    expect(comparison.available).toBe(true)
    expect(comparison.usedRemoteFetch).toBe(false)
    expect(comparison.ahead).toBe(1)
    expect(comparison.message).toMatch(/no origin remote/)
  })

  it('rejects a branch comparison for an unknown session, matching getSessionDiff', async () => {
    await service.startSession(project, 'Agent one', '')
    await expect(service.getSessionBranchComparison(project, 'not-a-real-session')).rejects.toThrow(
      /not found/
    )
  })

  it('blocks agents until committed human work is explicitly imported into private control', async () => {
    const humanGit = simpleGit(projectDir)
    const sourceBranch = (await humanGit.branch()).current
    const originPath = path.join(tempDir, 'human-origin.git')
    await simpleGit().raw(['init', '--bare', originPath])
    await humanGit.addRemote('origin', originPath)
    await humanGit.push('origin', sourceBranch)

    const initial = await service.startSession(project, 'Initial agent', '')
    await service.discardSessionWorkspace(project, initial.id)

    fs.writeFileSync(path.join(projectDir, 'src', 'human.ts'), 'human change\n')
    await expect(service.startSession(project, 'Dirty agent', '')).rejects.toThrow(
      /uncommitted changes/
    )
    await humanGit.add('.')
    await humanGit.commit('human change')
    await humanGit.push('origin', sourceBranch)

    await expect(service.startSession(project, 'Blocked agent', '')).rejects.toThrow(
      /Bring them into the .* copy of your project/
    )
    await service.importHumanCheckoutIntoControl(project)

    const comparison = await service.getWorkspaceComparison(project)
    expect(comparison).toMatchObject({ relationship: 'equal', ahead: 0, behind: 0 })
    expect(comparison.controlCommit).toBe(comparison.originCommit)

    const allowed = await service.startSession(project, 'Fresh agent', '')
    expect(allowed.workspace?.baseBranch).toBe('nexus/control')
    expect(fs.readFileSync(path.join(projectDir, 'src', 'human.ts'), 'utf8')).toBe('human change\n')
  }, 30_000)

  it('normalizes a legacy no-op human-import merge to the exact human commit', async () => {
    const humanGit = simpleGit(projectDir)
    const sourceBranch = (await humanGit.branch()).current
    const originPath = path.join(tempDir, 'human-origin.git')
    await simpleGit().raw(['init', '--bare', originPath])
    await humanGit.addRemote('origin', originPath)
    await humanGit.push('origin', sourceBranch)

    const initial = await service.startSession(project, 'Initial agent', '')
    await service.discardSessionWorkspace(project, initial.id)
    const before = await service.getWorkspaceComparison(project)
    const controlGit = simpleGit(before.controlPath!)

    fs.writeFileSync(path.join(projectDir, 'src', 'human.ts'), 'human change\n')
    await humanGit.add('.')
    await humanGit.commit('human change')
    await humanGit.push('origin', sourceBranch)
    const humanCommit = (await humanGit.revparse(['HEAD'])).trim()
    const humanRef = `refs/remotes/nexus-human/${sourceBranch}`
    await controlGit.fetch([projectDir, `+refs/heads/${sourceBranch}:${humanRef}`])
    await controlGit.merge([
      '--no-ff',
      humanRef,
      '-m',
      `Import human checkout: ${sourceBranch} (${humanCommit.slice(0, 8)})`
    ])

    await service.importHumanCheckoutIntoControl(project)

    const comparison = await service.getWorkspaceComparison(project)
    expect(comparison).toMatchObject({ relationship: 'equal', ahead: 0, behind: 0 })
    expect(comparison.controlCommit).toBe(humanCommit)
  }, 30_000)

  it('imports diverged non-conflicting human work despite merge.ff=only', async () => {
    const humanGit = simpleGit(projectDir)
    const sourceBranch = (await humanGit.branch()).current
    const initial = await service.getWorkspaceComparison(project)
    const controlGit = simpleGit(initial.controlPath!)
    await controlGit.checkout('nexus/control')
    await controlGit.addConfig('user.email', 'test@example.com')
    await controlGit.addConfig('user.name', 'Test')
    fs.writeFileSync(path.join(initial.controlPath!, 'src', 'control.ts'), 'control\n')
    await controlGit.add('.')
    await controlGit.commit('control change')
    const originalControl = (await controlGit.revparse(['nexus/control'])).trim()
    await controlGit.addConfig('merge.ff', 'only')

    fs.writeFileSync(path.join(projectDir, 'src', 'human.ts'), 'human\n')
    await humanGit.add('.')
    await humanGit.commit('human change')
    const humanCommit = (await humanGit.revparse(['HEAD'])).trim()

    await service.importHumanCheckoutIntoControl(project)

    const result = (await controlGit.revparse(['nexus/control'])).trim()
    expect(await controlGit.raw(['merge-base', '--is-ancestor', originalControl, result])).toBe('')
    expect(await controlGit.raw(['merge-base', '--is-ancestor', humanCommit, result])).toBe('')
    expect((await controlGit.status()).isClean()).toBe(true)
    expect((await humanGit.branch()).current).toBe(sourceBranch)
    expect((await humanGit.status()).isClean()).toBe(true)
  }, 30_000)

  it('resolves a genuine human/control conflict in an isolated workspace and fast-forwards control', async () => {
    const humanGit = simpleGit(projectDir)
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'first\nshared\nlast\n')
    await humanGit.add('.')
    await humanGit.commit('expand conflict fixture')
    const initial = await service.getWorkspaceComparison(project)
    const controlGit = simpleGit(initial.controlPath!)
    await controlGit.checkout('nexus/control')
    await controlGit.addConfig('user.email', 'test@example.com')
    await controlGit.addConfig('user.name', 'Test')
    fs.writeFileSync(
      path.join(initial.controlPath!, 'src', 'app.ts'),
      'first\nnexus version\nlast\n'
    )
    await controlGit.add('.')
    await controlGit.commit('nexus change')
    const originalControl = (await controlGit.revparse(['nexus/control'])).trim()

    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'first\nhuman version\nlast\n')
    await humanGit.add('.')
    await humanGit.commit('human change')
    const humanCommit = (await humanGit.revparse(['HEAD'])).trim()
    const checkoutBefore = fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')

    expect((await service.getWorkspaceComparison(project)).humanRelationship).toBe('diverged')

    const prepared = await service.prepareHumanControlReconciliation(project)
    expect(prepared.active).toBe(true)
    expect(prepared.conflictFiles).toEqual([{ path: 'src/app.ts', state: 'unresolved' }])
    expect(prepared.worktreePath).not.toBe(projectDir)

    await service.acceptHumanControlConflictSide(project, 'src/app.ts', 'human')
    const resolved = await service.markHumanControlConflictResolved(project, 'src/app.ts')
    expect(resolved.conflictFiles).toEqual([{ path: 'src/app.ts', state: 'modified' }])
    const comparison = await service.applyHumanControlReconciliation(project)

    expect(comparison.agentStartAllowed).toBe(true)
    const result = (await controlGit.revparse(['nexus/control'])).trim()
    expect(await controlGit.raw(['merge-base', '--is-ancestor', originalControl, result])).toBe('')
    expect(await controlGit.raw(['merge-base', '--is-ancestor', humanCommit, result])).toBe('')
    expect((await controlGit.raw(['show', 'nexus/control:src/app.ts'])).trim()).toBe(
      'first\nhuman version\nlast'
    )
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')).toBe(checkoutBefore)
    expect((await service.getHumanControlReconciliation(project)).active).toBe(false)
  }, 30_000)

  it('recovers an interrupted legacy import before preparing reconciliation', async () => {
    const humanGit = simpleGit(projectDir)
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'first\nshared\nlast\n')
    await humanGit.add('.')
    await humanGit.commit('expand conflict fixture')
    const initial = await service.getWorkspaceComparison(project)
    const controlGit = simpleGit(initial.controlPath!)
    await controlGit.checkout('nexus/control')
    await controlGit.addConfig('user.email', 'test@example.com')
    await controlGit.addConfig('user.name', 'Test')
    fs.writeFileSync(
      path.join(initial.controlPath!, 'src', 'app.ts'),
      'first\nnexus version\nlast\n'
    )
    await controlGit.add('.')
    await controlGit.commit('nexus change')

    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'first\nhuman version\nlast\n')
    await humanGit.add('.')
    await humanGit.commit('human change')
    const sourceBranch = (await humanGit.branch()).current
    const humanRef = `refs/remotes/nexus-human/${sourceBranch}`
    await controlGit.fetch([projectDir, `+refs/heads/${sourceBranch}:${humanRef}`])
    try {
      await controlGit.raw(['merge', '--no-ff', '--no-commit', humanRef])
    } catch {
      // Expected: this recreates the interrupted legacy state seen in the GUI.
    }
    expect((await controlGit.raw(['diff', '--name-only', '--diff-filter=U'])).trim()).toBe(
      'src/app.ts'
    )

    const prepared = await service.prepareHumanControlReconciliation(project)

    expect(prepared.active).toBe(true)
    expect(prepared.conflictFiles).toEqual([{ path: 'src/app.ts', state: 'unresolved' }])
    expect((await controlGit.status()).isClean()).toBe(true)
    expect(fs.existsSync(path.join(initial.controlPath!, '.git', 'MERGE_HEAD'))).toBe(false)
  }, 30_000)

  it('can resolve an edit/delete conflict by accepting the human deletion', async () => {
    const humanGit = simpleGit(projectDir)
    const deletedPath = path.join(projectDir, 'src', 'deleted-by-human.ts')
    fs.writeFileSync(deletedPath, 'shared\n')
    await humanGit.add('.')
    await humanGit.commit('add deletion fixture')

    const initial = await service.getWorkspaceComparison(project)
    const controlGit = simpleGit(initial.controlPath!)
    await controlGit.checkout('nexus/control')
    await controlGit.addConfig('user.email', 'test@example.com')
    await controlGit.addConfig('user.name', 'Test')
    fs.writeFileSync(path.join(initial.controlPath!, 'src', 'deleted-by-human.ts'), 'nexus edit\n')
    await controlGit.add('.')
    await controlGit.commit('edit file in Nexus control')

    fs.rmSync(deletedPath)
    await humanGit.add('.')
    await humanGit.commit('delete file in human checkout')

    const prepared = await service.prepareHumanControlReconciliation(project)
    expect(prepared.conflictFiles).toEqual([
      { path: 'src/deleted-by-human.ts', state: 'unresolved' }
    ])
    const conflict = await service.readHumanControlConflict(project, 'src/deleted-by-human.ts')
    expect(conflict.human).toBeNull()
    expect(conflict.nexus).toBe('nexus edit\n')

    const resolved = await service.acceptHumanControlConflictSide(
      project,
      'src/deleted-by-human.ts',
      'human'
    )
    expect(resolved.conflictFiles).toEqual([{ path: 'src/deleted-by-human.ts', state: 'modified' }])
    const marked = await service.markHumanControlConflictResolved(
      project,
      'src/deleted-by-human.ts'
    )
    expect(marked.conflictFiles).toEqual([{ path: 'src/deleted-by-human.ts', state: 'modified' }])
    await service.applyHumanControlReconciliation(project)

    expect(fs.existsSync(path.join(initial.controlPath!, 'src', 'deleted-by-human.ts'))).toBe(false)
    expect(fs.existsSync(deletedPath)).toBe(false)
  }, 30_000)

  it("isolates an agent session's edits from the real project working tree", async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!

    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'edited by agent\n')
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'new-file.ts'), 'brand new\n')

    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')).toBe('original\n')
    expect(fs.existsSync(path.join(projectDir, 'src', 'new-file.ts'))).toBe(false)

    const worktreeGit = simpleGit(workspace.worktreePath)
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    const projectGit = simpleGit(projectDir)
    const projectLog = await projectGit.log()
    expect(projectLog.total).toBe(1)

    // The commit exists only on the session branch in the private control
    // clone; the watched checkout has never heard of that ref.
    const branchLog = await simpleGit(controlDir()).log([workspace.branchName])
    expect(branchLog.total).toBe(2)
    await expect(projectGit.log([workspace.branchName])).rejects.toThrow()
  })

  it('rejects an agent commit with the configured rule error, then accepts the corrected commit', async () => {
    project.harnessCommitRules = [
      {
        id: 'no-env-files',
        enabled: true,
        kind: 'forbid-path',
        pathPattern: '*.env',
        errorMessage: 'Do not commit environment files; use the documented example file instead.'
      }
    ]
    const session = await service.startSession(project, 'Policy agent', 'Follow commit policy')
    const workspace = session.workspace!
    const workspaceGit = simpleGit(workspace.worktreePath)
    const hooksPath = (await workspaceGit.raw(['config', '--get', 'core.hooksPath'])).trim()
    expect(hooksPath).toContain('commit-policy')
    expect(fs.existsSync(path.join(hooksPath, 'pre-commit'))).toBe(true)

    fs.writeFileSync(path.join(workspace.worktreePath, 'local.env'), 'TOKEN=secret\n')
    await workspaceGit.add('.')
    await expect(workspaceGit.commit('bad commit')).rejects.toThrow(
      /NEXUS_COMMIT_REJECTED \[no-env-files\]/
    )

    await workspaceGit.raw(['restore', '--staged', 'local.env'])
    fs.rmSync(path.join(workspace.worktreePath, 'local.env'))
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'policy-compliant\n')
    await workspaceGit.add('.')
    await expect(workspaceGit.commit('good commit')).resolves.toBeDefined()
  })

  it('gives two concurrent sessions independent worktrees on independent branches', async () => {
    const sessionA = await service.startSession(project, 'Agent A', 'Task A')
    const sessionB = await service.startSession(project, 'Agent B', 'Task B')

    expect(sessionA.workspace!.worktreePath).not.toBe(sessionB.workspace!.worktreePath)
    expect(sessionA.workspace!.branchName).not.toBe(sessionB.workspace!.branchName)

    fs.writeFileSync(path.join(sessionA.workspace!.worktreePath, 'src', 'app.ts'), 'agent A\n')
    fs.writeFileSync(path.join(sessionB.workspace!.worktreePath, 'src', 'app.ts'), 'agent B\n')

    expect(
      fs.readFileSync(path.join(sessionA.workspace!.worktreePath, 'src', 'app.ts'), 'utf8')
    ).toBe('agent A\n')
    expect(
      fs.readFileSync(path.join(sessionB.workspace!.worktreePath, 'src', 'app.ts'), 'utf8')
    ).toBe('agent B\n')
  })

  it.skipIf(process.platform !== 'win32')(
    'labels a new session workspace Low integrity automatically (Windows only)',
    async () => {
      const session = await service.startSession(project, 'Agent one', 'Implement the feature')
      const workspace = session.workspace!

      expect(await isPathLowIntegrity(workspace.worktreePath)).toBe(true)
      // The real project's own working tree must never be touched by this.
      expect(await isPathLowIntegrity(projectDir)).toBe(false)
    }
  )

  it('reports an empty diff for a session that has not changed anything yet', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')

    const diff = await service.getSessionDiff(project, session.id)

    expect(diff.branchName).toBe(session.workspace!.branchName)
    expect(diff.baseBranch).toBe(session.workspace!.baseBranch)
    expect(diff.filesChanged).toBe(0)
    expect(diff.insertions).toBe(0)
    expect(diff.deletions).toBe(0)
    expect(diff.files).toHaveLength(0)
    expect(diff.patch).toBe('')
    expect(diff.patchTruncated).toBe(false)
    expect(diff.mergeReadiness).toBe('no_changes')
    expect(diff.hasUncommittedChanges).toBe(false)
    expect(diff.committedFilesChanged).toBe(0)
  })

  it('reports what a session changed, matching what a merge would bring in', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    fs.writeFileSync(
      path.join(session.workspace!.worktreePath, 'src', 'new-file.ts'),
      'brand new\nsecond line\n'
    )
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    const diff = await service.getSessionDiff(project, session.id)

    expect(diff.filesChanged).toBe(2)
    expect(diff.insertions).toBeGreaterThan(0)
    const paths = diff.files.map((f) => f.path).sort()
    expect(paths).toEqual(['src/app.ts', 'src/new-file.ts'])
    const newFile = diff.files.find((f) => f.path === 'src/new-file.ts')!
    expect(newFile.binary).toBe(false)
    expect(newFile.insertions).toBe(2)
    expect(newFile.deletions).toBe(0)
    expect(diff.patch).toContain('diff --git a/src/app.ts b/src/app.ts')
    expect(diff.patch).toContain('+brand new')
    expect(diff.mergeReadiness).toBe('ready')
    expect(diff.hasUncommittedChanges).toBe(false)
    expect(diff.committedFilesChanged).toBe(2)
  })

  it('reports a dirty session as needing a commit, including when it already has commits', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    const worktreeGit = simpleGit(workspace.worktreePath)
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'committed agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'new-file.ts'), 'uncommitted edit\n')

    const diff = await service.getSessionDiff(project, session.id)

    expect(diff.mergeReadiness).toBe('needs_commit')
    expect(diff.hasUncommittedChanges).toBe(true)
    expect(diff.committedFilesChanged).toBe(1)
    expect(diff.uncommittedFiles).toContain('src/new-file.ts')
  })

  it('commits all reviewed workspace changes only when a human supplies a message', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'reviewed agent edit\n')

    await expect(service.commitSessionWorkspace(project, session.id, '   ')).rejects.toThrow(
      /commit message is required/i
    )
    await service.commitSessionWorkspace(project, session.id, 'Complete reviewed agent work')

    const diff = await service.getSessionDiff(project, session.id)
    expect(diff.mergeReadiness).toBe('ready')
    expect(diff.hasUncommittedChanges).toBe(false)
    expect(diff.committedFilesChanged).toBe(1)
  })

  it('keeps showing the same diff even after the base branch moves on independently', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    // The human commits something unrelated on the base branch after the session forked.
    fs.writeFileSync(path.join(projectDir, 'src', 'unrelated.ts'), 'human work\n')
    const projectGit = simpleGit(projectDir)
    await projectGit.add('.')
    await projectGit.commit('unrelated human change')

    const diff = await service.getSessionDiff(project, session.id)

    // Still just the one file the session actually touched - not the human's unrelated commit.
    expect(diff.filesChanged).toBe(1)
    expect(diff.files[0].path).toBe('src/app.ts')
  })

  it('gets merged agent work into the human checkout: count, export, then a guarded merge', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')
    await service.mergeSessionWorkspace(project, session.id)

    expect(await service.unexportedControlCommits(project)).toBeGreaterThan(0)
    const exported = await service.exportControlToCheckout(project)
    expect(exported.branchName).toMatch(/^nexus\/export\//)
    // Export alone writes a branch, never the checkout's files.
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8').trim()).toBe('original')

    // A dirty checkout is refused, and nothing is merged.
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'human edit in progress\n')
    await expect(
      service.mergeExportIntoCheckout(project, exported.branchName, exported.humanBranch)
    ).rejects.toThrow(/uncommitted changes/)
    await simpleGit(projectDir).checkout(['--', 'src/app.ts'])

    // Only a branch Nexus exported can be merged this way.
    await expect(
      service.mergeExportIntoCheckout(project, 'main', exported.humanBranch)
    ).rejects.toThrow(/nexus\/export/)

    const merged = await service.mergeExportIntoCheckout(
      project,
      exported.branchName,
      exported.humanBranch
    )
    expect(merged.humanBranch).toBe(exported.humanBranch)
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8').trim()).toBe(
      'agent edit'
    )
    expect(await service.unexportedControlCommits(project)).toBe(0)
  }, 30_000)

  it('merges a session workspace into private control, never the watched checkout', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!

    const worktreeGit = simpleGit(workspace.worktreePath)
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'new-file.ts'), 'brand new\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    const merged = await service.mergeSessionWorkspace(project, session.id)

    expect(merged.statusNote).toBe(`Merged into ${workspace.baseBranch}`)
    expect(service.getState(project).activeSessions).toHaveLength(0)

    // The agent's work lands on nexus/control, in Nexus's own checkout.
    // Windows Git may normalize line endings on checkout (core.autocrlf) - content match matters, not the exact bytes.
    const control = controlDir()
    expect(fs.readFileSync(path.join(control, 'src', 'app.ts'), 'utf8').trim()).toBe('agent edit')
    expect(fs.readFileSync(path.join(control, 'src', 'new-file.ts'), 'utf8').trim()).toBe(
      'brand new'
    )

    // The human's checkout is untouched by the merge - importing into it is a
    // separate, explicit step.
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8').trim()).toBe('original')
    expect(fs.existsSync(path.join(projectDir, 'src', 'new-file.ts'))).toBe(false)

    // The merged session branch is cleaned up where it actually lived.
    expect((await simpleGit(control).branch()).all).not.toContain(workspace.branchName)
    expect((await simpleGit(projectDir).branch()).all).not.toContain(workspace.branchName)
    expect(fs.existsSync(workspace.worktreePath)).toBe(false)
  })

  it('refuses to merge a session that never committed, keeping its workspace', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!

    // The agent edited files but never committed -- this happens for real when
    // an embedded agent cannot run git. `git merge --no-ff` would report
    // "Already up to date" and exit 0, after which the worktree was removed
    // with --force and the session marked merged, destroying the edits.
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'uncommitted agent edit\n')

    await expect(service.mergeSessionWorkspace(project, session.id)).rejects.toThrow(
      /has uncommitted workspace changes/
    )

    // The workspace and its unmerged work must survive the refusal.
    expect(fs.existsSync(workspace.worktreePath)).toBe(true)
    expect(fs.readFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'utf8').trim()).toBe(
      'uncommitted agent edit'
    )
    expect(service.getState(project).activeSessions).toHaveLength(1)
  })

  it('refuses to merge a dirty session even when it has committed work, keeping all work intact', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    const worktreeGit = simpleGit(workspace.worktreePath)
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'committed agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')
    fs.writeFileSync(
      path.join(workspace.worktreePath, 'src', 'new-file.ts'),
      'uncommitted agent edit\n'
    )

    await expect(service.mergeSessionWorkspace(project, session.id)).rejects.toThrow(
      /has uncommitted workspace changes/
    )

    expect(fs.existsSync(workspace.worktreePath)).toBe(true)
    expect(
      fs.readFileSync(path.join(workspace.worktreePath, 'src', 'new-file.ts'), 'utf8').trim()
    ).toBe('uncommitted agent edit')
    expect(
      (await worktreeGit.raw(['rev-list', '--count', `${workspace.baseBranch}..HEAD`])).trim()
    ).toBe('1')
  })

  it('refuses to merge when the private control checkout has uncommitted changes', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    const worktreeGit = simpleGit(workspace.worktreePath)
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    // Merging on top of a dirty control checkout (e.g. an interrupted human
    // import) would fold unrelated changes into the integration commit.
    const control = controlDir()
    fs.writeFileSync(path.join(control, 'src', 'app.ts'), 'control is mid-edit\n')

    await expect(service.mergeSessionWorkspace(project, session.id)).rejects.toThrow(
      /copy of your project has uncommitted changes/
    )

    // Nothing moved: the in-progress control edit survives, the session is still active.
    expect(fs.readFileSync(path.join(control, 'src', 'app.ts'), 'utf8')).toBe(
      'control is mid-edit\n'
    )
    expect(service.getState(project).activeSessions).toHaveLength(1)
  })

  it('aborts cleanly on a real merge conflict, leaving both checkouts untouched', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    const worktreeGit = simpleGit(workspace.worktreePath)
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'agent version\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    // A conflicting commit on nexus/control - the branch the session actually
    // merges into, and where an already-imported human change would sit.
    const control = controlDir()
    const controlGit = simpleGit(control)
    fs.writeFileSync(path.join(control, 'src', 'app.ts'), 'control version\n')
    await controlGit.add('.')
    await controlGit.commit('control change')

    const refusal = await service.mergeSessionWorkspace(project, session.id).catch((e) => e)
    // The conflict comes back as data: the file and which side changed it.
    expect(refusal.conflict.files).toEqual([{ path: 'src/app.ts', change: 'both' }])
    expect(refusal.message).toMatch(/1 file conflicts with the .* copy of your project/)

    // The abort must be clean: no conflict markers, control's committed content intact, no merge in progress.
    expect(fs.readFileSync(path.join(control, 'src', 'app.ts'), 'utf8').trim()).toBe(
      'control version'
    )
    const status = await controlGit.status()
    expect(status.isClean()).toBe(true)
    expect(status.conflicted).toHaveLength(0)
    // And the watched checkout was never a participant.
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8').trim()).toBe('original')
    // The session and its workspace survive a failed merge - nothing was destroyed.
    expect(service.getState(project).activeSessions).toHaveLength(1)
    expect(fs.existsSync(workspace.worktreePath)).toBe(true)
  })

  it('discards a session workspace without merging anything', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const workspace = session.workspace!
    fs.writeFileSync(path.join(workspace.worktreePath, 'src', 'app.ts'), 'should never land\n')
    const worktreeGit = simpleGit(workspace.worktreePath)
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    const discarded = await service.discardSessionWorkspace(project, session.id)

    expect(discarded.statusNote).toBe('Discarded')
    expect(fs.readFileSync(path.join(projectDir, 'src', 'app.ts'), 'utf8')).toBe('original\n')
    expect(fs.existsSync(workspace.worktreePath)).toBe(false)
    const projectGit = simpleGit(projectDir)
    const branches = await projectGit.branch()
    expect(branches.all).not.toContain(workspace.branchName)
  })

  it('runs a rejected task again on "retry", even one held after its agent reported a blocker', async () => {
    const task = service.addTask(project, 'Upgrade the light rig', 'Do it')
    const session = await service.startEmbeddedSessionForTask(project, task.id)
    // What the runner does for a "blocked, changed nothing" report.
    service.failSession(project, session.id, 'Blocked: build precondition failed')
    service.setTaskHold(project, task.id, true)

    await service.rejectSessionWorkspace(project, session.id, 'Run npm install first', 'retry')

    const retried = service.getState(project).taskQueue.find((item) => item.id === task.id)
    expect(retried?.status).toBe('pending')
    expect(retried?.hold).toBeFalsy()
    expect(retried?.details).toContain('[Rejected attempt 1] Run npm install first')
  })

  it('runs a failed run again with another model, carrying the reason (D42)', async () => {
    const task = service.addTask(project, 'Upgrade the light rig', 'Do it')
    service.setTaskRunModel(project, task.id, { model: 'claude-haiku-5-5', effort: '' })
    const session = await service.startEmbeddedSessionForTask(project, task.id)
    service.failSession(project, session.id, 'Stopped before it finished')

    await service.rejectSessionWorkspace(project, session.id, 'Too hard for Haiku', 'retry', {
      model: 'claude-opus-5-5',
      effort: 'high'
    })

    const retried = service.getState(project).taskQueue.find((item) => item.id === task.id)
    expect(retried).toMatchObject({
      status: 'pending',
      model: 'claude-opus-5-5',
      effort: 'high'
    })
    expect(retried?.details).toContain('[Rejected attempt 1] Too hard for Haiku')
  })

  it('reuses the same worktree path for a new session after the old one is discarded', async () => {
    const first = await service.startSession(project, 'Agent one', 'First task')
    const firstPath = first.workspace!.worktreePath
    await service.discardSessionWorkspace(project, first.id)

    const second = await service.startSession(project, 'Agent two', 'Second task')

    // Same path reused, not a fresh never-before-seen directory - this is
    // what keeps an agent tool's "trust this folder" prompt from firing on
    // every single session.
    expect(second.workspace!.worktreePath).toBe(firstPath)
    expect(second.workspace!.slotId).toBe(first.workspace!.slotId)
    expect(second.id).not.toBe(first.id)
  })

  it('caps concurrent sessions at the slot limit and gives a clear error past it', async () => {
    const sessions = []
    for (let i = 0; i < 4; i++) {
      sessions.push(await service.startSession(project, `Agent ${i}`, `Task ${i}`))
    }
    // All four got distinct slots.
    const slotIds = new Set(sessions.map((s) => s.workspace!.slotId))
    expect(slotIds.size).toBe(4)

    await expect(service.startSession(project, 'Agent 5', 'Task 5')).rejects.toThrow(
      /slots for this project are in use/
    )

    // Freeing one slot makes room for exactly one more.
    await service.discardSessionWorkspace(project, sessions[0].id)
    const fifth = await service.startSession(project, 'Agent 5 retry', 'Task 5')
    expect(fifth.workspace!.slotId).toBe(sessions[0].workspace!.slotId)
    // Six real Git worktrees: as slow on Windows as the lifecycle tests below.
  }, 30_000)
})

describe('harness-service.ts worktree lifecycle', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let service: HarnessService
  let project: WatchedProject

  // A session whose change collides with one committed on the base branch,
  // so prepareMergeReview has a genuine conflict to reproduce.
  const conflictingSession = async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent edit\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    // On nexus/control, the branch the session forked from and merges back
    // into - a commit in the watched checkout is not part of that history.
    const controlGit = simpleGit(controlDir())
    fs.writeFileSync(path.join(controlDir(), 'src', 'app.ts'), 'control edit\n')
    await controlGit.add('.')
    await controlGit.commit('control change')
    return session
  }

  const controlDir = () => path.join(service.getProjectWorkspaceRoot(project.id), 'control')

  // Nexus registers its worktrees on the private control clone, so the watched
  // checkout should only ever list its own.
  const listWorktrees = async () =>
    parseWorktreeListing(await simpleGit(projectDir).raw(['worktree', 'list', '--porcelain']))

  const listControlWorktrees = async () =>
    parseWorktreeListing(await simpleGit(controlDir()).raw(['worktree', 'list', '--porcelain']))

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-lifecycle-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'original\n')

    const git = simpleGit(projectDir)
    await git.init()
    await git.addConfig('user.email', 'test@example.com')
    await git.addConfig('user.name', 'Test')
    await git.add('.')
    await git.commit('initial commit')

    database = new EventDatabase(await createMigratedDatabase(tempDir))
    service = new HarnessService(path.join(tempDir, 'data'), database)
    project = {
      id: 'lifecycle-project',
      name: 'Lifecycle project',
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
  })

  afterEach(() => {
    database.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('keeps merge-review worktrees inside the harness directory the Code tab validates against', async () => {
    const session = await conflictingSession()

    const review = await service.prepareMergeReview(project, session.id)

    expect(review.conflictFiles).toContain('src/app.ts')
    // assertCodeWorkspaceRoot validates Code tab roots against exactly this
    // directory, so a review worktree outside it would be unopenable.
    expect(isWithinRoot(review.worktreePath, service.getProjectWorkspaceRoot(project.id))).toBe(
      true
    )
  })

  it('removes a merge-review worktree and branch when its session is discarded', async () => {
    const session = await conflictingSession()
    const review = await service.prepareMergeReview(project, session.id)
    expect(fs.existsSync(review.worktreePath)).toBe(true)

    await service.discardSessionWorkspace(project, session.id)

    expect(fs.existsSync(review.worktreePath)).toBe(false)
    expect((await simpleGit(controlDir()).branch()).all).not.toContain(review.branchName)
    const worktrees = await listWorktrees()
    expect(worktrees).toHaveLength(1)
    expect(worktrees[0].branchName).not.toMatch(/^nexus[/]/)
  })

  it('removes a merge-review worktree when its session is merged', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'new.ts'), 'added\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')
    const review = await service.prepareMergeReview(project, session.id)
    expect(fs.existsSync(review.worktreePath)).toBe(true)

    await service.mergeSessionWorkspace(project, session.id)

    expect(fs.existsSync(review.worktreePath)).toBe(false)
    // The merge lands in private control; the watched checkout is untouched.
    // Trimmed because a checkout may apply the repository's own line endings.
    expect(fs.readFileSync(path.join(controlDir(), 'src', 'new.ts'), 'utf8').trim()).toBe('added')
    expect(fs.existsSync(path.join(projectDir, 'src', 'new.ts'))).toBe(false)
    expect(await listWorktrees()).toHaveLength(1)
    expect(await listControlWorktrees()).toHaveLength(1)
  })

  it('unregisters its worktrees from control but keeps the agent branches', async () => {
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const worktreeGit = simpleGit(session.workspace!.worktreePath)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'src', 'app.ts'), 'agent work\n')
    await worktreeGit.add('.')
    await worktreeGit.commit('agent change')

    const control = controlDir()
    const retained = await service.releaseProjectWorktrees(project)

    expect(retained).toEqual([session.workspace!.branchName])
    expect(fs.existsSync(session.workspace!.worktreePath)).toBe(false)
    // Only each repository's own checkout is left registered.
    const worktrees = await listWorktrees()
    expect(worktrees).toHaveLength(1)
    expect(pathsEqual(worktrees[0].worktreePath, projectDir)).toBe(true)
    expect(await listControlWorktrees()).toHaveLength(1)
    // The agent's commits are not destroyed by removing the project.
    const controlGit = simpleGit(control)
    expect((await controlGit.branch()).all).toContain(session.workspace!.branchName)
    expect(
      (await controlGit.raw(['show', `${session.workspace!.branchName}:src/app.ts`])).trim()
    ).toBe('agent work')
  })

  it("leaves another data directory's workspaces alone instead of half-removing them", async () => {
    // A session provisioned under one NEXUS_USER_DATA, then the app restarted
    // pointing somewhere else. Both the control clone and its worktree
    // registrations live inside the original data directory, so the relocated
    // instance owns none of it and must not report or touch anything.
    const session = await service.startSession(project, 'Agent one', 'Implement the feature')
    const strandedPath = session.workspace!.worktreePath
    const relocated = new HarnessService(path.join(tempDir, 'other-data'), database)

    const retained = await relocated.releaseProjectWorktrees(project)

    expect(retained).toEqual([])
    expect(fs.existsSync(strandedPath)).toBe(true)
    // The watched checkout never carried these registrations to begin with.
    expect(await listWorktrees()).toHaveLength(1)

    // The instance that does own the data directory still cleans up.
    expect(await service.releaseProjectWorktrees(project)).toEqual([session.workspace!.branchName])
    expect(fs.existsSync(strandedPath)).toBe(false)
  })

  it('leaves a non-Git project and the user own worktrees alone', async () => {
    const plainDir = path.join(tempDir, 'not-a-repo')
    fs.mkdirSync(plainDir)
    const plainProject = { ...project, id: 'plain-project', path: plainDir }
    expect(await service.releaseProjectWorktrees(plainProject)).toEqual([])

    // A worktree the user made themselves is not Nexus's to remove.
    const ownPath = path.join(tempDir, 'my-own-worktree')
    const projectGit = simpleGit(projectDir)
    await projectGit.raw(['worktree', 'add', ownPath, '-b', 'my-feature'])

    expect(await service.releaseProjectWorktrees(project)).toEqual([])
    expect(fs.existsSync(ownPath)).toBe(true)
    expect((await projectGit.branch()).all).toContain('my-feature')
  })
})

describe('parseWorktreeListing', () => {
  it('reads paths and branches out of porcelain records', () => {
    const entries = parseWorktreeListing(
      [
        'worktree C:/my repo',
        'HEAD 3eb62ac',
        'branch refs/heads/master',
        '',
        'worktree C:/data/harness/abc/workspaces/slot-1',
        'HEAD ce8b445',
        'branch refs/heads/nexus/session/1c460da0',
        '',
        'worktree C:/data/detached',
        'HEAD aaaaaaa',
        'detached',
        ''
      ].join('\n')
    )

    expect(entries).toEqual([
      { worktreePath: 'C:/my repo', branchName: 'master' },
      {
        worktreePath: 'C:/data/harness/abc/workspaces/slot-1',
        branchName: 'nexus/session/1c460da0'
      },
      { worktreePath: 'C:/data/detached', branchName: null }
    ])
  })

  it('handles a final record with no trailing blank line', () => {
    const entries = parseWorktreeListing('worktree /repo\nHEAD abc\nbranch refs/heads/main')
    expect(entries).toEqual([{ worktreePath: '/repo', branchName: 'main' }])
  })

  it('returns nothing for empty output', () => {
    expect(parseWorktreeListing('')).toEqual([])
  })
})

describe('isNexusSessionBranch', () => {
  it('recognizes only the branch names the harness creates', () => {
    expect(isNexusSessionBranch('nexus/session/abc')).toBe(true)
    expect(isNexusSessionBranch('nexus/merge-review/abc')).toBe(true)
    expect(isNexusSessionBranch('master')).toBe(false)
    expect(isNexusSessionBranch('feature/nexus/session/abc')).toBe(false)
    expect(isNexusSessionBranch(null)).toBe(false)
  })
})
