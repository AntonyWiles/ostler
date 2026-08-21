import { describe, it, expect } from 'vitest'
import { isEncryptionAvailable, encryptApiKey, decryptApiKey } from '../../electron/safe-storage'

describe('safe-storage.ts', () => {
  it('handles empty API keys safely', () => {
    expect(encryptApiKey('')).toBe('')
    expect(decryptApiKey('')).toBe('')
  })

  it('falls back gracefully when safeStorage is unavailable in test environment', () => {
    // In node environment without Electron app running, isEncryptionAvailable returns false
    const available = isEncryptionAvailable()
    if (!available) {
      const rawKey = 'sk-test-secret-key-12345'
      const encrypted = encryptApiKey(rawKey)
      expect(encrypted).toBe(rawKey)

      const decrypted = decryptApiKey(encrypted)
      expect(decrypted).toBe(rawKey)
    }
  })
})
