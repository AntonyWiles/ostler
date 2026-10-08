import { useRef, useState, type ReactNode, type RefObject } from 'react'
import type {
  EstimateUnit,
  PlanningPriority,
  PlanningWorkItemStatus,
  UpdatePlanningWorkItemInput
} from '@shared/nexus-api'
import { compareIsoDates, parseIsoDate } from '@shared/dates'
import type { ListTreeRow } from '@shared/planning/list'
import {
  ESTIMATE_UNIT_SHORT,
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPriorityLabel,
  taskStatusLabel
} from '@shared/task-labels'
import type { PlanningWorkspace } from '../../../hooks/usePlanningWorkspace'
import type { PeopleState } from '../../../context/PeopleContext'
import {
  Button,
  Chip,
  DateField,
  IconButton,
  MenuList,
  NumberField,
  Popover,
  PRIORITY_ICONS,
  PriorityIcon,
  STATUS_ICONS,
  StatusBadge,
  TextField,
  type DataTableColumn,
  type MenuEntry
} from '../../../ui'
import { absoluteTimeText, relativeTimeText } from '../../../ui/date-text'
import { ChevronDown, ChevronRight } from '../../../ui/icons'
import { AssigneeField, PersonAvatar } from '../AssigneeField'
import { TaskLabelsField } from '../TaskLabelsField'
import { cardDue } from '../card-due'
import type { ListColumnId } from './list-settings'

/** The most an estimate may be (data-model.md). */
const MAX_ESTIMATE = 1000

/** The cell being edited: its task and column. */
export interface ListEditing {
  rowId: string
  columnId: ListColumnId
}

/** What every cell reads: the workspace, people and the editing state. */
export interface ListCellContext {
  ws: PlanningWorkspace
  people: PeopleState
  estimateUnit: EstimateUnit
  editing: ListEditing | null
  setEditing: (editing: ListEditing | null) => void
  /** After an edit ends, focus goes back to its cell. */
  refocus: (rowId: string) => void
  collapsedParents: ReadonlySet<string>
  toggleParent: (id: string) => void
  knownLabels: string[]
}

/** The columns that can be edited in place, and how they open. */
export const EDITABLE_COLUMNS: readonly ListColumnId[] = [
  'title',
  'status',
  'priority',
  'assignee',
  'start',
  'due',
  'estimate',
  'milestone',
  'labels'
]

const STATUS_ORDER = new Map(TASK_STATUSES.map((status, index) => [status, index]))
const PRIORITY_ORDER = new Map(TASK_PRIORITIES.map((priority, index) => [priority, index]))

/** A date as the card shows it ("Today", "Fri", "3 Nov"); a due date in its warning colours. */
function dateText(value: string, done: boolean, due: boolean) {
  const shown = cardDue(value, done || !due)
  if (!shown) return null
  const title = due
    ? shown.title
    : `Starts ${parseIsoDate(value)!.toLocaleDateString(undefined, { dateStyle: 'full' })}`
  return (
    <span
      className={shown.tone !== 'plain' ? `list-cell__due is-${shown.tone}` : undefined}
      title={title}
    >
      {shown.text}
    </span>
  )
}

function timeText(at: number) {
  return <time title={absoluteTimeText(at)}>{relativeTimeText(at)}</time>
}

const muted = (text: string) => <span className="list-cell__empty">{text}</span>

/**
 * One cell's anchor and its editor: the shown value, and while editing, the
 * editor hung from it. `editor` gets the anchor and a close callback.
 */
function EditableCell({
  editing,
  display,
  editor
}: {
  editing: boolean
  display: ReactNode
  editor: (anchor: RefObject<HTMLSpanElement | null>) => ReactNode
}) {
  const anchor = useRef<HTMLSpanElement | null>(null)
  return (
    <>
      <span ref={anchor} className="list-cell__value">
        {display}
      </span>
      {editing && editor(anchor)}
    </>
  )
}

/** The title, typed in place: Enter or leaving saves, Esc puts it back. */
function TitleEditor({
  initial,
  onSave,
  onCancel
}: {
  initial: string
  onSave: (title: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    const title = draft.trim()
    if (save && title && title !== initial) onSave(title)
    else onCancel()
  }
  return (
    <TextField
      label="Title"
      hideLabel
      autoFocus
      className="list-cell__title-editor"
      value={draft}
      maxLength={200}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          finish(true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          finish(false)
        }
      }}
    />
  )
}

