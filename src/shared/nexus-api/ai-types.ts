// ─── AI Types ───────────────────────────────────────────────────────────────

export type AIProvider = 'openai' | 'anthropic' | 'google' | 'custom'

export interface AIMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
}

export interface AIConversation {
  id: string
  timestamp: number
  projectId: string | null
  title: string
  messages: AIMessage[]
}

export interface AIStreamChunk {
  conversationId: string
  content: string
  done: boolean
}

export interface AIConnectionTest {
  model: string
  responseMs: number
}

/** A bounded transcript entry voluntarily supplied by an external harness agent. */
export interface SessionTranscriptEntry {
  role: 'user' | 'assistant' | 'tool' | 'system'
  content: string
  timestamp: string
}

export interface SessionTranscript {
  projectId: string
  sessionId: string
  receivedAt: string
  entries: SessionTranscriptEntry[]
}

/** A human-reviewable task candidate produced from Nexus-owned historical data. */
export interface ImprovementSuggestion {
  id: string
  taskName: string
  taskDescription: string
  rationale: string
  priority: 'low' | 'medium' | 'high'
  evidence: string[]
  annotation: string
  /** Timestamp of an AI-owned handoff draft, never a harness task identifier. */
  draftPreparedAt: string | null
}

/** A human-approved task handoff stored exclusively in the AI namespace. */
export interface ImprovementTaskDraft {
  projectId: string
  suggestionId: string
  taskName: string
  taskDescription: string
  annotation: string
  preparedAt: string
}

/** The latest scheduled improvement review for one watched project. */
export interface ImprovementReview {
  projectId: string
  generatedAt: string
  evidenceWindowStart: string
  summary: string
  suggestions: ImprovementSuggestion[]
  error: string | null
  evidenceFingerprint?: string
  sourceLatestAt?: string | null
  previousGeneratedAt?: string | null
  changeSummary?: string
  outputComparison?: 'first-generation' | 'minor-update' | 'major-update' | 'unchanged'
}

// ─── Hermes Agent Types ─────────────────────────────────────────────────────

export interface HermesMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

export interface HermesStreamChunk {
  content: string
  done: boolean
}

export interface HermesStatus {
  reachable: boolean
  model?: string
  version?: string
  error?: string
}

export interface HermesConnectionTest {
  model: string
  responseMs: number
}
