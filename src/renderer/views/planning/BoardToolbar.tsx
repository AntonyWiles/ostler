import { useRef, useState, type ReactNode } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, Checkbox, Popover, SegmentedControl, Select, Toolbar } from '../../ui'
import { SlidersHorizontal } from '../../ui/icons'
import { TaskFilterFields } from './TaskFilterFields'
import './TaskToolbar.css'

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

  return (
    <>
      <Toolbar
        label="Board filters"
        className="task-toolbar nexus-planning-board-toolbar"
        end={
          <>
            <span className="task-toolbar__count" aria-live="polite">
              {ws.filteredWorkItems.length} of {ws.workItems.length} tasks
            </span>
            <Button
              ref={viewButtonRef}
              size="sm"
              variant="ghost"
              icon={SlidersHorizontal}
              aria-haspopup="dialog"
              aria-expanded={viewOpen}
              onClick={() => setViewOpen((open) => !open)}
            >
              View options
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
        label="View options"
        placement="bottom-end"
        className="task-view-options"
      >
        <Select
          label="Group by"
          size="sm"
          value={ws.boardGroupBy}
          onChange={(event) => ws.setBoardGroupBy(event.target.value as GroupBy)}
          options={[
            { value: 'none', label: 'None' },
            { value: 'milestone', label: 'Milestone' },
            { value: 'goal', label: 'Goal' },
            { value: 'origin', label: 'Origin' },
            { value: 'assignee', label: 'Assignee' }
          ]}
        />
        <Select
          label="Sort by"
          size="sm"
          value={ws.boardSortBy}
          onChange={(event) => ws.setBoardSortBy(event.target.value as SortBy)}
          options={[
            { value: 'manual', label: 'Manual' },
            { value: 'priority', label: 'Priority' },
            { value: 'targetDate', label: 'Due date' },
            { value: 'title', label: 'Title' },
            { value: 'created', label: 'Created' }
          ]}
        />
        {ws.boardSortBy !== 'manual' && (
          <SegmentedControl
            label="Sort direction"
            size="sm"
            value={ws.boardSortDir}
            onChange={ws.setBoardSortDir}
            options={[
              { value: 'asc', label: 'Ascending' },
              { value: 'desc', label: 'Descending' }
            ]}
          />
        )}
        <Checkbox
          label="Hide done"
          checked={ws.boardHideDone}
          onChange={(event) => ws.setBoardHideDone(event.target.checked)}
        />
        {ws.boardGroupBy === 'none' && (
          <p className="task-view-options__hint">
            Arrow keys or J and K move between cards, Shift with Left or Right moves a card to the
            next column, and Enter opens it.
          </p>
        )}
      </Popover>
    </>
  )
}
