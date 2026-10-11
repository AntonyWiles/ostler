import type { HarnessProjectState, NexusConfig, WatchedProject } from '@shared/nexus-api'
import { Refusal } from '@shared/refusal'
import { describeOpenAgentWork } from './project-folder-service'

/**
 * "Use AI agents" (D10) is `harness.enabled`. Turning it off hides the agent
 * screens, so it is refused while any project still has agent work queued,
 * running or waiting for review: hiding must never strand that work.
 */
export function assertAgentsCanTurnOff(
  projects: readonly WatchedProject[],
  getState: (project: WatchedProject) => HarnessProjectState
): void {
  const open = projects
    .map((project) => {
      const work = describeOpenAgentWork(getState(project))
      return work ? `${project.name}: ${work}` : null
    })
    .filter((line): line is string => line !== null)
  if (open.length === 0) return
  throw new Refusal(
    `Agents can't be turned off while they have work. ${open.join('; ')}. ` +
      'Cancel the queued runs, and stop, accept or discard the others, then try again.'
  )
}

/** The ports main listens on for a config: each server only while its switch is on. */
export function httpServerPorts(config: Pick<NexusConfig, 'harness' | 'automationApi'>): {
  harness: number | null
  automation: number | null
} {
  return {
    harness: config.harness.enabled ? config.harness.port : null,
    // The automation API sits under Settings › Agents: it needs agents on as
    // well as its own switch.
    automation:
      config.harness.enabled && config.automationApi.enabled ? config.automationApi.port : null
  }
}

interface Listener {
  start(port: number): void
  stop(): void
}

/** Starts, restarts or stops the two HTTP servers to match `config`. */
export function syncHttpServers(
  previous: Pick<NexusConfig, 'harness' | 'automationApi'> | null,
  config: Pick<NexusConfig, 'harness' | 'automationApi'>,
  servers: { harness: Listener; automation: Listener }
): void {
  const before = previous ? httpServerPorts(previous) : { harness: null, automation: null }
  const after = httpServerPorts(config)
  for (const key of ['harness', 'automation'] as const) {
    if (previous && before[key] === after[key]) continue
    const port = after[key]
    if (port === null) servers[key].stop()
    else servers[key].start(port)
  }
}
