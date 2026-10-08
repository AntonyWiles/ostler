import type { ReactNode } from 'react'
import { Icon, X } from './icons'
import { cx } from './cx'
import './Chip.css'

export interface ChipProps {
  children: ReactNode
  /** A colour dot before the text: any CSS colour (a project or label colour). */
  color?: string
  /** Shows a remove button named "Remove <removeLabel>". */
  onRemove?: () => void
  /** The text the remove button names. Defaults to the children when they are a string. */
  removeLabel?: string
  selected?: boolean
  className?: string
}

/** A label or tag, with an optional colour dot and remove button. */
export function Chip({ children, color, onRemove, removeLabel, selected, className }: ChipProps) {
  const name = removeLabel ?? (typeof children === 'string' ? children : 'item')
  return (
    <span className={cx('ui-chip', selected && 'is-selected', className)}>
      {color && <span className="ui-chip__dot" style={{ background: color }} aria-hidden="true" />}
      <span className="ui-chip__text">{children}</span>
      {onRemove && (
        <button
          type="button"
          className="ui-chip__remove"
          aria-label={`Remove ${name}`}
          title={`Remove ${name}`}
          onClick={onRemove}
        >
          <Icon icon={X} />
        </button>
      )}
    </span>
  )
}
