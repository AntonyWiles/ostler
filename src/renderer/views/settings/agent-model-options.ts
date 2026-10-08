/**
 * The providers a built-in agent can use instead of Nexus AI's, and a
 * sensible model for each: one list for Settings › Agents, the guided agent
 * setup and a project's own override.
 */
export const AGENT_PROVIDER_OPTIONS = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google Gemini' },
  { value: 'custom', label: 'Custom provider' }
]

export const AGENT_DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-4o',
  anthropic: 'claude-3-5-sonnet-20240620',
  google: 'gemini-2.0-flash'
}
