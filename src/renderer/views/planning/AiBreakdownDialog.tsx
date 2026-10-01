import { useEffect, useState } from 'react'
import type { PlanningPriority } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { ProposedAttachments } from '../../components/ProposedAttachments'

export function AiBreakdownDialog({ ws }: { ws: PlanningWorkspace }) {
  // Per suggestion index, the proposed attachments the human left ticked.
  const [attachments, setAttachments] = useState<Record<number, string[]>>({})
  const draftKey = ws.aiDraft?.generatedAt
  useEffect(() => setAttachments({}), [draftKey])
  if (!ws.aiDraft) return null
  const aiDraft = ws.aiDraft
  return (
    <ModalBackdrop
      className="nexus-planning-modal-backdrop"
      onClose={ws.closeAiDraft}
      canDismiss={!ws.busy}
    >
      <section
        className="nexus-planning-modal nexus-planning-ai-review"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-ai-title"
      >
        <header>
          <div>
            <span className="nexus-planning-eyebrow">AI PLANNING DRAFT</span>
            <h2 id="planning-ai-title">Break down “{ws.aiGoalTitle}”</h2>
          </div>
          <button aria-label="Close AI draft" onClick={ws.closeAiDraft} disabled={ws.busy}>
            ×
          </button>
        </header>
        <div className="nexus-planning-ai-review-body">
          {ws.error && (
            <div className="nexus-planning-error" role="alert">
              {ws.error}
            </div>
          )}
          <p className="nexus-planning-ai-summary">{aiDraft.summary}</p>
          <div className="nexus-planning-ai-notice">
            Review the suggestions below. Only selected items are added to the backlog; nothing is
            queued for an agent.
          </div>
          {(aiDraft.assumptions.length > 0 || aiDraft.warnings.length > 0) && (
            <div className="nexus-planning-ai-caveats">
              {aiDraft.assumptions.map((assumption) => (
                <span key={`assumption-${assumption}`}>Assumption: {assumption}</span>
              ))}
              {aiDraft.warnings.map((warning) => (
                <span key={`warning-${warning}`}>Warning: {warning}</span>
              ))}
            </div>
          )}
          <div className="nexus-planning-ai-suggestions">
            {aiDraft.suggestions.map((suggestion, index) => (
              <label key={`${suggestion.title}-${index}`}>
                <input
                  type="checkbox"
                  checked={ws.selectedSuggestions.includes(index)}
                  disabled={ws.busy}
                  onChange={(event) =>
                    ws.setSelectedSuggestions((current) =>
                      event.target.checked
                        ? [...current, index]
                        : current.filter((value) => value !== index)
                    )
                  }
                />
                <span>
                  <span className="nexus-planning-ai-suggestion-heading">
                    <input
                      aria-label={`Suggestion ${index + 1} title`}
                      value={suggestion.title}
                      disabled={ws.busy}
                      onChange={(event) =>
                        ws.updateAiSuggestion(index, { title: event.target.value })
                      }
                    />
                    <select
                      aria-label={`Suggestion ${index + 1} priority`}
                      value={suggestion.priority}
                      disabled={ws.busy}
                      onChange={(event) =>
                        ws.updateAiSuggestion(index, {
                          priority: event.target.value as PlanningPriority
                        })
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </span>
                  <textarea
                    aria-label={`Suggestion ${index + 1} description`}
                    value={suggestion.description}
                    disabled={ws.busy}
                    rows={3}
                    onChange={(event) =>
                      ws.updateAiSuggestion(index, { description: event.target.value })
                    }
                  />
                  <textarea
                    aria-label={`Suggestion ${index + 1} acceptance criteria`}
                    value={suggestion.acceptanceCriteria.join('\n')}
                    disabled={ws.busy}
                    rows={2}
                    placeholder="One acceptance criterion per line"
                    onChange={(event) =>
                      ws.updateAiSuggestion(index, {
                        acceptanceCriteria: event.target.value.split('\n')
                      })
                    }
                  />
                  {suggestion.rationale && <small>{suggestion.rationale}</small>}
                  {suggestion.evidence.length > 0 && (
                    <small>Evidence: {suggestion.evidence.join(' · ')}</small>
                  )}
                  <ProposedAttachments
                    projectId={aiDraft.projectId}
                    proposed={suggestion.attachments}
                    selected={attachments[index] ?? suggestion.attachments ?? []}
                    disabled={ws.busy}
                    onChange={(ids) => setAttachments((current) => ({ ...current, [index]: ids }))}
                  />
                </span>
              </label>
            ))}
            {aiDraft.suggestions.length === 0 && (
              <div className="nexus-planning-dependencies-empty">
                The AI did not suggest any additional work for this goal.
              </div>
            )}
          </div>
        </div>
        <footer>
          <span className="nexus-planning-ai-model">
            {aiDraft.provider} · {aiDraft.model} · schema v{aiDraft.schemaVersion}
          </span>
          <button className="btn btn-secondary" onClick={ws.closeAiDraft} disabled={ws.busy}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void ws.addAiSuggestions(attachments)}
            disabled={ws.busy || ws.selectedSuggestions.length === 0}
          >
            {ws.busy ? 'Adding…' : `Add ${ws.selectedSuggestions.length} to backlog`}
          </button>
        </footer>
      </section>
    </ModalBackdrop>
  )
}
