import { useMemo, type ReactNode } from 'react'
import type { PlanningFieldDefinition, PlanningWorkItem } from '@shared/nexus-api'
import type { FilterNames, TaskFilterCondition } from '@shared/task-filter'
import { useProjectColumns } from '../../context/ColumnsContext'
import type { TaskView } from '../../hooks/useTaskFilters'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, FilterBuilder, SearchField, type FilterChoices } from '../../ui'
import { User } from '../../ui/icons'
import { usePeople } from '../../context/PeopleContext'
import { peopleOptions } from './task-options'
import { ViewsMenu } from './ViewsMenu'
import './TaskToolbar.css'
import { t } from '@shared/i18n'

/** "Assignee is me", the condition the "Assigned to me" toggle adds and removes. */
function isMine(condition: TaskFilterCondition): boolean {
  return (
    condition.field === 'assignee' &&
    condition.op === 'is' &&
    Array.isArray(condition.value) &&
    condition.value.length === 1 &&
    condition.value[0] === 'me'
  )
}

/** What the filter fields read and set: a view's filter, search and saved views. */
export type TaskFilterFieldsValue = TaskView<object>

/**
 * What every task view's toolbar starts with (Board, List, Calendar,
 * Timeline): the Views menu, the search box, "Assigned to me" (a shortcut
 * for the chip "Assignee is me") and the filter chips (FilterBuilder), then
 * the view's own extras (`children`).
 */
export function TaskFilterFields({
  filters,
  ws,
  workItems,
  children
}: {
  filters: TaskFilterFieldsValue
  ws: Pick<PlanningWorkspace, 'milestones' | 'goals'> & {
    /** The project's custom fields (R2.2), offered in Add filter. */
    fields?: readonly PlanningFieldDefinition[]
  }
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
  const mine = filters.filter.conditions.some(isMine)
  // This project's column words, and only the columns it shows (R2.4).
  const columns = useProjectColumns()
  const names: FilterNames = {
    person: (id) => people.all.find((person) => person.id === id)?.name,
    milestone: (id) => ws.milestones.find((milestone) => milestone.id === id)?.name,
    goal: (id) => ws.goals.find((goal) => goal.id === id)?.title,
    customField: (id) => ws.fields?.find((field) => field.id === id),
    columns
  }
  return (
    <>
      <ViewsMenu view={filters} />
      <SearchField
        label={t('tasks:taskFilterFields.searchTasks')}
        placeholder={t('tasks:taskFilterFields.searchTasks')}
        className="task-toolbar__search"
        slashShortcut
        value={filters.query}
        onChange={(event) => filters.setQuery(event.target.value)}
        onClear={() => filters.setQuery('')}
      />
      {people.me && (
        <Button
          size="sm"
          variant={mine ? 'secondary' : 'ghost'}
          icon={User}
          aria-pressed={mine}
          onClick={() =>
            filters.setFilter({
              ...filters.filter,
              conditions: mine
                ? filters.filter.conditions.filter((condition) => !isMine(condition))
                : [...filters.filter.conditions, { field: 'assignee', op: 'is', value: ['me'] }]
            })
          }
        >
          {t('tasks:taskFilterFields.assignedMe')}
        </Button>
      )}
      <FilterBuilder
        value={filters.filter}
        onChange={filters.setFilter}
        choices={choices}
        names={names}
        customFields={ws.fields}
      />
      {children}
    </>
  )
}
