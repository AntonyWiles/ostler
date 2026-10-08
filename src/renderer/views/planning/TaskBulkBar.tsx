import { useRef, useState } from 'react'
import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { Button, DateField, Popover, Select, TextField, Toolbar, useToast } from '../../ui'
import { Bot, CalendarDays, Tag, Trash2, X } from '../../ui/icons'
import { useFeatures } from '../../navigation/features'
import { usePeople } from '../../context/PeopleContext'
import { peopleOptions, PRIORITY_OPTIONS } from './task-options'
import './TaskToolbar.css'

/**
 * Replaces the filter row while tasks are selected, on the Board and the List
 * alike: what can be done to all of them at once. Each action exists here
 * once, so both views do exactly the same thing. Moves follow the single-task rules: a task queued for an
 * agent moves through the queue, so a bulk move leaves it where it is.
 */
export function TaskBulkBar({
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
    <Toolbar label="Bulk actions" className="task-toolbar task-bulk-bar">
      <strong className="task-bulk-bar__count">{selectedIds.length} selected</strong>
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
        className="task-bulk-bar__popover"
      >
        <DateField label="Due date" value={due} onChange={setDue} />
        <div className="task-bulk-bar__popover-actions">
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
        className="task-bulk-bar__popover"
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
        <div className="task-bulk-bar__popover-actions">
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
