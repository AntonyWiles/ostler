import type { PlanningWorkItem } from '@shared/nexus-api'
import { dependencyCandidates } from '@shared/planning/dependencies'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Combobox, IconButton, StatusBadge } from '../../ui'
import { X } from '../../ui/icons'
import { t } from '@shared/i18n'

/**
 * What this task waits on: a picker to add one, and the list with each one's
 * status. The picker offers what the main process accepts
 * (`dependencyCandidates`); anything already listed can always be removed.
 */
export function TaskDependencies({
  ws,
  item,
  openTask
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
  /** Opens another task in the drawer (asking first about unsaved edits). */
  openTask: (task: PlanningWorkItem) => void
}) {
  const chosen = ws.editDependencyIds
  const options = dependencyCandidates(item, ws.workItems)
    .filter((candidate) => !chosen.includes(candidate.id))
    .map((candidate) => ({
      value: candidate.id,
      label: candidate.title,
      description:
        ws.projectedStatus(candidate) === 'done' ? t('tasks:taskDependencies.done') : undefined
    }))

  return (
    <div className="task-dependencies">
      {chosen.length > 0 && (
        <ul className="task-dependencies__list" aria-label={t('tasks:taskDependencies.waits')}>
          {chosen.map((id) => {
            const dependency = ws.workItemsById.get(id)
            const title = dependency?.title ?? t('tasks:taskDependencies.taskNoLongerExists')
            return (
              <li key={id} className="task-dependencies__row">
                {dependency && <StatusBadge status={ws.projectedStatus(dependency)} iconOnly />}
                {dependency ? (
                  <button
                    type="button"
                    className="task-dependencies__open"
                    title={t('tasks:taskDependencies.openTask')}
                    onClick={() => openTask(dependency)}
                  >
                    {title}
                  </button>
                ) : (
                  <span className="task-dependencies__missing">{title}</span>
                )}
                <IconButton
                  size="sm"
                  icon={X}
                  label={t('tasks:taskDependencies.removeDependencies', { title })}
                  onClick={() =>
                    ws.setEditDependencyIds((current) => current.filter((other) => other !== id))
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
      <Combobox
        label={t('tasks:taskDependencies.addDependency')}
        hideLabel
        placeholder={
          item.parentWorkItemId
            ? t('tasks:taskDependencies.addTaskPhaseWaits')
            : t('tasks:taskDependencies.addTaskWaits')
        }
        emptyText={
          ws.workItems.length === 1
            ? t('tasks:taskDependencies.addAnotherTaskSet')
            : t('tasks:taskDependencies.noMatchingTasks')
        }
        options={options}
        value={null}
        onChange={(id) => {
          if (id) ws.setEditDependencyIds((current) => [...current, id])
        }}
      />
    </div>
  )
}
