import { useId, useRef, useState, type FocusEvent } from 'react'
import { Button } from './Button'
import { Field, useFieldIds, type FieldChromeProps } from './Field'
import { Popover } from './Popover'
import { CalendarDays, Icon } from './icons'
import { addDays, daysFromToday, relativeDateText, toIsoDate } from './date-text'
import { cx } from './cx'
import './DateField.css'
import { t } from '@shared/i18n'

export interface DateFieldProps extends FieldChromeProps {
  /** `YYYY-MM-DD`, or "" for no date. */
  value: string
  onChange: (value: string) => void
  /** A due date: past dates read "Overdue by …" and show as danger. Default on. */
  due?: boolean
  min?: string
  max?: string
  disabled?: boolean
  /**
   * A quiet note under the date that never blocks it, such as the day off it
   * falls on ("Christmas Day: a day off"). Read with the field.
   */
  note?: string
  id?: string
  /** Focus leaving or arriving in the date input itself (not the quick-pick button). */
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
}

/**
 * A native date input, a quick-pick pop-up (Today, Tomorrow, Next week,
 * Clear), and the date in words beside it ("Tomorrow", "Overdue by 2 days").
 */
export function DateField({
  label,
  hideLabel,
  hint,
  error,
  className,
  value,
  onChange,
  due = true,
  min,
  max,
  disabled,
  note,
  id,
  onFocus,
  onBlur
}: DateFieldProps) {
  const baseId = useId()
  const relativeId = `${baseId}-relative`
  const noteId = `${baseId}-note`
  const relative = value ? relativeDateText(value, { due }) : ''
  const ids = useFieldIds(
    id,
    { hint, error },
    [relative ? relativeId : null, note ? noteId : null].filter(Boolean).join(' ') || undefined
  )
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const days = value ? daysFromToday(value) : null
  const overdue = due && days !== null && days < 0

  const pick = (next: string) => {
    onChange(next)
    setOpen(false)
  }
  const today = new Date()

  return (
    <Field
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      error={error}
      className={className}
      ids={ids}
    >
      <div className="ui-date-field">
        <div className={cx('ui-input-box', disabled && 'is-disabled')}>
          <input
            id={ids.controlId}
            type="date"
            value={value}
            min={min}
            max={max}
            disabled={disabled}
            aria-invalid={ids.invalid || undefined}
            aria-describedby={ids.describedBy}
            className="tabular-nums"
            onChange={(event) => onChange(event.target.value)}
            onFocus={onFocus}
            onBlur={onBlur}
          />
          <button
            ref={buttonRef}
            type="button"
            className="ui-date-field__picker"
            aria-label={t('common:dateField.quickDates')}
            title={t('common:dateField.quickDates')}
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={() => setOpen((wasOpen) => !wasOpen)}
          >
            <Icon icon={CalendarDays} />
          </button>
        </div>
        {relative && (
          <span id={relativeId} className={cx('ui-date-field__relative', overdue && 'is-overdue')}>
            {relative}
          </span>
        )}
      </div>
      {note && (
        <p id={noteId} className="ui-date-field__note">
          {note}
        </p>
      )}
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        label={t('common:dateField.quickDates')}
        placement="bottom-end"
      >
        <div className="ui-date-field__quick">
          <Button size="sm" variant="ghost" onClick={() => pick(toIsoDate(today))}>
            {t('common:dateField.today')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => pick(toIsoDate(addDays(today, 1)))}>
            {t('common:dateField.tomorrow')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => pick(toIsoDate(addDays(today, 7)))}>
            {t('common:dateField.nextWeek')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => pick('')} disabled={!value}>
            {t('common:dateField.clear')}
          </Button>
        </div>
      </Popover>
    </Field>
  )
}
