import { useRef, useState, type ReactNode } from 'react'
import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  Button,
  Checkbox,
  DateField,
  Dialog,
  Menu,
  Popover,
  SearchField,
  SegmentedControl,
  Select,
  TextField,
  Toolbar,
  useConfirm,
  useToast,
  type MenuEntry
} from '../../ui'
import {
  Bookmark,
  Bot,
  CalendarDays,
  Pencil,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
  User,
  X
} from '../../ui/icons'
import { useFeatures } from '../../navigation/features'
import { usePeople, type PeopleState } from '../../context/PeopleContext'

/**
 * People to offer for filtering or assigning: everyone not archived, plus
 * archived people who still have work on this board.
 */
function peopleOptions(people: PeopleState, workItems: PlanningWorkItem[]) {
  const assigned = new Set(workItems.map((item) => item.assigneeId))
  return people.all
    .filter((person) => person.archivedAt === null || assigned.has(person.id))
    .map((person) => ({
      value: person.id,
      label: person.isMe ? `${person.name} (you)` : person.name
    }))
}

type GroupBy = PlanningWorkspace['boardGroupBy']
type SortBy = PlanningWorkspace['boardSortBy']

const PRIORITY_OPTIONS = [...TASK_PRIORITIES]
  .reverse()
  .map((priority) => ({ value: priority, label: taskPriorityLabel(priority) }))

/**
 * The Board's one toolbar row: search, the priority, milestone and goal
 * filters, saved filters, and grouping and sorting under "View options".
 * `end` holds the view's own action (Suggest tasks, when AI is set up).
 */
