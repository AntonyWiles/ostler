import { useEffect, useState } from 'react'
import {
  MAX_COLUMN_NAME_LENGTH,
  type PlanningColumnSettings,
  type PlanningWorkItemStatus,
  type UpdatePlanningColumnSettingsInput
} from '@shared/ostler-api'
import { AGENT_STATUSES, HIDEABLE_STATUSES, isStatusHidden } from '@shared/board-columns'
import { TASK_STATUSES, TASK_STATUS_LABELS, taskStatusLabel } from '@shared/task-labels'
import { Checkbox, TextField } from '../ui'
import { useAllProjectColumns, useProjectColumns } from '../context/ColumnsContext'
import { t } from '@shared/i18n'

/**
 * A project's Board columns (R2.4, D34), in Project settings › Board: a name
 * for each column (blank goes back to the standard word) and a Show switch
 * for Ready, Blocked and In review. Main refuses to hide a column that holds
 * tasks, or one agents use; the refusal shows as the dialog's error.
 */
export function ProjectColumnsManager({
  projectId,
  agentsLocked,
  onError,
  onSaved
}: {
  projectId: string
  /** Agents are on and the project has a folder: Ready and In review stay. */
  agentsLocked: boolean
  onError: (error: string | null) => void
  onSaved: () => void
}) {
  const known = useProjectColumns(projectId)
  const { set } = useAllProjectColumns()
  const [columns, setColumns] = useState<PlanningColumnSettings>(known)
  const [drafts, setDrafts] = useState<Partial<Record<PlanningWorkItemStatus, string>>>({})

  // A change from elsewhere (the automation API) shows here too.
  useEffect(() => setColumns(known), [known])

  const save = async (change: UpdatePlanningColumnSettingsInput) => {
    const result = await window.ostlerAPI.updatePlanningColumnSettings(projectId, change)
    if (!result.ok) return onError(result.error)
    setColumns(result.value)
    set(projectId, result.value)
    onError(null)
    onSaved()
  }

  const saveName = (status: PlanningWorkItemStatus) => {
    const draft = drafts[status]
    setDrafts(({ [status]: _done, ...rest }) => rest)
    if (draft === undefined || draft.trim() === (columns.names[status] ?? '')) return
    void save({ names: { [status]: draft } })
  }

  const setShown = (status: PlanningWorkItemStatus, shown: boolean) =>
    void save({
      hidden: shown
        ? columns.hidden.filter((entry) => entry !== status)
        : [...columns.hidden, status]
    })

  return (
    <div className="ostler-project-columns">
      {TASK_STATUSES.map((status) => {
        const hideable = HIDEABLE_STATUSES.includes(status)
        const locked = agentsLocked && AGENT_STATUSES.includes(status)
        const word = taskStatusLabel(status, columns)
        return (
          <div key={status} className="ostler-project-columns__row">
            <TextField
              label={t('projects:boardColumns.nameFor', { status: TASK_STATUS_LABELS[status] })}
              value={drafts[status] ?? columns.names[status] ?? ''}
              placeholder={TASK_STATUS_LABELS[status]}
              maxLength={MAX_COLUMN_NAME_LENGTH}
              onChange={(event) =>
                setDrafts((current) => ({ ...current, [status]: event.target.value }))
              }
              onBlur={() => saveName(status)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveName(status)
              }}
            />
            {hideable ? (
              <Checkbox
                label={t('projects:boardColumns.show', { column: word })}
                hint={locked ? t('projects:boardColumns.agentsUseIt') : undefined}
                checked={!isStatusHidden(status, columns)}
                disabled={locked && !isStatusHidden(status, columns)}
                onChange={(event) => setShown(status, event.target.checked)}
              />
            ) : (
              <span className="ostler-project-settings-muted">
                {t('projects:boardColumns.alwaysShown')}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
