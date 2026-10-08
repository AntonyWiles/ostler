import type { PlanningWorkItem } from '../nexus-api'

/**
 * The dependencies still standing between a work item and being startable, in
 * the order the item lists them. The one rule for the Board (cards, the Queue
 * button) and the main process (queueing, and every claim path the harness
 * offers an agent).
 *
 * What counts as "done" differs only in what each side can see, so the caller
 * supplies it: the renderer asks for the projected Board column, and main also
 * reads the harness's stored state for a session chaining its own work.
 *
 * - A dependency that no longer exists is not in the way.
 * - A parent is never in the way of its own subtask. Rows saved before parent
 *   dependencies were rejected would otherwise wait forever: a parent is never
 *   dispatched, so it never reaches done.
 */
export function unmetDependencyIds(
  item: Pick<PlanningWorkItem, 'dependencyIds' | 'parentWorkItemId'>,
  getItem: (id: string) => PlanningWorkItem | undefined,
  isDone: (dependency: PlanningWorkItem) => boolean
): string[] {
  return item.dependencyIds.filter((dependencyId) => {
    const dependency = getItem(dependencyId)
    if (!dependency) return false
    if (item.parentWorkItemId && dependencyId === item.parentWorkItemId) return false
    return !isDone(dependency)
  })
}
