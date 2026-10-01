// ─── AI Types ───────────────────────────────────────────────────────────────

export type AIProvider = 'openai' | 'anthropic' | 'google' | 'custom'

/** Settings › AI "Model can read images". */
export type AIVisionSetting = 'auto' | 'on' | 'off'

export const AI_VISION_SETTINGS: readonly AIVisionSetting[] = ['auto', 'on', 'off']

/** Shown when image parts were replaced by text descriptions. */
export const IMAGES_AS_DESCRIPTIONS_WARNING =
  "Images were sent as descriptions: this model can't read images."

const VISION_MODEL_PREFIXES = /^(?:claude-|gpt-4o|gpt-4\.1|gpt-5|o3|o4|gemini-)/i

/**
 * Whether a model id belongs to a family known to read images. Unknown ids
 * are treated as text-only. A routing prefix ("opencode/", "anthropic/") is
 * ignored.
 */
export function modelSupportsVision(model: string): boolean {
  const id = model.trim().split('/').pop() ?? ''
  return VISION_MODEL_PREFIXES.test(id)
}

/** The one rule for whether a request may carry image parts. */
export function visionEnabled(setting: AIVisionSetting | undefined, model: string): boolean {
  if (setting === 'on') return true
  if (setting === 'off') return false
  return modelSupportsVision(model)
}

/** A library item attached to one chat message. Never carries image data. */
export interface AIMessageAttachment {
  libraryItemId: string
  revision: number
}

export interface AIMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: number
  /** Library items attached to this (user) message, by id and revision only. */
  attachments?: AIMessageAttachment[]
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
  /** Set on the final chunk when images were sent as text descriptions. */
  warning?: string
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
