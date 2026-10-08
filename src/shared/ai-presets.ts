import type { AIProvider } from './nexus-api/ai-types'

/**
 * The AI providers the guided setup offers (P7.1, D11), as data. Settings,
 * the setup dialog, local detection in main and the privacy page all read
 * this one list, so a provider is described once.
 */

export type AiPresetKind = 'local' | 'cloud' | 'other'

export const AI_PRESET_IDS = [
  'ollama',
  'lmstudio',
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'other'
] as const
export type AiPresetId = (typeof AI_PRESET_IDS)[number]

export interface AiPreset {
  id: AiPresetId
  label: string
  /** "On this PC" (free, nothing leaves the computer), "Cloud", or "Other". */
  kind: AiPresetKind
  /** The wire protocol Nexus speaks to it. */
  provider: AIProvider
  /** The address used when the person does not type one; '' for Other. */
  defaultBaseUrl: string
  /** Whether a key is required. Local providers need none. */
  needsKey: boolean
  /** The official page to download it or create a key (https only); '' for Other. */
  docsUrl: string
  /** The model chosen in the list when it is there. */
  recommendedModel: string
  /** One plain line under the choice. */
  description: string
  /** Local only: what to do when nothing answers at the address. */
  startHint?: string
}

export const AI_PRESETS: readonly AiPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    kind: 'local',
    provider: 'custom',
    defaultBaseUrl: 'http://localhost:11434/v1',
    needsKey: false,
    docsUrl: 'https://ollama.com/download',
    recommendedModel: 'llama3.2',
    description: 'Free, and nothing leaves this computer.',
    startHint:
      'Install Ollama, then download a model, for example with "ollama pull llama3.2". Ollama starts by itself once it is installed.'
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    kind: 'local',
    provider: 'custom',
    defaultBaseUrl: 'http://localhost:1234/v1',
    needsKey: false,
    docsUrl: 'https://lmstudio.ai/download',
    recommendedModel: '',
    description: 'Free, and nothing leaves this computer.',
    startHint:
      'Open LM Studio, download and load a model, then start its local server from the Developer tab.'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'cloud',
    provider: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    docsUrl: 'https://platform.openai.com/api-keys',
    recommendedModel: 'gpt-4.1-mini',
    description: 'Needs an OpenAI account and key.'
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    kind: 'cloud',
    provider: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    needsKey: true,
    docsUrl: 'https://console.anthropic.com/settings/keys',
    recommendedModel: 'claude-sonnet-4-20250514',
    description: 'Needs an Anthropic account and key.'
  },
  {
    id: 'google',
    label: 'Google',
    kind: 'cloud',
    provider: 'google',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
    docsUrl: 'https://aistudio.google.com/app/apikey',
    recommendedModel: 'gemini-2.5-flash',
    description: 'Needs a Google AI Studio key.'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'cloud',
    provider: 'custom',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    docsUrl: 'https://openrouter.ai/keys',
    recommendedModel: 'openai/gpt-4.1-mini',
    description: 'Many models through one key.'
  },
  {
    id: 'other',
    label: 'Other OpenAI-compatible server',
    kind: 'other',
    provider: 'custom',
    defaultBaseUrl: '',
    needsKey: false,
    docsUrl: '',
    recommendedModel: '',
    description:
      'Any server that speaks the OpenAI API. Enter its address, and a key if it needs one.'
  }
]

export function aiPreset(id: string): AiPreset | null {
  return AI_PRESETS.find((preset) => preset.id === id) ?? null
}

function normalizeUrl(value: string): string {
  return value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|responses|messages)$/i, '')
    .toLowerCase()
}

/**
 * Which preset a saved provider and address are: the named one whose address
 * matches, else the provider's own preset, else Other.
 */
export function presetForSettings(ai: { provider: AIProvider; baseUrl: string }): AiPreset {
  const url = normalizeUrl(ai.baseUrl)
  const byUrl = AI_PRESETS.find(
    (preset) =>
      preset.id !== 'other' &&
      preset.provider === ai.provider &&
      normalizeUrl(preset.defaultBaseUrl) === url
  )
  if (byUrl) return byUrl
  if (ai.provider !== 'custom') {
    return AI_PRESETS.find((preset) => preset.provider === ai.provider && preset.kind === 'cloud')!
  }
  return aiPreset('other')!
}

/** True for an address on this computer: localhost, 127.x.x.x or ::1. */
export function isLoopbackUrl(value: string): boolean {
  try {
    const host = new URL(value.trim()).hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host)
  } catch {
    return false
  }
}

/** Problems with the preset list, for the test that keeps it honest. Empty when valid. */
export function aiPresetProblems(presets: readonly AiPreset[] = AI_PRESETS): string[] {
  const problems: string[] = []
  const ids = new Set<string>()
  for (const preset of presets) {
    if (ids.has(preset.id)) problems.push(`${preset.id}: duplicate id`)
    ids.add(preset.id)
    if (!preset.label.trim()) problems.push(`${preset.id}: no label`)
    if (preset.docsUrl && !/^https:\/\//.test(preset.docsUrl)) {
      problems.push(`${preset.id}: the docs link must be https`)
    }
    if (preset.kind !== 'other' && !preset.docsUrl) problems.push(`${preset.id}: no docs link`)
    if (preset.kind === 'local') {
      if (preset.needsKey) problems.push(`${preset.id}: a local provider needs no key`)
      if (!isLoopbackUrl(preset.defaultBaseUrl)) {
        problems.push(`${preset.id}: a local provider's address must be on this computer`)
      }
      if (!preset.startHint) problems.push(`${preset.id}: no hint for starting it`)
    }
    if (preset.kind === 'cloud') {
      if (!preset.needsKey) problems.push(`${preset.id}: a cloud provider needs a key`)
      if (!/^https:\/\//.test(preset.defaultBaseUrl)) {
        problems.push(`${preset.id}: a cloud address must be https`)
      }
    }
    if (preset.kind === 'other' && preset.defaultBaseUrl) {
      problems.push(`${preset.id}: Other has no default address`)
    }
  }
  return problems
}
