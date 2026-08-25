import type { PlanningPriority, PlanningWorkItemStatus, WatchedProject } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

export function CreateRecordModal({
  ws,
  selectedProject
}: {
  ws: PlanningWorkspace
  selectedProject: WatchedProject | undefined
}) {
  if (!ws.createMode) return null
  return (
    <div
      className="nexus-planning-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !ws.busy) ws.closeCreate()
      }}
    >
      <section
        className="nexus-planning-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-create-title"
      >
        <header>
          <div>
            <span className="nexus-planning-eyebrow">{selectedProject?.name}</span>
            <h2 id="planning-create-title">
              {ws.createMode === 'goal'
                ? 'New goal'
                : ws.createMode === 'milestone'
                  ? 'New milestone'
                  : 'New work item'}
            </h2>
          </div>
          <button aria-label="Close" onClick={ws.closeCreate} disabled={ws.busy}>
            ×
          </button>
        </header>
        <form onSubmit={(event) => void ws.createPlanningRecord(event)}>
          {ws.createMode === 'goal' && (
            <>
              <label>
                Goal title
                <input
                  autoFocus
                  value={ws.goalTitle}
                  onChange={(event) => ws.setGoalTitle(event.target.value)}
                  placeholder="What outcome are we pursuing?"
                  required
                />
              </label>
              <label>
                Outcome
                <textarea
                  value={ws.goalOutcome}
                  onChange={(event) => ws.setGoalOutcome(event.target.value)}
                  placeholder="Describe what success changes"
                  rows={4}
                />
              </label>
            </>
          )}
          {ws.createMode === 'milestone' && (
            <>
              <label>
                Milestone name
                <input
                  autoFocus
                  value={ws.milestoneName}
                  onChange={(event) => ws.setMilestoneName(event.target.value)}
                  placeholder="A meaningful delivery point"
                  required
                />
              </label>
              <label>
                Outcome
                <textarea
                  value={ws.milestoneOutcome}
                  onChange={(event) => ws.setMilestoneOutcome(event.target.value)}
                  rows={3}
                />
              </label>
              <div className="nexus-planning-form-row">
                <label>
                  Goal
                  <select
                    value={ws.milestoneGoalId}
                    onChange={(event) => ws.setMilestoneGoalId(event.target.value)}
                  >
                    <option value="">No goal</option>
                    {ws.goals.map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        {goal.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Target date
                  <input
                    type="date"
                    value={ws.milestoneTargetDate}
                    onChange={(event) => ws.setMilestoneTargetDate(event.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          {ws.createMode === 'work-item' && (
            <>
              <label>
                Title
                <input
                  autoFocus
                  value={ws.itemTitle}
                  onChange={(event) => ws.setItemTitle(event.target.value)}
                  placeholder="A bounded piece of work"
                  required
                />
              </label>
              <label>
                Description
                <textarea
                  value={ws.itemDescription}
                  onChange={(event) => ws.setItemDescription(event.target.value)}
                  placeholder="Scope, context, and constraints"
                  rows={4}
                />
              </label>
              <div className="nexus-planning-form-row">
                <label>
                  Status
                  <select
                    value={ws.itemStatus}
                    onChange={(event) =>
                      ws.setItemStatus(event.target.value as PlanningWorkItemStatus)
                    }
                  >
                    {COLUMNS.map((column) => (
                      <option key={column.status} value={column.status}>
                        {column.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    value={ws.itemPriority}
                    onChange={(event) => ws.setItemPriority(event.target.value as PlanningPriority)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </label>
              </div>
              <label>
                Milestone
                <select
                  value={ws.itemMilestoneId}
                  onChange={(event) => ws.setItemMilestoneId(event.target.value)}
                >
                  <option value="">No milestone</option>
                  {ws.milestones.map((milestone) => (
                    <option key={milestone.id} value={milestone.id}>
                      {milestone.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Labels
                <input
                  value={ws.itemLabels}
                  onChange={(event) => ws.setItemLabels(event.target.value)}
                  placeholder="frontend, release, documentation"
                />
              </label>
              <label>
                Acceptance criteria
                <textarea
                  value={ws.itemCriteria}
                  onChange={(event) => ws.setItemCriteria(event.target.value)}
                  placeholder="One observable condition per line"
                  rows={4}
                />
              </label>
              <label className="nexus-auto-queue-toggle">
                <input
                  type="checkbox"
                  checked={ws.itemAutoQueue}
                  onChange={(event) => ws.setItemAutoQueue(event.target.checked)}
                />
                <span>
                  <strong>Auto-continue queue</strong>
                  <small>
                    After this is queued, an agent finishing another task may receive it immediately
                    using the same session and token.
                  </small>
                </span>
              </label>
            </>
          )}
          <footer>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={ws.closeCreate}
              disabled={ws.busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={ws.busy}>
              {ws.busy ? 'Saving…' : 'Create'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}
