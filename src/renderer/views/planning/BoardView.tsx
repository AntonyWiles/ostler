import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import type { PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { dropIndex } from '@shared/planning/board'
import { taskStatusLabel } from '@shared/task-labels'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { MemoPlanningCard } from './PlanningCard'
import { BoardColumnItems } from './BoardColumnItems'
import { BoardFilterBar } from './BoardToolbar'
import { TaskBulkBar } from './TaskBulkBar'
import { useBoardKeyboardNav } from '../../hooks/useBoardKeyboardNav'
import { Badge, Button, Dialog, EmptyState, IconButton, NumberField, StatusBadge } from '../../ui'
import { ChevronDown, ChevronRight, ListChecks, Plus, SquareKanban } from '../../ui/icons'
import { usePeople } from '../../context/PeopleContext'
import './BoardView.css'

/** The column's count, and its WIP limit as "3 / 5" (warning colour when over). */
function ColumnCount({
  status,
  count,
  ws
}: {
  status: PlanningWorkItemStatus
  count: number
  ws: PlanningWorkspace
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<number | null>(null)
  const limit = ws.wipLimits[status]
  const overLimit = limit !== undefined && count > limit
  const word = taskStatusLabel(status)

  if (editing) {
    return (
      <form
        className="board-column__wip-editor"
        onSubmit={(event) => {
          event.preventDefault()
          if (draft !== null && (!Number.isInteger(draft) || draft < 1)) return
          void ws.setColumnWipLimit(status, draft)
          setEditing(false)
        }}
      >
        <NumberField
          label={`WIP limit for ${word}`}
          hideLabel
          autoFocus
          min={1}
          placeholder="No limit"
          value={draft}
          onChange={setDraft}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setEditing(false)
            }
          }}
        />
      </form>
    )
  }

  return (
    <button
      type="button"
      className={`board-column__count${overLimit ? ' is-over' : ''}`}
      title={
        limit === undefined
          ? 'Set a WIP limit for this column'
          : `${count} of ${limit}: click to change or clear the limit`
      }
      aria-label={`${count}${limit !== undefined ? ` of ${limit}` : ''} tasks${overLimit ? ', over WIP limit' : ''}; click to edit WIP limit`}
      onClick={() => {
        setDraft(limit ?? null)
        setEditing(true)
      }}
    >
      {limit !== undefined ? `${count} / ${limit}` : count}
    </button>
  )
}

interface Swimlane {
  id: string
  title: string
  subtitle?: string
  milestoneId?: string | null
  items: PlanningWorkItem[]
}

/**
 * The Kanban board (design-system.md, "Task card" and "Page anatomy"): one
 * toolbar row, replaced by the bulk bar while tasks are selected, then the
 * columns or the swimlanes. `toolbarEnd` holds the view's own action at the
 * end of the toolbar (Suggest tasks, when AI is set up).
 */
