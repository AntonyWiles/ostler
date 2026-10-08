import { TASK_STATUS_LABELS } from '@shared/task-labels'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useFeatures } from '../../navigation/features'

export function DecisionsPanel({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  return (
    <section className="nexus-planning-decisions" aria-label="Decision log">
      <header className="nexus-planning-decisions-header">
        <div>
          <span className="nexus-planning-eyebrow">Architecture and direction</span>
          <h2>Decision log</h2>
          <p>
            Capture lightweight decision records (ADRs) with context, alternatives considered, and
            consequences.
          </p>
        </div>
        <div className="nexus-planning-decisions-actions">
          {features.ai && (
            <button
              type="button"
              className="btn btn-secondary btn-ai"
              disabled={ws.busy}
              onClick={() => void ws.draftAIDecision()}
            >
              {ws.busy ? 'Working…' : 'Draft with AI…'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={ws.busy}
            onClick={() => ws.openDecisionCreate()}
          >
            + New decision…
          </button>
        </div>
      </header>

      <div className="nexus-planning-decisions-list">
        {ws.decisions.map((decision) => {
          const linkedItems = decision.linkedWorkItemIds
            .map((id) => ws.workItemsById.get(id))
            .filter((item): item is NonNullable<typeof item> => Boolean(item))

          return (
            <article key={decision.id} className="nexus-planning-decision-card">
              <header>
                <div className="nexus-planning-decision-title-group">
                  <div className="nexus-planning-decision-meta">
                    <span className="nexus-planning-decision-date">{decision.date}</span>
                    <span
                      className={`nexus-planning-decision-origin ${
                        decision.origin === 'ai-approved' ? 'ai' : 'human'
                      }`}
                    >
                      {decision.origin === 'ai-approved' ? 'AI approved' : 'Human'}
                    </span>
                  </div>
                  <h3>{decision.title}</h3>
                </div>
                <div className="nexus-planning-decision-card-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={ws.busy}
                    onClick={() => ws.openDecisionEdit(decision)}
                  >
                    Edit…
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-danger"
                    disabled={ws.busy}
                    onClick={() => void ws.deleteDecisionRecord(decision)}
                  >
                    Delete
                  </button>
                </div>
              </header>

              <div className="nexus-planning-decision-body">
                {decision.context && (
                  <div className="nexus-planning-decision-field">
                    <h4>Context & Problem</h4>
                    <p>{decision.context}</p>
                  </div>
                )}

                <div className="nexus-planning-decision-field decision-chosen">
                  <h4>Decision</h4>
                  <p>{decision.decision}</p>
                </div>

                {decision.alternativesConsidered && (
                  <div className="nexus-planning-decision-field">
                    <h4>Alternatives considered</h4>
                    <p>{decision.alternativesConsidered}</p>
                  </div>
                )}

                {decision.consequences && (
                  <div className="nexus-planning-decision-field">
                    <h4>Consequences</h4>
                    <p>{decision.consequences}</p>
                  </div>
                )}

                {linkedItems.length > 0 && (
                  <div className="nexus-planning-decision-linked">
                    <h4>Linked tasks</h4>
                    <div className="nexus-planning-decision-chips">
                      {linkedItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="nexus-planning-decision-chip"
                          onClick={() => ws.openWorkItem(item)}
                        >
                          <span>{item.title}</span>
                          <small>{TASK_STATUS_LABELS[item.status]}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </article>
          )
        })}

        {ws.decisions.length === 0 && (
          <div className="nexus-planning-decisions-empty">
            <div className="nexus-planning-empty-mark">◈</div>
            <h3>No decisions recorded yet</h3>
            <p>
              Document technical and product decisions directly, or ask AI to draft a decision from
              project notes and recent activity.
            </p>
            <div className="nexus-planning-decisions-empty-actions">
              {features.ai && (
                <button
                  type="button"
                  className="btn btn-secondary btn-ai"
                  disabled={ws.busy}
                  onClick={() => void ws.draftAIDecision()}
                >
                  Draft decision from notes with AI…
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={ws.busy}
                onClick={() => ws.openDecisionCreate()}
              >
                Create decision record…
              </button>
            </div>
          </div>
        )}
      </div>

      {ws.editingDecision && (
        <ModalBackdrop
          className="nexus-planning-modal-backdrop"
          onClose={ws.closeDecisionEdit}
          canDismiss={!ws.busy}
        >
          <section
            className="nexus-planning-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-edit-decision-title"
          >
            <header>
              <div>
                <span className="nexus-planning-eyebrow">Edit decision</span>
                <h2 id="planning-edit-decision-title">Edit decision record</h2>
              </div>
              <button aria-label="Close" onClick={ws.closeDecisionEdit} disabled={ws.busy}>
                ×
              </button>
            </header>
            <form onSubmit={(event) => void ws.saveDecisionEdit(event)}>
              <label>
                Decision title
                <input
                  autoFocus
                  value={ws.editDecisionTitle}
                  onChange={(event) => ws.setEditDecisionTitle(event.target.value)}
                  placeholder="e.g. Use SQLite for local event storage"
                  required
                />
              </label>
              <div className="nexus-planning-form-row">
                <label>
                  Date
                  <input
                    type="date"
                    value={ws.editDecisionDate}
                    onChange={(event) => ws.setEditDecisionDate(event.target.value)}
                    required
                  />
                </label>
              </div>
              <label>
                Context
                <textarea
                  value={ws.editDecisionContext}
                  onChange={(event) => ws.setEditDecisionContext(event.target.value)}
                  placeholder="What is the context, problem statement, or background for this decision?"
                  rows={3}
                />
              </label>
              <label>
                Decision
                <textarea
                  value={ws.editDecisionBody}
                  onChange={(event) => ws.setEditDecisionBody(event.target.value)}
                  placeholder="What direction or decision was chosen?"
                  rows={3}
                  required
                />
              </label>
              <label>
                Alternatives considered
                <textarea
                  value={ws.editDecisionAlternatives}
                  onChange={(event) => ws.setEditDecisionAlternatives(event.target.value)}
                  placeholder="What alternative options or designs were evaluated?"
                  rows={3}
                />
              </label>
              <label>
                Consequences
                <textarea
                  value={ws.editDecisionConsequences}
                  onChange={(event) => ws.setEditDecisionConsequences(event.target.value)}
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
                          checked={ws.editDecisionLinkedWorkItemIds.includes(item.id)}
                          onChange={(event) =>
                            ws.setEditDecisionLinkedWorkItemIds((current) =>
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
              <footer>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={ws.closeDecisionEdit}
                  disabled={ws.busy}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={ws.busy}>
                  {ws.busy ? 'Saving…' : 'Save changes'}
                </button>
              </footer>
            </form>
          </section>
        </ModalBackdrop>
      )}
    </section>
  )
}