/** A date picked in a pop-up, saved with its button or Enter; Esc or clicking away keeps it. */
function DateEditor({
  anchor,
  label,
  initial,
  due,
  onSave,
  onClose
}: {
  anchor: RefObject<HTMLSpanElement | null>
  label: string
  initial: string | null
  due: boolean
  onSave: (value: string | null) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(initial ?? '')
  return (
    <Popover open onClose={onClose} anchorRef={anchor} label={label} className="list-editor">
      <form
        className="list-editor__form"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(draft || null)
        }}
      >
        <DateField label={label} value={draft} onChange={setDraft} due={due} />
        <div className="list-editor__actions">
          <Button size="sm" variant="ghost" onClick={() => onSave(null)} disabled={!initial}>
            Clear
          </Button>
          <Button size="sm" variant="primary" type="submit">
            Save
          </Button>
        </div>
      </form>
    </Popover>
  )
}

function EstimateEditor({
  anchor,
  initial,
  unit,
  onSave,
  onClose
}: {
  anchor: RefObject<HTMLSpanElement | null>
  initial: number | null
  unit: EstimateUnit
  onSave: (value: number | null) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<number | null>(initial)
  return (
    <Popover open onClose={onClose} anchorRef={anchor} label="Estimate" className="list-editor">
      <form
        className="list-editor__form"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(draft)
        }}
      >
        <NumberField
          label="Estimate"
          min={0}
          max={MAX_ESTIMATE}
          step={unit === 'hours' ? 0.5 : 1}
          unit={ESTIMATE_UNIT_SHORT[unit]}
          placeholder="None"
          value={draft}
          onChange={setDraft}
        />
        <div className="list-editor__actions">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onSave(null)}
            disabled={initial === null}
          >
            Clear
          </Button>
          <Button size="sm" variant="primary" type="submit">
            Save
          </Button>
        </div>
      </form>
    </Popover>
  )
}

/**
 * The List's columns (P5.3), each with how it shows, sorts and edits. Edits
 * go through `updateWorkItemInline`: one call to the same service as the
 * drawer.
 */
