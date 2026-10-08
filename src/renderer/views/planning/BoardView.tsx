import { useState, type ReactNode } from 'react'
import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { PlanningCard } from './PlanningCard'
import { useBoardKeyboardNav } from '../../hooks/useBoardKeyboardNav'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useConfirm } from '../../ui'
import { useFeatures } from '../../navigation/features'

function ColumnWipControl({
  status,
  count,
  ws
}: {
  status: PlanningWorkItemStatus
  count: number
  ws: PlanningWorkspace
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const limit = ws.wipLimits[status]
  const overLimit = limit !== undefined && count > limit

  if (editing) {
    return (
      <form
        className="nexus-planning-wip-editor"
        onSubmit={(event) => {
          event.preventDefault()
          const trimmed = draft.trim()
          const parsed = trimmed === '' ? null : Number(trimmed)
          if (parsed !== null && (!Number.isInteger(parsed) || parsed < 1)) return
          void ws.setColumnWipLimit(status, parsed)
          setEditing(false)
        }}
      >
        <input
          type="number"
          min={1}
          autoFocus
          value={draft}
          placeholder="No limit"
          aria-label={`Set WIP limit for ${status}`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => setEditing(false)}
        />
      </form>
    )
  }

  return (
    <button
      type="button"
      className={`nexus-planning-column-count${overLimit ? ' nexus-planning-column-count--over' : ''}`}
      title={
        limit === undefined
          ? 'Set a WIP limit for this column'
          : `${count} of ${limit} — click to change or clear the limit`
      }
      aria-label={`${count}${limit !== undefined ? ` of ${limit}` : ''} items${overLimit ? ', over WIP limit' : ''}; click to edit WIP limit`}
      onClick={() => {
        setDraft(limit !== undefined ? String(limit) : '')
        setEditing(true)
      }}
    >
      {limit !== undefined ? `${count}/${limit}` : count}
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
 * The Kanban board. `toolbarEnd` holds the view's own actions at the end of
 * its toolbar (Suggest tasks, when AI is set up).
 */
export function BoardView({ ws, toolbarEnd }: { ws: PlanningWorkspace; toolbarEnd?: ReactNode }) {
  const confirm = useConfirm()
  const features = useFeatures()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkAction, setBulkAction] = useState('')
  const [bulkValue, setBulkValue] = useState('')
  const toggleSelected = (id: string, checked: boolean) =>
    setSelectedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((candidate) => candidate !== id)
    )
  /**
   * One control per column rather than a checkbox per card: selecting the whole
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
  // Everything Ready counts, not just what could start this second: queued
  // work whose dependencies are still open waits in the queue and releases
  // itself, which is the whole point of queuing a column at once.
  const queueableSelectionCount = selectedIds.filter((id) => {
    const item = ws.workItems.find((candidate) => candidate.id === id)
    return item ? item.status === 'ready' && !item.linkedHarnessTaskId : false
  }).length
  // Backlog items without a harness task; linked ones move through their task.
  const promotableSelectionIds = selectedIds.filter((id) => {
    const item = ws.workItems.find((candidate) => candidate.id === id)
    return item ? item.status === 'backlog' && !item.linkedHarnessTaskId : false
  })
  const promoteSelection = async () => {
    await ws.bulkUpdateWorkItems(promotableSelectionIds, { status: 'ready' })
    setSelectedIds([])
  }
  const queueSelection = async () => {
    const result = await ws.queueWorkItems(selectedIds)
    if (result) setSelectedIds([])
  }
  const applyBulk = async () => {
    if (!bulkAction || !bulkValue) return
    const updates =
      bulkAction === 'milestone'
        ? { milestoneId: bulkValue === 'none' ? null : bulkValue }
        : bulkAction === 'priority'
          ? { priority: bulkValue as PlanningPriority }
          : (item: PlanningWorkItem) => ({
              labels:
                bulkAction === 'add-label'
                  ? [...new Set([...item.labels, bulkValue])]
                  : item.labels.filter((label) => label !== bulkValue)
            })
    await ws.bulkUpdateWorkItems(selectedIds, updates)
    setSelectedIds([])
    setBulkValue('')
  }
  // Inline name box instead of window.prompt(), which Electron does not
  // implement -- both buttons used to silently do nothing.
  const [presetNaming, setPresetNaming] = useState<null | 'save' | 'rename'>(null)
  const [presetName, setPresetName] = useState('')
  const selectedPreset = ws.boardPresets.find(
    (candidate) => candidate.id === ws.selectedBoardPresetId
  )
  const saveCurrentFilters = () => {
    setPresetName('')
    setPresetNaming('save')
  }
  const renameSelectedPreset = () => {
    if (!selectedPreset) return
    setPresetName(selectedPreset.name)
    setPresetNaming('rename')
  }
  const submitPresetName = () => {
    const name = presetName.trim()
    if (!name) return
    if (presetNaming === 'save') void ws.saveBoardPreset(name)
    else if (presetNaming === 'rename' && selectedPreset)
      void ws.renameBoardPreset(selectedPreset.id, name)
    setPresetNaming(null)
  }
  const deleteSelectedPreset = async () => {
    const preset = ws.boardPresets.find((candidate) => candidate.id === ws.selectedBoardPresetId)
    if (!preset) return
    const ok = await confirm({
      title: `Delete filter preset "${preset.name}"?`,
      body: 'The saved filters are removed. The work items they matched are not changed.',
      confirmLabel: 'Delete preset',
      tone: 'danger'
    })
    if (ok) void ws.deleteBoardPreset(preset.id)
  }
  const milestoneLanes: Swimlane[] = [
    ...ws.milestones.map((milestone) => ({
      id: milestone.id,
      title: milestone.name,
      subtitle:
        milestone.outcome || (milestone.targetDate ? `Target: ${milestone.targetDate}` : undefined),
      milestoneId: milestone.id,
      items: ws.filteredWorkItems.filter((item) => item.milestoneId === milestone.id)
    })),
    {
      id: 'unassigned',
      title: 'No milestone',
      subtitle: 'Work items not assigned to any milestone',
      milestoneId: null,
      items: ws.filteredWorkItems.filter((item) => !item.milestoneId)
    }
  ]

  const goalLanes: Swimlane[] = [
    ...ws.goals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      subtitle: goal.outcome || undefined,
      items: ws.filteredWorkItems.filter((item) => ws.goalIdForItem(item) === goal.id)
    })),
    {
      id: 'no-goal',
      title: 'No goal',
      subtitle: 'Work items whose milestone has no linked goal',
      items: ws.filteredWorkItems.filter((item) => !ws.goalIdForItem(item))
    }
  ]

  const originLanes: Swimlane[] = [
    {
      id: 'origin-human',
      title: 'Human-authored',
      subtitle: 'Created directly by team members',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'human')
    },
    {
      id: 'origin-ai-approved',
      title: 'AI-approved',
      subtitle: 'Proposed by AI and approved by a human coordinator',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'ai-approved')
    },
    {
      id: 'origin-imported',
      title: 'Imported',
      subtitle: 'Imported from external sources or sessions',
      items: ws.filteredWorkItems.filter((item) => item.origin === 'imported')
    }
  ]

  const boardColumns = COLUMNS.map((column) => ({
    status: column.status,
    items: ws.itemsByStatus.get(column.status) ?? []
  }))
  const focusedItemId = useBoardKeyboardNav({
    columns: boardColumns,
    enabled: ws.boardGroupBy === 'none',
    onOpen: (item) => ws.openWorkItem(item),
    onMove: (item, status) => void ws.moveWorkItem(item, status)
  })

  const lanes =
    ws.boardGroupBy === 'milestone'
      ? milestoneLanes
      : ws.boardGroupBy === 'goal'
        ? goalLanes
        : ws.boardGroupBy === 'origin'
          ? originLanes
          : []

  return (
    <>
      <div className="nexus-planning-board-toolbar" aria-label="Board filters">
        {/* Always rendered so the row it occupies is reserved: appearing and
            disappearing shifted the search box and every filter under the
            pointer mid-selection. */}
        <div
          className="nexus-planning-bulk-bar"
          aria-label="Bulk actions"
          aria-hidden={selectedIds.length === 0}
          data-empty={selectedIds.length === 0}
        >
          {selectedIds.length > 0 && (
            <>
              <strong>{selectedIds.length} selected</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedIds([])}
              >
                Clear selection
              </button>
              <select
                aria-label="Bulk action"
                value={bulkAction}
                onChange={(event) => {
                  setBulkAction(event.target.value)
                  setBulkValue('')
                }}
              >
                <option value="">Bulk action...</option>
                <option value="milestone">Change milestone</option>
                <option value="priority">Change priority</option>
                <option value="add-label">Add label</option>
                <option value="remove-label">Remove label</option>
              </select>
              {bulkAction === 'milestone' && (
                <select
                  aria-label="Bulk milestone"
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value)}
                >
                  <option value="">Choose milestone...</option>
                  <option value="none">No milestone</option>
                  {ws.milestones.map((milestone) => (
                    <option key={milestone.id} value={milestone.id}>
                      {milestone.name}
                    </option>
                  ))}
                </select>
              )}
              {bulkAction === 'priority' && (
                <select
                  aria-label="Bulk priority"
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value)}
                >
                  <option value="">Choose priority...</option>
                  {['critical', 'high', 'medium', 'low'].map((priority) => (
                    <option key={priority} value={priority}>
                      {priority}
                    </option>
                  ))}
                </select>
              )}
              {(bulkAction === 'add-label' || bulkAction === 'remove-label') && (
                <input
                  aria-label="Bulk label"
                  placeholder="Label"
                  value={bulkValue}
                  onChange={(event) => setBulkValue(event.target.value)}
                />
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!bulkAction || !bulkValue || ws.busy}
                onClick={() => void applyBulk()}
              >
                Apply
              </button>
              {promotableSelectionIds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={ws.busy}
                  title="Move every selected Backlog task to Ready."
                  onClick={() => void promoteSelection()}
                >
                  Move {promotableSelectionIds.length} to Ready
                </button>
              )}
              {features.agents && queueableSelectionCount > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={ws.busy}
                  title="Queue every selected Ready task for agents, dependencies first. A task that can't start yet waits in the queue and starts on its own."
                  onClick={() => void queueSelection()}
                >
                  Queue {queueableSelectionCount} for agents
                </button>
              )}
            </>
          )}
        </div>
        <label className="nexus-planning-board-search">
          <span>Search work</span>
          <input
            value={ws.boardQuery}
            onChange={(event) => ws.setBoardQuery(event.target.value)}
            placeholder="Title, description, or label"
          />
        </label>
        <label>
          <span>Priority</span>
          <select
            value={ws.boardPriority}
            onChange={(event) =>
              ws.setBoardPriority(event.target.value as PlanningPriority | 'all')
            }
          >
            <option value="all">All priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label>
          <span>Milestone</span>
          <select
            value={ws.boardMilestoneId}
            onChange={(event) => ws.setBoardMilestoneId(event.target.value)}
          >
            <option value="all">All milestones</option>
            <option value="none">No milestone</option>
            {ws.milestones.map((milestone) => (
              <option key={milestone.id} value={milestone.id}>
                {milestone.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Goal</span>
          <select
            value={ws.boardGoalId}
            onChange={(event) => ws.setBoardGoalId(event.target.value)}
          >
            <option value="all">All goals</option>
            <option value="none">No goal</option>
            {ws.goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Saved filters</span>
          <select
            aria-label="Saved filter presets"
            value={ws.selectedBoardPresetId}
            onChange={(event) => ws.applyBoardPreset(event.target.value)}
          >
            <option value="">Choose a saved filter</option>
            {ws.boardPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
        {presetNaming ? (
          <form
            className="nexus-board-preset-name"
            style={{ display: 'flex', gap: 6, alignItems: 'center' }}
            onSubmit={(event) => {
              event.preventDefault()
              submitPresetName()
            }}
          >
            <input
              autoFocus
              aria-label={
                presetNaming === 'save' ? 'Name this filter preset' : 'Rename filter preset'
              }
              placeholder={presetNaming === 'save' ? 'Preset name' : 'New name'}
              value={presetName}
              maxLength={80}
              onChange={(event) => setPresetName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  setPresetNaming(null)
                }
              }}
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={!presetName.trim()}>
              {presetNaming === 'save' ? 'Save' : 'Rename'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPresetNaming(null)}
            >
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={saveCurrentFilters}>
            Save current filters as...
          </button>
        )}
        {ws.selectedBoardPresetId && !presetNaming && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={renameSelectedPreset}>
              Rename saved filter
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void deleteSelectedPreset()}
            >
              Delete saved filter
            </button>
          </>
        )}
        <label>
          <span>Group by</span>
          <select
            value={ws.boardGroupBy}
            onChange={(event) =>
              ws.setBoardGroupBy(event.target.value as 'none' | 'milestone' | 'goal' | 'origin')
            }
          >
            <option value="none">None</option>
            <option value="milestone">Milestone</option>
            <option value="goal">Goal</option>
            <option value="origin">Origin</option>
          </select>
        </label>
        <label>
          <span>Sort by</span>
          <select
            value={ws.boardSortBy}
            onChange={(event) =>
              ws.setBoardSortBy(
                event.target.value as 'manual' | 'priority' | 'targetDate' | 'title' | 'created'
              )
            }
          >
            <option value="manual">Manual</option>
            <option value="priority">Priority</option>
            <option value="targetDate">Due date</option>
            <option value="title">Title</option>
            <option value="created">Created</option>
          </select>
        </label>
        {ws.boardSortBy !== 'manual' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            title={
              ws.boardSortDir === 'asc'
                ? 'Ascending — click to reverse'
                : 'Descending — click to reverse'
            }
            onClick={() => ws.setBoardSortDir(ws.boardSortDir === 'asc' ? 'desc' : 'asc')}
          >
            {ws.boardSortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
          </button>
        )}
        <label className="nexus-planning-board-toggle">
          <input
            type="checkbox"
            checked={ws.boardHideDone}
            onChange={(event) => ws.setBoardHideDone(event.target.checked)}
          />
          <span>Hide done</span>
        </label>
        <span className="nexus-planning-board-result-count">
          {ws.filteredWorkItems.length} of {ws.workItems.length} items
        </span>
        {ws.boardGroupBy === 'none' && (
          <span
            className="nexus-planning-board-keyhint"
            title="Arrow keys or hjkl move the cursor, Shift+left/right moves the card between columns, Enter opens it, Escape clears the cursor."
          >
            ↑↓←→ move · ⇧←→ restatus · ↵ open
          </span>
        )}
        {ws.boardFiltersActive && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={ws.clearBoardFilters}>
            Clear filters
          </button>
        )}
        {toolbarEnd}
      </div>

      {ws.boardGroupBy === 'none' ? (
        <section
          className="nexus-planning-board"
          aria-label="Planning board"
          aria-busy={ws.loading}
        >
          {COLUMNS.map((column) => {
            const items = ws.itemsByStatus.get(column.status) ?? []
            const isDragOver = ws.dragOverStatus === column.status && !ws.dragOverLaneId
            return (
              <div
                className={`nexus-planning-column nexus-planning-column--${column.status}${isDragOver ? ' nexus-planning-column--drag-over' : ''}`}
                key={column.status}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  ws.setDragOverStatus(column.status)
                  ws.setDragOverLaneId(null)
                }}
                onDragLeave={() => {
                  if (ws.dragOverStatus === column.status && !ws.dragOverLaneId) {
                    ws.setDragOverStatus(null)
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const dataId = event.dataTransfer.getData('text/plain')
                  ws.dropWorkItem(column.status, undefined, dataId || undefined)
                }}
              >
                <header>
                  <div>
                    <h2>{column.label}</h2>
                    <div className="nexus-planning-column-controls">
                      <ColumnWipControl status={column.status} count={items.length} ws={ws} />
                      {items.length > 0 && (
                        <button
                          type="button"
                          aria-label={
                            items.every((item) => selectedIds.includes(item.id))
                              ? `Deselect all in ${column.label}`
                              : `Select all in ${column.label}`
                          }
                          title={
                            items.every((item) => selectedIds.includes(item.id))
                              ? `Deselect all ${items.length} in ${column.label}`
                              : `Select all ${items.length} in ${column.label}`
                          }
                          onClick={() =>
                            toggleColumnSelected(
                              items,
                              !items.every((item) => selectedIds.includes(item.id))
                            )
                          }
                        >
                          {items.every((item) => selectedIds.includes(item.id)) ? '☑' : '☐'}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Add work to ${column.label}`}
                        title={`Add work to ${column.label}`}
                        onClick={() => ws.openWorkItemCreate(column.status)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <p>{column.hint}</p>
                </header>
                <div className="nexus-planning-column-items">
                  {items.map((item) => (
                    <PlanningCard
                      key={item.id}
                      item={item}
                      ws={ws}
                      focused={item.id === focusedItemId}
                      selected={selectedIds.includes(item.id)}
                      onToggle={(checked) => toggleSelected(item.id, checked)}
                    />
                  ))}
                  {!ws.loading && items.length === 0 && (
                    <div className="nexus-planning-column-empty">No work here</div>
                  )}
                </div>
              </div>
            )
          })}
        </section>
      ) : (
        <div
          className="nexus-planning-swimlanes"
          aria-label="Planning swimlanes"
          aria-busy={ws.loading}
        >
          <div className="nexus-planning-swimlanes-header-row" aria-hidden="true">
            {COLUMNS.map((column) => (
              <div key={column.status} className="nexus-planning-swimlanes-column-title">
                <span>{column.label}</span>
              </div>
            ))}
          </div>
          {lanes.map((lane) => {
            const collapsed = ws.collapsedLaneIds.includes(lane.id)
            return (
              <section
                className={`nexus-planning-swimlane${collapsed ? ' nexus-planning-swimlane--collapsed' : ''}`}
                key={lane.id}
                aria-label={`Swimlane: ${lane.title}`}
              >
                <header className="nexus-planning-swimlane-header">
                  <button
                    type="button"
                    className="nexus-planning-swimlane-collapse"
                    aria-expanded={!collapsed}
                    aria-label={collapsed ? `Expand ${lane.title}` : `Collapse ${lane.title}`}
                    onClick={() => ws.toggleLaneCollapsed(lane.id)}
                  >
                    {collapsed ? '▸' : '▾'}
                  </button>
                  <div className="nexus-planning-swimlane-title-group">
                    <h3>{lane.title}</h3>
                    {lane.subtitle && (
                      <span className="nexus-planning-swimlane-subtitle">{lane.subtitle}</span>
                    )}
                  </div>
                  <span className="nexus-planning-swimlane-count">{lane.items.length} items</span>
                </header>
                {!collapsed && (
                  <div className="nexus-planning-swimlane-grid">
                    {COLUMNS.map((column) => {
                      const items = lane.items.filter(
                        (item) => ws.projectedStatus(item) === column.status
                      )
                      const isDragOver =
                        ws.dragOverStatus === column.status && ws.dragOverLaneId === lane.id
                      return (
                        <div
                          className={`nexus-planning-column nexus-planning-column--${column.status}${
                            isDragOver ? ' nexus-planning-column--drag-over' : ''
                          }`}
                          key={column.status}
                          onDragOver={(event) => {
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'move'
                            ws.setDragOverStatus(column.status)
                            ws.setDragOverLaneId(lane.id)
                          }}
                          onDragLeave={() => {
                            if (
                              ws.dragOverStatus === column.status &&
                              ws.dragOverLaneId === lane.id
                            ) {
                              ws.setDragOverStatus(null)
                              ws.setDragOverLaneId(null)
                            }
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            const dataId = event.dataTransfer.getData('text/plain')
                            ws.dropWorkItem(
                              column.status,
                              ws.boardGroupBy === 'milestone' ? lane.milestoneId : undefined,
                              dataId || undefined
                            )
                          }}
                        >
                          <header>
                            <div>
                              <h4>{column.label}</h4>
                              <div className="nexus-planning-column-controls">
                                <span>{items.length}</span>
                                <button
                                  type="button"
                                  aria-label={`Add work to ${column.label} in ${lane.title}`}
                                  title={`Add work to ${column.label} in ${lane.title}`}
                                  onClick={() =>
                                    ws.openWorkItemCreate(
                                      column.status,
                                      ws.boardGroupBy === 'milestone' && lane.milestoneId
                                        ? lane.milestoneId
                                        : ''
                                    )
                                  }
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </header>
                          <div className="nexus-planning-column-items">
                            {items.map((item) => (
                              <PlanningCard
                                key={item.id}
                                item={item}
                                ws={ws}
                                selected={selectedIds.includes(item.id)}
                                onToggle={(checked) => toggleSelected(item.id, checked)}
                              />
                            ))}
                            {!ws.loading && items.length === 0 && (
                              <div className="nexus-planning-column-empty">No work here</div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {ws.pendingMilestoneMove && (
        <ModalBackdrop
          className="nexus-planning-modal-backdrop"
          onClose={() => ws.cancelMilestoneMove()}
        >
          <div
            className="nexus-planning-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Move Work Item to Milestone"
            aria-labelledby="confirm-milestone-move-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <h2 id="confirm-milestone-move-title">Move Work Item to Milestone</h2>
              <button
                type="button"
                className="nexus-modal-close"
                aria-label="Close"
                autoFocus
                onClick={() => ws.cancelMilestoneMove()}
              >
                ×
              </button>
            </header>
            <div className="nexus-planning-modal-body">
              <p>
                Move <strong>{ws.pendingMilestoneMove.item.title}</strong> from{' '}
                <em>
                  {ws.pendingMilestoneMove.item.milestoneId
                    ? (ws.milestoneNames.get(ws.pendingMilestoneMove.item.milestoneId) ??
                      'Milestone')
                    : 'No milestone'}
                </em>{' '}
                to{' '}
                <em>
                  {ws.pendingMilestoneMove.targetMilestoneId
                    ? (ws.milestoneNames.get(ws.pendingMilestoneMove.targetMilestoneId) ??
                      'Milestone')
                    : 'No milestone'}
                </em>
                {ws.pendingMilestoneMove.targetStatus !==
                  ws.projectedStatus(ws.pendingMilestoneMove.item) && (
                  <>
                    {' '}
                    and update its status to{' '}
                    <strong>
                      {COLUMNS.find((c) => c.status === ws.pendingMilestoneMove?.targetStatus)
                        ?.label ?? ws.pendingMilestoneMove.targetStatus}
                    </strong>
                  </>
                )}
                ?
              </p>
            </div>
            <footer>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => ws.cancelMilestoneMove()}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void ws.confirmMilestoneMove()}
              >
                Confirm move
              </button>
            </footer>
          </div>
        </ModalBackdrop>
      )}
    </>
  )
}
