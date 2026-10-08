import type { ReactNode, Ref, SelectHTMLAttributes } from 'react'
import { Field, useFieldIds, type FieldChromeProps } from './Field'
import { ChevronDown, Icon } from './icons'
import { cx } from './cx'
import './Select.css'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps
  extends FieldChromeProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className' | 'size'> {
  /** The choices. Or pass `<option>` children. */
  options?: SelectOption[]
  size?: 'sm' | 'md'
  children?: ReactNode
  ref?: Ref<HTMLSelectElement>
}

/**
 * A styled native `<select>`. Native on purpose: its pop-up is accessible and
 * follows `color-scheme`, so it matches the theme. Use Combobox to search.
 */
export function Select({
  label,
  hideLabel,
  hint,
  error,
  className,
  options,
  size = 'md',
  children,
  id,
  ref,
  ...select
}: SelectProps) {
  const ids = useFieldIds(id, { hint, error }, select['aria-describedby'])
  return (
    <Field
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      className={className}
      ids={ids}
    >
      <div className={cx('ui-select', `ui-select--${size}`)}>
        <select
          {...select}
          ref={ref}
          id={ids.controlId}
          aria-invalid={ids.invalid || undefined}
          aria-describedby={ids.describedBy}
        >
          {options?.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
          {children}
        </select>
        <span className="ui-select__chevron">
          <Icon icon={ChevronDown} />
        </span>
      </div>
    </Field>
  )
}
