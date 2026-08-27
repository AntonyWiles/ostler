import React, { useState } from 'react'
import { format, formatDistanceToNow } from 'date-fns'
import { ImprovementReview, WatchedProject } from '@shared/nexus-api'

interface InsightsPanelProps {
  project: WatchedProject
  improvementReview: ImprovementReview | null
  setImprovementReview: (review: ImprovementReview | null) => void
  annotationDrafts: Record<string, string>
  setAnnotationDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>
  loadProjectData: () => Promise<void>
}

export function InsightsPanel({
  project,
  improvementReview,
  setImprovementReview,
  annotationDrafts,
  setAnnotationDrafts,
  loadProjectData
}: InsightsPanelProps) {
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [queueSuggestionDraft, setQueueSuggestionDraft] = useState<{
    suggestionId: string
    taskName: string
    taskDescription: string
  } | null>(null)

  return (
    <>
      <div className="nexus-project-detail-card nexus-improvement-review">
        <div className="nexus-harness-automation-header">
          <div>
            <h2>AI Improvement Review</h2>
            <p className="nexus-project-detail-harness-help">
              Every 15 minutes Nexus reviews only its stored monitoring history. It never scans this
              project folder or any external files.
            </p>
          </div>
          <button
            type="button"
            className="btn-ai"
            disabled={reviewBusy}
            onClick={async () => {
              setReviewBusy(true)
              setReviewError(null)
              try {
                const result = await window.nexusAPI.refreshImprovementReview(project.id)
                if (!result.ok) setReviewError(result.error)
                else {
                  setImprovementReview(result.value)
                  setAnnotationDrafts(
                    Object.fromEntries(
                      result.value.suggestions.map((suggestion) => [
                        suggestion.id,
                        suggestion.annotation
                      ])
                    )
                  )
                }
              } finally {
                setReviewBusy(false)
              }
            }}
          >
            {reviewBusy ? 'Reviewing…' : 'Review now'}
          </button>
        </div>
        {reviewError && <p className="nexus-project-detail-harness-error">{reviewError}</p>}
        {!improvementReview ? (
          <p className="nexus-project-detail-empty">
            The first scheduled review has not been generated yet.
          </p>
        ) : (
          <>
            <p className="nexus-harness-report-summary">{improvementReview.summary}</p>
            <p className="nexus-improvement-review-meta">
              Generated {formatDistanceToNow(new Date(improvementReview.generatedAt))} ago ·
              evidence since {format(new Date(improvementReview.evidenceWindowStart), 'PP')}
            </p>
            {improvementReview.changeSummary && (
              <p className="nexus-improvement-review-meta">
                {improvementReview.changeSummary}
                {improvementReview.sourceLatestAt
                  ? ` Latest source evidence ${formatDistanceToNow(new Date(improvementReview.sourceLatestAt))} ago.`
                  : ' No dated source changes were found.'}
                {improvementReview.outputComparison
                  ? ` Output comparison: ${improvementReview.outputComparison.replace('-', ' ')}.`
                  : ''}
              </p>
            )}
            {improvementReview.error ? (
              <p className="nexus-project-detail-harness-error">{improvementReview.error}</p>
            ) : improvementReview.suggestions.length === 0 ? (
              <p className="nexus-project-detail-empty">No actionable improvements found.</p>
            ) : (
              <ul className="nexus-improvement-review-list">
                {improvementReview.suggestions.map((suggestion) => (
                  <li key={suggestion.id}>
                    <div className="nexus-improvement-review-title">
                      <strong>{suggestion.taskName}</strong>
                      <span className={`nexus-improvement-priority ${suggestion.priority}`}>
                        {suggestion.priority}
                      </span>
                    </div>
                    <p>{suggestion.taskDescription}</p>
                    <p className="nexus-improvement-rationale">{suggestion.rationale}</p>
                    {suggestion.evidence.length > 0 && (
                      <ul className="nexus-improvement-evidence">
                        {suggestion.evidence.map((item, index) => (
                          <li key={`${suggestion.id}-${index}`}>{item}</li>
                        ))}
                      </ul>
                    )}
                    <textarea
                      value={annotationDrafts[suggestion.id] ?? ''}
                      onChange={(event) =>
                        setAnnotationDrafts((current) => ({
                          ...current,
                          [suggestion.id]: event.target.value
                        }))
                      }
                      placeholder="Human annotation"
                      aria-label={`Annotation for ${suggestion.taskName}`}
                    />
                    <div className="nexus-improvement-review-actions">
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={async () => {
                          setReviewBusy(true)
                          setReviewError(null)
                          try {
                            const result = await window.nexusAPI.annotateImprovementSuggestion(
                              project.id,
                              suggestion.id,
                              annotationDrafts[suggestion.id] ?? ''
                            )
                            if (!result.ok) setReviewError(result.error)
                            else setImprovementReview(result.value)
                          } finally {
                            setReviewBusy(false)
                          }
                        }}
                      >
                        Save annotation
                      </button>
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => {
                          setReviewError(null)
                          setQueueSuggestionDraft({
                            suggestionId: suggestion.id,
                            taskName: suggestion.taskName,
                            taskDescription: suggestion.taskDescription
                          })
                        }}
                      >
                        {suggestion.draftPreparedAt ? 'Refresh task draft…' : 'Prepare task draft…'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {queueSuggestionDraft && (
        <div className="nexus-project-detail-modal-backdrop">
          <div
            className="nexus-project-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-suggestion-title"
          >
            <h2 id="queue-suggestion-title">Prepare improvement task draft</h2>
            <p>
              Review and edit the task before saving it as an AI-owned handoff draft. Nothing is
              queued or sent to the harness.
            </p>
            <label>
              Task name
              <input
                autoFocus
                value={queueSuggestionDraft.taskName}
                onChange={(event) =>
                  setQueueSuggestionDraft((draft) =>
                    draft ? { ...draft, taskName: event.target.value } : null
                  )
                }
              />
            </label>
            <label>
              Task description
              <textarea
                value={queueSuggestionDraft.taskDescription}
                onChange={(event) =>
                  setQueueSuggestionDraft((draft) =>
                    draft ? { ...draft, taskDescription: event.target.value } : null
                  )
                }
              />
            </label>
            <div className="nexus-project-detail-modal-actions">
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => setQueueSuggestionDraft(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reviewBusy || !queueSuggestionDraft.taskName.trim()}
                onClick={async () => {
                  setReviewBusy(true)
                  setReviewError(null)
                  try {
                    const result = await window.nexusAPI.prepareImprovementTaskDraft(
                      project.id,
                      queueSuggestionDraft.suggestionId,
                      queueSuggestionDraft.taskName,
                      queueSuggestionDraft.taskDescription
                    )
                    if (!result.ok) setReviewError(result.error)
                    else {
                      const copied = await window.nexusAPI.copyText(
                        `${result.value.taskName}\n\n${result.value.taskDescription}`
                      )
                      if (!copied.ok) {
                        setReviewError(copied.error)
                        return
                      }
                      setQueueSuggestionDraft(null)
                      await loadProjectData()
                    }
                  } finally {
                    setReviewBusy(false)
                  }
                }}
              >
                Save draft and copy
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
