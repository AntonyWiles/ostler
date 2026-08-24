import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_CONFIG,
  type ImprovementReview,
  type NexusConfig,
  type WatchedProject
} from '../../src/shared/nexus-api'
const chat = vi.fn()
vi.mock('../../electron/services/ai-provider', () => ({
  createProvider: () => ({ chat })
}))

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

beforeEach(() => chat.mockReset())

describe('ImprovementReviewService', () => {
  it('does not call AI or rewrite a review when meaningful evidence is unchanged', async () => {
    const dataDir = tempDir()
    const config: NexusConfig = structuredClone(DEFAULT_CONFIG)
    config.ai.provider = 'openai'
    config.ai.apiKey = 'runtime-key'
    chat.mockReturnValue(
      (async function* () {
        yield JSON.stringify({ summary: 'Stable review', suggestions: [] })
      })()
    )
    const service = new ImprovementReviewService(
      dataDir,
      database as never,
      () => config,
      () => undefined
    )

    const first = await service.refresh(project, 'scheduled')
    const second = await service.refresh(project, 'scheduled')

    expect(chat).toHaveBeenCalledTimes(1)
    expect(second.generatedAt).toBe(first.generatedAt)
    expect(second.evidenceFingerprint).toBe(first.evidenceFingerprint)
  })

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

  const reviewingService = (dataDir: string, config: NexusConfig) =>
    new ImprovementReviewService(
      dataDir,
      database as never,
      () => config,
      () => undefined,
      () => ({ planning: { goals: [] } }),
      () => ({ knowledge: [{ relativePath: 'README.md', excerpt: 'SECRET-DOCUMENT-BODY' }] })
    )

  const configuredAI = (): NexusConfig => {
    const config: NexusConfig = structuredClone(DEFAULT_CONFIG)
    config.ai.provider = 'openai'
    config.ai.apiKey = 'runtime-key'
    return config
  }

  const respondOnce = (summary = 'Review') =>
    chat.mockReturnValue(
      (async function* () {
        yield JSON.stringify({ summary, suggestions: [] })
      })()
    )

  /** The evidence JSON the provider was actually sent on call `index`. */
  const promptFor = (index: number) => String(chat.mock.calls[index][0][1].content)

  it('never sends project file excerpts on a scheduled review', async () => {
    respondOnce()
    const service = reviewingService(tempDir(), configuredAI())

    await service.refresh(project, 'scheduled')

    expect(chat).toHaveBeenCalledTimes(1)
    const prompt = promptFor(0)
    expect(prompt).not.toContain('SECRET-DOCUMENT-BODY')
    expect(prompt).not.toContain('README.md')
    // The rest of the evidence still goes, so the review is still useful.
    expect(prompt).toContain('planning')
  })

  it('sends project file excerpts on a review the user asked for', async () => {
    respondOnce()
    const service = reviewingService(tempDir(), configuredAI())

    await service.refresh(project, 'manual')

    expect(promptFor(0)).toContain('SECRET-DOCUMENT-BODY')
  })

  it('regenerates every time the user asks, even with unchanged evidence', async () => {
    respondOnce()
    const service = reviewingService(tempDir(), configuredAI())

    await service.refresh(project, 'manual')
    respondOnce()
    await service.refresh(project, 'manual')

    // A refresh button that silently does nothing would be worse than the
    // extra call - the user is asking for a fresh look at the documents.
    expect(chat).toHaveBeenCalledTimes(2)
  })

  it('leaves a manual review in place when the scheduler next runs unchanged', async () => {
    respondOnce('Manual review with documents')
    const service = reviewingService(tempDir(), configuredAI())
    const manual = await service.refresh(project, 'manual')

    const afterSchedule = await service.refresh(project, 'scheduled')

    // The fingerprint covers only the scheduled evidence, so an unattended
    // run sees no change and does not overwrite the richer manual review.
    expect(chat).toHaveBeenCalledTimes(1)
    expect(afterSchedule.summary).toBe('Manual review with documents')
    expect(afterSchedule.generatedAt).toBe(manual.generatedAt)
  })

  it('does not schedule anything while improvement reviews are disabled', async () => {
    vi.useFakeTimers()
    try {
      respondOnce()
      const config = configuredAI()
      expect(config.ai.improvementReviewEnabled).toBe(false)
      const service = reviewingService(tempDir(), config)

      service.start([project])
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000)

      expect(chat).not.toHaveBeenCalled()
      service.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('schedules reviews once the user opts in', async () => {
    vi.useFakeTimers()
    try {
      respondOnce()
      const config = configuredAI()
      config.ai.improvementReviewEnabled = true
      const service = reviewingService(tempDir(), config)

      service.start([project])
      await vi.advanceTimersByTimeAsync(config.ai.improvementReviewIntervalMs + 1000)

      expect(chat).toHaveBeenCalledTimes(1)
      expect(promptFor(0)).not.toContain('SECRET-DOCUMENT-BODY')
      service.stop()
    } finally {
      vi.useRealTimers()
    }
  })
})
