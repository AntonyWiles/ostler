import { useMemo, type ReactNode } from 'react'
import type { PlanningWorkItem } from '@shared/nexus-api'
import type { FilterNames } from '@shared/task-filter'
import type { TaskView } from '../../hooks/useTaskFilters'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { FilterBuilder, SearchField, type FilterChoices } from '../../ui'
import { usePeople } from '../../context/PeopleContext'
import { peopleOptions } from './task-options'
import { ViewsMenu } from './ViewsMenu'
import './TaskToolbar.css'

/** What the filter fields read and set: a view's filter, search and saved views. */
export type TaskFilterFieldsValue = TaskView<object>

/**
 * What every task view's toolbar starts with (Board, List, Calendar,
 * Timeline): the Views menu, the search box and the filter chips
 * (FilterBuilder), then the view's own extras (`children`).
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
  const choices: FilterChoices = useMemo(
    () => ({
      people: peopleOptions(people, workItems),
      milestones: ws.milestones.map((milestone) => ({
        value: milestone.id,
        label: milestone.name
      })),
      goals: ws.goals.map((goal) => ({ value: goal.id, label: goal.title })),
      labels: [...new Set(workItems.flatMap((item) => item.labels))]
        .sort((a, b) => a.localeCompare(b))
        .map((label) => ({ value: label, label }))
    }),
    [people, workItems, ws.milestones, ws.goals]
  )
  const names: FilterNames = {
    person: (id) => people.all.find((person) => person.id === id)?.name,
    milestone: (id) => ws.milestones.find((milestone) => milestone.id === id)?.name,
    goal: (id) => ws.goals.find((goal) => goal.id === id)?.title
  }
  return (
    <>
      <ViewsMenu view={filters} />
      <SearchField
        label="Search tasks"
        placeholder="Search tasks"
        className="task-toolbar__search"
        slashShortcut
        value={filters.query}
        onChange={(event) => filters.setQuery(event.target.value)}
        onClear={() => filters.setQuery('')}
      />
      <FilterBuilder
        value={filters.filter}
        onChange={filters.setFilter}
        choices={choices}
        names={names}
      />
      {children}
    </>
  )
}
