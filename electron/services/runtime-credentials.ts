import type { NexusConfig } from '@shared/nexus-api'

/**
 * Returns the in-memory development override when provided, otherwise the
 * encrypted-and-decrypted value loaded by ConfigStore.
 *
 * NEXUS_AI_API_KEY is intentionally never written to the config file.
 */
export function getRuntimeApiKey(config: NexusConfig): string {
  return process.env.NEXUS_AI_API_KEY?.trim() || config.ai.apiKey
}

/**
 * Same override pattern as getRuntimeApiKey, for the Hermes agent's local
 * api_server key. NEXUS_HERMES_API_KEY is intentionally never written to the
 * config file.
 */
export function getRuntimeHermesApiKey(config: NexusConfig): string {
  return process.env.NEXUS_HERMES_API_KEY?.trim() || config.hermes.apiKey
}
