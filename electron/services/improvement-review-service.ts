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
import { containsNexusSelfManagement } from './ai-project-boundary'
import { assertDestinationProjectOutput } from './ai-project-boundary'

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
    private readonly onUpdated: (projectId: string) => void,
    private readonly getAdditionalEvidence: (
      project: WatchedProject
    ) => Record<string, unknown> = () => ({}),
    /**
     * Evidence quoting the project's own files. Kept behind a separate
     * callback from `getAdditionalEvidence` so that the timer path cannot
     * reach it by accident: a scheduled review sends the project's activity
     * history, never the contents of its files.
     */
    private readonly getProjectContentEvidence: (
      project: WatchedProject
    ) => Record<string, unknown> = () => ({})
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

  /**
   * `trigger` decides both what is sent and when a call is made at all.
   *
   * A `scheduled` review runs unattended, so it is deduplicated against the
   * last one and never quotes the project's files - nothing leaves the machine
   * unless Nexus's own recorded activity actually changed.
   *
   * A `manual` review is a button the user just pressed: it always regenerates
   * and may quote indexed project documents. Because the fingerprint covers
   * only the scheduled evidence, a later scheduled run sees no change and
   * leaves the richer manual review in place rather than overwriting it.
   */
  async refresh(
    project: WatchedProject,
    trigger: 'manual' | 'scheduled' = 'manual'
  ): Promise<ImprovementReview> {
    if (this.running.has(project.id)) throw new Error('An improvement review is already running')
    this.running.add(project.id)
    try {
      const previous = this.getReview(project.id)
      const evidence = this.buildEvidence(project)
      const evidenceFingerprint = this.fingerprint(evidence.snapshot)
      if (
        trigger === 'scheduled' &&
        previous?.evidenceFingerprint === evidenceFingerprint &&
        !previous.error
      ) {
        return previous
      }
      const review = await this.generate(project, evidence, evidenceFingerprint, previous, trigger)
      if (previous && this.reviewFingerprint(previous) === this.reviewFingerprint(review)) {
        return previous
      }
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
    assertDestinationProjectOutput(suggestion)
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
    assertDestinationProjectOutput(suggestion)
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
      await this.refresh(project, 'scheduled')
    } catch (error) {
      console.error(`[ImprovementReviewService] Review failed for ${project.id}:`, error)
    }
  }

  private buildEvidence(project: WatchedProject): {
    snapshot: Record<string, unknown>
    latestAt: string | null
    meaningfulEventCount: number
    ignoredSmallEventCount: number
  } {
    const windowStart = Date.now() - REVIEW_WINDOW_MS
    const events = this.database.getRecentEvents({
      projectId: project.id,
      since: windowStart,
      limit: 100
    })
    const latestByPath = new Map<string, (typeof events)[number]>()
    let ignoredSmallEventCount = 0
    for (const event of events) {
      const prior = latestByPath.get(event.relativePath)
      if (
        event.type === 'change' &&
        prior?.sizeBytes != null &&
        event.sizeBytes != null &&
        Math.abs(event.sizeBytes - prior.sizeBytes) < 64
      ) {
        ignoredSmallEventCount++
        continue
      }
      latestByPath.set(event.relativePath, event)
    }
    const meaningfulEvents = [...latestByPath.values()].map(
      ({ type, relativePath, category, sizeBytes }) => ({ type, relativePath, category, sizeBytes })
    )
    const gitEvents = this.database.getGitEvents(project.id, 20)
    const sourceTimes = events
      .map((event) => event.timestamp)
      .concat(gitEvents.map((event) => Date.parse(event.date) || 0))
    return {
      snapshot: {
        projectName: project.name,
        eventStats: this.database.getEventStats(project.id, REVIEW_WINDOW_MS),
        meaningfulEvents,
        recentGitEvents: gitEvents.map(
          ({ hash, message, author, date, filesChanged, insertions, deletions }) => ({
            hash,
            message,
            author,
            date,
            filesChanged,
            insertions,
            deletions
          })
        ),
        ...this.getAdditionalEvidence(project)
      },
      latestAt: sourceTimes.length ? new Date(Math.max(...sourceTimes)).toISOString() : null,
      meaningfulEventCount: meaningfulEvents.length,
      ignoredSmallEventCount
    }
  }

  private async generate(
    project: WatchedProject,
    evidenceState: ReturnType<ImprovementReviewService['buildEvidence']>,
    evidenceFingerprint: string,
    previous: ImprovementReview | null,
    trigger: 'manual' | 'scheduled'
  ): Promise<ImprovementReview> {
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
      ...evidenceState.snapshot,
      // Only ever on the manual path - see refresh().
      ...(trigger === 'manual' ? this.getProjectContentEvidence(project) : {}),
      windowStart: windowStart.toISOString(),
      generatedAt: now.toISOString(),
      previousReview: previous
        ? {
            generatedAt: previous.generatedAt,
            summary: previous.summary,
            suggestions: previous.suggestions.map(
              ({ taskName, taskDescription, rationale, priority }) => ({
                taskName,
                taskDescription,
                rationale,
                priority
              })
            )
          }
        : null
    }

    const prompt = [
      'You are Nexus Improvement Review. Produce advisory project-improvement candidates.',
      'Use only the supplied historical Nexus evidence. Do not claim to inspect files, execute commands, or make changes.',
      'Nexus is only the reporting tool. Never suggest work on Nexus itself, its dashboard, planning/knowledge UI, agent sessions, harness, tokens, queues, routes, or internal controls.',
      'Return JSON only, with this exact shape:',
      '{"summary":"string","suggestions":[{"taskName":"string","taskDescription":"string","rationale":"string","priority":"low|medium|high","evidence":["string"]}]}',
      'Return at most five suggestions. If the evidence is insufficient, return an empty suggestions array.',
      'Compare the evidence with previousReview. Preserve still-valid conclusions. Only make materially different suggestions when changed evidence justifies them.',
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
      const review = this.parseReview(project.id, now, windowStart, response)
      review.evidenceFingerprint = evidenceFingerprint
      review.sourceLatestAt = evidenceState.latestAt
      review.previousGeneratedAt = previous?.generatedAt ?? null
      review.changeSummary = `${evidenceState.meaningfulEventCount} meaningful file records; ${evidenceState.ignoredSmallEventCount} small changes ignored; planning, Git, and execution state compared${trigger === 'manual' ? '; indexed project documents included' : ''}.`
      review.outputComparison = previous
        ? this.reviewSimilarity(previous, review) < 0.35
          ? 'major-update'
          : 'minor-update'
        : 'first-generation'
      return review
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
      if (containsNexusSelfManagement({ taskName, taskDescription, rationale, evidence })) continue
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

  private fingerprint(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex')
  }

  private reviewFingerprint(review: ImprovementReview): string {
    return this.fingerprint({
      summary: review.summary,
      suggestions: review.suggestions.map(
        ({ taskName, taskDescription, rationale, priority, evidence }) => ({
          taskName,
          taskDescription,
          rationale,
          priority,
          evidence
        })
      )
    })
  }

  private reviewSimilarity(left: ImprovementReview, right: ImprovementReview): number {
    const words = (review: ImprovementReview) =>
      new Set(
        `${review.summary} ${review.suggestions.map((item) => `${item.taskName} ${item.taskDescription} ${item.rationale}`).join(' ')}`
          .toLowerCase()
          .match(/[a-z0-9]{3,}/g) ?? []
      )
    const leftWords = words(left)
    const rightWords = words(right)
    const union = new Set([...leftWords, ...rightWords])
    if (!union.size) return 1
    let intersection = 0
    for (const word of leftWords) if (rightWords.has(word)) intersection++
    return intersection / union.size
  }
}
