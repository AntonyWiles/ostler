import type { NexusConfig, RendererConfig } from '@shared/nexus-api'
import { toRendererConfig } from '@shared/renderer-config'
import { isEncryptionAvailable } from './safe-storage'

/** The renderer's config, with whether Windows can encrypt secrets on this PC. */
export function rendererConfig(config: NexusConfig): RendererConfig {
  return toRendererConfig(config, { tokensEncrypted: isEncryptionAvailable() })
}
