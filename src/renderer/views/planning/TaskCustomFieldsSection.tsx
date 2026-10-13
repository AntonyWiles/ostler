import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { customDrawerField } from '../../hooks/planning/drawer-saves'
import { TaskDrawerSection } from './TaskDrawerSection'
import { CustomFieldInput } from './CustomFieldInput'
import { t } from '@shared/i18n'

/**
 * The task drawer's Fields section (R2.2): the project's custom fields, in
 * their order. Each saves the way the drawer saves everything (D30): typed
 * text and numbers after the pause, everything else at once.
 */
export function TaskCustomFieldsSection({ ws }: { ws: PlanningWorkspace }) {
  if (ws.fields.length === 0) return null
  return (
    <TaskDrawerSection title={t('tasks:customFields.fields')}>
      <div className="task-drawer__fields task-custom-fields">
        {ws.fields.map((field) => {
          const key = customDrawerField(field.id)
          return (
            <div
              key={field.id}
              className={
                field.type === 'choices' || field.type === 'text'
                  ? 'task-drawer__field-wide'
                  : undefined
              }
            >
              <CustomFieldInput
                field={field}
                value={ws.editFieldValues[field.id]}
                error={ws.saveFailures.find((failure) => failure.field === key)?.message}
                onFocus={() => ws.beginEdit(key)}
                onBlur={() => ws.endEdit(key)}
                onChange={(value, typed) => ws.setEditFieldValue(field.id, value, typed)}
              />
            </div>
          )
        })}
      </div>
    </TaskDrawerSection>
  )
}
