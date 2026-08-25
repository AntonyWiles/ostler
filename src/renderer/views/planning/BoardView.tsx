import type { PlanningPriority, PlanningWorkItemStatus } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

export function BoardView({ ws }: { ws: PlanningWorkspace }) {
  return (
    <>
      <div className="nexus-planning-board-toolbar" aria-label="Board filters">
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
        <span className="nexus-planning-board-result-count">
          {ws.filteredWorkItems.length} of {ws.workItems.length} items
        </span>
        {(ws.boardQuery || ws.boardPriority !== 'all' || ws.boardMilestoneId !== 'all') && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              ws.setBoardQuery('')
              ws.setBoardPriority('all')
              ws.setBoardMilestoneId('all')
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <section className="nexus-planning-board" aria-label="Planning board" aria-busy={ws.loading}>
        {COLUMNS.map((column) => {
          const items = ws.itemsByStatus.get(column.status) ?? []
          return (
            <div
              className={`nexus-planning-column nexus-planning-column--${column.status}${ws.dragOverStatus === column.status ? ' nexus-planning-column--drag-over' : ''}`}
              key={column.status}
              onDragOver={(event) => {
                if (!ws.draggingWorkItemId) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                ws.setDragOverStatus(column.status)
              }}
              onDragLeave={() => {
                if (ws.dragOverStatus === column.status) ws.setDragOverStatus(null)
              }}
              onDrop={(event) => {
                event.preventDefault()
                ws.dropWorkItem(column.status)
              }}
            >
              <header>
                <div>
                  <h2>{column.label}</h2>
                  <div className="nexus-planning-column-controls">
                    <span>{items.length}</span>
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
                  <article
                    className={`nexus-planning-card${ws.draggingWorkItemId === item.id ? ' nexus-planning-card--dragging' : ''}`}
                    key={item.id}
                    draggable={!ws.busy && item.linkedHarnessTaskId === null}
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
                    }}
                  >
                    <div className="nexus-planning-card-meta">
                      <span
                        className={`nexus-planning-priority nexus-planning-priority--${item.priority}`}
                      >
                        {item.priority}
                      </span>
                      {item.milestoneId && (
                        <span>{ws.milestoneNames.get(item.milestoneId) ?? 'Milestone'}</span>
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
                    {ws.executionLabel(item) && (
                      <div className="nexus-planning-execution-state">
                        <span /> {ws.executionLabel(item)}
                      </div>
                    )}
                    {item.autoQueue && (
                      <div className="nexus-auto-queue-badge">↻ Auto-continue</div>
                    )}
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
                ))}
                {!ws.loading && items.length === 0 && (
                  <div className="nexus-planning-column-empty">No work here</div>
                )}
              </div>
            </div>
          )
        })}
      </section>
    </>
  )
}
