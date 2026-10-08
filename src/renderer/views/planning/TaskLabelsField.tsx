import { useId } from 'react'
import { paletteColorFor } from '@shared/project-colors'
import { Chip, Combobox } from '../../ui'
import { t } from '@shared/i18n'

/**
 * A task's labels as chips, with a picker of the project's labels that can
 * also create a new one.
 */
export function TaskLabelsField({
  labels,
  known,
  onChange,
  colorOf = paletteColorFor
}: {
  labels: string[]
  /** Every label used in the project, for the picker. */
  known: string[]
  onChange: (labels: string[]) => void
  /** A label's colour: the project's chosen one, or its stable default. */
  colorOf?: (label: string) => string
}) {
  const headingId = useId()
  const add = (label: string) => {
    const text = label.trim()
    if (text && !labels.includes(text)) onChange([...labels, text])
  }
  return (
    <div className="task-labels" role="group" aria-labelledby={headingId}>
      <span id={headingId} className="ui-field__label">
        {t('tasks:taskLabelsField.labels')}
      </span>
      {labels.length > 0 && (
        <div className="task-labels__chips">
          {labels.map((label) => (
            <Chip
              key={label}
              color={colorOf(label)}
              removeText={t('tasks:taskLabelsField.removeLabel', { label })}
              onRemove={() => onChange(labels.filter((other) => other !== label))}
            >
              {label}
            </Chip>
          ))}
        </div>
      )}
      <Combobox
        label={t('tasks:taskLabelsField.addLabel')}
        hideLabel
        placeholder={t('tasks:taskLabelsField.addLabel')}
        options={known
          .filter((label) => !labels.includes(label))
          .map((label) => ({
            value: label,
            label,
            prefix: (
              <span
                className="ui-chip__dot"
                style={{ background: colorOf(label) }}
                aria-hidden="true"
              />
            )
          }))}
        value={null}
        onChange={(label) => {
          if (label) add(label)
        }}
        onCreate={add}
        emptyText={t('tasks:taskLabelsField.typeCreateLabel')}
      />
    </div>
  )
}
