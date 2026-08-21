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
const MAX_ENCRYPTION_LAYERS = 32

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

  let current = encrypted
  try {
    for (let layer = 0; layer < MAX_ENCRYPTION_LAYERS; layer += 1) {
      const encoded = current.startsWith(ENCRYPTED_PREFIX)
        ? current.slice(ENCRYPTED_PREFIX.length)
        : current
      const buffer = Buffer.from(encoded, 'base64')
      current = safeStorage.decryptString(buffer)

      if (!current.startsWith(ENCRYPTED_PREFIX)) return current
    }
  } catch {
    throw new Error('Stored API key is not a valid Nexus encrypted credential.')
  }

  throw new Error('Stored API key has too many encryption layers.')
}
