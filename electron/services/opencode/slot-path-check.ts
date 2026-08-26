import * as path from 'path'

/**
 * Validates that a target path resolves inside the designated workspace slot directory.
 * Returns true if valid, false if the path escapes the slot boundary.
 *
 * This check is defense-in-depth applied at the tool/plugin layer; OS-level Low Integrity
 * sandboxing remains the primary write boundary.
 */
export function isPathWithinSlot(slotPath: string, targetPath: string): boolean {
  if (!targetPath || !slotPath) return false
  const absSlot = path.resolve(slotPath)
  const absTarget = path.resolve(slotPath, targetPath)

  // Normalize case-insensitively on Windows
  const lowerSlot = absSlot.toLowerCase()
  const lowerTarget = absTarget.toLowerCase()

  if (lowerTarget === lowerSlot) return true

  const relative = path.relative(absSlot, absTarget)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return false
  }

  // Ensure target starts with slot root directory prefix
  const slotPrefix = lowerSlot.endsWith(path.sep) ? lowerSlot : lowerSlot + path.sep
  return lowerTarget.startsWith(slotPrefix)
}

/**
 * Asserts that targetPath is within slotPath, throwing a descriptive Error if not.
 */
export function assertPathWithinSlot(
  slotPath: string,
  targetPath: string,
  toolName = 'tool'
): void {
  if (!isPathWithinSlot(slotPath, targetPath)) {
    throw new Error(
      `Nexus defense-in-depth: ${toolName} execution outside workspace slot is blocked (${targetPath})`
    )
  }
}