export function listColumns(
  context: ListCellContext
): Record<ListColumnId, DataTableColumn<ListTreeRow>> {
  const { ws, people, editing, setEditing, refocus } = context
  const isEditing = (row: ListTreeRow, columnId: ListColumnId) =>
    editing?.rowId === row.item.id && editing.columnId === columnId
  const close = (row: ListTreeRow) => {
    setEditing(null)
    refocus(row.item.id)
  }
  const save = (row: ListTreeRow, patch: UpdatePlanningWorkItemInput) => {
    close(row)
    void ws.updateWorkItemInline(row.item, patch)
  }
  const menu = (row: ListTreeRow, label: string, entries: MenuEntry[]) =>
    function MenuEditor(anchor: RefObject<HTMLSpanElement | null>) {
      return (
        <MenuList
          label={label}
          entries={entries}
          open
          onClose={() => close(row)}
          anchorRef={anchor}
        />
      )
    }
  const personName = (id: string | null) => (id ? (people.byId.get(id)?.name ?? '') : '')
  const milestoneName = (id: string | null) => (id ? (ws.milestoneNames.get(id) ?? '') : '')
  const checklist = (row: ListTreeRow) => {
    const total = row.item.acceptanceCriteria.length
    const ticked = row.item.acceptanceCriteria.filter((text) =>
      row.item.checkedCriteria.includes(text)
    ).length
    return { total, ticked }
  }
  const comments = (row: ListTreeRow) => ws.commentCounts[row.item.id] ?? 0
  const unit = ESTIMATE_UNIT_SHORT[context.estimateUnit]

  return {
    title: {
      id: 'title',
      header: 'Title',
      width: 360,
      minWidth: 160,
      compare: (a, b) => a.item.title.localeCompare(b.item.title),
      cell: (row) => {
        const collapsed = context.collapsedParents.has(row.item.id)
        return (
          <span
            className="list-cell__title"
            style={{ paddingInlineStart: `calc(var(--space-500) * ${row.depth})` }}
          >
            {row.childCount > 0 ? (
              <IconButton
                size="sm"
                tabIndex={-1}
                icon={collapsed ? ChevronRight : ChevronDown}
                aria-expanded={!collapsed}
                label={`${collapsed ? 'Show' : 'Hide'} ${row.childCount} subtask${row.childCount === 1 ? '' : 's'} of ${row.item.title}`}
                onClick={(event) => {
                  event.stopPropagation()
                  context.toggleParent(row.item.id)
                }}
              />
            ) : (
              row.depth > 0 && <span className="list-cell__twig" aria-hidden="true" />
            )}
            {isEditing(row, 'title') ? (
              <TitleEditor
                initial={row.item.title}
                onCancel={() => close(row)}
                onSave={(title) => save(row, { title })}
              />
            ) : (
              <span className="list-cell__title-text" title={row.item.title}>
                {row.item.title}
              </span>
            )}
          </span>
        )
      }
    },
    status: {
      id: 'status',
      header: 'Status',
      width: 140,
      compare: (a, b) =>
        (STATUS_ORDER.get(ws.projectedStatus(a.item)) ?? 0) -
        (STATUS_ORDER.get(ws.projectedStatus(b.item)) ?? 0),
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'status')}
          display={<StatusBadge status={ws.projectedStatus(row.item)} />}
          editor={menu(
            row,
            `Status of ${row.item.title}`,
            TASK_STATUSES.map((status: PlanningWorkItemStatus) => ({
              label: taskStatusLabel(status),
              icon: STATUS_ICONS[status],
              onSelect: () => {
                if (status !== ws.projectedStatus(row.item)) save(row, { status })
              }
            }))
          )}
        />
      )
    },
    priority: {
      id: 'priority',
      header: 'Priority',
      width: 120,
      compare: (a, b) =>
        (PRIORITY_ORDER.get(a.item.priority) ?? 0) - (PRIORITY_ORDER.get(b.item.priority) ?? 0),
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'priority')}
          display={<PriorityIcon priority={row.item.priority} showLabel />}
          editor={menu(
            row,
            `Priority of ${row.item.title}`,
            [...TASK_PRIORITIES].reverse().map((priority: PlanningPriority) => ({
              label: taskPriorityLabel(priority),
              icon: PRIORITY_ICONS[priority],
              onSelect: () => {
                if (priority !== row.item.priority) save(row, { priority })
              }
            }))
          )}
        />
      )
    },
    assignee: {
      id: 'assignee',
      header: 'Assignee',
      width: 170,
      compare: (a, b) => personName(a.item.assigneeId).localeCompare(personName(b.item.assigneeId)),
      isEmpty: (row) => !personName(row.item.assigneeId),
      cell: (row) => {
        const person = row.item.assigneeId ? people.byId.get(row.item.assigneeId) : undefined
        return (
          <EditableCell
            editing={isEditing(row, 'assignee')}
            display={
              person ? (
                <span className="list-cell__person">
                  <PersonAvatar person={person} />
                  <span className="list-cell__text">
                    {person.isMe ? `${person.name} (you)` : person.name}
                  </span>
                </span>
              ) : (
                muted('Unassigned')
              )
            }
            editor={(anchor) => (
              <Popover
                open
                onClose={() => close(row)}
                anchorRef={anchor}
                label={`Assignee of ${row.item.title}`}
                className="list-editor"
              >
                <AssigneeField
                  value={row.item.assigneeId}
                  onChange={(assigneeId) => {
                    if (assigneeId !== row.item.assigneeId) save(row, { assigneeId })
                  }}
                />
              </Popover>
            )}
          />
        )
      }
    },
    start: {
      id: 'start',
      header: 'Start',
      width: 110,
      compare: (a, b) => compareIsoDates(a.item.startDate!, b.item.startDate!),
      isEmpty: (row) => !row.item.startDate,
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'start')}
          display={
            row.item.startDate
              ? dateText(row.item.startDate, ws.projectedStatus(row.item) === 'done', false)
              : null
          }
          editor={(anchor) => (
            <DateEditor
              anchor={anchor}
              label="Start date"
              initial={row.item.startDate}
              due={false}
              onClose={() => close(row)}
              onSave={(startDate) => {
                if (startDate !== row.item.startDate) save(row, { startDate })
                else close(row)
              }}
            />
          )}
        />
      )
    },
    due: {
      id: 'due',
      header: 'Due',
      width: 110,
      compare: (a, b) => compareIsoDates(a.item.targetDate!, b.item.targetDate!),
      isEmpty: (row) => !row.item.targetDate,
      cell: (row) => {
        const done = ws.projectedStatus(row.item) === 'done'
        return (
          <EditableCell
            editing={isEditing(row, 'due')}
            display={row.item.targetDate ? dateText(row.item.targetDate, done, true) : null}
            editor={(anchor) => (
              <DateEditor
                anchor={anchor}
                label="Due date"
                initial={row.item.targetDate}
                due={!done}
                onClose={() => close(row)}
                onSave={(targetDate) => {
                  if (targetDate !== row.item.targetDate) save(row, { targetDate })
                  else close(row)
                }}
              />
            )}
          />
        )
      }
    },
    estimate: {
      id: 'estimate',
      header: 'Estimate',
      width: 100,
      align: 'end',
      compare: (a, b) => a.item.estimate! - b.item.estimate!,
      isEmpty: (row) => row.item.estimate === null,
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'estimate')}
          display={
            row.item.estimate === null ? null : (
              <span className="tabular-nums">
                {row.item.estimate} {unit}
              </span>
            )
          }
          editor={(anchor) => (
            <EstimateEditor
              anchor={anchor}
              initial={row.item.estimate}
              unit={context.estimateUnit}
              onClose={() => close(row)}
              onSave={(estimate) => {
                if (estimate !== row.item.estimate) save(row, { estimate })
                else close(row)
              }}
            />
          )}
        />
      )
    },
    milestone: {
      id: 'milestone',
      header: 'Milestone',
      width: 170,
      compare: (a, b) =>
        milestoneName(a.item.milestoneId).localeCompare(milestoneName(b.item.milestoneId)),
      isEmpty: (row) => !milestoneName(row.item.milestoneId),
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'milestone')}
          display={
            row.item.milestoneId ? (
              <span className="list-cell__text" title={milestoneName(row.item.milestoneId)}>
                {milestoneName(row.item.milestoneId)}
              </span>
            ) : null
          }
          editor={menu(row, `Milestone of ${row.item.title}`, [
            {
              label: 'No milestone',
              onSelect: () => {
                if (row.item.milestoneId) save(row, { milestoneId: null })
              }
            },
            ...ws.milestones.map((milestone) => ({
              label: milestone.name,
              onSelect: () => {
                if (milestone.id !== row.item.milestoneId) save(row, { milestoneId: milestone.id })
              }
            }))
          ])}
        />
      )
    },
    labels: {
      id: 'labels',
      header: 'Labels',
      width: 200,
      compare: (a, b) => a.item.labels[0].localeCompare(b.item.labels[0]),
      isEmpty: (row) => row.item.labels.length === 0,
      cell: (row) => (
        <EditableCell
          editing={isEditing(row, 'labels')}
          display={
            <span className="list-cell__labels" title={row.item.labels.join(', ') || undefined}>
              {row.item.labels.slice(0, 2).map((label) => (
                <Chip key={label} color={ws.labelColor(label)}>
                  {label}
                </Chip>
              ))}
              {row.item.labels.length > 2 && (
                <span className="list-cell__more">+{row.item.labels.length - 2}</span>
              )}
            </span>
          }
          editor={(anchor) => (
            <Popover
              open
              onClose={() => close(row)}
              anchorRef={anchor}
              label={`Labels of ${row.item.title}`}
              className="list-editor"
            >
              <TaskLabelsField
                labels={row.item.labels}
                known={context.knownLabels}
                colorOf={ws.labelColor}
                onChange={(labels) => void ws.updateWorkItemInline(row.item, { labels })}
              />
            </Popover>
          )}
        />
      )
    },
    checklist: {
      id: 'checklist',
      header: 'Checklist',
      width: 100,
      align: 'end',
      compare: (a, b) => {
        const [x, y] = [checklist(a), checklist(b)]
        return x.ticked / x.total - y.ticked / y.total || x.total - y.total
      },
      isEmpty: (row) => row.item.acceptanceCriteria.length === 0,
      cell: (row) => {
        const { total, ticked } = checklist(row)
        return total === 0 ? null : (
          <span className="tabular-nums" title={`${ticked} of ${total} done`}>
            {ticked}/{total}
          </span>
        )
      }
    },
    comments: {
      id: 'comments',
      header: 'Comments',
      width: 100,
      align: 'end',
      compare: (a, b) => comments(a) - comments(b),
      isEmpty: (row) => comments(row) === 0,
      cell: (row) =>
        comments(row) === 0 ? null : <span className="tabular-nums">{comments(row)}</span>
    },
    updated: {
      id: 'updated',
      header: 'Updated',
      width: 130,
      compare: (a, b) => a.item.updatedAt - b.item.updatedAt,
      cell: (row) => timeText(row.item.updatedAt)
    },
    created: {
      id: 'created',
      header: 'Created',
      width: 130,
      compare: (a, b) => a.item.createdAt - b.item.createdAt,
      cell: (row) => timeText(row.item.createdAt)
    }
  }
}

/** Column headers as words, for the column picker. */
export const LIST_COLUMN_LABELS: Record<ListColumnId, string> = {
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee',
  start: 'Start',
  due: 'Due',
  estimate: 'Estimate',
  milestone: 'Milestone',
  labels: 'Labels',
  checklist: 'Checklist',
  comments: 'Comments',
  updated: 'Updated',
  created: 'Created'
}
