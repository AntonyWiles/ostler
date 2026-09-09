import { createHash, randomUUID } from 'node:crypto'
import type {
  AIDecisionDraft,
  AIMasterPlanDraft,
  AIMilestoneAdvisory,
  AIMilestoneRecommendation,
  AINextTasksDraft,
  AINextTasksEvidenceSummary,
  AIPlanningDraft,
  AIPlanningSuggestion,
  AIPlanTaskNode,
  AIProjectBrief,
  AIProjectBriefAction,
  AITaskSplitDraft,
  AIWorkItemImprovement,
  NexusConfig,
  PlanningGoal,
  PlanningPriority,
  PlanningVerificationStatus,
  PlanningWorkItem,
  TaskStatusReviewDraft,
  TaskStatusReviewItem
} from '@shared/nexus-api'
import {
  buildDecisionDraftUserPrompt,
  buildGoalBreakdownUserPrompt,
  buildKnowledgeRewriteUserPrompt,
  buildMasterPlanUserPrompt,
  buildMilestoneAdvisoryUserPrompt,
  buildNextTasksUserPrompt,
  buildProjectBriefUserPrompt,
  buildRecommendationRevisionUserPrompt,
  buildTaskSplitUserPrompt,
  buildTaskStatusReviewUserPrompt,
  buildWorkItemImprovementUserPrompt,
  NEXUS_AI_COORDINATION_SYSTEM_PROMPT,
  NEXUS_AI_KNOWLEDGE_REWRITE_SYSTEM_PROMPT,
  NEXUS_AI_PLANNING_SYSTEM_PROMPT,
  NEXUS_AI_RECOMMENDATION_REVISION_SYSTEM_PROMPT,
  NEXUS_AI_REVIEW_ONLY_SYSTEM_PROMPT
} from '@shared/nexus-api'
import { createProvider } from './ai-provider'
import { AIStorageService } from './ai-storage-service'
import { getRuntimeApiKey } from './runtime-credentials'
import { assertDestinationProjectOutput } from './ai-project-boundary'

function extractJsonObject(response: string): string {
  const stripped = response
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) return stripped
  return stripped.slice(start, end + 1)
}

/**
 * Stable hash of the evidence an advisory was built from, so a card can tell
 * "reviewed and nothing has changed" from "reviewed, but the work has moved on".
 */
export function milestoneEvidenceFingerprint(evidence: unknown): string {
  return createHash('sha256').update(JSON.stringify(evidence)).digest('hex').slice(0, 32)
}

/**
 * A response that stops mid-object is a truncated answer, not a malformed one —
 * almost always the model hitting its output-token ceiling. Say so, because the
 * fix (raise Max tokens in AI settings) is nothing like the fix for bad JSON.
 */
