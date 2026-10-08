import { useEffect, useState } from 'react'
import { PlanningWorkItem, TaskReview } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { taskPriorityLabel } from '@shared/task-labels'
import { AiByline } from '../../components/AiByline'
import { Button, Checkbox, Dialog, InlineAlert, PriorityIcon, Skeleton, TextArea } from '../../ui'
import './planning-dialogs.css'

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

  const proposal = latest?.proposal ?? null
  const proposalBlock = proposal && (
    <div className="suggestion">
      <div className="suggestion__head">
        <strong>{proposal.title}</strong>
        <span className="task-review__priority">
          <PriorityIcon priority={proposal.priority} />
          {taskPriorityLabel(proposal.priority)}
        </span>
      </div>
      <p className="dialog-report">{proposal.description}</p>
      {proposal.acceptanceCriteria.length > 0 && (
        <ul className="dialog-list">
          {proposal.acceptanceCriteria.map((criterion, index) => (
            <li key={index}>{criterion}</li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        canDismiss={!busy}
        title={task.title}
        description={`${BRAND.aiName}'s review of how this task went and what it affects.`}
        footer={
          <>
            <Button
              variant="ai"
              loading={busy && !latest}
              disabled={busy}
              onClick={() => void runReview()}
            >
              {latest ? 'Review again' : 'Review with AI'}
            </Button>
            <Button variant="primary" onClick={onClose} disabled={busy}>
              Close
            </Button>
          </>
        }
      >
        <div className="dialog-form">
          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          {loading ? (
            <Skeleton lines={3} />
          ) : !latest ? (
            <p className="dialog-muted">
              No review yet. {BRAND.aiName} can look at what happened while this task was worked and
              what it affects downstream.
            </p>
          ) : (
            <>
              <AiByline verb="Reviewed" at={latest.generatedAt} />
              <p className="dialog-muted">Status: {REVIEW_STATUS[latest.status]}</p>
              {latest.error ? (
                <InlineAlert tone="danger">{latest.error}</InlineAlert>
              ) : (
                <>
                  <p className="dialog-report">{latest.diagnosis}</p>

                  {proposal && (
                    <section className="dialog-section">
                      <h3 className="dialog-section__title">Proposed task</h3>
                      {proposalBlock}
                      {latest.status === 'open' && !createdWorkItemId && (
                        <div>
                          <Button disabled={busy} onClick={() => setConfirmingAccept(true)}>
                            Accept proposal…
                          </Button>
                        </div>
                      )}
                      {latest.status === 'accepted' &&
                        latest.createdWorkItemId &&
                        !createdWorkItemId && (
                          <InlineAlert
                            tone="success"
                            action={{
                              label: 'Open it',
                              onClick: () => onOpenWorkItem(latest.createdWorkItemId!)
                            }}
                          >
                            Accepted: a new task was created.
                          </InlineAlert>
                        )}
                      {createdWorkItemId && (
                        <InlineAlert
                          tone="success"
                          action={{
                            label: 'Open it',
                            onClick: () => onOpenWorkItem(createdWorkItemId)
                          }}
                        >
                          Created a new task from this proposal.{' '}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void undoCreate()}
                          >
                            Undo (move it to the recycle bin)
                          </Button>
                        </InlineAlert>
                      )}
                    </section>
                  )}

                  {latest.downstreamEffects.length > 0 && (
                    <section className="dialog-section">
                      <h3 className="dialog-section__title">Downstream effects</h3>
                      <ul className="dialog-list">
                        {latest.downstreamEffects.map((effect) => {
                          const known = planningWorkItems.some(
                            (item) => item.id === effect.workItemId
                          )
                          return (
                            <li key={effect.workItemId}>
                              {known ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => onOpenWorkItem(effect.workItemId)}
                                >
                                  {effect.workItemTitle}
                                </Button>
                              ) : (
                                <strong>{effect.workItemTitle}</strong>
                              )}
                              : {effect.impact}
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  )}

                  <TextArea
                    label="Comment"
                    hint="Notes for later. Saving one doesn't change the review's status."
                    rows={2}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                  />
                  <div className="dialog-actions">
                    <Button size="sm" disabled={busy} onClick={() => void saveComment()}>
                      Save comment
                    </Button>
                    {latest.status === 'open' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void dismiss()}
                      >
                        Dismiss review
                      </Button>
                    )}
                  </div>

                  {latest.status === 'open' && !createdWorkItemId && (
                    <section className="dialog-section">
                      <h3 className="dialog-section__title">Fix it with a new task</h3>
                      <Checkbox
                        label="Include my notes in the new task"
                        checked={includeNotesInResolution}
                        onChange={(event) => setIncludeNotesInResolution(event.target.checked)}
                      />
                      <div>
                        <Button
                          variant="ai"
                          loading={resolving}
                          disabled={busy}
                          onClick={() => void generateResolutionTask()}
                        >
                          Write and queue a task to resolve this…
                        </Button>
                      </div>
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </Dialog>

      <Dialog
        open={confirmingAccept && Boolean(proposal)}
        onClose={() => setConfirmingAccept(false)}
        canDismiss={!busy}
        title="Create this task?"
        description="It is created exactly as shown. Nothing happens until you confirm."
        footer={
          <>
            <Button disabled={busy} onClick={() => setConfirmingAccept(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void confirmAccept()}>
              Create task
            </Button>
          </>
        }
      >
        {proposalBlock}
      </Dialog>
    </>
  )
}

const REVIEW_STATUS: Record<TaskReview['status'], string> = {
  open: 'Open',
  accepted: 'Accepted',
  dismissed: 'Dismissed'
}
