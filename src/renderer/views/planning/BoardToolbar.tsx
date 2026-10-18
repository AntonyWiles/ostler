import { useRef, useState, type ReactNode } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Checkbox, Popover, SegmentedControl, Select, Toolbar } from '../../ui'
import { SlidersHorizontal } from '../../ui/icons'
import { TaskFilterFields } from './TaskFilterFields'
import { HiddenTasksNote } from './HiddenTasksNote'
import { fieldColumnId, isGroupableField } from '@shared/planning/list'
import './TaskToolbar.css'
import { t } from '@shared/i18n'
import { useLevelRule } from '../../navigation/interface-level'

type GroupBy = PlanningWorkspace['boardGroupBy']
type SortBy = PlanningWorkspace['boardSortBy']

/**
 * The Board's one toolbar row: its views, search and filters, and grouping
 * and sorting under "View options".
 * `end` holds the view's own action (Suggest tasks, when AI is set up).
 */
export function BoardFilterBar({ ws, end }: { ws: PlanningWorkspace; end?: ReactNode }) {
  const viewButtonRef = useRef<HTMLButtonElement | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  // How much to show: a grouping the level leaves out still shows while the Board uses it.
  const shown = useLevelRule()
  const groupShown = (key: Parameters<typeof shown>[0], value: GroupBy) =>
    shown(key, ws.boardGroupBy === value)

  return (
    <>
      <Toolbar
        label={t('tasks:boardToolbar.boardFilters')}
        className="task-toolbar nexus-planning-board-toolbar"
        end={
          <>
            <span className="task-toolbar__count" aria-live="polite">
              {t('tasks:boardToolbar.tasks', {
                filteredWorkItemCount: ws.filteredWorkItems.length,
                workItemCount: ws.workItems.length
              })}
            </span>
            <HiddenTasksNote hidden={ws.boardHidden} />
            <Button
              ref={viewButtonRef}
              size="sm"
              variant="ghost"
              icon={SlidersHorizontal}
              aria-haspopup="dialog"
              aria-expanded={viewOpen}
              onClick={() => setViewOpen((open) => !open)}
            >
              {t('tasks:boardToolbar.viewOptions')}
            </Button>
            {end}
          </>
        }
      >
        <TaskFilterFields ws={ws} workItems={ws.workItems} filters={ws.boardView} />
      </Toolbar>

      <Popover
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        anchorRef={viewButtonRef}
        label={t('tasks:boardToolbar.viewOptions')}
        placement="bottom-end"
        className="task-view-options"
      >
        <Select
          label={t('tasks:boardToolbar.group')}
          size="sm"
          value={ws.boardGroupBy}
          onChange={(event) => ws.setBoardGroupBy(event.target.value as GroupBy)}
          options={[
            { value: 'none', label: t('tasks:boardToolbar.none') },
            ...(groupShown('group:milestone', 'milestone')
              ? [{ value: 'milestone', label: t('tasks:boardToolbar.milestone') }]
              : []),
            ...(groupShown('group:goal', 'goal')
              ? [{ value: 'goal', label: t('tasks:boardToolbar.goal') }]
              : []),
            ...(groupShown('group:origin', 'origin')
              ? [{ value: 'origin', label: t('tasks:boardToolbar.origin') }]
              : []),
            { value: 'assignee', label: t('tasks:boardToolbar.assignee') },
            // Offered once the project has an iteration (R6.1).
            ...(ws.iterations.length > 0 || ws.boardGroupBy === 'iteration'
              ? [{ value: 'iteration', label: t('tasks:iterations.field') }]
              : []),
            // And once it has a task type (N2.7a).
            ...((ws.taskTypes.length > 0 && shown('group:type')) || ws.boardGroupBy === 'type'
              ? [{ value: 'type', label: t('tasks:taskTypes.field') }]
              : []),
            ...ws.fields
              .filter(isGroupableField)
              .map((field) => ({ value: fieldColumnId(field.id), label: field.name }))
          ]}
        />
        <Select
          label={t('tasks:boardToolbar.sort')}
          size="sm"
          value={ws.boardSortBy}
          onChange={(event) => ws.setBoardSortBy(event.target.value as SortBy)}
          options={[
            { value: 'manual', label: t('tasks:boardToolbar.manual') },
            { value: 'priority', label: t('tasks:boardToolbar.priority') },
            { value: 'targetDate', label: t('tasks:boardToolbar.dueDate') },
            { value: 'title', label: t('tasks:boardToolbar.title') },
            { value: 'created', label: t('tasks:boardToolbar.created') }
          ]}
        />
        {ws.boardSortBy !== 'manual' && (
          <SegmentedControl
            label={t('tasks:boardToolbar.sortDirection')}
            size="sm"
            value={ws.boardSortDir}
            onChange={ws.setBoardSortDir}
            options={[
              { value: 'asc', label: t('tasks:boardToolbar.ascending') },
              { value: 'desc', label: t('tasks:boardToolbar.descending') }
            ]}
          />
        )}
        <Checkbox
          label={t('tasks:boardToolbar.hideDone')}
          checked={ws.boardHideDone}
          onChange={(event) => ws.setBoardHideDone(event.target.checked)}
        />
        {ws.fields.length > 0 && (
          <fieldset className="task-view-options__fields">
            <legend className="task-view-options__legend">
              {t('tasks:boardToolbar.fieldsOnCards')}
            </legend>
            {ws.fields.map((field) => (
              <Checkbox
                key={field.id}
                label={field.name}
                checked={ws.boardCardFields.includes(field.id)}
                onChange={(event) =>
                  ws.setBoardCardFields(
                    event.target.checked
                      ? [...ws.boardCardFields, field.id]
                      : ws.boardCardFields.filter((id) => id !== field.id)
                  )
                }
              />
            ))}
          </fieldset>
        )}
        {ws.boardSortBy !== 'manual' && (
          <p className="task-view-options__hint">
            {t('tasks:boardView.sortedHint', {
              sort: t(`tasks:boardView.sortName.${ws.boardSortBy}`)
            })}
          </p>
        )}
        {ws.boardGroupBy === 'none' && (
          <p className="task-view-options__hint">{t('tasks:boardToolbar.arrowKeysJK')}</p>
        )}
      </Popover>
    </>
  )
}