function looksTruncated(json: string): boolean {
  if (!json.startsWith('{')) return false
  let depth = 0
  let inString = false
  let escaped = false
  for (const char of json) {
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{' || char === '[') depth += 1
    else if (char === '}' || char === ']') depth -= 1
  }
  return inString || depth > 0
}

function parseDraft(response: string, kind: string): Record<string, unknown> {
  const json = extractJsonObject(response)
  try {
    return JSON.parse(json) as Record<string, unknown>
  } catch {
    if (looksTruncated(json)) {
      throw new Error(
        `The AI's ${kind} was cut off before it finished. Raise "Max tokens" in AI settings and try again.`
      )
    }
    throw new Error(`AI returned an invalid ${kind}`)
  }
}

function planningPriority(value: unknown): PlanningPriority {
  return value === 'low' || value === 'high' || value === 'critical' ? value : 'medium'
}

/** Structured advisory planning only; deliberately has no harness dependency. */
export class AIPlanningService {
  private readonly storage: AIStorageService

  constructor(
    dataDir: string,
    private readonly getConfig: () => NexusConfig
  ) {
    this.storage = new AIStorageService(dataDir)
  }

  async breakDownGoal(
    projectId: string,
    projectName: string,
    goal: PlanningGoal,
    existingItems: PlanningWorkItem[]
  ): Promise<AIPlanningDraft> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const provider = createProvider(
      config.ai.provider,
      config.ai.baseUrl || '',
      apiKey,
      config.ai.model || 'gpt-4o'
    )
    const evidence = {
      projectName,
      goal: { title: goal.title, outcome: goal.outcome },
      existingWork: existingItems.slice(0, 50).map((item) => ({
        title: item.title,
        status: item.status,
        priority: item.priority
      }))
    }
    const prompt = buildGoalBreakdownUserPrompt(evidence)
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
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
    const draft = this.parse(
      projectId,
      goal.id,
      config.ai.provider,
      config.ai.model || 'gpt-4o',
      response
    )
    assertDestinationProjectOutput(draft.suggestions)
    this.storage.writePlanningDraft(draft)
    return draft
  }

  getDraft(projectId: string, goalId: string): AIPlanningDraft {
    const draft = this.storage.readPlanningDraft(projectId, goalId)
    if (!draft || draft.projectId !== projectId || draft.goalId !== goalId) {
      throw new Error('AI planning draft was not found; generate it again')
    }
    return draft
  }

  async generateNextTasks(
    projectId: string,
    projectName: string,
    evidence: Record<string, unknown>,
    evidenceSummary: AINextTasksEvidenceSummary
  ): Promise<AINextTasksDraft> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const prompt = buildNextTasksUserPrompt(projectName, evidence)
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ],
      {
        model,
        maxTokens: config.ai.maxTokens || 4096,
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const draft = this.parseNextTasks(
      randomUUID(),
      projectId,
      config.ai.provider,
      model,
      response,
      evidenceSummary
    )
    assertDestinationProjectOutput(draft.suggestions)
    this.storage.writeNextTasksDraft(draft)
    return draft
  }

  /**
   * Read-only assessment of one milestone. Reviewing is not creating: this
   * never writes planning records, and the advisory it stores is advice for a
   * human, not a queued action.
   */
  async reviewMilestone(
    projectId: string,
    projectName: string,
    milestoneId: string,
    milestoneName: string,
    evidence: Record<string, unknown>
  ): Promise<AIMilestoneAdvisory> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const prompt = buildMilestoneAdvisoryUserPrompt(projectName, milestoneName, evidence)
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_REVIEW_ONLY_SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ],
      {
        model,
        maxTokens: config.ai.maxTokens || 4096,
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const advisory = this.parseMilestoneAdvisory(
      projectId,
      milestoneId,
      config.ai.provider,
      model,
      response,
      milestoneEvidenceFingerprint(evidence)
    )
    this.storage.writeMilestoneAdvisory(advisory)
    return advisory
  }

  getMilestoneAdvisory(projectId: string, milestoneId: string): AIMilestoneAdvisory | null {
    const advisory = this.storage.readMilestoneAdvisory(projectId, milestoneId)
    if (!advisory || advisory.projectId !== projectId || advisory.milestoneId !== milestoneId) {
      return null
    }
    return advisory
  }

  getNextTasksDraft(projectId: string, draftId: string): AINextTasksDraft {
    const draft = this.storage.readNextTasksDraft(projectId, draftId)
    if (!draft || draft.projectId !== projectId || draft.draftId !== draftId) {
      throw new Error('AI next-task draft was not found; generate it again')
    }
    return draft
  }

  getProjectBrief(projectId: string): AIProjectBrief | null {
    const brief = this.storage.readProjectBrief(projectId)
    if (!brief) return null
    return {
      ...brief,
      nextActions: brief.nextActions.map((action, index) => ({
        ...action,
        id: action.id || `legacy-brief-action-${index + 1}`,
        reviewStatus: action.reviewStatus || 'pending',
        reviewNotes: action.reviewNotes || '',
        creation: action.creation || null
      }))
    }
  }

  async regenerateKnowledge(content: string, instruction: string): Promise<string> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    if (!instruction.trim()) throw new Error('Tell Nexus what should change first')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    let response = ''
    for await (const chunk of provider.chat(
      [
        {
          role: 'system',
          content: NEXUS_AI_KNOWLEDGE_REWRITE_SYSTEM_PROMPT
        },
        {
          role: 'user',
          content: buildKnowledgeRewriteUserPrompt(content, instruction)
        }
      ],
      { model, maxTokens: config.ai.maxTokens || 4096, temperature: 0.2, stream: true }
    ))
      response += chunk
    if (!response.trim()) throw new Error('AI returned no revised content')
    return response.trim().slice(0, 120000)
  }

  async generateProjectBrief(
    projectId: string,
    projectName: string,
    evidence: Record<string, unknown>
  ): Promise<AIProjectBrief> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const prompt = buildProjectBriefUserPrompt(projectName, evidence)
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_COORDINATION_SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ],
      {
        model,
        maxTokens: Math.max(config.ai.maxTokens || 0, 8192),
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const json = extractJsonObject(response)
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(json) as Record<string, unknown>
    } catch {
      console.error('AI returned an invalid project brief. Raw response:', response)
      throw new Error('AI returned an invalid project brief')
    }
    if (typeof parsed.headline !== 'string' || typeof parsed.summary !== 'string') {
      throw new Error('AI returned an incomplete project brief')
    }
    const health =
      parsed.health === 'blocked' || parsed.health === 'at-risk' ? parsed.health : 'on-track'
    const nextActions: AIProjectBriefAction[] = Array.isArray(parsed.nextActions)
      ? parsed.nextActions.slice(0, 3).flatMap((value, index) => {
          if (!value || typeof value !== 'object') return []
          const action = value as Record<string, unknown>
          if (typeof action.title !== 'string' || typeof action.rationale !== 'string') return []
          return [
            {
              id: `brief-action-${Date.now()}-${index + 1}`,
              title: action.title.trim().slice(0, 200),
              rationale: action.rationale.trim().slice(0, 1000),
              evidence: this.stringList(action.evidence, 10),
              reviewStatus: 'pending',
              reviewNotes: '',
              creation: null
            }
          ]
        })
      : []
    const brief: AIProjectBrief = {
      schemaVersion: 1,
      promptVersion: 1,
      projectId,
      generatedAt: new Date().toISOString(),
      provider: config.ai.provider,
      model: model.slice(0, 200),
      health,
      headline: parsed.headline.trim().slice(0, 300),
      summary: parsed.summary.trim().slice(0, 3000),
      nextActions: nextActions.filter((action) => action.title && action.rationale),
      risks: this.stringList(parsed.risks, 5),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10)
    }
    assertDestinationProjectOutput({
      headline: brief.headline,
      summary: brief.summary,
      nextActions: brief.nextActions,
      risks: brief.risks
    })
    this.storage.writeProjectBrief(brief)
    return brief
  }

  updateProjectBriefActionReview(
    projectId: string,
    actionId: string,
    reviewStatus: 'approved' | 'rejected',
    reviewNotes: string
  ): AIProjectBrief {
    const brief = this.getProjectBrief(projectId)
    if (!brief) throw new Error('Generate a project brief first')
    const found = brief.nextActions.some((action) => action.id === actionId)
    if (!found) throw new Error('Brief recommendation was not found')
    const updated = {
      ...brief,
      nextActions: brief.nextActions.map((action) =>
        action.id === actionId
          ? { ...action, reviewStatus, reviewNotes: reviewNotes.trim().slice(0, 2000) }
          : action
      )
    }
    this.storage.writeProjectBrief(updated)
    return updated
  }

  recordProjectBriefActionCreation(
    projectId: string,
    actionId: string,
    type: 'goal' | 'milestone' | 'work-item',
    recordId: string
  ): AIProjectBrief {
    const brief = this.getProjectBrief(projectId)
    if (!brief) throw new Error('Generate a project brief first')
    const action = brief.nextActions.find((candidate) => candidate.id === actionId)
    if (!action) throw new Error('Brief recommendation was not found')
    if (action.reviewStatus !== 'approved') throw new Error('Approve the recommendation first')
    if (action.creation) throw new Error('This recommendation has already been created')
    const updated = {
      ...brief,
      nextActions: brief.nextActions.map((candidate) =>
        candidate.id === actionId
          ? { ...candidate, creation: { type, recordId, createdAt: new Date().toISOString() } }
          : candidate
      )
    }
    this.storage.writeProjectBrief(updated)
    return updated
  }

  clearProjectBriefActionCreation(projectId: string, actionId: string): AIProjectBrief {
    const brief = this.getProjectBrief(projectId)
    if (!brief) throw new Error('Generate a project brief first')
    if (!brief.nextActions.some((candidate) => candidate.id === actionId))
      throw new Error('Brief recommendation was not found')
    const updated = {
      ...brief,
      nextActions: brief.nextActions.map((candidate) =>
        candidate.id === actionId ? { ...candidate, creation: null } : candidate
      )
    }
    this.storage.writeProjectBrief(updated)
    return updated
  }

  async regenerateProjectBriefAction(
    projectId: string,
    projectName: string,
    actionId: string,
    reviewNotes: string
  ): Promise<AIProjectBrief> {
    const brief = this.getProjectBrief(projectId)
    if (!brief) throw new Error('Generate a project brief first')
    const action = brief.nextActions.find((candidate) => candidate.id === actionId)
    if (!action) throw new Error('Brief recommendation was not found')
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    let response = ''
    for await (const chunk of provider.chat(
      [
        {
          role: 'system',
          content: NEXUS_AI_RECOMMENDATION_REVISION_SYSTEM_PROMPT
        },
        {
          role: 'user',
          content: buildRecommendationRevisionUserPrompt(
            projectName,
            { title: action.title, rationale: action.rationale, evidence: action.evidence },
            reviewNotes
          )
        }
      ],
      { model, maxTokens: config.ai.maxTokens || 4096, temperature: 0.2, stream: true }
    ))
      response += chunk
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(
        response
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '')
      ) as Record<string, unknown>
    } catch {
      throw new Error('AI returned an invalid recommendation')
    }
    const title = parsed.title
    const rationale = parsed.rationale
    if (typeof title !== 'string' || typeof rationale !== 'string')
      throw new Error('AI returned an incomplete recommendation')
    const updated = {
      ...brief,
      generatedAt: new Date().toISOString(),
      nextActions: brief.nextActions.map((candidate) =>
        candidate.id === actionId
          ? {
              ...candidate,
              title: title.trim().slice(0, 200),
              rationale: rationale.trim().slice(0, 1000),
              evidence: this.stringList(parsed.evidence, 10),
              reviewStatus: 'pending' as const,
              reviewNotes: reviewNotes.trim().slice(0, 2000)
            }
          : candidate
      )
    }
    this.storage.writeProjectBrief(updated)
    return updated
  }

  async improveWorkItem(
    projectId: string,
    projectName: string,
    item: PlanningWorkItem,
    existingItems: PlanningWorkItem[]
  ): Promise<AIWorkItemImprovement> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const prompt = buildWorkItemImprovementUserPrompt(projectName, {
      workItem: {
        title: item.title,
        description: item.description,
        priority: item.priority,
        acceptanceCriteria: item.acceptanceCriteria,
        labels: item.labels
      },
      otherWorkTitles: existingItems
        .filter((candidate) => candidate.id !== item.id)
        .slice(0, 50)
        .map((candidate) => candidate.title)
    })
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ],
      {
        model,
        maxTokens: config.ai.maxTokens || 4096,
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const json = response
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(json) as Record<string, unknown>
    } catch {
      throw new Error('AI returned an invalid work item improvement')
    }
    if (
      typeof parsed.title !== 'string' ||
      typeof parsed.description !== 'string' ||
      typeof parsed.rationale !== 'string'
    ) {
      throw new Error('AI returned an incomplete work item improvement')
    }
    const priority: PlanningPriority =
      parsed.priority === 'low' || parsed.priority === 'high' || parsed.priority === 'critical'
        ? parsed.priority
        : 'medium'
    const draft: AIWorkItemImprovement = {
      schemaVersion: 1,
      promptVersion: 1,
      projectId,
      workItemId: item.id,
      generatedAt: new Date().toISOString(),
      provider: config.ai.provider,
      model: model.slice(0, 200),
      title: parsed.title.trim().slice(0, 200),
      description: parsed.description.trim().slice(0, 8000),
      priority,
      acceptanceCriteria: this.stringList(parsed.acceptanceCriteria, 30),
      rationale: parsed.rationale.trim().slice(0, 1500),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10)
    }
    if (!draft.title || !draft.description) {
      throw new Error('AI returned an incomplete work item improvement')
    }
    assertDestinationProjectOutput(draft)
    this.storage.writeWorkItemImprovement(draft)
    return draft
  }

  async draftDecision(
    projectId: string,
    projectName: string,
    evidence: Record<string, unknown>
  ): Promise<AIDecisionDraft> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const prompt = buildDecisionDraftUserPrompt(projectName, evidence)
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ],
      {
        model,
        maxTokens: config.ai.maxTokens || 4096,
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const draft = this.parseDecisionDraft(
      randomUUID(),
      projectId,
      config.ai.provider,
      model,
      response
    )
    assertDestinationProjectOutput({
      title: draft.title,
      context: draft.context,
      decision: draft.decision,
      alternativesConsidered: draft.alternativesConsidered,
      consequences: draft.consequences,
      rationale: draft.rationale
    })
    this.storage.writeDecisionDraft(draft)
    return draft
  }

  getDecisionDraft(projectId: string, draftId: string): AIDecisionDraft {
    const draft = this.storage.readDecisionDraft(projectId, draftId)
    if (!draft || draft.projectId !== projectId || draft.draftId !== draftId) {
      throw new Error('AI decision draft was not found; generate it again')
    }
    return draft
  }

  /** Step 1 of the guided Agent Plan & Split workflow: the cheapest checkpoint before task generation. */
  async draftMasterPlan(
    projectId: string,
    projectName: string,
    goal: PlanningGoal,
    existingItems: PlanningWorkItem[]
  ): Promise<AIMasterPlanDraft> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const evidence = {
      projectName,
      goal: { title: goal.title, outcome: goal.outcome },
      existingWork: existingItems.slice(0, 50).map((item) => ({
        title: item.title,
        status: item.status,
        priority: item.priority
      }))
    }
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
        { role: 'user', content: buildMasterPlanUserPrompt(evidence) }
      ],
      { model, maxTokens: config.ai.maxTokens || 4096, temperature: 0.2, stream: true }
    )) {
      response += chunk
    }
    const draft = this.parseMasterPlan(
      randomUUID(),
      projectId,
      goal.id,
      config.ai.provider,
      model,
      response
    )
    assertDestinationProjectOutput({ summary: draft.summary, phases: draft.phases })
    this.storage.writeMasterPlanDraft(draft)
    return draft
  }

  /** Store a human-approved revision of a master plan draft over the AI's original. */
  saveMasterPlanDraft(draft: AIMasterPlanDraft): void {
    this.storage.writeMasterPlanDraft(draft)
  }

  getMasterPlanDraft(projectId: string, draftId: string): AIMasterPlanDraft {
    const draft = this.storage.readMasterPlanDraft(projectId, draftId)
    if (!draft || draft.projectId !== projectId || draft.draftId !== draftId) {
      throw new Error('AI master plan draft was not found; generate it again')
    }
    return draft
  }

  /**
   * Step 2 of the guided Agent Plan & Split workflow, one approved phase at a time.
   *
   * A whole-plan split is the largest structured output Nexus asks for, and it
   * reliably overran the model's output ceiling and came back as truncated JSON.
   * Splitting per phase keeps each response small; `alreadyPlanned` carries the
   * codes and titles from earlier phases forward so a phase is not planned blind
   * -- it can avoid repeating earlier scope and can depend on it by code.
   */
  async draftPhaseSplit(
    projectId: string,
    projectName: string,
    goalId: string,
    masterPlanDraftId: string,
    approvedSummary: string,
    approvedRules: string[],
    phase: { code: string; name: string; objective: string },
    alreadyPlanned: { code: string; title: string }[],
    nodeBudget: number
  ): Promise<{ code: string; name: string; tasks: AIPlanTaskNode[] }> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const evidence = {
      projectName,
      summary: approvedSummary,
      nonNegotiableRules: approvedRules,
      phases: [phase],
      alreadyPlanned
    }
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_PLANNING_SYSTEM_PROMPT },
        { role: 'user', content: buildTaskSplitUserPrompt(evidence, nodeBudget) }
      ],
      {
        model,
        maxTokens: Math.max(config.ai.maxTokens || 0, 8192),
        temperature: 0.2,
        stream: true
      }
    )) {
      response += chunk
    }
    const parsed = this.parseTaskSplit(
      randomUUID(),
      projectId,
      goalId,
      masterPlanDraftId,
      [phase],
      config.ai.provider,
      model,
      [response]
    )
    const result = parsed.phases[0]
    assertDestinationProjectOutput({ phases: [{ code: result.code, name: result.name }] })
    return result
  }

  /** Assembles the completed per-phase results into one stored draft. */
  finishTaskSplit(
    projectId: string,
    goalId: string,
    masterPlanDraftId: string,
    phases: { code: string; name: string; tasks: AIPlanTaskNode[] }[]
  ): AITaskSplitDraft {
    if (phases.length === 0) throw new Error('No phases were split')
    const config = this.getConfig()
    const draft: AITaskSplitDraft = {
      schemaVersion: 1,
      promptVersion: 1,
      draftId: randomUUID(),
      projectId,
      goalId,
      masterPlanDraftId,
      generatedAt: new Date().toISOString(),
      provider: config.ai.provider,
      model: (config.ai.model || 'gpt-4o').slice(0, 200),
      phases
    }
    assertDestinationProjectOutput({
      phases: draft.phases.map((phase) => ({ code: phase.code, name: phase.name }))
    })
    this.storage.writeTaskSplitDraft(draft)
    return draft
  }

  getTaskSplitDraft(projectId: string, draftId: string): AITaskSplitDraft {
    const draft = this.storage.readTaskSplitDraft(projectId, draftId)
    if (!draft || draft.projectId !== projectId || draft.draftId !== draftId) {
      throw new Error('AI task split draft was not found; generate it again')
    }
    return draft
  }

  /**
   * The second, architecturally isolated read-only auditor session. It has no
   * write-capable tool access and no code path back into planning state — the
   * only output is a draft a human may later accept via ACCEPT_TASK_STATUS_REVIEW.
   */
  async reviewTaskStatus(
    projectId: string,
    items: {
      workItemId: string
      title: string
      status: string
      verificationStatus: string
      sessionEvidence: string
      blockers: string[]
    }[]
  ): Promise<TaskStatusReviewDraft> {
    const config = this.getConfig()
    const apiKey = getRuntimeApiKey(config)
    if (!config.ai.provider || !apiKey) throw new Error('AI provider or API key is not configured')
    if (items.length === 0) throw new Error('Select at least one work item to review')
    const model = config.ai.model || 'gpt-4o'
    const provider = createProvider(config.ai.provider, config.ai.baseUrl || '', apiKey, model)
    const evidence = items.slice(0, 20).map((item) => ({
      workItemId: item.workItemId,
      title: item.title,
      claimedStatus: item.status,
      currentVerificationStatus: item.verificationStatus,
      sessionEvidence: item.sessionEvidence.slice(0, 8000),
      blockers: item.blockers.slice(0, 10)
    }))
    let response = ''
    for await (const chunk of provider.chat(
      [
        { role: 'system', content: NEXUS_AI_REVIEW_ONLY_SYSTEM_PROMPT },
        { role: 'user', content: buildTaskStatusReviewUserPrompt(evidence) }
      ],
      { model, maxTokens: config.ai.maxTokens || 4096, temperature: 0.1, stream: true }
    )) {
      response += chunk
    }
    const draft = this.parseTaskStatusReview(
      randomUUID(),
      projectId,
      config.ai.provider,
      model,
      response,
      items.map((item) => item.workItemId)
    )
    this.storage.writeTaskStatusReviewDraft(draft)
    return draft
  }

  getTaskStatusReviewDraft(projectId: string, draftId: string): TaskStatusReviewDraft {
    const draft = this.storage.readTaskStatusReviewDraft(projectId, draftId)
    if (!draft || draft.projectId !== projectId || draft.draftId !== draftId) {
      throw new Error('AI task status review draft was not found; generate it again')
    }
    return draft
  }

  private parse(
    projectId: string,
    goalId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string
  ): AIPlanningDraft {
    const parsed = parseDraft(response, 'planning draft') as {
      summary?: unknown
      assumptions?: unknown
      warnings?: unknown
      suggestions?: unknown
    }
    if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.suggestions)) {
      throw new Error('AI returned an incomplete planning draft')
    }
    const suggestions: AIPlanningSuggestion[] = parsed.suggestions
      .slice(0, 8)
      .flatMap((value) => {
        if (!value || typeof value !== 'object') return []
        const item = value as Record<string, unknown>
        if (typeof item.title !== 'string' || typeof item.description !== 'string') return []
        const priority = planningPriority(item.priority)
        const acceptanceCriteria = Array.isArray(item.acceptanceCriteria)
          ? item.acceptanceCriteria
              .filter((entry): entry is string => typeof entry === 'string')
              .slice(0, 20)
          : []
        const evidence = Array.isArray(item.evidence)
          ? item.evidence.filter((entry): entry is string => typeof entry === 'string').slice(0, 10)
          : []
        return [
          {
            title: item.title.trim().slice(0, 200),
            description: item.description.trim().slice(0, 8000),
            priority,
            acceptanceCriteria: acceptanceCriteria.map((entry) => entry.trim().slice(0, 500)),
            rationale:
              typeof item.rationale === 'string' ? item.rationale.trim().slice(0, 1000) : '',
            evidence: evidence.map((entry) => entry.trim().slice(0, 500)).filter(Boolean)
          }
        ]
      })
      .filter((item) => item.title && item.description)
    return {
      schemaVersion: 1,
      promptVersion: 1,
      projectId,
      goalId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      summary: parsed.summary.trim().slice(0, 2000),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10),
      suggestions
    }
  }

  private parseMilestoneAdvisory(
    projectId: string,
    milestoneId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string,
    evidenceFingerprint: string
  ): AIMilestoneAdvisory {
    const parsed = parseDraft(response, 'milestone advisory') as {
      health?: unknown
      headline?: unknown
      summary?: unknown
      recommendations?: unknown
      risks?: unknown
      assumptions?: unknown
      warnings?: unknown
    }
    if (typeof parsed.headline !== 'string' || typeof parsed.summary !== 'string') {
      throw new Error('AI returned an incomplete milestone advisory')
    }
    const health =
      parsed.health === 'blocked' || parsed.health === 'at-risk' ? parsed.health : 'on-track'
    // An empty list is a legitimate verdict here, unlike the next-task draft
    // which must always return five. Nothing is padded to fill the card.
    const recommendations: AIMilestoneRecommendation[] = Array.isArray(parsed.recommendations)
      ? parsed.recommendations.slice(0, 3).flatMap((value) => {
          if (!value || typeof value !== 'object') return []
          const item = value as Record<string, unknown>
          if (typeof item.title !== 'string' || typeof item.rationale !== 'string') return []
          const title = item.title.trim().slice(0, 200)
          const rationale = item.rationale.trim().slice(0, 2000)
          if (!title || !rationale) return []
          return [{ title, rationale, evidence: this.stringList(item.evidence, 10) }]
        })
      : []
    return {
      schemaVersion: 1,
      promptVersion: 1,
      projectId,
      milestoneId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      health,
      headline: parsed.headline.trim().slice(0, 300),
      summary: parsed.summary.trim().slice(0, 4000),
      recommendations,
      risks: this.stringList(parsed.risks, 5),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10),
      evidenceFingerprint
    }
  }

  private parseNextTasks(
    draftId: string,
    projectId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string,
    evidenceSummary: AINextTasksEvidenceSummary
  ): AINextTasksDraft {
    const parsed = parseDraft(response, 'next-task draft') as {
      summary?: unknown
      assumptions?: unknown
      warnings?: unknown
      suggestions?: unknown
    }
    if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.suggestions)) {
      throw new Error('AI returned an incomplete next-task draft')
    }
    const suggestions: AIPlanningSuggestion[] = parsed.suggestions
      .slice(0, 6)
      .flatMap((value) => {
        if (!value || typeof value !== 'object') return []
        const item = value as Record<string, unknown>
        if (typeof item.title !== 'string' || typeof item.description !== 'string') return []
        const priority = planningPriority(item.priority)
        return [
          {
            title: item.title.trim().slice(0, 200),
            description: item.description.trim().slice(0, 8000),
            priority,
            acceptanceCriteria: this.stringList(item.acceptanceCriteria, 20),
            rationale:
              typeof item.rationale === 'string' ? item.rationale.trim().slice(0, 1000) : '',
            evidence: this.stringList(item.evidence, 10)
          }
        ]
      })
      .filter(
        (item) =>
          item.title &&
          item.description &&
          item.acceptanceCriteria.length > 0 &&
          item.evidence.length > 0
      )
    if (suggestions.length !== 5 || parsed.suggestions.length !== 5) {
      throw new Error('AI must return exactly five valid next tasks; generate the draft again')
    }
    return {
      schemaVersion: 1,
      promptVersion: 1,
      draftId,
      projectId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      summary: parsed.summary.trim().slice(0, 2000),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10),
      evidenceSummary,
      suggestions
    }
  }

  private parseDecisionDraft(
    draftId: string,
    projectId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string
  ): AIDecisionDraft {
    const parsed = parseDraft(response, 'decision draft')
    if (typeof parsed.title !== 'string' || typeof parsed.decision !== 'string') {
      throw new Error('AI returned an incomplete decision draft')
    }
    const title = parsed.title.trim().slice(0, 200)
    const decision = parsed.decision.trim().slice(0, 8000)
    if (!title || !decision) {
      throw new Error('AI returned an incomplete decision draft')
    }
    const context = typeof parsed.context === 'string' ? parsed.context.trim().slice(0, 8000) : ''
    const alternativesConsidered =
      typeof parsed.alternativesConsidered === 'string'
        ? parsed.alternativesConsidered.trim().slice(0, 8000)
        : Array.isArray(parsed.alternativesConsidered)
          ? parsed.alternativesConsidered
              .filter((entry): entry is string => typeof entry === 'string')
              .map((entry) => entry.trim())
              .join('\n\n')
              .slice(0, 8000)
          : ''
    const consequences =
      typeof parsed.consequences === 'string' ? parsed.consequences.trim().slice(0, 8000) : ''
    const date =
      typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
        ? parsed.date
        : new Date().toISOString().slice(0, 10)
    const linkedWorkItemIds = Array.isArray(parsed.linkedWorkItemIds)
      ? parsed.linkedWorkItemIds
          .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
          .map((id) => id.trim())
          .slice(0, 50)
      : []
    const rationale =
      typeof parsed.rationale === 'string' ? parsed.rationale.trim().slice(0, 1500) : ''

    return {
      schemaVersion: 1,
      promptVersion: 1,
      draftId,
      projectId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      title,
      context,
      decision,
      alternativesConsidered,
      consequences,
      date,
      linkedWorkItemIds,
      rationale,
      evidence: this.stringList(parsed.evidence, 10),
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10)
    }
  }

  private parseMasterPlan(
    draftId: string,
    projectId: string,
    goalId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string
  ): AIMasterPlanDraft {
    const parsed = parseDraft(response, 'master plan') as {
      summary?: unknown
      auditFindings?: unknown
      nonNegotiableRules?: unknown
      phases?: unknown
      assumptions?: unknown
      warnings?: unknown
    }
    if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.phases)) {
      throw new Error('AI returned an incomplete master plan')
    }
    const letters = 'ABCDEFGH'
    const phases = parsed.phases
      .slice(0, 8)
      .flatMap((value, index) => {
        if (!value || typeof value !== 'object') return []
        const phase = value as Record<string, unknown>
        if (typeof phase.name !== 'string' || typeof phase.objective !== 'string') return []
        return [
          {
            code: letters[index] ?? String(index + 1),
            name: phase.name.trim().slice(0, 160),
            objective: phase.objective.trim().slice(0, 2000)
          }
        ]
      })
      .filter((phase) => phase.name && phase.objective)
    if (phases.length === 0) throw new Error('AI returned no usable phases')
    return {
      schemaVersion: 1,
      promptVersion: 1,
      draftId,
      projectId,
      goalId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      summary: parsed.summary.trim().slice(0, 2000),
      auditFindings: this.stringList(parsed.auditFindings, 15),
      nonNegotiableRules: this.stringList(parsed.nonNegotiableRules, 15),
      phases,
      assumptions: this.stringList(parsed.assumptions, 10),
      warnings: this.stringList(parsed.warnings, 10)
    }
  }

  private parseTaskSplit(
    draftId: string,
    projectId: string,
    goalId: string,
    masterPlanDraftId: string,
    approvedPhases: { code: string; name: string; objective: string }[],
    provider: NexusConfig['ai']['provider'],
    model: string,
    responses: string[]
  ): AITaskSplitDraft {
    // One response per approved phase; they are merged back into a single draft,
    // sharing the 60-node ceiling so a many-phase plan stays the same size overall.
    const parsedPhases = responses.flatMap((response) => {
      const parsed = parseDraft(response, 'task split') as { phases?: unknown }
      if (!Array.isArray(parsed.phases)) {
        throw new Error('AI returned an incomplete task split')
      }
      return parsed.phases
    })
    const approvedByCode = new Map(approvedPhases.map((phase) => [phase.code, phase]))
    const usedCodes = new Set<string>()
    let totalNodes = 0
    const parseNode = (value: unknown, prefix: string, depth: 1 | 2 | 3): AIPlanTaskNode[] => {
      if (!value || typeof value !== 'object') return []
      const raw = value as Record<string, unknown>
      if (typeof raw.title !== 'string' || typeof raw.task !== 'string') return []
      totalNodes += 1
      if (totalNodes > 60) return []
      const priority = planningPriority(raw.priority)
      const subtasksRaw = Array.isArray(raw.subtasks) ? raw.subtasks : []
      const subtasks =
        depth < 3
          ? subtasksRaw
              .slice(0, 5)
              .flatMap((child, index) =>
                parseNode(child, `${prefix}.${index + 1}`, (depth + 1) as 1 | 2 | 3)
              )
          : []
      return [
        {
          code: prefix,
          depth,
          title: raw.title.trim().slice(0, 200),
          context: typeof raw.context === 'string' ? raw.context.trim().slice(0, 4000) : '',
          task: raw.task.trim().slice(0, 4000),
          constraints: this.stringList(raw.constraints, 20),
          acceptanceCriteria: this.stringList(raw.acceptanceCriteria, 20),
          outOfScope: this.stringList(raw.outOfScope, 20),
          reliesOn: this.stringList(raw.reliesOn, 20),
          priority,
          rationale: typeof raw.rationale === 'string' ? raw.rationale.trim().slice(0, 1000) : '',
          evidence: this.stringList(raw.evidence, 10),
          subtasks
        }
      ]
    }
    const phases = parsedPhases
      .flatMap((value, index) => {
        if (!value || typeof value !== 'object') return []
        const phase = value as Record<string, unknown>
        // Each response covers exactly one requested phase, so a missing or
        // mangled code is recoverable from position: dropping the phase would
        // silently lose a whole phase of the plan the human already approved.
        const matched =
          typeof phase.code === 'string' && !usedCodes.has(phase.code)
            ? approvedByCode.get(phase.code)
            : undefined
        const approved =
          matched ??
          (parsedPhases.length === approvedPhases.length ? approvedPhases[index] : undefined)
        // A code already claimed by an earlier response would collide node codes.
        if (!approved || usedCodes.has(approved.code)) return []
        usedCodes.add(approved.code)
        const tasksRaw = Array.isArray(phase.tasks) ? phase.tasks : []
        const tasks = tasksRaw
          .slice(0, 12)
          .flatMap((task, taskIndex) => parseNode(task, `${approved.code}${taskIndex + 1}`, 1))
        return [{ code: approved.code, name: approved.name, tasks }]
      })
      .filter((phase) => phase.tasks.length > 0)
    if (phases.length === 0) throw new Error('AI returned no usable tasks')
    return {
      schemaVersion: 1,
      promptVersion: 1,
      draftId,
      projectId,
      goalId,
      masterPlanDraftId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      phases
    }
  }

  private parseTaskStatusReview(
    draftId: string,
    projectId: string,
    provider: NexusConfig['ai']['provider'],
    model: string,
    response: string,
    expectedWorkItemIds: string[]
  ): TaskStatusReviewDraft {
    const parsed = parseDraft(response, 'task status review') as { items?: unknown }
    if (!Array.isArray(parsed.items)) {
      throw new Error('AI returned an incomplete task status review')
    }
    const expected = new Set(expectedWorkItemIds)
    const verificationStatuses: PlanningVerificationStatus[] = [
      'unverified',
      'pending',
      'passed',
      'failed',
      'needs-rework'
    ]
    // Only the four narrow verification columns can ever be written from this draft; strip
    // anything else the model returns rather than let it flow through to a write path.
    const items: TaskStatusReviewItem[] = parsed.items
      .flatMap((value) => {
        if (!value || typeof value !== 'object') return []
        const raw = value as Record<string, unknown>
        if (typeof raw.workItemId !== 'string' || !expected.has(raw.workItemId)) return []
        const recommendedVerification: PlanningVerificationStatus =
          typeof raw.recommendedVerification === 'string' &&
          verificationStatuses.includes(raw.recommendedVerification as PlanningVerificationStatus)
            ? (raw.recommendedVerification as PlanningVerificationStatus)
            : 'pending'
        const confidence: 'low' | 'medium' | 'high' =
          raw.confidence === 'low' || raw.confidence === 'high' ? raw.confidence : 'medium'
        return [
          {
            workItemId: raw.workItemId,
            claimedStatus:
              typeof raw.claimedStatus === 'string' ? raw.claimedStatus.trim().slice(0, 100) : '',
            evidenceAssessment:
              typeof raw.evidenceAssessment === 'string'
                ? raw.evidenceAssessment.trim().slice(0, 2000)
                : '',
            concerns: this.stringList(raw.concerns, 10),
            recommendedVerification,
            confidence
          }
        ]
      })
      .slice(0, 20)
    return {
      schemaVersion: 1,
      promptVersion: 1,
      draftId,
      projectId,
      generatedAt: new Date().toISOString(),
      provider,
      model: model.slice(0, 200),
      items
    }
  }

  private stringList(value: unknown, limit: number): string[] {
    return Array.isArray(value)
      ? value
          .filter((entry): entry is string => typeof entry === 'string')
          .slice(0, limit)
          .map((entry) => entry.trim().slice(0, 500))
          .filter(Boolean)
      : []
  }
}
