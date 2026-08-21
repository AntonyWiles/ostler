import { describe, it, expect } from 'vitest'
import { isEncryptionAvailable, encryptApiKey, decryptApiKey } from '../../electron/safe-storage'

describe('safe-storage.ts', () => {
  it('handles empty API keys safely', () => {
    expect(encryptApiKey('')).toBe('')
    expect(decryptApiKey('')).toBe('')
  })

  it('refuses to persist plaintext when safeStorage is unavailable', () => {
    const available = isEncryptionAvailable()
    if (!available) {
      const rawKey = 'sk-test-secret-key-12345'
      expect(() => encryptApiKey(rawKey)).toThrow(/Secure credential storage is unavailable/)
      expect(() => decryptApiKey(rawKey)).toThrow(/Secure credential storage is unavailable/)
    }
  })
})
