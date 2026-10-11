import type { PlanningWorkItem } from '@shared/nexus-api'
import { dependencyCandidates } from '@shared/planning/dependencies'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { WaitsOnField, type WaitsOnChoice } from './WaitsOnField'
import { t } from '@shared/i18n'

/**
 * What this task waits on, in the drawer: the list and its picker. The
 * picker offers what the main process accepts (`dependencyCandidates`);
 * anything already listed can always be removed.
 */
export function TaskDependencies({
  ws,
  item,
  openTask
}: {
  ws: PlanningWorkspace
  item: PlanningWorkItem
  /** Opens another task in the drawer, saving what is typed in this one first. */
  openTask: (task: PlanningWorkItem) => void
}) {
  return (
    <WaitsOnField
      chosen={waitsOnChoices(ws, ws.editDependencyIds, openTask)}
      options={dependencyCandidates(item, ws.workItems)
        .filter((candidate) => !ws.editDependencyIds.includes(candidate.id))
        .map((candidate) => ({
          value: candidate.id,
          label: candidate.title,
          description:
            ws.projectedStatus(candidate) === 'done' ? t('tasks:taskDependencies.done') : undefined
        }))}
      onAdd={(id) => ws.setEditDependencyIds([...ws.editDependencyIds, id])}
      onRemove={(id) =>
        ws.setEditDependencyIds(ws.editDependencyIds.filter((other) => other !== id))
      }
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
    />
  )
}

/** The chosen tasks as the list shows them, in the order they were chosen. */
export function waitsOnChoices(
  ws: PlanningWorkspace,
  ids: string[],
  openTask?: (task: PlanningWorkItem) => void
): WaitsOnChoice[] {
  return ids.map((id) => {
    const dependency = ws.workItemsById.get(id)
    if (!dependency) {
      return { id, title: t('tasks:taskDependencies.taskNoLongerExists'), missing: true }
    }
    return {
      id,
      title: dependency.title,
      status: ws.projectedStatus(dependency),
      onOpen: openTask ? () => openTask(dependency) : undefined
    }
  })
}
