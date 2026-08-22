import { createHash } from 'node:crypto'
import type {
  ImprovementReview,
  ImprovementSuggestion,
  ImprovementTaskDraft,
  NexusConfig,
  WatchedProject
} from '@shared/nexus-api'
import { createProvider } from './ai-provider'
import { AIStorageService } from './ai-storage-service'
import type { EventDatabase } from './event-database'
import { getRuntimeApiKey } from './runtime-credentials'

const REVIEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const MIN_REVIEW_INTERVAL_MS = 15 * 60 * 1000

/**
 * Generates advisory task candidates from information Nexus has already
 * persisted. It intentionally has no project-path argument and performs no
 * filesystem reads itself: the only filesystem access is AIStorageService's
 * fixed, containment-checked namespace beneath NEXUS_USER_DATA.
 */
export class ImprovementReviewService {
  private readonly storage: AIStorageService
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private running = new Set<string>()

  constructor(
    dataDir: string,
    private readonly database: EventDatabase,
    private readonly getConfig: () => NexusConfig,
    private readonly onUpdated: (projectId: string) => void
  ) {
    this.storage = new AIStorageService(dataDir)
  }

  start(projects: WatchedProject[]): void {
    this.stop()
    const config = this.getConfig().ai
    if (!config.improvementReviewEnabled) return
    const intervalMs = Math.max(MIN_REVIEW_INTERVAL_MS, config.improvementReviewIntervalMs)
    for (const project of projects) {
      if (!project.enabled) continue
      const timer = setInterval(() => void this.runScheduled(project), intervalMs)
      this.timers.set(project.id, timer)
    }
  }

  stop(): void {
    for (const timer of this.timers.values()) clearInterval(timer)
    this.timers.clear()
  }

  getReview(projectId: string): ImprovementReview | null {
    return this.storage.readImprovementReview(projectId)
  }

  async refresh(project: WatchedProject): Promise<ImprovementReview> {
    if (this.running.has(project.id)) throw new Error('An improvement review is already running')
    this.running.add(project.id)
    try {
      const review = await this.generate(project)
      this.storage.writeImprovementReview(project.id, review)
      this.onUpdated(project.id)
      return review
    } finally {
      this.running.delete(project.id)
    }
  }

  annotate(projectId: string, suggestionId: string, annotation: string): ImprovementReview {
    const review = this.requireReview(projectId)
    const suggestion = review.suggestions.find((candidate) => candidate.id === suggestionId)
    if (!suggestion) throw new Error('Improvement suggestion not found')
    suggestion.annotation = annotation.trim()
    this.storage.writeImprovementReview(projectId, review)
    this.onUpdated(projectId)
    return review
  }

  prepareTaskDraft(
    projectId: string,
    suggestionId: string,
    taskName: string,
    taskDescription: string
  ): ImprovementTaskDraft {
    const review = this.requireReview(projectId)
    const suggestion = review.suggestions.find((candidate) => candidate.id === suggestionId)
    if (!suggestion) throw new Error('Improvement suggestion not found')
    const approvedTaskName = this.shortText(taskName, 140)
    const approvedTaskDescription = this.shortText(taskDescription, 2000)
    if (!approvedTaskName || !approvedTaskDescription) {
      throw new Error('A task draft needs a name and description')
    }
    const preparedAt = new Date().toISOString()
    const draft: ImprovementTaskDraft = {
      projectId,
      suggestionId,
      taskName: approvedTaskName,
      taskDescription: approvedTaskDescription,
      annotation: suggestion.annotation,
      preparedAt
    }
    this.storage.writeImprovementTaskDraft(draft)
    suggestion.draftPreparedAt = preparedAt
    this.storage.writeImprovementReview(projectId, review)
    this.onUpdated(projectId)
    return draft
  }

  private async runScheduled(project: WatchedProject): Promise<void> {
    if (this.running.has(project.id)) return
    try {
      await this.refresh(project)
    } catch (error) {
      console.error(`[ImprovementReviewService] Review failed for ${project.id}:`, error)
    }
  }

  private async generate(project: WatchedProject): Promise<ImprovementReview> {
    const now = new Date()
    const windowStart = new Date(now.getTime() - REVIEW_WINDOW_MS)
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) {
      return this.errorReview(
        project.id,
        now,
        windowStart,
        'AI provider or API key is not configured.'
      )
    }

