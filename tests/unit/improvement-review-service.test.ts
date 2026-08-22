import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_CONFIG,
  type ImprovementReview,
  type NexusConfig,
  type WatchedProject
} from '../../src/shared/nexus-api'
import { ImprovementReviewService } from '../../electron/services/improvement-review-service'

const directories: string[] = []

function tempDir(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-review-'))
  directories.push(directory)
  return directory
}

const project: WatchedProject = {
  id: 'project-one',
  name: 'Project One',
  path: 'C:\\external-project-that-must-not-be-read',
  color: '#000000',
  enabled: true,
  customIgnorePatterns: [],
  notes: '',
  tags: [],
  addedAt: 0,
  lastActivity: null,
  harnessToken: 'token'
}

const database = {
  getEventStats: () => ({
    totalEvents: 0,
    eventsByCategory: {},
    eventsByType: {},
    hotFiles: [],
    eventsPerHour: []
  }),
  getRecentEvents: () => [],
  getGitEvents: () => []
}

afterEach(() => {
  for (const directory of directories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true })
})

describe('ImprovementReviewService', () => {
  it('persists a configuration error only under the Nexus data directory', async () => {
    const dataDir = tempDir()
    const config: NexusConfig = structuredClone(DEFAULT_CONFIG)
    config.ai.apiKey = ''
    const service = new ImprovementReviewService(
      dataDir,
      database as never,
      () => config,
      () => undefined
    )

    const review = await service.refresh(project)

    expect(review.error).toContain('API key')
    expect(
      fs.existsSync(path.join(dataDir, 'ai', 'improvement-reviews', project.id, 'latest.json'))
    ).toBe(true)
    expect(fs.existsSync(project.path)).toBe(false)
  })

  it('keeps annotations and queue state in the stored review, not the project', () => {
    const dataDir = tempDir()
    const service = new ImprovementReviewService(
      dataDir,
      database as never,
      () => structuredClone(DEFAULT_CONFIG),
      () => undefined
    )
    const review: ImprovementReview = {
      projectId: project.id,
      generatedAt: new Date().toISOString(),
      evidenceWindowStart: new Date().toISOString(),
      summary: 'One candidate',
      error: null,
      suggestions: [
        {
          id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
          taskName: 'Improve tests',
          taskDescription: 'Add a regression test.',
          rationale: 'Recent changes lacked coverage.',
          priority: 'medium',
          evidence: ['Two source changes were recorded.'],
          annotation: '',
          draftPreparedAt: null
        }
      ]
    }
    ;(
      service as unknown as {
        storage: { writeImprovementReview: (id: string, value: ImprovementReview) => void }
      }
    ).storage.writeImprovementReview(project.id, review)

    expect(
      service.annotate(project.id, 'aaaaaaaaaaaaaaaaaaaaaaaa', 'Check this after release.')
        .suggestions[0].annotation
    ).toBe('Check this after release.')
    const draft = service.prepareTaskDraft(
      project.id,
      'aaaaaaaaaaaaaaaaaaaaaaaa',
      'Improve tests',
      'Add a regression test.'
    )
    expect(draft.taskName).toBe('Improve tests')
    expect(
      fs.existsSync(
        path.join(dataDir, 'ai', 'task-drafts', project.id, 'aaaaaaaaaaaaaaaaaaaaaaaa.json')
      )
    ).toBe(true)
    expect(fs.existsSync(project.path)).toBe(false)
  })
})
