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
