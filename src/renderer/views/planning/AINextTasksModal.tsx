import React from 'react'
import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { AINextTasksDraft, PlanningMilestone, PlanningPriority } from '@shared/nexus-api'
import { NextTaskReviewItem } from '../project-detail/types'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { ProposedAttachments } from '../../components/ProposedAttachments'

interface AINextTasksModalProps {
  nextTasksDraft: AINextTasksDraft
  nextTaskReviews: NextTaskReviewItem[]
  nextTasksBusy: boolean
  nextTasksError: string | null
  planningMilestones: PlanningMilestone[]
  updateNextTaskReview: (suggestionIndex: number, updates: Partial<NextTaskReviewItem>) => void
  closeNextTasksDraft: () => void
  generateNextTasks: () => void
  approveNextTasks: () => void
  setNextTaskReviews: React.Dispatch<React.SetStateAction<NextTaskReviewItem[]>>
}

export function AINextTasksModal({
  nextTasksDraft,
  nextTaskReviews,
  nextTasksBusy,
  nextTasksError,
  planningMilestones,
  updateNextTaskReview,
  closeNextTasksDraft,
  generateNextTasks,
  approveNextTasks,
  setNextTaskReviews
}: AINextTasksModalProps) {
  return (
    <ModalBackdrop
      className="nexus-project-task-editor-backdrop"
      onClose={closeNextTasksDraft}
      canDismiss={!nextTasksBusy}
    >
      <section
        className="nexus-ai-next-tasks-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-next-tasks-title"
      >
        <header>
          <div>
            <span className="nexus-project-task-kicker">
              {BRAND.aiName} suggestions for you to review
            </span>
            <h2 id="ai-next-tasks-title">Review the next five tasks</h2>
            <p>
              Edit, prioritize, assign, or reject each proposal. Approval creates project work only
              - it does not queue or start an agent.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cancel AI next-task draft"
            disabled={nextTasksBusy}
            onClick={closeNextTasksDraft}
          >
            Close
          </button>
        </header>

        <div className="nexus-ai-next-tasks-body">
          <section className="nexus-ai-next-tasks-summary">
            <div>
              <strong>{nextTasksDraft.summary}</strong>
              <span>
                Generated {formatDistanceToNow(new Date(nextTasksDraft.generatedAt))} ago with{' '}
                {nextTasksDraft.provider} / {nextTasksDraft.model}
              </span>
            </div>
            <div className="nexus-ai-next-tasks-evidence" aria-label="Database evidence">
              {[
                ['Goals', nextTasksDraft.evidenceSummary.goals],
                ['Milestones', nextTasksDraft.evidenceSummary.milestones],
                ['Project tasks', nextTasksDraft.evidenceSummary.workItems],
                ['File events', nextTasksDraft.evidenceSummary.watchEvents],
                ['Git commits', nextTasksDraft.evidenceSummary.gitCommits],
                ['Agent events', nextTasksDraft.evidenceSummary.harnessEvents]
              ].map(([label, count]) => (
                <span key={label}>
                  <strong>{count}</strong>
                  {label}
                </span>
              ))}
            </div>
            <small>
              Database evidence is bounded to the most recent{' '}
              {nextTasksDraft.evidenceSummary.windowDays} days for activity records.
            </small>
            {(nextTasksDraft.assumptions.length > 0 || nextTasksDraft.warnings.length > 0) && (
              <details>
                <summary>
                  Review caveats (
                  {nextTasksDraft.assumptions.length + nextTasksDraft.warnings.length})
                </summary>
                {nextTasksDraft.warnings.map((warning) => (
                  <p key={`warning-${warning}`}>Warning: {warning}</p>
                ))}
                {nextTasksDraft.assumptions.map((assumption) => (
                  <p key={`assumption-${assumption}`}>Assumption: {assumption}</p>
                ))}
              </details>
            )}
          </section>

          {nextTasksError && (
            <div className="nexus-project-tasks-error" role="alert">
              {nextTasksError}
            </div>
          )}

          <div className="nexus-ai-next-tasks-selection">
            <span>
              <strong>{nextTaskReviews.filter((item) => item.included).length}</strong> of 5
              selected
            </span>
            <button
              type="button"
              disabled={nextTasksBusy}
              onClick={() =>
                setNextTaskReviews((current) =>
                  current.map((item) => ({ ...item, included: false }))
                )
              }
            >
              Reject all
            </button>
            <button
              type="button"
              disabled={nextTasksBusy}
              onClick={() =>
                setNextTaskReviews((current) =>
                  current.map((item) => ({ ...item, included: true }))
                )
              }
            >
              Restore all
            </button>
          </div>

          <div className="nexus-ai-next-tasks-list">
            {nextTaskReviews.map((review) => {
              const source = nextTasksDraft.suggestions[review.suggestionIndex]
              return (
                <article key={review.suggestionIndex} className={review.included ? '' : 'rejected'}>
                  <header>
                    <span className="nexus-ai-next-task-number">{review.suggestionIndex + 1}</span>
                    <div>
                      <strong>{review.included ? 'Included in approval' : 'Rejected'}</strong>
                      <small>{source.rationale || 'AI-proposed project work'}</small>
                    </div>
                    <button
                      type="button"
                      disabled={nextTasksBusy}
                      onClick={() =>
                        updateNextTaskReview(review.suggestionIndex, {
                          included: !review.included
                        })
                      }
                    >
                      {review.included ? 'Reject task' : 'Restore task'}
                    </button>
                  </header>
                  <div className="nexus-ai-next-task-fields">
                    <label className="wide">
                      Task title
                      <input
                        value={review.title}
                        disabled={nextTasksBusy || !review.included}
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            title: event.target.value
                          })
                        }
                      />
                    </label>
                    <label>
                      Priority
                      <select
                        value={review.priority}
                        disabled={nextTasksBusy || !review.included}
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            priority: event.target.value as PlanningPriority
                          })
                        }
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </label>
                    <label>
                      Initial status
                      <select
                        value={review.status}
                        disabled={nextTasksBusy || !review.included}
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            status: event.target.value as 'backlog' | 'ready'
                          })
                        }
                      >
                        <option value="backlog">Backlog</option>
                        <option value="ready">Ready</option>
                      </select>
                    </label>
                    <label>
                      Milestone
                      <select
                        value={review.milestoneId}
                        disabled={nextTasksBusy || !review.included}
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            milestoneId: event.target.value
                          })
                        }
                      >
                        <option value="">No milestone</option>
                        {planningMilestones.map((milestone) => (
                          <option key={milestone.id} value={milestone.id}>
                            {milestone.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="wide">
                      Description
                      <textarea
                        rows={4}
                        value={review.description}
                        disabled={nextTasksBusy || !review.included}
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            description: event.target.value
                          })
                        }
                      />
                    </label>
                    <label className="wide">
                      Checklist
                      <textarea
                        rows={3}
                        value={review.acceptanceCriteria}
                        disabled={nextTasksBusy || !review.included}
                        placeholder="One observable condition per line"
                        onChange={(event) =>
                          updateNextTaskReview(review.suggestionIndex, {
                            acceptanceCriteria: event.target.value
                          })
                        }
                      />
                    </label>
                  </div>
                  <ProposedAttachments
                    projectId={nextTasksDraft.projectId}
                    proposed={source.attachments}
                    selected={review.attachments}
                    disabled={nextTasksBusy || !review.included}
                    onChange={(ids) =>
                      updateNextTaskReview(review.suggestionIndex, { attachments: ids })
                    }
                  />
                  {source.evidence.length > 0 && (
                    <details className="nexus-ai-next-task-evidence">
                      <summary>Why Nexus suggested this</summary>
                      <ul>
                        {source.evidence.map((evidence) => (
                          <li key={evidence}>{evidence}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </article>
              )
            })}
          </div>
        </div>

        <footer>
          <p>Rejected tasks are ignored. Nothing reaches the agent queue from here.</p>
          <div>
            <button type="button" disabled={nextTasksBusy} onClick={closeNextTasksDraft}>
              Cancel draft
            </button>
            <button
              type="button"
              className="btn-ai"
              disabled={nextTasksBusy}
              onClick={() => void generateNextTasks()}
            >
              {nextTasksBusy ? 'Generating...' : 'Regenerate 5'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                nextTasksBusy ||
                nextTaskReviews.every((item) => !item.included) ||
                nextTaskReviews.some((item) => item.included && !item.title.trim())
              }
              onClick={() => void approveNextTasks()}
            >
              {nextTasksBusy
                ? 'Approving...'
                : `Approve ${nextTaskReviews.filter((item) => item.included).length} tasks`}
            </button>
          </div>
        </footer>
      </section>
    </ModalBackdrop>
  )
}
