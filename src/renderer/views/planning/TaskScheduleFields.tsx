import type { FocusEvent } from 'react'
import { compareIsoDates } from '@shared/dates'
import { MAX_ESTIMATE } from '@shared/nexus-api'
import { ESTIMATE_UNIT_SHORT } from '@shared/task-labels'
import { useProjectEstimateUnit } from '../../context/NexusContext'
import { DateField, NumberField, type DateFieldProps } from '../../ui'
import { t } from '@shared/i18n'

/**
 * The start date, due date and estimate of a task, as the drawer and the
 * create forms show them. One place for the words and the start-after-due
 * check, so every form refuses the same input the same way (the service
 * gives the same message).
 */

/** A save that failed, in words, for the field to show until it is saved or discarded. */
type SaveFieldProps = Pick<DateFieldProps, 'onFocus' | 'onBlur'> & { saveError?: string }

export function TaskStartDateField({
  value,
  onChange,
  saveError,
  ...focus
}: {
  value: string
  onChange: (value: string) => void
} & SaveFieldProps) {
  return (
    <DateField
      label={t('tasks:workItemDrawer.startDate')}
      value={value}
      onChange={onChange}
      due={false}
      error={saveError}
      {...focus}
    />
  )
}

export function TaskDueDateField({
  value,
  startDate,
  done = false,
  onChange,
  className,
  saveError,
  ...focus
}: {
  value: string
  /** The start date, to check the due date against. */
  startDate: string
  /** A finished task's due date is not overdue. */
  done?: boolean
  onChange: (value: string) => void
  className?: string
} & SaveFieldProps) {
  return (
    <DateField
      label={t('tasks:workItemDrawer.dueDate')}
      value={value}
      onChange={onChange}
      due={!done}
      className={className}
      error={
        saveError ??
        (startDate && value && compareIsoDates(startDate, value) > 0
          ? t('tasks:workItemDrawer.startDateAfterDue')
          : undefined)
      }
      {...focus}
    />
  )
}

export function TaskEstimateField({
  projectId,
  value,
  onChange,
  saveError,
  onFocus,
  onBlur
}: {
  projectId: string
  value: number | null
  onChange: (value: number | null) => void
  saveError?: string
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
}) {
  const estimateUnit = useProjectEstimateUnit(projectId)
  return (
    <NumberField
      label={t('tasks:workItemDrawer.estimate')}
      min={0}
      max={MAX_ESTIMATE}
      step={estimateUnit === 'hours' ? 0.5 : 1}
      unit={ESTIMATE_UNIT_SHORT[estimateUnit]}
      placeholder={t('tasks:workItemDrawer.none')}
      hint={
        estimateUnit === 'hours'
          ? t('tasks:workItemDrawer.hours')
          : t('tasks:workItemDrawer.points')
      }
      value={value}
      onChange={onChange}
      error={saveError}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  )
}
