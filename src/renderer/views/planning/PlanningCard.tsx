import type { PlanningWorkItem, PlanningWorkItemStatus } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { formatTimeInColumn, isAgedInColumn } from './card-aging'

export function PlanningCard({
  item,
  ws,
  selected,
  onToggle
}: {
  item: PlanningWorkItem
  ws: PlanningWorkspace
  selected?: boolean
  onToggle?: (checked: boolean) => void
}) {
  const changedAt = ws.statusTransitions.get(item.id)?.at(-1)?.at ?? item.createdAt
  const aged = isAgedInColumn(changedAt, Date.now())
  return (
    <article
      className={`nexus-planning-card${ws.draggingWorkItemId === item.id ? ' nexus-planning-card--dragging' : ''}${aged ? ' nexus-planning-card--aged' : ''}`}
      draggable={!ws.busy && !item.linkedHarnessTaskId}
      onContextMenu={(event) => {
        event.preventDefault()
        ws.setWorkItemMenu({
          itemId: item.id,
          x: event.clientX,
          y: event.clientY
        })
      }}
      onDragStart={(event) => {
        ws.setDraggingWorkItemId(item.id)
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', item.id)
      }}
      onDragEnd={() => {
        ws.setDraggingWorkItemId(null)
        ws.setDragOverStatus(null)
        ws.setDragOverLaneId(null)
      }}
    >
      <div className="nexus-planning-card-meta">
        {onToggle && (
          <label className="nexus-planning-card-select">
            <input
              type="checkbox"
              checked={selected}
              onChange={(event) => onToggle(event.target.checked)}
              aria-label={`Select ${item.title}`}
            />
            <span>Select</span>
          </label>
        )}
        <span className={`nexus-planning-priority nexus-planning-priority--${item.priority}`}>
          {item.priority}
        </span>
        {item.milestoneId && (
          <span title="Milestone">
            🎯 {ws.milestoneNames.get(item.milestoneId) ?? 'Milestone'}
          </span>
        )}
        {ws.goalIdForItem(item) && (
          <span title="Goal">🏁 {ws.goalNames.get(ws.goalIdForItem(item)!) ?? 'Goal'}</span>
        )}
        {item.taskCode && (
          <span title={item.phaseName ? `Phase ${item.phaseCode}: ${item.phaseName}` : 'Task code'}>
            {item.taskCode}
          </span>
        )}
        <div className="nexus-planning-card-glyphs">
          {ws.projectedStatus(item) !== 'done' && !item.linkedHarnessTaskId && (
            <button
              title="Mark done"
              aria-label={`Mark ${item.title} done`}
              onClick={() => void ws.moveWorkItem(item, 'done')}
            >
              ✓
            </button>
          )}
          <button
            className="btn-ai"
            title="Edit with AI"
            aria-label={`Edit ${item.title} with AI`}
            onClick={() => void ws.improveSpecificWorkItem(item)}
          >
            ✦
          </button>
          <button
            title="More actions"
            aria-label={`More actions for ${item.title}`}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              ws.setWorkItemMenu({
                itemId: item.id,
                x: rect.right,
                y: rect.bottom
              })
            }}
          >
            ⋯
          </button>
          {!item.linkedHarnessTaskId && (
            <button
              className="danger"
              title="Delete"
              aria-label={`Delete ${item.title}`}
              onClick={() => void ws.deleteWorkItem(item)}
            >
              ×
            </button>
          )}
        </div>
      </div>
      <h3>
        <button type="button" onClick={() => ws.openWorkItem(item)}>
          {item.title}
        </button>
      </h3>
      <div
        className="nexus-planning-card-aging"
        title={`Status changed ${new Date(changedAt).toLocaleString()}`}
      >
        {formatTimeInColumn(changedAt, Date.now())}
      </div>
      {ws.executionLabel(item) && (
        <div className="nexus-planning-execution-state">
          <span /> {ws.executionLabel(item)}
        </div>
      )}
      {item.autoQueue && <div className="nexus-auto-queue-badge">↻ Auto-continue</div>}
      {item.description && <p>{item.description}</p>}
      {(item.targetDate || item.dependencyIds.length > 0) && (
        <div className="nexus-planning-card-signals">
          {item.targetDate && <span>Due {item.targetDate}</span>}
          {item.dependencyIds.length > 0 && (
            <span>
              {item.dependencyIds.length}{' '}
              {item.dependencyIds.length === 1 ? 'dependency' : 'dependencies'}
            </span>
          )}
        </div>
      )}
      {item.labels.length > 0 && (
        <div className="nexus-planning-labels">
          {item.labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      )}
      <label className="nexus-planning-move">
        <span>Move to</span>
        <select
          aria-label={`Move ${item.title}`}
          value={ws.projectedStatus(item)}
          disabled={ws.busy || item.linkedHarnessTaskId !== null}
          onChange={(event) =>
            void ws.moveWorkItem(item, event.target.value as PlanningWorkItemStatus)
          }
        >
          {COLUMNS.map((option) => (
            <option key={option.status} value={option.status}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <div className="nexus-planning-card-actions">
        <button
          type="button"
          className="nexus-planning-edit-button"
          aria-label={`Edit ${item.title}`}
          onClick={() => ws.openWorkItem(item)}
        >
          Open details
        </button>
        {item.status === 'ready' && !item.linkedHarnessTaskId && (
          <button
            type="button"
            className="nexus-planning-queue-button"
            disabled={ws.busy || !ws.dependenciesComplete(item)}
            title={
              ws.dependenciesComplete(item)
                ? 'Create one linked harness task'
                : 'Complete dependencies before queuing'
            }
            onClick={() => void ws.queueWorkItem(item)}
          >
            Queue for agent
          </button>
        )}
      </div>
    </article>
  )
}
