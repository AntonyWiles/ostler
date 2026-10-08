import type { WatchedProject } from '@shared/nexus-api'

/** The file an embedded agent finds its project's conventions in, beside NEXUS_AGENT_INSTRUCTIONS.md. */
export const PROJECT_CONVENTIONS_FILE = 'NEXUS_PROJECT_CONVENTIONS.md'

/** The longest conventions text a project may hold. */
export const MAX_PROJECT_CONVENTIONS_LENGTH = 20_000

/**
 * The one resolver of a project's agent conventions (D25), for every coding
 * agent: the embedded runner writes this exact text into the slot as
 * NEXUS_PROJECT_CONVENTIONS.md, and the harness HTTP API returns it as
 * `projectConventions`. Null when the project has none, so neither is given.
 * Owner-written project context, never a grant of access.
 */
export function resolveProjectConventions(
  project: Pick<WatchedProject, 'agentConventions'>
): string | null {
  const text = (project.agentConventions ?? '').trim()
  return text ? `${text}\n` : null
}
