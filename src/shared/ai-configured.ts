import type { RendererConfig } from '@shared/nexus-api'

type AiSettings = Pick<RendererConfig['ai'], 'provider' | 'baseUrl' | 'model' | 'hasApiKey'>

/**
 * Whether Nexus AI is set up: a model is chosen, and either a key is saved or
 * the provider is a keyless local one (a custom endpoint on this computer,
 * such as Ollama or LM Studio). The one rule behind `features.ai` and the
 * status bar, so the two cannot disagree.
 */
export function isAiConfigured(ai: AiSettings): boolean {
  if (!ai.model.trim()) return false
  if (ai.hasApiKey) return true
  return ai.provider === 'custom' && isLoopbackUrl(ai.baseUrl)
}

function isLoopbackUrl(value: string): boolean {
  try {
    const host = new URL(value.trim()).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host)
  } catch {
    return false
  }
}
