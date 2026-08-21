import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { FileWatcherService } from '../../electron/services/file-watcher'
import type { WatchedProject, WatchEvent } from '../../src/shared/nexus-api'

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function waitForWatchEvent(service: FileWatcherService): Promise<WatchEvent> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      service.removeListener('watch-event', onEvent)
      reject(new Error('Timed out waiting for a watcher event'))
    }, 3_000)

    const onEvent = (event: WatchEvent) => {
      clearTimeout(timeout)
      service.removeListener('watch-event', onEvent)
      resolve(event)
    }

    service.on('watch-event', onEvent)
  })
}

describe('file-watcher.ts', () => {
  let tempDir: string
  let project: WatchedProject
  let service: FileWatcherService

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-file-watcher-'))
    fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true })
    project = {
      id: 'project-1',
      name: 'Test project',
      path: tempDir,
      color: '#fff',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null
    }
    service = new FileWatcherService()
  })

  afterEach(async () => {
    service.stopAll()
    await delay(100)
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  it('emits classified events and exposes watcher state', async () => {
    service.startWatching(project, [], 10)
    await delay(250)

    const eventPromise = waitForWatchEvent(service)
    const filePath = path.join(tempDir, 'src', 'feature.ts')
    fs.writeFileSync(filePath, 'export const feature = true\n')
    const event = await eventPromise

    expect(event.projectId).toBe(project.id)
    expect(event.type).toBe('add')
    expect(event.relativePath).toBe('src/feature.ts')
    expect(event.extension).toBe('.ts')
    expect(event.category).toBe('source')
    expect(event.sizeBytes).toBeGreaterThan(0)
    expect(service.getEventCount(project.id)).toBe(1)
    expect(service.getStatus()).toEqual({
      running: true,
      projects: [
        {
          projectId: project.id,
          watching: true,
          eventCount: 1,
          lastEvent: event.timestamp,
          error: null
        }
      ]
    })
  })

  it('pauses and resumes a project without losing its watcher state', async () => {
    service.startWatching(project, [], 10)
    await delay(250)

    const firstEventPromise = waitForWatchEvent(service)
    fs.writeFileSync(path.join(tempDir, 'first.ts'), 'first\n')
    await firstEventPromise

    service.pauseProject(project.id)
    expect(service.getStatus().projects[0]).toMatchObject({
      projectId: project.id,
      watching: false,
      eventCount: 1
    })

    fs.writeFileSync(path.join(tempDir, 'paused.ts'), 'paused\n')
    await delay(250)
    expect(service.getEventCount(project.id)).toBe(1)

    service.resumeProject(project.id, project, [], 10)
    const resumedEventPromise = waitForWatchEvent(service)
    fs.writeFileSync(path.join(tempDir, 'resumed.ts'), 'resumed\n')
    const resumedEvent = await resumedEventPromise

    expect(resumedEvent.relativePath).toBe('resumed.ts')
    expect(service.getStatus().projects[0]).toMatchObject({
      projectId: project.id,
      watching: true,
      eventCount: 2
    })

    service.stopWatching(project.id)
    expect(service.getStatus()).toEqual({ running: false, projects: [] })
  })
})
