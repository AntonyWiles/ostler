import { initialsFromName } from '@shared/people'
import { cx } from './cx'
import './Avatar.css'

export interface AvatarProps {
  /** The person's (or agent's) name: the initials and the accessible name. */
  name: string
  /** Any CSS colour. Defaults to one of the chart tokens, picked from the name. */
  color?: string
  /** Initials to show instead of the ones from the name (a person's own). */
  initials?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const PALETTE_SIZE = 6

/** Up to two initials: "Ada Lovelace" → "AL", "nexus" → "N". */
export const initials = initialsFromName

/** A stable palette slot for a name, so a person keeps their colour. */
export function paletteIndex(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return (hash % PALETTE_SIZE) + 1
}

/** Initials on a colour. */
export function Avatar({ name, color, initials: shown, size = 'md', className }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cx('ui-avatar', `ui-avatar--${size}`, className)}
      style={{ background: color ?? `var(--chart-${paletteIndex(name)})` }}
    >
      <span aria-hidden="true">{shown || initials(name)}</span>
    </span>
  )
}
