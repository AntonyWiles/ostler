import { safeStorage } from 'electron';

/**
 * Checks if Electron's safeStorage is available.
 * @returns {boolean} True if encryption is available, false otherwise.
 */
export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch (e) {
    return false;
  }
}

/**
 * Encrypts an API key for secure storage.
 * If safeStorage is not available, it logs a warning and returns the original key.
 * @param {string} key - The raw API key.
 * @returns {string} The encrypted API key encoded as base64, or the original key if encryption is unavailable.
 */
export function encryptApiKey(key: string): string {
  if (!key) return key;
  if (!isEncryptionAvailable()) {
    console.warn('safeStorage is not available. API key will be stored in plain text.');
    return key;
  }
  return safeStorage.encryptString(key).toString('base64');
}

/**
 * Decrypts an encrypted API key.
 * If safeStorage is not available, it assumes the key is in plain text and returns it.
 * @param {string} encrypted - The base64-encoded encrypted API key, or plain text key.
 * @returns {string} The decrypted API key.
 */
export function decryptApiKey(encrypted: string): string {
  if (!encrypted) return encrypted;
  if (!isEncryptionAvailable()) {
    console.warn('safeStorage is not available. Assuming API key is in plain text.');
    return encrypted;
  }
  try {
    const buffer = Buffer.from(encrypted, 'base64');
    return safeStorage.decryptString(buffer);
  } catch (err) {
    console.error('Failed to decrypt API key, returning original string', err);
    return encrypted;
  }
}
