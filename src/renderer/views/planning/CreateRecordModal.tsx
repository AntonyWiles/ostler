import type { PlanningPriority, PlanningWorkItemStatus, RendererProject } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { TASK_STATUS_LABELS } from '@shared/task-labels'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useFeatures } from '../../navigation/features'

export function CreateRecordModal({
  ws,
  selectedProject
}: {
  ws: PlanningWorkspace
  selectedProject: RendererProject | undefined
}) {
  const features = useFeatures()
  if (!ws.createMode) return null
  return (
    <ModalBackdrop
      className="nexus-planning-modal-backdrop"
      onClose={ws.closeCreate}
      canDismiss={!ws.busy}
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
                  : ws.createMode === 'decision'
                    ? 'New decision'
                    : 'New task'}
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
                  placeholder="What outcome are you after?"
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
                  Due date
                  <input
                    type="date"
                    value={ws.milestoneTargetDate}
                    onChange={(event) => ws.setMilestoneTargetDate(event.target.value)}
                  />
                </label>
              </div>
            </>
          )}
          {ws.createMode === 'decision' && (
            <>
              <label>
                Decision title
                <input
                  autoFocus
                  value={ws.decisionTitle}
                  onChange={(event) => ws.setDecisionTitle(event.target.value)}
                  placeholder="e.g. Use SQLite for local event storage"
                  required
                />
              </label>
              <div className="nexus-planning-form-row">
                <label>
                  Date
                  <input
                    type="date"
                    value={ws.decisionDate}
                    onChange={(event) => ws.setDecisionDate(event.target.value)}
                    required
                  />
                </label>
              </div>
              <label>
                Context
                <textarea
                  value={ws.decisionContext}
                  onChange={(event) => ws.setDecisionContext(event.target.value)}
                  placeholder="What is the context, problem statement, or background for this decision?"
                  rows={3}
                />
              </label>
              <label>
                Decision
                <textarea
                  value={ws.decisionBody}
                  onChange={(event) => ws.setDecisionBody(event.target.value)}
                  placeholder="What direction or decision was chosen?"
                  rows={3}
                  required
                />
              </label>
              <label>
                Alternatives considered
                <textarea
                  value={ws.decisionAlternatives}
                  onChange={(event) => ws.setDecisionAlternatives(event.target.value)}
                  placeholder="What alternative options or designs were evaluated?"
                  rows={3}
                />
              </label>
              <label>
                Consequences
                <textarea
                  value={ws.decisionConsequences}
                  onChange={(event) => ws.setDecisionConsequences(event.target.value)}
                  placeholder="What are the expected outcomes, benefits, and tradeoffs?"
                  rows={3}
                />
              </label>
              {ws.workItems.length > 0 && (
                <fieldset className="nexus-planning-dependencies">
                  <legend>Linked tasks</legend>
                  <p>Optionally connect this decision to tasks in this project.</p>
                  <div>
                    {ws.workItems.map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={ws.decisionLinkedWorkItemIds.includes(item.id)}
                          onChange={(event) =>
                            ws.setDecisionLinkedWorkItemIds((current) =>
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id)
                            )
                          }
                        />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{TASK_STATUS_LABELS[item.status]}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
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
                Checklist
                <textarea
                  value={ws.itemCriteria}
                  onChange={(event) => ws.setItemCriteria(event.target.value)}
                  placeholder="One thing to check per line"
                  rows={4}
                />
              </label>
              {features.agents && (
                <label className="nexus-auto-queue-toggle">
                  <input
                    type="checkbox"
                    checked={ws.itemAutoQueue}
                    onChange={(event) => ws.setItemAutoQueue(event.target.checked)}
                  />
                  <span>
                    <strong>Hand on to the same agent</strong>
                    <small>
                      Once this is queued, an agent that finishes another task can pick it up
                      straight away in the same agent run.
                    </small>
                  </span>
                </label>
              )}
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
    </ModalBackdrop>
  )
}
