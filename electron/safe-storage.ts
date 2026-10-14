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

/** Whether a stored value is already a Nexus encrypted credential (not plain text). */
export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX)
}

/**
 * Encrypts a secret for config.json: an API key, the GitHub token, or a
 * project's harness or automation token. Plaintext persistence is intentionally unsupported. */
export function encryptApiKey(key: string): string {
  if (!key) return key
  if (!isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable; API keys cannot be saved.')
  }
  return `${ENCRYPTED_PREFIX}${safeStorage.encryptString(key).toString('base64')}`
}

/**
 * Seals a project's harness or automation token for config.json. Every project
 * needs its tokens across restarts, so when secure storage is unavailable the
 * token is kept as it is, and Settings › Connections says so. The next save
 * with secure storage back encrypts it.
 */
export function sealProjectToken(token: string): string {
  if (!token || !isEncryptionAvailable()) return token
  return encryptApiKey(token)
}

/** Opens a token written by `sealProjectToken`: encrypted ones are decrypted, plain ones kept. */
export function openProjectToken(stored: string): string {
  return isEncryptedSecret(stored) ? decryptApiKey(stored) : stored
}

/** Decrypts a secret written by `encryptApiKey`; plaintext and unavailable secure storage are errors. */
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
