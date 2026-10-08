import { useRef, useState, type ReactNode } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  Button,
  Checkbox,
  Dialog,
  Menu,
  Popover,
  SegmentedControl,
  Select,
  TextField,
  Toolbar,
  useConfirm,
  type MenuEntry
} from '../../ui'
import { Bookmark, Pencil, Plus, SlidersHorizontal, Trash2 } from '../../ui/icons'
import { TaskFilterFields } from './TaskFilterFields'
import './TaskToolbar.css'

type GroupBy = PlanningWorkspace['boardGroupBy']
type SortBy = PlanningWorkspace['boardSortBy']

/**
 * The Board's one toolbar row: search, the priority, milestone and goal
 * filters, saved filters, and grouping and sorting under "View options".
 * `end` holds the view's own action (Suggest tasks, when AI is set up).
 */
export function BoardFilterBar({ ws, end }: { ws: PlanningWorkspace; end?: ReactNode }) {
  const confirm = useConfirm()
  const viewButtonRef = useRef<HTMLButtonElement | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  // Named in a small dialog: Electron implements no window.prompt().
  const [naming, setNaming] = useState<null | 'save' | 'rename'>(null)
  const [presetName, setPresetName] = useState('')
  const selectedPreset = ws.boardPresets.find(
    (candidate) => candidate.id === ws.selectedBoardPresetId
  )

  const submitPresetName = () => {
    const name = presetName.trim()
    if (!name) return
    if (naming === 'save') void ws.saveBoardPreset(name)
    else if (naming === 'rename' && selectedPreset)
      void ws.renameBoardPreset(selectedPreset.id, name)
    setNaming(null)
  }

  const deleteSelectedPreset = async () => {
    if (!selectedPreset) return
    const ok = await confirm({
      title: `Delete the saved filter "${selectedPreset.name}"?`,
      body: 'The saved filter is removed. The tasks it matched are not changed.',
      confirmLabel: 'Delete saved filter',
      tone: 'danger'
    })
    if (ok) void ws.deleteBoardPreset(selectedPreset.id)
  }

  const presetActions: MenuEntry[] = [
    {
      label: 'Save current filters…',
      icon: Plus,
      onSelect: () => {
        setPresetName('')
        setNaming('save')
      }
    },
    {
      label: 'Rename saved filter…',
      icon: Pencil,
      disabled: !selectedPreset,
      onSelect: () => {
        setPresetName(selectedPreset?.name ?? '')
        setNaming('rename')
      }
    },
    {
      label: 'Delete saved filter',
      icon: Trash2,
      tone: 'danger',
      disabled: !selectedPreset,
      onSelect: () => void deleteSelectedPreset()
    }
  ]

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
        <TaskFilterFields
          ws={ws}
          workItems={ws.workItems}
          filters={{
            query: ws.boardQuery,
            setQuery: ws.setBoardQuery,
            priority: ws.boardPriority,
            setPriority: ws.setBoardPriority,
            milestoneId: ws.boardMilestoneId,
            setMilestoneId: ws.setBoardMilestoneId,
            goalId: ws.boardGoalId,
            setGoalId: ws.setBoardGoalId,
            assigneeId: ws.boardAssigneeId,
            setAssigneeId: ws.setBoardAssigneeId,
            isFiltered: ws.boardFiltersActive,
            clear: ws.clearBoardFilters
          }}
        >
          <div className="task-toolbar__presets">
            <Select
              label="Saved filters"
              hideLabel
              size="sm"
              value={ws.selectedBoardPresetId}
              onChange={(event) => ws.applyBoardPreset(event.target.value)}
              options={[
                { value: '', label: 'Saved filters' },
                ...ws.boardPresets.map((preset) => ({ value: preset.id, label: preset.name }))
              ]}
            />
            <Menu
              label="Saved filter actions"
              items={presetActions}
              renderTrigger={(trigger) => (
                <Button {...trigger} size="sm" variant="ghost" icon={Bookmark}>
                  Save…
                </Button>
              )}
            />
          </div>
        </TaskFilterFields>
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

      <Dialog
        open={naming !== null}
        onClose={() => setNaming(null)}
        size="sm"
        title={naming === 'rename' ? 'Rename saved filter' : 'Save current filters'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setNaming(null)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!presetName.trim()} onClick={submitPresetName}>
              {naming === 'rename' ? 'Rename' : 'Save'}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submitPresetName()
          }}
        >
          <TextField
            label="Name"
            data-autofocus
            maxLength={80}
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
          />
        </form>
      </Dialog>
    </>
  )
}
