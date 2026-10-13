import type { PlanningWorkItem } from '@shared/nexus-api'
import { useStatusWords } from '../../context/ColumnsContext'
import { Checkbox, DateField, TextArea, TextField } from '../../ui'
import './planning-dialogs.css'
import { t } from '@shared/i18n'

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
  const statusWords = useStatusWords()
  return (
    <>
      <TextField
        label={t('tasks:decisionFields.title')}
        data-autofocus
        value={value.title}
        onChange={(event) => onChange({ title: event.target.value })}
        placeholder={t('tasks:decisionFields.exampleUseSqliteLocal')}
        disabled={disabled}
        required
      />
      <DateField
        label={t('tasks:decisionFields.date')}
        value={value.date}
        due={false}
        onChange={(date) => onChange({ date })}
        disabled={disabled}
      />
      <TextArea
        label={t('tasks:decisionFields.context')}
        hint={t('tasks:decisionFields.problemBackgroundCalledDecision')}
        rows={3}
        value={value.context}
        onChange={(event) => onChange({ context: event.target.value })}
        disabled={disabled}
      />
      <TextArea
        label={t('tasks:decisionFields.decision')}
        hint={t('tasks:decisionFields.whatWasChosen')}
        rows={3}
        value={value.decision}
        onChange={(event) => onChange({ decision: event.target.value })}
        disabled={disabled}
        required
      />
      <TextArea
        label={t('tasks:decisionFields.alternatives')}
        hint={t('tasks:decisionFields.otherOptionsWeighed')}
        rows={3}
        value={value.alternativesConsidered}
        onChange={(event) => onChange({ alternativesConsidered: event.target.value })}
        disabled={disabled}
      />
      <TextArea
        label={t('tasks:decisionFields.consequences')}
        hint={t('tasks:decisionFields.whatFollowsBenefitsTrade')}
        rows={3}
        value={value.consequences}
        onChange={(event) => onChange({ consequences: event.target.value })}
        disabled={disabled}
      />
      {workItems.length > 0 && (
        <fieldset className="dialog-checklist__fieldset">
          <legend>{t('tasks:decisionFields.linkedTasks')}</legend>
          <ul className="dialog-checklist">
            {workItems.map((item) => (
              <li key={item.id}>
                <Checkbox
                  label={item.title}
                  hint={statusWords.label(item.status)}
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
