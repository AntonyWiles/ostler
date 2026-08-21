import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import type { WatchedProject } from '../../src/shared/nexus-api'

describe('harness-service.ts', () => {
  let tempDir: string
  let projectDir: string
  let database: EventDatabase
  let service: HarnessService
  let project: WatchedProject

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-'))
    projectDir = path.join(tempDir, 'project')
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectDir, 'src', 'app.ts'), 'original\n')
    database = new EventDatabase(path.join(tempDir, 'nexus.db'))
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

  it('stores coordination state outside the watched project', () => {
    const session = service.startSession(project, 'Agent one', 'Inspect the app')
    const task = service.addTask(project, 'Review app', 'Check the current behavior')
    service.updateTask(project, task.id, 'claim', session.id)
    service.setFilePresence(project, 'src/app.ts', session.id, 'lock')

    const state = service.getState(project)
    expect(state.hasHarness).toBe(true)
    expect(state.activeSessions[0].id).toBe(session.id)
    expect(state.taskQueue[0].status).toBe('claimed')
    expect(state.filePresence[0].type).toBe('lock')
    expect(fs.existsSync(path.join(projectDir, '.agent-harness'))).toBe(false)
    expect(fs.existsSync(path.join(tempDir, 'data', 'harness'))).toBe(true)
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

  it('blocks a session on a question and unblocks it once answered', () => {
    const session = service.startSession(project, 'Agent one', 'Inspect the app')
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

  it('allows emergency overrides to bypass ownership', () => {
    const session = service.startSession(project, 'Agent one', 'Inspect the app')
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