export function BoardView({ ws, toolbarEnd }: { ws: PlanningWorkspace; toolbarEnd?: ReactNode }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selecting = selectedIds.length > 0
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const toggleSelected = (id: string, checked: boolean) =>
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((candidate) => candidate !== id)
    )
  /**
   * One control per column rather than a box per card: selecting the whole
   * of Ready was the common intent and it used to mean eighteen clicks.
   */
  const toggleColumnSelected = (columnItems: PlanningWorkItem[], select: boolean) => {
    const ids = new Set(columnItems.map((item) => item.id))
    setSelectedIds((current) =>
      select
        ? [...new Set([...current, ...ids])]
        : current.filter((candidate) => !ids.has(candidate))
    )
  }

  // Counted once for the board, not once per card.
  const subtaskCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of ws.workItems) {
      if (item.parentWorkItemId)
        counts.set(item.parentWorkItemId, (counts.get(item.parentWorkItemId) ?? 0) + 1)
    }
    return counts
  }, [ws.workItems])

  const dragged = ws.draggingWorkItemId ? ws.workItemsById.get(ws.draggingWorkItemId) : undefined
  const people = usePeople()

  // Each grouping is built only when it is the one shown (P9.1): with
  // thousands of tasks, building all four on every render was measurable.
  const milestoneLanes = (): Swimlane[] => [
    ...ws.milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.name,
      subtitle:
        milestone.outcome || (milestone.targetDate ? `Due ${milestone.targetDate}` : undefined),
      milestoneId: milestone.id,
      items: ws.filteredWorkItems.filter((item) => item.milestoneId === milestone.id)
    })),
    {
      id: 'unassigned',
      title: 'No milestone',
      subtitle: 'Tasks not in any milestone',
      milestoneId: null,
      items: ws.filteredWorkItems.filter((item) => !item.milestoneId)
    }
  ]

  const goalLanes = (): Swimlane[] => [
    ...ws.goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      subtitle: goal.outcome || undefined,
      items: ws.filteredWorkItems.filter((item) => ws.goalIdForItem(item) === goal.id)
    })),
    {
      id: 'no-goal',
      title: 'No goal',
      subtitle: 'Tasks whose milestone has no goal',
      items: ws.filteredWorkItems.filter((item) => !ws.goalIdForItem(item))
    }
  ]

  const originLanes = (): Swimlane[] => [
    {
      id: 'origin-human',
      title: 'Human-authored',
      subtitle: 'Created directly by team members',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'human')
    },
    {
      id: 'origin-ai-approved',
      title: 'AI-approved',
      subtitle: 'Proposed by AI and approved by a person',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'ai-approved')
    },
    {
      id: 'origin-imported',
      title: 'Imported',
      subtitle: 'Imported from other tools or by agents',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'imported')
    }
  ]

  const boardColumns = useMemo(
    () =>
      COLUMNS.map((column) => ({
        status: column.status,
        items: ws.itemsByStatus.get(column.status) ?? []
      })),
    [ws.itemsByStatus]
  )
  const focusedItemId = useBoardKeyboardNav({
    columns: boardColumns,
    enabled: ws.boardGroupBy === 'none',
    onOpen: (item) => ws.openWorkItem(item),
    onMove: (item, status) => void ws.moveWorkItem(item, status)
  })

  // Me first, then everyone else with work here, then unassigned work.
  const assigneeLanes = (): Swimlane[] => [
    ...people.all
      .filter(
        (person) =>
          person.isMe || ws.filteredWorkItems.some((item) => item.assigneeId === person.id)
      )
      .map((person) => ({
        id: `assignee-${person.id}`,
        title: person.isMe ? `${person.name} (you)` : person.name,
        subtitle: person.archivedAt ? 'Archived' : undefined,
        items: ws.filteredWorkItems.filter((item) => item.assigneeId === person.id)
      })),
    {
      id: 'assignee-none',
      title: 'Unassigned',
      subtitle: 'Tasks nobody is doing yet',
      items: ws.filteredWorkItems.filter(
        (item) => !item.assigneeId || !people.byId.has(item.assigneeId)
      )
    }
  ]

  const lanes =
    ws.boardGroupBy === 'assignee'
      ? assigneeLanes()
      : ws.boardGroupBy === 'milestone'
        ? milestoneLanes()
        : ws.boardGroupBy === 'goal'
          ? goalLanes()
          : ws.boardGroupBy === 'origin'
            ? originLanes()
            : []

  /** One column, on the board or inside a lane. */
  const renderColumn = (
    status: PlanningWorkItemStatus,
    items: PlanningWorkItem[],
    lane?: Swimlane
  ) => {
    const word = taskStatusLabel(status)
    const laneId = lane?.id ?? null
    const isDropTarget = ws.dragOverStatus === status && ws.dragOverLaneId === laneId
    const insertAt =
      isDropTarget && dragged ? dropIndex(items, dragged, ws.boardSortBy, ws.boardSortDir) : null
    const allSelected = items.length > 0 && items.every((item) => selectedSet.has(item.id))
    const where = lane ? ` in ${lane.title}` : ''
    const onDragOver = (event: DragEvent<HTMLElement>) => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      if (ws.dragOverStatus !== status) ws.setDragOverStatus(status)
      if (ws.dragOverLaneId !== laneId) ws.setDragOverLaneId(laneId)
    }
    const Heading = lane ? 'h4' : 'h2'
    return (
      <section
        key={status}
        className={`board-column nexus-planning-column nexus-planning-column--${status}${isDropTarget ? ' is-drop-target' : ''}`}
        aria-label={`${word}${where}`}
        onDragOver={onDragOver}
        onDragLeave={(event) => {
          // Leaving for one of the column's own cards is not leaving it.
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
          if (isDropTarget) {
            ws.setDragOverStatus(null)
            ws.setDragOverLaneId(null)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          const dataId = event.dataTransfer.getData('text/plain')
          ws.dropWorkItem(
            status,
            lane && ws.boardGroupBy === 'milestone' ? lane.milestoneId : undefined,
            dataId || undefined
          )
        }}
      >
        <header
          className="board-column__header"
          title={COLUMNS.find((c) => c.status === status)?.hint}
        >
          <Heading className="board-column__title">
            <StatusBadge status={status} />
          </Heading>
          <ColumnCount status={status} count={items.length} ws={ws} />
          <div className="board-column__actions">
            {items.length > 0 && (
              <IconButton
                size="sm"
                icon={ListChecks}
                className={selecting ? 'is-visible' : undefined}
                label={
                  allSelected ? `Deselect all in ${word}${where}` : `Select all in ${word}${where}`
                }
                pressed={allSelected}
                onClick={() => toggleColumnSelected(items, !allSelected)}
              />
            )}
            <IconButton
              size="sm"
              icon={Plus}
              label={`New task in ${word}${where}`}
              onClick={() =>
                ws.openWorkItemCreate(
                  status,
                  lane && ws.boardGroupBy === 'milestone' && lane.milestoneId
                    ? lane.milestoneId
                    : ''
                )
              }
            />
          </div>
        </header>
        <div className="board-column__items">
          <BoardColumnItems
            items={items}
            insertAt={insertAt}
            draggedId={ws.draggingWorkItemId}
            focusedId={lane ? null : focusedItemId}
            renderCard={(item) => (
              <MemoPlanningCard
                key={item.id}
                item={item}
                ws={ws}
                focused={!lane && item.id === focusedItemId}
                dragging={item.id === ws.draggingWorkItemId}
                selected={selectedSet.has(item.id)}
                selecting={selecting}
                subtaskCount={subtaskCounts.get(item.id) ?? 0}
                onToggle={(checked) => toggleSelected(item.id, checked)}
              />
            )}
          />
          {/* Kept while a card is dragged over: removing the node under the
              pointer mid-drag makes Chromium drop the drop. */}
          {!ws.loading && items.length === 0 && <p className="board-column__empty">No tasks</p>}
        </div>
      </section>
    )
  }

  return (
    <div className="board">
      {selecting ? (
        <TaskBulkBar ws={ws} selectedIds={selectedIds} onClear={() => setSelectedIds([])} />
      ) : (
        <BoardFilterBar ws={ws} end={toolbarEnd} />
      )}

      {!ws.loading && ws.workItems.length === 0 && (
        <EmptyState
          className="board__empty"
          icon={SquareKanban}
          title="No tasks yet"
          description="Tasks are the steps of your project. Each column is a stage: drag a task to the next one as work moves on."
          action={
            <Button variant="primary" icon={Plus} onClick={() => ws.openWorkItemCreate()}>
              New task
            </Button>
          }
        />
      )}

      {ws.boardGroupBy === 'none' ? (
        <div
          className="board__columns nexus-planning-board"
          aria-label="Planning board"
          aria-busy={ws.loading}
        >
          {boardColumns.map((column) => renderColumn(column.status, column.items))}
        </div>
      ) : (
        <div
          className="board__lanes nexus-planning-swimlanes"
          aria-label="Planning swimlanes"
          aria-busy={ws.loading}
        >
          {lanes.map((lane) => {
            const collapsed = ws.collapsedLaneIds.includes(lane.id)
            return (
              <section
                className={`board-lane nexus-planning-swimlane${collapsed ? ' is-collapsed' : ''}`}
                key={lane.id}
                aria-label={`Swimlane: ${lane.title}`}
              >
                <header className="board-lane__header">
                  <IconButton
                    size="sm"
                    icon={collapsed ? ChevronRight : ChevronDown}
                    aria-expanded={!collapsed}
                    label={collapsed ? `Expand ${lane.title}` : `Collapse ${lane.title}`}
                    onClick={() => ws.toggleLaneCollapsed(lane.id)}
                  />
                  <div className="board-lane__titles">
                    <h3>{lane.title}</h3>
                    {lane.subtitle && <p>{lane.subtitle}</p>}
                  </div>
                  <Badge>
                    {lane.items.length} task{lane.items.length === 1 ? '' : 's'}
                  </Badge>
                </header>
                {!collapsed && (
                  <div className="board-lane__grid">
                    {COLUMNS.map((column) =>
                      renderColumn(
                        column.status,
                        lane.items.filter((item) => ws.projectedStatus(item) === column.status),
                        lane
                      )
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <MilestoneMoveDialog ws={ws} />
    </div>
  )
}

/** Dropping a card into another milestone's lane changes its milestone: asked first. */
function MilestoneMoveDialog({ ws }: { ws: PlanningWorkspace }) {
  const move = ws.pendingMilestoneMove
  const milestoneName = (id: string | null) =>
    id ? (ws.milestoneNames.get(id) ?? 'Milestone') : 'No milestone'
  return (
    <Dialog
      open={move !== null}
      onClose={() => ws.cancelMilestoneMove()}
      size="sm"
      title="Move task to milestone"
      footer={
        <>
          <Button variant="secondary" onClick={() => ws.cancelMilestoneMove()}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void ws.confirmMilestoneMove()}>
            Move task
          </Button>
        </>
      }
    >
      {move && (
        <p>
          Move <strong>{move.item.title}</strong> from {milestoneName(move.item.milestoneId)} to{' '}
          {milestoneName(move.targetMilestoneId)}
          {move.targetStatus !== ws.projectedStatus(move.item) && (
            <> and set its status to {taskStatusLabel(move.targetStatus)}</>
          )}
          ?
        </p>
      )}
    </Dialog>
  )
}
