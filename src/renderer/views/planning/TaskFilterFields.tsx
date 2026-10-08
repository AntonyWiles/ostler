import type { ReactNode } from 'react'
import type { PlanningPriority, PlanningWorkItem } from '@shared/nexus-api'
import type { TaskFilters } from '../../hooks/useTaskFilters'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, SearchField, Select } from '../../ui'
import { User, X } from '../../ui/icons'
import { usePeople } from '../../context/PeopleContext'
import { peopleOptions, PRIORITY_OPTIONS } from './task-options'
import './TaskToolbar.css'

/** What the filter fields read and set: a view's filters without the view options. */
export type TaskFilterFieldsValue = Omit<TaskFilters, 'hideDone' | 'setHideDone' | 'replace'>

/**
 * The filter fields every task view's toolbar starts with (the Board and the
 * List): search, priority, milestone, goal and assignee, "Assigned to me",
 * then the view's own extras (`children`) and "Clear filters" while anything
 * is filtered.
 */
export function TaskFilterFields({
  filters,
  ws,
  workItems,
  children
}: {
  filters: TaskFilterFieldsValue
  ws: Pick<PlanningWorkspace, 'milestones' | 'goals'>
  /** The view's tasks, so archived people who still have work are offered. */
  workItems: readonly PlanningWorkItem[]
  children?: ReactNode
}) {
  const people = usePeople()
  const me = people.me
  const mine = me !== null && filters.assigneeId === me.id
  return (
    <>
      <SearchField
        label="Search tasks"
        placeholder="Search tasks"
        className="task-toolbar__search"
        slashShortcut
        value={filters.query}
        onChange={(event) => filters.setQuery(event.target.value)}
        onClear={() => filters.setQuery('')}
      />
      <Select
        label="Priority"
        hideLabel
        size="sm"
        value={filters.priority}
        onChange={(event) => filters.setPriority(event.target.value as PlanningPriority | 'all')}
        options={[{ value: 'all', label: 'All priorities' }, ...PRIORITY_OPTIONS]}
      />
      <Select
        label="Milestone"
        hideLabel
        size="sm"
        value={filters.milestoneId}
        onChange={(event) => filters.setMilestoneId(event.target.value)}
        options={[
          { value: 'all', label: 'All milestones' },
          { value: 'none', label: 'No milestone' },
          ...ws.milestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
        ]}
      />
      <Select
        label="Goal"
        hideLabel
        size="sm"
        value={filters.goalId}
        onChange={(event) => filters.setGoalId(event.target.value)}
        options={[
          { value: 'all', label: 'All goals' },
          { value: 'none', label: 'No goal' },
          ...ws.goals.map((goal) => ({ value: goal.id, label: goal.title }))
        ]}
      />
      <Select
        label="Assignee"
        hideLabel
        size="sm"
        value={filters.assigneeId}
        onChange={(event) => filters.setAssigneeId(event.target.value)}
        options={[
          { value: 'all', label: 'Anyone' },
          { value: 'none', label: 'Unassigned' },
          ...peopleOptions(people, workItems)
        ]}
      />
      {me && (
        <Button
          size="sm"
          variant={mine ? 'secondary' : 'ghost'}
          icon={User}
          aria-pressed={mine}
          onClick={() => filters.setAssigneeId(mine ? 'all' : me.id)}
        >
          Assigned to me
        </Button>
      )}
      {children}
      {filters.isFiltered && (
        <Button size="sm" variant="ghost" icon={X} onClick={filters.clear}>
          Clear filters
        </Button>
      )}
    </>
  )
}
