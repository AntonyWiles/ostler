import type {
  HarnessSession,
  NexusConfig,
  NexusConfigUpdate,
  RendererConfig,
  RendererConfigUpdate,
  RendererHarnessSession,
  RendererProject,
  RendererProjectUpdate,
  WatchedProject
} from './nexus-api'

/**
 * The one place secrets are taken out of what the renderer receives. The AI
 * key and project tokens stay in the main process; the renderer gets flags.
 * Built field by field from the source, so a secret added to the config later
 * reaches the renderer only if it is added here on purpose.
 */
export function toRendererConfig(
  config: NexusConfig,
  { tokensEncrypted = true }: { tokensEncrypted?: boolean } = {}
): RendererConfig {
  const { apiKey, ...ai } = config.ai
  const { github, ...rest } = config
  return {
    ...rest,
    projects: config.projects.map(toRendererProject),
    ai: { ...ai, hasApiKey: apiKey.length > 0, apiKeyHint: apiKey ? apiKey.slice(-4) : '' },
    github: { hasToken: Boolean(github?.token) },
    tokensEncrypted
  }
}

/** A project without its harness and automation tokens. */
export function toRendererProject(project: WatchedProject): RendererProject {
  const { harnessToken, automationToken, ...rest } = project
  void harnessToken
  return { ...rest, hasAutomationToken: Boolean(automationToken) }
}

/** A started session without its token. */
export function toRendererSession(session: HarnessSession): RendererHarnessSession {
  const { token, ...rest } = session
  void token
  return rest
}

/**
 * What main applies from a renderer `updateConfig`. Never the GitHub token.
 * Projects change only
 * through their own calls, and an AI key arrives only when the human typed
 * one: a missing or empty `ai.apiKey` keeps the saved key (`clearAiApiKey`
 * removes it), since the renderer no longer has the key to send back.
 */
export function fromRendererConfigUpdate(updates: RendererConfigUpdate): NexusConfigUpdate {
  // The GitHub token changes only through setGithubToken and clearGithubToken (R4.4).
  const { projects, ai, github, ...rest } = updates as NexusConfigUpdate & { github?: unknown }
  void projects
  void github
  if (!ai) return rest
  const { apiKey, ...otherAi } = ai
  const keepKey = typeof apiKey !== 'string' || apiKey.trim() === ''
  return { ...rest, ai: keepKey ? otherAi : { ...otherAi, apiKey: apiKey.trim() } }
}

/**
 * What main applies from a renderer `updateProject`: never the id, a token or
 * the folder (which changes only through `linkProjectFolder` and
 * `unlinkProjectFolder`, where the agent-work rules are enforced).
 */
export function fromRendererProjectUpdate(updates: RendererProjectUpdate): Partial<WatchedProject> {
  const rest: Record<string, unknown> = { ...updates }
  for (const field of PROTECTED_PROJECT_FIELDS) delete rest[field]
  return rest as Partial<WatchedProject>
}

const PROTECTED_PROJECT_FIELDS = [
  'id',
  'path',
  'harnessToken',
  'automationToken',
  'hasAutomationToken'
]
