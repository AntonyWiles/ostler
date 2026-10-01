import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

export function WorkItemContextMenu({ ws }: { ws: PlanningWorkspace }) {
  if (!ws.workItemMenu) return null
  const item = ws.workItemsById.get(ws.workItemMenu.itemId)
  if (!item) return null
  const menu = ws.workItemMenu
  const deletionBlocker = ws.deletionBlocker(item)
  return (
    <div
      className="nexus-planning-context-menu"
      role="menu"
      aria-label={`Actions for ${item.title}`}
      style={{
        left: Math.min(menu.x, window.innerWidth - 260),
        top: Math.min(menu.y, window.innerHeight - 420)
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          ws.setWorkItemMenu(null)
        }
      }}
    >
      <button
        role="menuitem"
        autoFocus
        onClick={() => {
          ws.setWorkItemMenu(null)
          ws.openWorkItem(item)
        }}
      >
        Edit details
      </button>
      <button
        role="menuitem"
        onClick={() => {
          ws.setWorkItemMenu(null)
          void ws.improveSpecificWorkItem(item)
        }}
      >
        ✦ Edit with AI
      </button>
      <div className="nexus-planning-context-label">Move to</div>
      <div className="nexus-planning-context-grid">
        {COLUMNS.map((column) => (
          <button
            key={column.status}
            disabled={
              ws.busy ||
              item.linkedHarnessTaskId !== null ||
              ws.projectedStatus(item) === column.status
            }
            onClick={() => {
              ws.setWorkItemMenu(null)
              void ws.moveWorkItem(item, column.status)
            }}
          >
            {column.label}
          </button>
        ))}
      </div>
      <div className="nexus-planning-context-label">Add to milestone</div>
      <button
        disabled={ws.busy}
        onClick={() => {
          ws.setWorkItemMenu(null)
          void ws.assignWorkItemMilestone(item, null)
        }}
      >
        No milestone
      </button>
      {ws.milestones.map((milestone) => (
        <button
          key={milestone.id}
          disabled={ws.busy || item.milestoneId === milestone.id}
          onClick={() => {
            ws.setWorkItemMenu(null)
            void ws.assignWorkItemMilestone(item, milestone.id)
          }}
        >
          {milestone.name}
        </button>
      ))}
      <div className="nexus-planning-context-separator" />
      <button
        className="danger"
        role="menuitem"
        disabled={ws.busy || deletionBlocker !== null}
        title={deletionBlocker ?? undefined}
        onClick={() => {
          ws.setWorkItemMenu(null)
          void ws.deleteWorkItem(item)
        }}
      >
        × Delete task
      </button>
    </div>
  )
}
