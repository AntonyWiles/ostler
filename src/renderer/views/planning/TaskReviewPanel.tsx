import React, { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { PlanningWorkItem, TaskReview } from '@shared/nexus-api'
import { ModalBackdrop } from '../../components/ModalBackdrop'

interface TaskReviewPanelProps {
  task: PlanningWorkItem
  planningWorkItems: PlanningWorkItem[]
  onClose: () => void
  onWorkItemCreated: (workItem: PlanningWorkItem) => void
  onOpenWorkItem: (workItemId: string) => void
}

/**
 * Async, per-task AI review panel: renders the latest review's diagnosis,
 * optional proposal, and downstream effects, and lets a human comment,
 * dismiss, or accept. Accepting always goes through an explicit
 * preview/confirm step before the new work item is actually created.
 */
export function TaskReviewPanel({
  task,
  planningWorkItems,
  onClose,
  onWorkItemCreated,
  onOpenWorkItem
}: TaskReviewPanelProps) {
  const [history, setHistory] = useState<TaskReview[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [confirmingAccept, setConfirmingAccept] = useState(false)
  const [createdWorkItemId, setCreatedWorkItemId] = useState<string | null>(null)
  const [includeNotesInResolution, setIncludeNotesInResolution] = useState(true)
  const [resolving, setResolving] = useState(false)

  const latest = history.length ? history[history.length - 1] : null

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    window.nexusAPI.getTaskReviews(task.id).then((result) => {
      if (cancelled) return
      if (result.ok) {
        setHistory(result.value)
        const current = result.value[result.value.length - 1]
        setComment(current?.humanComment ?? '')
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [task.id])

  const runReview = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.refreshTaskReview(task.projectId, task.id)
      if (!result.ok) setError(result.error)
      else {
        setHistory((current) => [...current, result.value])
        setComment('')
        setCreatedWorkItemId(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const saveComment = async () => {
    if (!latest) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.annotateTaskReview(latest.id, task.id, comment)
      if (!result.ok) setError(result.error)
      else
        setHistory((current) =>
          current.map((item) => (item.id === latest.id ? result.value : item))
        )
    } finally {
      setBusy(false)
    }
  }

  const dismiss = async () => {
    if (!latest) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.dismissTaskReview(latest.id, task.id)
      if (!result.ok) setError(result.error)
      else
        setHistory((current) =>
          current.map((item) => (item.id === latest.id ? result.value : item))
        )
    } finally {
      setBusy(false)
    }
  }

  const confirmAccept = async () => {
    if (!latest) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.acceptTaskReview(latest.id, task.id)
      if (!result.ok) setError(result.error)
      else {
        setHistory((current) =>
          current.map((item) => (item.id === latest.id ? result.value.review : item))
        )
        setCreatedWorkItemId(result.value.createdWorkItem.id)
        onWorkItemCreated(result.value.createdWorkItem)
      }
    } finally {
      setBusy(false)
      setConfirmingAccept(false)
    }
  }

  const generateResolutionTask = async () => {
    if (!latest) return
    setBusy(true)
    setResolving(true)
    setError(null)
    try {
      const result = await window.nexusAPI.resolveTaskReview(
        latest.id,
        task.id,
        includeNotesInResolution
      )
      if (!result.ok) {
        setError(result.error)
        return
      }
      onWorkItemCreated(result.value.createdWorkItem)
      onClose()
    } finally {
      setBusy(false)
      setResolving(false)
    }
  }

  const undoCreate = async () => {
    if (!createdWorkItemId) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.nexusAPI.deletePlanningWorkItem(createdWorkItemId)
      if (!result.ok) setError(result.error)
      else setCreatedWorkItemId(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalBackdrop
      className="nexus-project-detail-modal-backdrop"
      onClose={onClose}
      canDismiss={!busy}
    >
      <section
        className="nexus-project-detail-modal nexus-task-review-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-review-title"
      >
        <header className="nexus-harness-automation-header">
          <div>
            <span className="nexus-project-task-kicker">AI task review</span>
            <h2 id="task-review-title" className="overlay-ellipsis">
              {task.title}
            </h2>
          </div>
          <button type="button" className="btn-ai" disabled={busy} onClick={() => void runReview()}>
            {busy && !latest ? 'Reviewing…' : latest ? 'Review again…' : 'Review…'}
          </button>
        </header>

        {error && <p className="nexus-project-detail-harness-error">{error}</p>}

        {loading ? (
          <p className="nexus-project-detail-empty">Loading review history…</p>
        ) : !latest ? (
          <p className="nexus-project-detail-empty">
            No review has been generated for this task yet. Click "Review…" to have Nexus AI analyze
            what happened while it was worked and what it affects downstream.
          </p>
        ) : (
          <>
            <p className="nexus-improvement-review-meta">
              Generated {formatDistanceToNow(new Date(latest.generatedAt))} ago · status:{' '}
              {latest.status}
            </p>
            {latest.error ? (
              <p className="nexus-project-detail-harness-error">{latest.error}</p>
            ) : (
              <>
                <p className="nexus-harness-report-summary">{latest.diagnosis}</p>

                {latest.proposal && (
                  <div className="nexus-improvement-review-list">
                    <div className="nexus-improvement-review-title">
                      <strong>{latest.proposal.title}</strong>
                      <span className={`nexus-improvement-priority ${latest.proposal.priority}`}>
                        {latest.proposal.priority}
                      </span>
                    </div>
                    <p>{latest.proposal.description}</p>
                    {latest.proposal.acceptanceCriteria.length > 0 && (
                      <ul className="nexus-improvement-evidence">
                        {latest.proposal.acceptanceCriteria.map((criterion, index) => (
                          <li key={index}>{criterion}</li>
                        ))}
                      </ul>
                    )}
                    {latest.status === 'open' && !createdWorkItemId && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => setConfirmingAccept(true)}
                      >
                        Accept proposal…
                      </button>
                    )}
                    {latest.status === 'accepted' &&
                      latest.createdWorkItemId &&
                      !createdWorkItemId && (
                        <p className="nexus-improvement-review-meta">
                          Accepted — created a new task.{' '}
                          <button
                            type="button"
                            onClick={() => onOpenWorkItem(latest.createdWorkItemId!)}
                          >
                            Open it
                          </button>
                        </p>
                      )}
                    {createdWorkItemId && (
                      <p className="nexus-improvement-review-meta">
                        Created a new task from this proposal.{' '}
                        <button type="button" onClick={() => onOpenWorkItem(createdWorkItemId)}>
                          Open it
                        </button>{' '}
                        <button
                          type="button"
                          className="danger"
                          disabled={busy}
                          onClick={() => void undoCreate()}
                        >
                          Undo (delete it)
                        </button>
                      </p>
                    )}
                  </div>
                )}

                {latest.downstreamEffects.length > 0 && (
                  <>
                    <h3>Downstream effects</h3>
                    <ul className="nexus-improvement-evidence">
                      {latest.downstreamEffects.map((effect) => {
                        const known = planningWorkItems.some(
                          (item) => item.id === effect.workItemId
                        )
                        return (
                          <li key={effect.workItemId}>
                            {known ? (
                              <button
                                type="button"
                                onClick={() => onOpenWorkItem(effect.workItemId)}
                              >
                                {effect.workItemTitle}
                              </button>
                            ) : (
                              <strong>{effect.workItemTitle}</strong>
                            )}
                            {' — '}
                            {effect.impact}
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )}

                <div className="nexus-settings-form-group">
                  <label htmlFor="task-review-comment">Comment</label>
                  <textarea
                    id="task-review-comment"
                    rows={2}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Notes for later, without changing the review's status"
                  />
                </div>
                <div className="nexus-improvement-review-actions">
                  <button type="button" disabled={busy} onClick={() => void saveComment()}>
                    Save comment
                  </button>
                  {latest.status === 'open' && (
                    <button type="button" disabled={busy} onClick={() => void dismiss()}>
                      Dismiss
                    </button>
                  )}
                </div>

                {latest.status === 'open' && !createdWorkItemId && (
                  <div className="nexus-task-review-resolve">
                    <label className="nexus-task-review-resolve-checkbox">
                      <input
                        type="checkbox"
                        checked={includeNotesInResolution}
                        onChange={(event) => setIncludeNotesInResolution(event.target.checked)}
                      />
                      Include my notes in the generated task
                    </label>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => void generateResolutionTask()}
                    >
                      {resolving ? 'Generating & queuing…' : 'Generate task to resolve this…'}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        <div className="nexus-project-detail-modal-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </section>

      {confirmingAccept && latest?.proposal && (
        <ModalBackdrop
          className="nexus-project-detail-modal-backdrop"
          onClose={() => setConfirmingAccept(false)}
          canDismiss={!busy}
        >
          <div
            className="nexus-project-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="accept-proposal-title"
          >
            <h2 id="accept-proposal-title">Create this task?</h2>
            <p>
              This will create a new project task exactly as shown below. Nothing happens until you
              confirm.
            </p>
            <div className="nexus-improvement-review-list">
              <div className="nexus-improvement-review-title">
                <strong>{latest.proposal.title}</strong>
                <span className={`nexus-improvement-priority ${latest.proposal.priority}`}>
                  {latest.proposal.priority}
                </span>
              </div>
              <p>{latest.proposal.description}</p>
              {latest.proposal.acceptanceCriteria.length > 0 && (
                <ul className="nexus-improvement-evidence">
                  {latest.proposal.acceptanceCriteria.map((criterion, index) => (
                    <li key={index}>{criterion}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="nexus-project-detail-modal-actions">
              <button type="button" disabled={busy} onClick={() => setConfirmingAccept(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void confirmAccept()}
              >
                {busy ? 'Creating…' : 'Create task'}
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}
    </ModalBackdrop>
  )
}
