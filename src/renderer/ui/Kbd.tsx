import { cx } from './cx'
import { VisuallyHidden } from './VisuallyHidden'
import './Kbd.css'

export interface KbdProps {
  /**
   * The shortcut as the registry writes it: keys joined by "+", for example
   * "Ctrl+K" or "Ctrl+Shift+P". (The registry itself arrives with P3.2.)
   */
  shortcut: string
  className?: string
}

/** Splits "Ctrl+Shift+K" into its keys. A lone "+" is the plus key. */
export function shortcutKeys(shortcut: string): string[] {
  if (shortcut === '+') return ['+']
  return shortcut
    .split(/\+(?!$)/)
    .map((key) => key.trim())
    .filter(Boolean)
}

/**
 * A keyboard shortcut, one keycap per key. Assistive tech reads it as words
 * ("Ctrl plus K") from hidden text: `kbd` may not carry an aria-label (P9.2).
 */
export function Kbd({ shortcut, className }: KbdProps) {
  const keys = shortcutKeys(shortcut)
  return (
    <kbd className={cx('ui-kbd', className)}>
      <VisuallyHidden>{keys.join(' plus ')}</VisuallyHidden>
      {keys.map((key, index) => (
        <kbd key={`${key}-${index}`} className="ui-kbd__key" aria-hidden="true">
          {key}
        </kbd>
      ))}
    </kbd>
  )
}
