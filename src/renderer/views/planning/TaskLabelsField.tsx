import { useId } from 'react'
import { Chip, Combobox } from '../../ui'

/**
 * A task's labels as chips, with a picker of the project's labels that can
 * also create a new one.
 */
export function TaskLabelsField({
  labels,
  known,
  onChange
}: {
  labels: string[]
  /** Every label used in the project, for the picker. */
  known: string[]
  onChange: (labels: string[]) => void
}) {
  const headingId = useId()
  const add = (label: string) => {
    const text = label.trim()
    if (text && !labels.includes(text)) onChange([...labels, text])
  }
  return (
    <div className="task-labels" role="group" aria-labelledby={headingId}>
      <span id={headingId} className="ui-field__label">
        Labels
      </span>
      {labels.length > 0 && (
        <div className="task-labels__chips">
          {labels.map((label) => (
            <Chip
              key={label}
              removeLabel={`label ${label}`}
              onRemove={() => onChange(labels.filter((other) => other !== label))}
            >
              {label}
            </Chip>
          ))}
        </div>
      )}
      <Combobox
        label="Add a label"
        hideLabel
        placeholder="Add a label"
        options={known
          .filter((label) => !labels.includes(label))
          .map((label) => ({ value: label, label }))}
        value={null}
        onChange={(label) => {
          if (label) add(label)
        }}
        onCreate={add}
        emptyText="Type to create a label"
      />
    </div>
  )
}
