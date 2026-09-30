import type { AIProvider } from '@shared/nexus-api'

export const CUSTOM_MODEL_VALUE = '__custom_model__'

export type ModelOption = {
  value: string
  label: string
}

const OPENAI_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-5.6-sol', label: 'GPT 5.6 Sol (Responses)' },
  { value: 'gpt-5.6-terra', label: 'GPT 5.6 Terra (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'gpt-5.5', label: 'GPT 5.5 (Responses)' },
  { value: 'gpt-5.4', label: 'GPT 5.4 (Responses)' },
  { value: 'gpt-5.3-codex', label: 'GPT 5.3 Codex (Responses)' },
  { value: 'gpt-5.2', label: 'GPT 5.2 (Responses)' },
  { value: 'gpt-5', label: 'GPT 5 (Responses)' },
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
  { value: 'gpt-4.1', label: 'GPT-4.1' },
  { value: 'gpt-4.1-mini', label: 'GPT-4.1 mini' }
]

const ANTHROPIC_MODEL_OPTIONS: ModelOption[] = [
  { value: 'claude-3-5-sonnet-20240620', label: 'Claude 3.5 Sonnet' },
  { value: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' },
  { value: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet' },
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus 4' }
]

const GOOGLE_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
  { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }
]

const OPEN_CODE_GO_MODEL_OPTIONS: ModelOption[] = [
  { value: 'grok-4.5', label: 'Grok 4.5 (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'muse-spark-1.2-contributor', label: 'Muse Spark 1.2 Contributor (Responses)' },
  { value: 'glm-5.3', label: 'GLM 5.3' },
  { value: 'glm-5.2', label: 'GLM 5.2' },
  { value: 'glm-5.1', label: 'GLM 5.1' },
  { value: 'kimi-k3', label: 'Kimi K3' },
  { value: 'kimi-k2.7-code', label: 'Kimi K2.7 Code' },
  { value: 'kimi-k2.6', label: 'Kimi K2.6' },
  { value: 'kimi-k2.5', label: 'Kimi K2.5' },
  { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { value: 'mimo-v2.5', label: 'MiMo V2.5' },
  { value: 'mimo-v2.5-pro', label: 'MiMo V2.5 Pro' },
  { value: 'mimo-v2-pro', label: 'MiMo V2 Pro' },
  { value: 'mimo-v2-omni', label: 'MiMo V2 Omni' },
  { value: 'glm-5', label: 'GLM 5' },
  { value: 'hy3-preview', label: 'Hy3 Preview' },
  { value: 'hy3', label: 'Hy3' },
  { value: 'minimax-m3', label: 'MiniMax M3 (Messages)' },
  { value: 'minimax-m2.7', label: 'MiniMax M2.7 (Messages)' },
  { value: 'minimax-m2.5', label: 'MiniMax M2.5 (Messages)' },
  { value: 'qwen3.8-max', label: 'Qwen 3.8 Max (Messages)' },
  { value: 'qwen3.7-max', label: 'Qwen 3.7 Max (Messages)' },
  { value: 'qwen3.7-plus', label: 'Qwen 3.7 Plus (Messages)' },
  { value: 'qwen3.6-plus', label: 'Qwen 3.6 Plus (Messages)' },
  { value: 'qwen3.5-plus', label: 'Qwen 3.5 Plus (Messages)' }
]

const OPEN_CODE_ZEN_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-5.6-sol', label: 'GPT 5.6 Sol (Responses)' },
  { value: 'gpt-5.6-terra', label: 'GPT 5.6 Terra (Responses)' },
  { value: 'gpt-5.6-luna', label: 'GPT 5.6 Luna (Responses)' },
  { value: 'gpt-5.5', label: 'GPT 5.5 (Responses)' },
  { value: 'gpt-5.4', label: 'GPT 5.4 (Responses)' },
  { value: 'gpt-5.3-codex', label: 'GPT 5.3 Codex (Responses)' },
  { value: 'gpt-5.2', label: 'GPT 5.2 (Responses)' },
  { value: 'gpt-5', label: 'GPT 5 (Responses)' },
  { value: 'grok-4.6', label: 'Grok 4.6 (Responses)' },
  { value: 'grok-4.5', label: 'Grok 4.5 (Responses)' },
  { value: 'muse-spark-1.2', label: 'Muse Spark 1.2 (Responses)' },
  { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { value: 'glm-5.2', label: 'GLM 5.2' },
  { value: 'glm-5.1', label: 'GLM 5.1' },
  { value: 'kimi-k3', label: 'Kimi K3' },
  { value: 'kimi-k2.7-code', label: 'Kimi K2.7 Code' },
  { value: 'claude-opus-5', label: 'Claude Opus 5 (Messages)' },
  { value: 'claude-opus-4-6', label: 'Claude Opus 4.6 (Messages)' },
  { value: 'claude-sonnet-5', label: 'Claude Sonnet 5 (Messages)' },
  { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Messages)' },
  { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Messages)' },
  { value: 'qwen3.7-max', label: 'Qwen 3.7 Max (Messages)' },
  { value: 'qwen3.7-plus', label: 'Qwen 3.7 Plus (Messages)' },
  { value: 'qwen3.6-plus', label: 'Qwen 3.6 Plus (Messages)' },
  { value: 'qwen3.5-plus', label: 'Qwen 3.5 Plus (Messages)' }
]

const CUSTOM_MODEL_OPTIONS: ModelOption[] = [
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o mini' },
  { value: 'gpt-4.1', label: 'GPT-4.1' }
]

export function getModelOptions(provider: AIProvider, baseUrl: string): ModelOption[] {
  if (provider === 'openai') return OPENAI_MODEL_OPTIONS
  if (provider === 'anthropic') return ANTHROPIC_MODEL_OPTIONS
  if (provider === 'google') return GOOGLE_MODEL_OPTIONS

  const normalizedBaseUrl = normalizeModelBaseUrl(baseUrl)
  if (normalizedBaseUrl === 'https://opencode.ai/zen/go/v1') return OPEN_CODE_GO_MODEL_OPTIONS
  if (normalizedBaseUrl === 'https://opencode.ai/zen/v1') return OPEN_CODE_ZEN_MODEL_OPTIONS
  return CUSTOM_MODEL_OPTIONS
}

export function normalizeModelForPreset(model: string, baseUrl: string): string {
  const normalizedBaseUrl = normalizeModelBaseUrl(baseUrl)
  if (
    normalizedBaseUrl !== 'https://opencode.ai/zen/go/v1' &&
    normalizedBaseUrl !== 'https://opencode.ai/zen/v1'
  ) {
    return model
  }
  return model.replace(/^opencode(?:-go)?\//i, '')
}

function normalizeModelBaseUrl(baseUrl: string): string {
  return baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|responses|messages)$/i, '')
    .toLowerCase()
}

// A refreshed list is remembered per provider + endpoint, so switching provider
// and back does not show one provider's models under another's name. It is a
// per-install convenience: losing it just brings back the built-in presets.
const REFRESHED_MODELS_KEY = 'nexus.ai.refreshedModels'

type RefreshedModelStore = Record<string, ModelOption[]>

function refreshedModelsKey(provider: AIProvider, baseUrl: string): string {
  return `${provider}|${normalizeModelBaseUrl(baseUrl)}`
}

function readRefreshedModelStore(): RefreshedModelStore {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(REFRESHED_MODELS_KEY) ?? '{}')
    return typeof parsed === 'object' && parsed !== null ? (parsed as RefreshedModelStore) : {}
  } catch {
    return {}
  }
}

function writeRefreshedModelStore(store: RefreshedModelStore): void {
  try {
    localStorage.setItem(REFRESHED_MODELS_KEY, JSON.stringify(store))
  } catch {
    // ignore -- the list still applies for this session
  }
}

/** The list last fetched from the provider, or null to fall back to presets. */
export function readRefreshedModelOptions(
  provider: AIProvider,
  baseUrl: string
): ModelOption[] | null {
  const options = readRefreshedModelStore()[refreshedModelsKey(provider, baseUrl)]
  return Array.isArray(options) && options.length > 0 ? options : null
}

/** Pass null to forget the fetched list and return to the built-in presets. */
export function writeRefreshedModelOptions(
  provider: AIProvider,
  baseUrl: string,
  options: ModelOption[] | null
): void {
  const store = readRefreshedModelStore()
  const key = refreshedModelsKey(provider, baseUrl)
  if (options) store[key] = options
  else delete store[key]
  writeRefreshedModelStore(store)
}
