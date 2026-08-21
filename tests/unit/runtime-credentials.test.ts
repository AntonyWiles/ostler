import { afterEach, describe, expect, it } from 'vitest'
import { getRuntimeApiKey } from '../../electron/services/runtime-credentials'
import type { NexusConfig } from '../../src/shared/nexus-api'

const config = {
  ai: { apiKey: 'stored-key' }
} as NexusConfig

describe('runtime-credentials.ts', () => {
  const originalKey = process.env.NEXUS_AI_API_KEY

  afterEach(() => {
    if (originalKey === undefined) delete process.env.NEXUS_AI_API_KEY
    else process.env.NEXUS_AI_API_KEY = originalKey
  })

  it('uses the development key without changing the stored config', () => {
    process.env.NEXUS_AI_API_KEY = 'runtime-key'

    expect(getRuntimeApiKey(config)).toBe('runtime-key')
    expect(config.ai.apiKey).toBe('stored-key')
  })

  it('falls back to the configured decrypted key', () => {
    delete process.env.NEXUS_AI_API_KEY

    expect(getRuntimeApiKey(config)).toBe('stored-key')
  })
})