export function BoardFilterBar({ ws, end }: { ws: PlanningWorkspace; end?: ReactNode }) {
  const confirm = useConfirm()
  const people = usePeople()
  const me = people.me
  const mine = me !== null && ws.boardAssigneeId === me.id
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
        className="board-toolbar nexus-planning-board-toolbar"
        end={
          <>
            <span className="board-toolbar__count" aria-live="polite">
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
        <SearchField
          label="Search tasks"
          placeholder="Search tasks"
          className="board-toolbar__search"
          slashShortcut
          value={ws.boardQuery}
          onChange={(event) => ws.setBoardQuery(event.target.value)}
          onClear={() => ws.setBoardQuery('')}
        />
        <Select
          label="Priority"
          hideLabel
          size="sm"
          value={ws.boardPriority}
          onChange={(event) => ws.setBoardPriority(event.target.value as PlanningPriority | 'all')}
          options={[{ value: 'all', label: 'All priorities' }, ...PRIORITY_OPTIONS]}
        />
        <Select
          label="Milestone"
          hideLabel
          size="sm"
          value={ws.boardMilestoneId}
          onChange={(event) => ws.setBoardMilestoneId(event.target.value)}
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
          value={ws.boardGoalId}
          onChange={(event) => ws.setBoardGoalId(event.target.value)}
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
          value={ws.boardAssigneeId}
          onChange={(event) => ws.setBoardAssigneeId(event.target.value)}
          options={[
            { value: 'all', label: 'Anyone' },
            { value: 'none', label: 'Unassigned' },
            ...peopleOptions(people, ws.workItems)
          ]}
        />
        {me && (
          <Button
            size="sm"
            variant={mine ? 'secondary' : 'ghost'}
            icon={User}
            aria-pressed={mine}
            onClick={() => ws.setBoardAssigneeId(mine ? 'all' : me.id)}
          >
            Assigned to me
          </Button>
        )}
        <div className="board-toolbar__presets">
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
        {ws.boardFiltersActive && (
          <Button size="sm" variant="ghost" icon={X} onClick={ws.clearBoardFilters}>
            Clear filters
          </Button>
        )}
      </Toolbar>

      <Popover
        open={viewOpen}
        onClose={() => setViewOpen(false)}
        anchorRef={viewButtonRef}
        label="View options"
        placement="bottom-end"
        className="board-view-options"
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
          <p className="board-view-options__hint">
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

/**
 * Replaces the filter row while tasks are selected: what can be done to all
 * of them at once. Moves follow the single-task rules: a task queued for an
 * agent moves through the queue, so a bulk move leaves it where it is.
 */
export function BoardBulkBar({
  ws,
  selectedIds,
  onClear
}: {
  ws: PlanningWorkspace
  selectedIds: string[]
  onClear: () => void
}) {
  const features = useFeatures()
  const people = usePeople()
  const { toast } = useToast()
  const dueButtonRef = useRef<HTMLButtonElement | null>(null)
  const [dueOpen, setDueOpen] = useState(false)
  const [due, setDue] = useState('')
  const labelsButtonRef = useRef<HTMLButtonElement | null>(null)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [label, setLabel] = useState('')
  const selected = selectedIds
    .map((id) => ws.workItemsById.get(id))
    .filter((item): item is PlanningWorkItem => item !== undefined)
  // Everything Ready counts, not just what could start this second: queued
  // work whose dependencies are still open waits in the queue and releases
  // itself, which is the whole point of queuing a column at once.
  const queueable = selected.filter((item) => item.status === 'ready' && !item.linkedHarnessTaskId)

  const finish = () => onClear()

  const moveTo = async (status: PlanningWorkItemStatus) => {
    const movable = selected.filter((item) => !item.linkedHarnessTaskId)
    const kept = selected.length - movable.length
    await ws.bulkUpdateWorkItems(
      movable.map((item) => item.id),
      { status }
    )
    if (kept > 0)
      toast({
        title: `${kept} queued task${kept === 1 ? ' was' : 's were'} not moved`,
        body: 'A task queued for an agent moves through the queue: drag it to Blocked to hold it.'
      })
    finish()
  }

  const applyLabel = async (mode: 'add' | 'remove') => {
    const text = label.trim()
    if (!text) return
    await ws.bulkUpdateWorkItems(selectedIds, (item) => ({
      labels:
        mode === 'add'
          ? [...new Set([...item.labels, text])]
          : item.labels.filter((existing) => existing !== text)
    }))
    setLabel('')
    setLabelsOpen(false)
    finish()
  }

  return (
    <Toolbar label="Bulk actions" className="board-toolbar board-bulk-bar">
      <strong className="board-bulk-bar__count">{selectedIds.length} selected</strong>
      <Select
        label="Move to status"
        hideLabel
        size="sm"
        value=""
        disabled={ws.busy}
        onChange={(event) => void moveTo(event.target.value as PlanningWorkItemStatus)}
        options={[
          { value: '', label: 'Move to…', disabled: true },
          ...COLUMNS.map((column) => ({ value: column.status, label: column.label }))
        ]}
      />
      <Select
        label="Set priority"
        hideLabel
        size="sm"
        value=""
        disabled={ws.busy}
        onChange={(event) => {
          void ws
            .bulkUpdateWorkItems(selectedIds, { priority: event.target.value as PlanningPriority })
            .then(finish)
        }}
        options={[{ value: '', label: 'Priority…', disabled: true }, ...PRIORITY_OPTIONS]}
      />
      <Select
        label="Set milestone"
        hideLabel
        size="sm"
        value=""
        disabled={ws.busy}
        onChange={(event) => {
          const value = event.target.value
          void ws
            .bulkUpdateWorkItems(selectedIds, { milestoneId: value === 'none' ? null : value })
            .then(finish)
        }}
        options={[
          { value: '', label: 'Milestone…', disabled: true },
          { value: 'none', label: 'No milestone' },
          ...ws.milestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
        ]}
      />
      <Select
        label="Assign to"
        hideLabel
        size="sm"
        value=""
        disabled={ws.busy}
        onChange={(event) => {
          const value = event.target.value
          void ws
            .bulkUpdateWorkItems(selectedIds, { assigneeId: value === 'none' ? null : value })
            .then(finish)
        }}
        options={[
          { value: '', label: 'Assign…', disabled: true },
          { value: 'none', label: 'Unassigned' },
          ...peopleOptions(people, [])
        ]}
      />
      <Button
        ref={dueButtonRef}
        size="sm"
        variant="ghost"
        icon={CalendarDays}
        aria-haspopup="dialog"
        aria-expanded={dueOpen}
        onClick={() => setDueOpen((open) => !open)}
      >
        Due date…
      </Button>
      <Popover
        open={dueOpen}
        onClose={() => setDueOpen(false)}
        anchorRef={dueButtonRef}
        label="Due date for the selected tasks"
        className="board-bulk-labels"
      >
        <DateField label="Due date" value={due} onChange={setDue} />
        <div className="board-bulk-labels__actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={ws.busy}
            onClick={() => {
              setDueOpen(false)
              void ws.bulkUpdateWorkItems(selectedIds, { targetDate: null }).then(finish)
            }}
          >
            Clear due date
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!due || ws.busy}
            onClick={() => {
              setDueOpen(false)
              void ws.bulkUpdateWorkItems(selectedIds, { targetDate: due }).then(finish)
            }}
          >
            Set due date
          </Button>
        </div>
      </Popover>
      <Button
        ref={labelsButtonRef}
        size="sm"
        variant="ghost"
        icon={Tag}
        aria-haspopup="dialog"
        aria-expanded={labelsOpen}
        onClick={() => setLabelsOpen((open) => !open)}
      >
        Labels…
      </Button>
      <Popover
        open={labelsOpen}
        onClose={() => setLabelsOpen(false)}
        anchorRef={labelsButtonRef}
        label="Labels for the selected tasks"
        className="board-bulk-labels"
      >
        <TextField
          label="Label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void applyLabel('add')
            }
          }}
        />
        <div className="board-bulk-labels__actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={!label.trim() || ws.busy}
            onClick={() => void applyLabel('remove')}
          >
            Remove from selected
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!label.trim() || ws.busy}
            onClick={() => void applyLabel('add')}
          >
            Add to selected
          </Button>
        </div>
      </Popover>
      {features.agents && queueable.length > 0 && (
        <Button
          size="sm"
          variant="secondary"
          icon={Bot}
          disabled={ws.busy}
          title="Queue every selected Ready task for agents, dependencies first. A task that can't start yet waits in the queue and starts on its own."
          onClick={() => {
            void ws.queueWorkItems(selectedIds).then((queued) => {
              if (queued) finish()
            })
          }}
        >
          Queue {queueable.length} for agent
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        icon={Trash2}
        disabled={ws.busy}
        onClick={() => {
          void ws.deleteWorkItems(selected).then(finish)
        }}
      >
        Move to recycle bin
      </Button>
      <Button size="sm" variant="ghost" icon={X} onClick={onClear}>
        Clear selection
      </Button>
    </Toolbar>
  )
}
