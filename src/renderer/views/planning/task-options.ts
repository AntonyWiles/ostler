import type { PlanningWorkItem } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import type { PeopleState } from '../../context/PeopleContext'

/**
 * People to offer for filtering or assigning: everyone not archived, plus
 * archived people who still have work in this view.
 */
export function peopleOptions(people: PeopleState, workItems: readonly PlanningWorkItem[]) {
  const assigned = new Set(workItems.map((item) => item.assigneeId))
  return people.all
    .filter((person) => person.archivedAt === null || assigned.has(person.id))
    .map((person) => ({
      value: person.id,
      label: person.isMe ? `${person.name} (you)` : person.name
    }))
}

/** Priorities, highest first, as select options. */
export const PRIORITY_OPTIONS = [...TASK_PRIORITIES]
  .reverse()
  .map((priority) => ({ value: priority, label: taskPriorityLabel(priority) }))
