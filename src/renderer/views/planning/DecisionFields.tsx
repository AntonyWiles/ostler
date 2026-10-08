import type { PlanningWorkItem } from '@shared/nexus-api'
import { taskStatusLabel } from '@shared/task-labels'
import { Checkbox, DateField, TextArea, TextField } from '../../ui'
import './planning-dialogs.css'

/** A decision record as its form edits it. */
export interface DecisionDraftFields {
  title: string
  date: string
  context: string
  decision: string
  alternativesConsidered: string
  consequences: string
  linkedWorkItemIds: string[]
}

/**
 * The fields of a decision record, shared by the create, edit and AI draft
 * dialogs so the three read the same.
 */
export function DecisionFields({
  value,
  onChange,
  workItems,
  disabled
}: {
  value: DecisionDraftFields
  onChange: (patch: Partial<DecisionDraftFields>) => void
  workItems: PlanningWorkItem[]
  disabled?: boolean
}) {
  return (
    <>
      <TextField
        label="Title"
        data-autofocus
        value={value.title}
        onChange={(event) => onChange({ title: event.target.value })}
        placeholder="For example: Use SQLite for local event storage"
        disabled={disabled}
        required
      />
      <DateField
        label="Date"
        value={value.date}
        due={false}
        onChange={(date) => onChange({ date })}
        disabled={disabled}
      />
      <TextArea
        label="Context"
        hint="The problem or background that called for a decision."
        rows={3}
        value={value.context}
        onChange={(event) => onChange({ context: event.target.value })}
        disabled={disabled}
      />
      <TextArea
        label="Decision"
        hint="What was chosen."
        rows={3}
        value={value.decision}
        onChange={(event) => onChange({ decision: event.target.value })}
        disabled={disabled}
        required
      />
      <TextArea
        label="Alternatives"
        hint="The other options you weighed."
        rows={3}
        value={value.alternativesConsidered}
        onChange={(event) => onChange({ alternativesConsidered: event.target.value })}
        disabled={disabled}
      />
      <TextArea
        label="Consequences"
        hint="What follows from it: benefits and trade-offs."
        rows={3}
        value={value.consequences}
        onChange={(event) => onChange({ consequences: event.target.value })}
        disabled={disabled}
      />
      {workItems.length > 0 && (
        <fieldset className="dialog-checklist__fieldset">
          <legend>Linked tasks</legend>
          <ul className="dialog-checklist">
            {workItems.map((item) => (
              <li key={item.id}>
                <Checkbox
                  label={item.title}
                  hint={taskStatusLabel(item.status)}
                  checked={value.linkedWorkItemIds.includes(item.id)}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      linkedWorkItemIds: event.target.checked
                        ? [...value.linkedWorkItemIds, item.id]
                        : value.linkedWorkItemIds.filter((id) => id !== item.id)
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </>
  )
}
