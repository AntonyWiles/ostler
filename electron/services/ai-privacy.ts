import { isLoopbackUrl, presetForSettings } from '@shared/ai-presets'
import { isAiConfigured } from '@shared/ai-configured'
import { BRAND } from '@shared/brand'
import type { AIPrivacyStatement, NexusConfig } from '@shared/nexus-api'
import { getRuntimeApiKey } from './runtime-credentials'
import { t } from '@shared/i18n'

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
    get label() {
      return t('settings:aiPrivacy.projectsTasks')
    },
    get detail() {
      return t('settings:aiPrivacy.titlesDescriptionsChecklistsStatus')
    }
  },
  goals: {
    get label() {
      return t('settings:aiPrivacy.goals')
    },
    get detail() {
      return t('settings:aiPrivacy.theirTitlesOutcomesStatus')
    }
  },
  milestones: {
    get label() {
      return t('settings:aiPrivacy.milestones')
    },
    get detail() {
      return t('settings:aiPrivacy.theirNamesOutcomesTarget')
    }
  },
  library: {
    get label() {
      return t('settings:aiPrivacy.libraryItemsSetAlways')
    },
    get detail() {
      return t('settings:aiPrivacy.theirTextImagesWhen')
    }
  },
  activity: {
    get label() {
      return t('settings:aiPrivacy.recentActivity')
    },
    get detail() {
      return t('settings:aiPrivacy.recentCommitMessagesAuthors')
    }
  },
  conversation: {
    get label() {
      return t('settings:aiPrivacy.chatMessages')
    },
    get detail() {
      return t('settings:aiPrivacy.whatTypeChatEarlier')
    }
  },
  files: {
    get label() {
      return t('settings:aiPrivacy.softwareProjectsFileList')
    },
    get detail() {
      return t('settings:aiPrivacy.fileNamesOnlyNever')
    }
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

/** What is never sent, whatever the settings, in the interface language. */
export function aiNeverSent(): string[] {
  return [
    t('settings:aiPrivacy.neverSent.humanOnly'),
    t('settings:aiPrivacy.neverSent.keys'),
    t('settings:aiPrivacy.neverSent.fileContents'),
    t('settings:aiPrivacy.neverSent.projectsOff')
  ]
}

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
    neverSent: aiNeverSent(),
    destination: {
      configured,
      providerName: preset.label,
      url,
      local: isLoopbackUrl(url)
    }
  }
}
