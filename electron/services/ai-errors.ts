import { isLoopbackUrl, presetForSettings } from '@shared/ai-presets'
import type { AIProvider } from '@shared/nexus-api'
import { withErrorDetails } from '@shared/error-details'

/**
 * The one place a failed AI request becomes plain advice (P7.1). Every model
 * call is made through the provider `ai-access.ts` hands out, which passes its
 * failures through here, so chat, planning, reviews and Settings all say the
 * same thing for the same failure. The provider's own words go behind
 * "Details" (`withErrorDetails`).
 */

export interface AiErrorContext {
  provider: AIProvider
  baseUrl: string
}

/** An error already turned into advice: mapping it again would only nest it. */
export class FriendlyAiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FriendlyAiError'
  }
}

/** Our own plain messages that need no mapping. */
const ALREADY_PLAIN = /^Stopped by the emergency stop\.|^The model's answer couldn't be used/

function errorCode(error: unknown): string {
  let current: unknown = error
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string') return code
    current = (current as { cause?: unknown }).cause
  }
  return ''
}

function rawText(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const code = errorCode(error)
  return code && !error.message.includes(code) ? `${error.message} (${code})` : error.message
}

/** Where requests go, as people would write it. */
function displayUrl(context: AiErrorContext): string {
  return (context.baseUrl || presetForSettings(context).defaultBaseUrl).trim().replace(/\/+$/, '')
}

/** The plain advice for a failed AI request, or null when the error is not one we know. */
export function friendlyAiMessage(error: unknown, context: AiErrorContext): string | null {
  const text = rawText(error)
  const code = errorCode(error)
  const url = displayUrl(context)
  const preset = presetForSettings(context)
  const status = /API error: (\d{3})/.exec(text)?.[1]

  if (status === '401' || status === '403') {
    return 'The key was refused. Check it in Settings › AI, or create a new one with the provider.'
  }
  if (status === '404') {
    return /model/i.test(text)
      ? "That model isn't available. Choose another model in Settings › AI."
      : `Nothing at ${url} understands these requests. Check the address in Settings › AI.`
  }
  if (status === '429') {
    return 'The provider is limiting requests right now, or the account is out of credit. Wait a minute and try again, or check your plan with the provider.'
  }
  if (status && status.startsWith('5')) {
    return 'The provider had a problem on its side. Try again in a few minutes.'
  }
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(text)) {
    return preset.kind === 'local'
      ? `Nothing is answering at ${url}. Is ${preset.label} running?`
      : isLoopbackUrl(url)
        ? `Nothing is answering at ${url}. Is the server running?`
        : `Nothing is answering at ${url}. Check the address and your internet connection.`
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || /ENOTFOUND|EAI_AGAIN/.test(text)) {
    return `Couldn't find ${url}. Check the address and your internet connection.`
  }
  if (
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    /did not start responding|stopped sending output|TimeoutError|timed out|aborted due to timeout/i.test(
      text
    )
  ) {
    return preset.kind === 'local'
      ? 'The model took too long to answer. Try again, or pick a smaller model: a large one can be slow on this computer.'
      : 'The provider took too long to answer. Try again, or pick a faster model.'
  }
  if (/fetch failed|ECONNRESET|socket hang up|network/i.test(text)) {
    return `The connection to ${url} failed. Check the address and your internet connection, then try again.`
  }
  return null
}

/** `error` as plain advice with the raw text behind Details, or unchanged when it is not one we know. */
export function toFriendlyAiError(error: unknown, context: AiErrorContext): Error {
  if (error instanceof FriendlyAiError) return error
  const raw = rawText(error)
  if (ALREADY_PLAIN.test(raw)) return error instanceof Error ? error : new Error(raw)
  const message = friendlyAiMessage(error, context)
  if (!message) return error instanceof Error ? error : new Error(raw)
  return new FriendlyAiError(withErrorDetails(message, raw))
}

/** What a draft that cannot be read says, whatever went wrong inside it. */
export const MODEL_ANSWER_UNUSABLE =
  "The model's answer couldn't be used; try again or pick a stronger model."

/** A malformed or incomplete draft, with what was wrong behind Details. */
export function unusableAnswer(detail: string): FriendlyAiError {
  return new FriendlyAiError(withErrorDetails(MODEL_ANSWER_UNUSABLE, detail))
}
