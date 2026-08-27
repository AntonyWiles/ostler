import type { AIProvider } from './ai-types'
import {
  DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT,
  DEFAULT_NEXUS_AI_SYSTEM_PROMPT
} from '../nexus-ai-prompts'
import type { WatchedProject } from './project-types'

// ─── Config Types ───────────────────────────────────────────────────────────

export interface NexusConfig {
  projects: WatchedProject[]
  ai: {
    provider: AIProvider
    apiKey: string
    baseUrl: string
    model: string
    maxTokens: number
    temperature: number
    systemPrompt: string
    agentConversationReportPrompt: string
    /** Scheduled, read-only improvement reviews sourced only from Nexus user data. */
    improvementReviewEnabled: boolean
    improvementReviewIntervalMs: number
  }
  watcher: {
    pollingIntervalMs: number
    ignorePatterns: string[]
    maxFileSize: number
    debounceMs: number
  }
  ui: {
    theme: 'light' | 'dark' | 'system'
    sidebarWidth: number
    refreshIntervalMs: number
    timelineMaxEvents: number
    /** Whether Enter alone sends AI chat messages, or Ctrl/Cmd+Enter is required. */
    sendMessageOn: 'enter' | 'ctrlEnter'
    /** Whether the 0-5 star task rating control is shown on task rows. */
    starRatingsEnabled: boolean
  }
  notifications: {
    enabled: boolean
    onBuildFailure: boolean
    onLargeChangeset: boolean
    onAgentSessionChange: boolean
    largeChangesetThreshold: number
  }
  git: {
    enabled: boolean
    pollIntervalMs: number
    maxCommitsToFetch: number
  }
  harness: {
    enabled: boolean
    pollIntervalMs: number
    reportIntervalMs: number
    staleSessionThresholdMs: number
    reportRetentionDays: number
    /** Loopback-only port the agent-facing harness HTTP API listens on. */
    port: number
    /** Maximum tool calls allowed per embedded session before stopping for human review. */
    maxSessionToolCalls: number
  }
  automationApi: { enabled: boolean; port: number }
}

/** Partial nested configuration update used by the settings UI. */
export type NexusConfigUpdate = {
  projects?: NexusConfig['projects']
  ai?: Partial<NexusConfig['ai']>
  watcher?: Partial<NexusConfig['watcher']>
  ui?: Partial<NexusConfig['ui']>
  notifications?: Partial<NexusConfig['notifications']>
  git?: Partial<NexusConfig['git']>
  harness?: Partial<NexusConfig['harness']>
  automationApi?: Partial<NexusConfig['automationApi']>
}

// ─── Notification Types ─────────────────────────────────────────────────────

export type NotificationType =
  'build_failure' | 'large_changeset' | 'agent_session_start' | 'agent_session_end' | 'info'

export interface NexusNotification {
  id: string
  type: NotificationType
  title: string
  body: string
  projectId: string | null
  timestamp: number
}

// ─── Default Configuration ──────────────────────────────────────────────────

export const DEFAULT_CONFIG: NexusConfig = {
  projects: [],
  ai: {
    provider: 'openai',
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    maxTokens: 4096,
    temperature: 0.7,
    // Off by default: this is the only scheduler that sends anything to an
    // AI provider without the user asking for it, so it is opt-in.
    improvementReviewEnabled: false,
    improvementReviewIntervalMs: 15 * 60 * 1000,
    agentConversationReportPrompt: DEFAULT_AGENT_CONVERSATION_REPORT_PROMPT,
    systemPrompt: DEFAULT_NEXUS_AI_SYSTEM_PROMPT
  },
  watcher: {
    pollingIntervalMs: 2000,
    ignorePatterns: [
      'node_modules/**',
      '.git/**',
      'out/**',
      'dist/**',
      'build/**',
      '.next/**',
      '*.lock',
      'package-lock.json',
      '.agent-harness/history/**',
      '__pycache__/**',
      '.venv/**',
      '*.log'
    ],
    maxFileSize: 10 * 1024 * 1024, // 10MB
    debounceMs: 500
  },
  ui: {
    theme: 'dark',
    sidebarWidth: 240,
    refreshIntervalMs: 2000,
    timelineMaxEvents: 10000,
    sendMessageOn: 'ctrlEnter',
    starRatingsEnabled: true
  },
  notifications: {
    enabled: true,
    onBuildFailure: true,
    onLargeChangeset: true,
    onAgentSessionChange: true,
    largeChangesetThreshold: 20
  },
  git: {
    enabled: true,
    pollIntervalMs: 30000,
    maxCommitsToFetch: 50
  },
  harness: {
    enabled: true,
    pollIntervalMs: 10000,
    reportIntervalMs: 60000,
    staleSessionThresholdMs: 30 * 60 * 1000,
    reportRetentionDays: 30,
    port: 8934,
    maxSessionToolCalls: 50
  },
  automationApi: { enabled: true, port: 8935 }
}
