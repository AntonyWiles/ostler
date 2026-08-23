import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/**
 * Windows-only OS-level write boundary for agent session workspaces, using
 * Mandatory Integrity Control. A folder labeled Low integrity can still be
 * READ by any normal (Medium) process - MIC only restricts writes - but a
 * process that is itself running at Low integrity can only WRITE inside
 * folders also labeled Low. Everything else (sibling session workspaces, the
 * real project) stays at the default Medium label and rejects writes from a
 * Low-integrity process with a genuine Access Denied.
 *
 * Mechanism proven in docs/proposals/spike-a1-low-integrity.md.
 */
export const isSandboxSupported = process.platform === 'win32'

async function grantSelfFullControl(targetPath: string): Promise<void> {
  const domain = process.env.USERDOMAIN
  const user = process.env.USERNAME
  if (!domain || !user) throw new Error('Could not determine the current Windows account')
  // This environment's default folder permissions can be Modify-only (no
  // WRITE_DAC), which blocks setting a mandatory label - it lives in the
  // object's SACL, not its DACL. Grant Full Control to self first; harmless
  // no-op if the account already has it.
  await execFileAsync('icacls', [targetPath, '/grant', `${domain}\\${user}:(OI)(CI)F`])
}

/**
 * Labels `targetPath` (and everything created under it) Low integrity.
 * Best-effort by design: a workspace is fully usable without this label, it
 * just means the write boundary isn't active for it. Callers should log
 * failures rather than treat them as fatal to session creation.
 */
export async function labelPathLowIntegrity(targetPath: string): Promise<void> {
  if (!isSandboxSupported) return
  await grantSelfFullControl(targetPath)
  await execFileAsync('icacls', [targetPath, '/setintegritylevel', '(OI)(CI)L'])
}

/** True if `targetPath` currently carries a Low integrity mandatory label. */
export async function isPathLowIntegrity(targetPath: string): Promise<boolean> {
  if (!isSandboxSupported) return false
  try {
    const { stdout } = await execFileAsync('icacls', [targetPath])
    return /Mandatory Label\\Low Mandatory Level/i.test(stdout)
  } catch {
    return false
  }
}
