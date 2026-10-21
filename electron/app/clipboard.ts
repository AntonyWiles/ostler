import { clipboard } from 'electron'
import { OFF_SCREEN_CLIPBOARD_KEY, type OffScreenClipboard } from '@shared/off-screen-clipboard'
import { offScreen } from './off-screen'
import { appLog } from './logging'

/** Off screen, the clipboard of Ostler's own, on main's `globalThis` so a test can read it. */
function heldClipboard(): OffScreenClipboard {
  const slots = globalThis as unknown as Record<symbol, OffScreenClipboard | undefined>
  const key = Symbol.for(OFF_SCREEN_CLIPBOARD_KEY)
  slots[key] ??= { text: '' }
  return slots[key]
}

/**
 * The one way Ostler copies text: Copy, a prompt with its token, Copy
 * diagnostics, a task's ID or branch name, and off screen the copy and cut
 * keys in its pages (`preload-clipboard.ts`). On screen it goes to the Windows
 * clipboard; off screen (`offScreen`) to Ostler's own, so a test or agent run
 * never changes what the person copied.
 */
export function copyText(text: string): void {
  if (offScreen) {
    heldClipboard().text = text
    // The length only: a prompt carries its session's token.
    appLog.info(`Off screen: copied ${text.length} characters to Ostler's own clipboard`)
    return
  }
  clipboard.writeText(text)
}

/** Off screen, the text Ostler last copied (its own clipboard); '' before any copy. */
export function offScreenCopiedText(): string {
  return heldClipboard().text
}
