import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { EventDatabase } from '../../electron/services/event-database'
import { HarnessService } from '../../electron/services/harness-service'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'

describe('Nexus harness workflow', () => {
  let root: string
  let project: WatchedProject
  let database: EventDatabase

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-harness-workflow-'))
    const projectPath = path.join(root, 'project')
    fs.mkdirSync(path.join(projectPath, 'src'), { recursive: true })
    fs.writeFileSync(path.join(projectPath, 'src', 'index.ts'), 'before\n')
    project = {
      id: 'workflow-project',
      name: 'Workflow project',
      path: projectPath,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'workflow-token'
    }
    database = new EventDatabase(await createMigratedDatabase(root))
  })

  afterEach(() => {
    database.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('records a queued task and a filed report, and links both to the planning work item (P5.2)', async () => {
    const service = new HarnessService(path.join(root, 'nexus-data'), database)
    const session = await service.startSession(project, 'Linked work', 'Work on it')
    const task = service.addTask(project, 'Linked work', 'Details', 'task-p52', 'medium', 'item-1')
    // Adding the same task again is not a second queueing.
    service.addTask(project, 'Linked work', 'Details', 'task-p52', 'medium', 'item-1')
    service.updateTask(project, task.id, 'claim', session.id)
    service.updateSession(project, session.id, 'Finished', true, {
      filesChanged: ['src/index.ts'],
      summary: 'Did it',
      submittedAt: new Date().toISOString()
    })

    const events = database
      .getHarnessEvents(project.id, 50)
      .map((event) => [event.event_type, event.details])
    expect(events.filter(([type]) => type === 'task_queued')).toEqual([
      ['task_queued', 'queued task task-p52']
    ])
    expect(events.filter(([type]) => type === 'task_report_submitted')).toEqual([
      ['task_report_submitted', 'Submitted a report for task task-p52']
    ])
    const links = service.activityLinks(project)
    expect(links.taskWorkItems.get('task-p52')).toBe('item-1')
    expect(links.sessions.get(session.id)?.taskIds).toContain('task-p52')
  })

  it('persists the complete coordination and confirmed recovery export workflow', async () => {
    const dataRoot = path.join(root, 'nexus-data')
    const service = new HarnessService(dataRoot, database)
    const session = await service.startSession(project, 'Implement feature', 'Work on the feature')
    const task = service.addTask(project, 'Implement feature', 'Use the shared control board')

    service.updateTask(project, task.id, 'claim', session.id)
    service.setFilePresence(project, 'src/index.ts', session.id, 'lock')
    const snapshot = service.createSnapshot(project, 'src/index.ts')
    fs.writeFileSync(path.join(project.path!, 'src', 'index.ts'), 'after\n')
    service.updateTask(project, task.id, 'complete', session.id)
    service.updateSession(project, session.id, 'Finished', true)
    service.restoreSnapshot(project, snapshot.id, true)

    const reloaded = new HarnessService(dataRoot, database).getState(project)
    expect(reloaded.activeSessions).toHaveLength(0)
    expect(reloaded.taskQueue[0].status).toBe('complete')
    expect(reloaded.snapshots[0].relativePath).toBe('src/index.ts')
    expect(reloaded.recoveryRecords[0].confirmedByUser).toBe(true)
    expect(fs.readFileSync(reloaded.recoveryRecords[0].artifactPath, 'utf8')).toBe('before\n')
    expect(fs.readFileSync(path.join(project.path!, 'src', 'index.ts'), 'utf8')).toBe('after\n')
    expect(database.getHarnessEvents(project.id, 20).length).toBeGreaterThanOrEqual(4)
  })
})