    const evidence = {
      projectName: project.name,
      windowStart: windowStart.toISOString(),
      generatedAt: now.toISOString(),
      eventStats: this.database.getEventStats(project.id, REVIEW_WINDOW_MS),
      recentWatchEvents: this.database.getRecentEvents({
        projectId: project.id,
        since: windowStart.getTime(),
        limit: 50
      }),
      recentGitEvents: this.database.getGitEvents(project.id, 20)
    }

    const prompt = [
      'You are Nexus Improvement Review. Produce advisory project-improvement candidates.',
      'Use only the supplied historical Nexus evidence. Do not claim to inspect files, execute commands, or make changes.',
      'Return JSON only, with this exact shape:',
      '{"summary":"string","suggestions":[{"taskName":"string","taskDescription":"string","rationale":"string","priority":"low|medium|high","evidence":["string"]}]}',
      'Return at most five suggestions. If the evidence is insufficient, return an empty suggestions array.',
      `Evidence:\n${JSON.stringify(evidence)}`
    ].join('\n\n')

    try {
      const provider = createProvider(
        config.ai.provider,
        config.ai.baseUrl || '',
        apiKey,
        config.ai.model || 'gpt-4o'
      )
      let response = ''
      for await (const chunk of provider.chat(
        [
          { role: 'system', content: 'You are a read-only reporting component.' },
          { role: 'user', content: prompt }
        ],
        {
          model: config.ai.model || 'gpt-4o',
          maxTokens: config.ai.maxTokens || 4096,
          temperature: 0.2,
          stream: true
        }
      )) {
        response += chunk
      }
      return this.parseReview(project.id, now, windowStart, response)
    } catch (error) {
      return this.errorReview(
        project.id,
        now,
        windowStart,
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  private parseReview(
    projectId: string,
    generatedAt: Date,
    windowStart: Date,
    response: string
  ): ImprovementReview {
    const json = response
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
    let parsed: { summary?: unknown; suggestions?: unknown }
    try {
      parsed = JSON.parse(json) as { summary?: unknown; suggestions?: unknown }
    } catch {
      return this.errorReview(
        projectId,
        generatedAt,
        windowStart,
        'AI returned an invalid review format.'
      )
    }
    if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.suggestions)) {
      return this.errorReview(
        projectId,
        generatedAt,
        windowStart,
        'AI returned an incomplete review format.'
      )
    }

    const previous = this.getReview(projectId)
    const oldSuggestions = new Map(previous?.suggestions.map((item) => [item.id, item]) ?? [])
    const suggestions: ImprovementSuggestion[] = []
    for (const candidate of parsed.suggestions.slice(0, 5)) {
      if (!candidate || typeof candidate !== 'object') continue
      const item = candidate as Record<string, unknown>
      const taskName = this.shortText(item.taskName, 140)
      const taskDescription = this.shortText(item.taskDescription, 2000)
      const rationale = this.shortText(item.rationale, 1000)
      const priority =
        item.priority === 'high' || item.priority === 'medium' || item.priority === 'low'
          ? item.priority
          : 'medium'
      const evidence = Array.isArray(item.evidence)
        ? item.evidence
            .filter((value): value is string => typeof value === 'string')
            .map((value) => value.slice(0, 300))
            .slice(0, 6)
        : []
      if (!taskName || !taskDescription || !rationale) continue
      const id = createHash('sha256')
        .update(`${taskName}\n${taskDescription}`)
        .digest('hex')
        .slice(0, 24)
      const old = oldSuggestions.get(id)
      suggestions.push({
        id,
        taskName,
        taskDescription,
        rationale,
        priority,
        evidence,
        annotation: old?.annotation ?? '',
        draftPreparedAt: old?.draftPreparedAt ?? null
      })
    }

    return {
      projectId,
      generatedAt: generatedAt.toISOString(),
      evidenceWindowStart: windowStart.toISOString(),
      summary: parsed.summary.slice(0, 2000),
      suggestions,
      error: null
    }
  }

  private errorReview(
    projectId: string,
    generatedAt: Date,
    windowStart: Date,
    error: string
  ): ImprovementReview {
    return {
      projectId,
      generatedAt: generatedAt.toISOString(),
      evidenceWindowStart: windowStart.toISOString(),
      summary: 'Nexus could not generate an improvement review.',
      suggestions: [],
      error
    }
  }

  private requireReview(projectId: string): ImprovementReview {
    const review = this.getReview(projectId)
    if (!review) throw new Error('No improvement review is available for this project yet')
    return review
  }

  private shortText(value: unknown, maximum: number): string {
    return typeof value === 'string' ? value.trim().slice(0, maximum) : ''
  }
}
