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

/** Whether automatic AI activity is held off after an emergency stop. */
export interface AIHaltState {
  halted: boolean
  /** Embedded agent sessions the stop ended; only set by the stop itself. */
  stoppedSessions?: number
}

/** One model the configured provider reports as available to the current key. */
export interface AIModelInfo {
  id: string
  label: string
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
