import { t } from '../i18n'
// ─── AI Types ───────────────────────────────────────────────────────────────

export type AIProvider = 'openai' | 'anthropic' | 'google' | 'custom'

/** Settings › AI "Model can read images". */
export type AIVisionSetting = 'auto' | 'on' | 'off'

export const AI_VISION_SETTINGS: readonly AIVisionSetting[] = ['auto', 'on', 'off']

/** Shown when image parts were replaced by text descriptions, in the interface language. */
export function imagesAsDescriptionsWarning(): string {
  return t('ai:imagesAsDescriptions')
}

/**
 * The one rule for whether a request may carry image parts. "auto" sends
 * them and lets the provider decide: a model that refuses images gets the
 * request retried with descriptions (see chatWithImageFallback), so no model
 * name list is needed.
 */
export function visionEnabled(setting: AIVisionSetting | undefined): boolean {
  return setting !== 'off'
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
  /** Model requests waiting for a response; set by getAIHaltState. */
  activeRequests?: number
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

/**
 * A connection being set up in the guided setup, before it is saved: used to
 * list models and test it. The key travels to main only; nothing returns it.
 */
export interface AIConnectionDraft {
  /** An `AI_PRESETS` id; fills in the provider and address when they are left out. */
  presetId?: string
  provider?: AIProvider
  baseUrl?: string
  model?: string
  apiKey?: string
}

/**
 * What "Find it" found at a local provider's default address. Only the two
 * known addresses are ever asked, and only when the person presses the button.
 */
export type LocalAiDetection =
  | { status: 'found'; baseUrl: string; models: AIModelInfo[] }
  | { status: 'not-found'; baseUrl: string; message: string; downloadUrl: string }
  | { status: 'wrong-service'; baseUrl: string; message: string }

/** Settings › AI "What Nexus AI sends", built in main from `ai-privacy.ts`. */
export interface AIPrivacyStatement {
  canSend: { id: string; label: string; detail: string }[]
  neverSent: string[]
  destination: {
    configured: boolean
    providerName: string
    url: string
    /** True when the address is on this computer: nothing leaves it. */
    local: boolean
  }
}

/** A project's Nexus AI settings, and what they come to. */
export interface ProjectAiSettings {
  projectId: string
  /** "Nexus AI can read this project". */
  access: boolean
  /** The project setting: Auto, Software or General. */
  profileSetting: 'auto' | 'software' | 'general'
  /** What Auto (or the override) comes to now: `projectAiProfile`. */
  profile: 'software' | 'general'
}
