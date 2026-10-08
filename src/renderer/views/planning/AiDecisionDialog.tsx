import { TASK_STATUS_LABELS } from '@shared/task-labels'
import { useEffect, useState } from 'react'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { ModalBackdrop } from '../../components/ModalBackdrop'

export function AiDecisionDialog({ ws }: { ws: PlanningWorkspace }) {
  const draft = ws.aiDecisionDraft

  const [title, setTitle] = useState('')
  const [context, setContext] = useState('')
  const [decision, setDecision] = useState('')
  const [alternativesConsidered, setAlternativesConsidered] = useState('')
  const [consequences, setConsequences] = useState('')
  const [date, setDate] = useState('')
  const [linkedWorkItemIds, setLinkedWorkItemIds] = useState<string[]>([])

  useEffect(() => {
    if (draft) {
      setTitle(draft.title)
      setContext(draft.context)
      setDecision(draft.decision)
      setAlternativesConsidered(draft.alternativesConsidered)
      setConsequences(draft.consequences)
      setDate(draft.date)
      setLinkedWorkItemIds(draft.linkedWorkItemIds)
    }
  }, [draft])

  if (!draft) return null

  const handleApprove = (e: React.FormEvent) => {
    e.preventDefault()
    void ws.approveAIDecision({
      title,
      context,
      decision,
      alternativesConsidered,
      consequences,
      date,
      linkedWorkItemIds
    })
  }

  return (
    <ModalBackdrop
      className="nexus-planning-modal-backdrop"
      onClose={ws.closeAiDecisionDraft}
      canDismiss={!ws.busy}
    >
      <section
        className="nexus-planning-modal nexus-planning-ai-review"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-ai-decision-title"
      >
        <header>
          <div>
            <span className="nexus-planning-eyebrow">AI decision draft</span>
            <h2 id="planning-ai-decision-title">Review AI decision draft</h2>
          </div>
          <button aria-label="Close AI draft" onClick={ws.closeAiDecisionDraft} disabled={ws.busy}>
            ×
          </button>
        </header>

        <div className="nexus-planning-ai-review-body">
          {ws.error && (
            <div className="nexus-planning-error" role="alert">
              {ws.error}
            </div>
          )}

          {draft.rationale && <p className="nexus-planning-ai-summary">{draft.rationale}</p>}

          <div className="nexus-planning-ai-notice">
            Review and edit the drafted decision below. Nothing is saved to the decision log until
            you approve it.
          </div>

          {(draft.assumptions.length > 0 || draft.warnings.length > 0) && (
            <div className="nexus-planning-ai-caveats">
              {draft.assumptions.map((assumption) => (
                <span key={`assumption-${assumption}`}>Assumption: {assumption}</span>
              ))}
              {draft.warnings.map((warning) => (
                <span key={`warning-${warning}`}>Warning: {warning}</span>
              ))}
            </div>
          )}

          <form onSubmit={handleApprove} className="nexus-planning-ai-decision-form">
            <label>
              Decision title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={ws.busy}
                required
              />
            </label>

            <div className="nexus-planning-form-row">
              <label>
                Date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={ws.busy}
                  required
                />
              </label>
            </div>

            <label>
              Context & Problem
              <textarea
                value={context}
                onChange={(e) => setContext(e.target.value)}
                disabled={ws.busy}
                rows={3}
              />
            </label>

            <label>
              Decision
              <textarea
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                disabled={ws.busy}
                rows={3}
                required
              />
            </label>

            <label>
              Alternatives considered
              <textarea
                value={alternativesConsidered}
                onChange={(e) => setAlternativesConsidered(e.target.value)}
                disabled={ws.busy}
                rows={3}
              />
            </label>

            <label>
              Consequences
              <textarea
                value={consequences}
                onChange={(e) => setConsequences(e.target.value)}
                disabled={ws.busy}
                rows={3}
              />
            </label>

            {ws.workItems.length > 0 && (
              <fieldset className="nexus-planning-dependencies">
                <legend>Linked tasks</legend>
                <div>
                  {ws.workItems.map((item) => (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        checked={linkedWorkItemIds.includes(item.id)}
                        disabled={ws.busy}
                        onChange={(e) =>
                          setLinkedWorkItemIds((current) =>
                            e.target.checked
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
                onClick={ws.closeAiDecisionDraft}
                disabled={ws.busy}
              >
                Discard
              </button>
              <button type="submit" className="btn btn-primary" disabled={ws.busy}>
                {ws.busy ? 'Approving…' : 'Approve & save decision'}
              </button>
            </footer>
          </form>
        </div>
      </section>
    </ModalBackdrop>
  )
}
