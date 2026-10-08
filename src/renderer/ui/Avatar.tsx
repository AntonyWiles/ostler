import { cx } from './cx'
import './Avatar.css'

export interface AvatarProps {
  /** The person's (or agent's) name: the initials and the accessible name. */
  name: string
  /** Any CSS colour. Defaults to one of the chart tokens, picked from the name. */
  color?: string
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const PALETTE_SIZE = 6

/** Up to two initials: "Ada Lovelace" → "AL", "nexus" → "N". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const letters = words.length === 1 ? [words[0][0]] : [words[0][0], words[words.length - 1][0]]
  return letters.join('').toUpperCase()
}

/** A stable palette slot for a name, so a person keeps their colour. */
export function paletteIndex(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return (hash % PALETTE_SIZE) + 1
}

/** Initials on a colour. */
export function Avatar({ name, color, size = 'md', className }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cx('ui-avatar', `ui-avatar--${size}`, className)}
      style={{ background: color ?? `var(--chart-${paletteIndex(name)})` }}
    >
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  )
}
