import { useEffect, useState } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { customDrawerField } from '../../hooks/planning/drawer-saves'
import { fieldsForType, fieldsHiddenByType, taskTypeOf } from '@shared/task-type-fields'
import { Button } from '../../ui'
import { TaskDrawerSection } from './TaskDrawerSection'
import { CustomFieldInput } from './CustomFieldInput'
import { t } from '@shared/i18n'

/**
 * The task drawer's Fields section (R2.2): the project's custom fields, in
 * their order. Each saves the way the drawer saves everything (D30): typed
 * text and numbers after the pause, everything else at once.
 *
 * N2.7b: only the fields the task's type shows, with a note of how many it
 * hides and a way to show them. Hidden values are kept, so they come back
 * when the type changes back.
 */
export function TaskCustomFieldsSection({ ws }: { ws: PlanningWorkspace }) {
  const [showHidden, setShowHidden] = useState(false)
  const type = taskTypeOf(ws.taskTypes, ws.editTypeId)
  const hidden = fieldsHiddenByType(ws.fields, type)
  // Another task, or another type, starts with its hidden fields hidden again.
  useEffect(() => setShowHidden(false), [ws.selectedWorkItemId, type?.id])
  if (ws.fields.length === 0) return null
  const shown = showHidden ? ws.fields : fieldsForType(ws.fields, type)
  return (
    <TaskDrawerSection title={t('tasks:customFields.fields')}>
      {shown.length > 0 && (
        <div className="task-drawer__fields task-custom-fields">
          {shown.map((field) => {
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
      )}
      {type && hidden.length > 0 && (
        <p className="task-custom-fields__hidden">
          {showHidden
            ? t('tasks:taskTypes.fieldsShownForType', { name: type.name })
            : t('tasks:taskTypes.fieldsHiddenForType', {
                count: hidden.length,
                name: type.name
              })}{' '}
          <Button size="sm" variant="ghost" onClick={() => setShowHidden((value) => !value)}>
            {showHidden ? t('tasks:taskTypes.hideThem') : t('tasks:taskTypes.showThem')}
          </Button>
        </p>
      )}
    </TaskDrawerSection>
  )
}
