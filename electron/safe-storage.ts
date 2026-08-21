import { safeStorage } from 'electron'

/**
 * Checks if Electron's safeStorage is available.
 * @returns {boolean} True if encryption is available, false otherwise.
 */
export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

const ENCRYPTED_PREFIX = 'nexus-secure:v1:'

/** Encrypts an API key. Plaintext persistence is intentionally unsupported. */
export function encryptApiKey(key: string): string {
  if (!key) return key
  if (!isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable; API keys cannot be saved.')
  }
  return `${ENCRYPTED_PREFIX}${safeStorage.encryptString(key).toString('base64')}`
}

/** Decrypts an API key; plaintext and unavailable secure storage are errors. */
export function decryptApiKey(encrypted: string): string {
  if (!encrypted) return encrypted
  if (!isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable; stored API key cannot be opened.')
  }
  try {
    const encoded = encrypted.startsWith(ENCRYPTED_PREFIX)
      ? encrypted.slice(ENCRYPTED_PREFIX.length)
      : encrypted
    const buffer = Buffer.from(encoded, 'base64')
    return safeStorage.decryptString(buffer)
  } catch {
    throw new Error('Stored API key is not a valid Nexus encrypted credential.')
  }
}
