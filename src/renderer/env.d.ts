import type { NexusAPI } from '@shared/nexus-api'

declare global {
  interface Window {
    nexusAPI: NexusAPI
  }
}
