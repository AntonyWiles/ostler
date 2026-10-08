import { isLoopbackUrl, presetForSettings } from '@shared/ai-presets'
import { isAiConfigured } from '@shared/ai-configured'
import { BRAND } from '@shared/brand'
import type { AIPrivacyStatement, NexusConfig } from '@shared/nexus-api'
import { getRuntimeApiKey } from './runtime-credentials'

/**
 * "What Nexus AI sends" (Settings › AI, P7.1): the one plain statement of what
 * leaves the computer, kept beside the code that builds the context
 * (`ai-context-builder.ts`, the planning and review evidence).
 *
 * `AI_CONTEXT_READERS` lists every read an AI request makes and which line of
 * the statement covers it. `tests/unit/ai-privacy.test.ts` scans the AI code
 * for reads and fails on one that is not listed here, so a new kind of
 * context cannot ship without this page saying so.
 */

export const AI_CONTEXT_KINDS = {
  tasks: {
    label: "The project's tasks",
    detail:
      'Titles, descriptions, checklists, status, priority, labels and dates of the tasks a request is about, and the titles of other tasks so the AI does not repeat them.'
  },
  goals: { label: 'Goals', detail: 'Their titles, outcomes and status.' },
  milestones: {
    label: 'Milestones',
    detail: 'Their names, outcomes, target dates, success criteria and status.'
  },
  library: {
    label: 'Library items set to Always, and items you select',
    detail:
      'Their text, and images when the model can read them (Settings › AI › "Model can read images"). Items set to "When selected" go only when you pick them for a request.'
  },
  activity: {
    label: 'Recent activity',
    detail:
      'Recent commit messages and authors, the names of changed files, and what agents did on tasks (their reports and transcripts), when the project has them.'
  },
  conversation: {
    label: 'Your chat messages',
    detail: 'What you type in a chat, with the earlier messages of that conversation.'
  },
  files: {
    label: 'For software projects, the file list of the linked folder',
    detail: 'File names only, never their contents, and only when planning with "Plan and split".'
  }
} as const

export type AiContextKind = keyof typeof AI_CONTEXT_KINDS

/**
 * Every method an AI request calls to read project data, and the kind of
 * context it becomes. `null` marks a call that reads nothing sent to the
 * model (it stores or looks something up).
 */
export const AI_CONTEXT_READERS: Record<string, AiContextKind | null> = {
  listWorkItems: 'tasks',
  getWorkItem: 'tasks',
  getWorkItemMetrics: 'tasks',
  listGoals: 'goals',
  getGoal: 'goals',
  listMilestones: 'milestones',
  buildLibraryAiContext: 'library',
  aiVisibleItem: 'library',
  getGitEvents: 'activity',
  getRecentEvents: 'activity',
  getEventStats: 'activity',
  getHarnessEvents: 'activity',
  getRecentSessionTranscripts: 'activity',
  getSessionTranscript: 'activity',
  getState: 'activity',
  unexportedControlCommits: 'activity',
  getConversation: 'conversation',
  getRepositoryOutline: 'files',
  // Not context: writes, ids and lookups that never reach the model.
  createConversation: null,
  deleteConversation: null,
  getConversations: null,
  updateConversationMessages: null,
  createWorkItem: null,
  humanActor: null
}

/** What is never sent, whatever the settings. */
export const AI_NEVER_SENT = [
  'Library items set to Human only.',
  'API keys and tokens, including agent tokens.',
  'The contents of files in your project folder.',
  `Anything from a project with "${BRAND.aiName} can read this project" turned off.`
]

export function buildAiPrivacyStatement(config: NexusConfig): AIPrivacyStatement {
  const preset = presetForSettings(config.ai)
  const url = (config.ai.baseUrl || preset.defaultBaseUrl).trim()
  const configured = isAiConfigured({
    ...config.ai,
    hasApiKey: getRuntimeApiKey(config).length > 0
  })
  return {
    canSend: (Object.keys(AI_CONTEXT_KINDS) as AiContextKind[]).map((id) => ({
      id,
      label: AI_CONTEXT_KINDS[id].label,
      detail: AI_CONTEXT_KINDS[id].detail
    })),
    neverSent: [...AI_NEVER_SENT],
    destination: {
      configured,
      providerName: preset.label,
      url,
      local: isLoopbackUrl(url)
    }
  }
}
