import type { PlanningWorkItem } from '@shared/nexus-api'
import { dependencyCandidates } from '@shared/planning/dependencies'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Combobox, IconButton, StatusBadge } from '../../ui'
import { X } from '../../ui/icons'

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
      description: ws.projectedStatus(candidate) === 'done' ? 'Done' : undefined
    }))

  return (
    <div className="task-dependencies">
      {chosen.length > 0 && (
        <ul className="task-dependencies__list" aria-label="Waits on">
          {chosen.map((id) => {
            const dependency = ws.workItemsById.get(id)
            const title = dependency?.title ?? 'A task that no longer exists'
            return (
              <li key={id} className="task-dependencies__row">
                {dependency && <StatusBadge status={ws.projectedStatus(dependency)} iconOnly />}
                {dependency ? (
                  <button
                    type="button"
                    className="task-dependencies__open"
                    title="Open this task"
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
                  label={`Remove ${title} from dependencies`}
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
        label="Add a dependency"
        hideLabel
        placeholder={
          item.parentWorkItemId ? 'Add a task in this phase it waits on' : 'Add a task it waits on'
        }
        emptyText={
          ws.workItems.length === 1
            ? 'Add another task to set up a dependency'
            : 'No matching tasks'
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
