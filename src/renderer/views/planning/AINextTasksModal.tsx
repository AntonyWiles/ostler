import React from 'react'
import { plural } from '@shared/plural'
import { AINextTasksDraft, PlanningMilestone, PlanningPriority } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { NextTaskReviewItem } from '../project-detail/types'
import { ProposedAttachments } from '../../components/ProposedAttachments'
import { AiByline, AiWarnings } from '../../components/AiByline'
import { Button, Dialog, InlineAlert, Select, TextArea, TextField } from '../../ui'
import './planning-dialogs.css'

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

const PRIORITY_OPTIONS = TASK_PRIORITIES.map((priority) => ({
  value: priority,
  label: taskPriorityLabel(priority)
}))

/** Review Nexus AI's next five tasks; approving creates tasks and never queues an agent. */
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
  const included = nextTaskReviews.filter((item) => item.included).length
  const missingTitle = nextTaskReviews.some((item) => item.included && !item.title.trim())
  const evidence = nextTasksDraft.evidenceSummary
  const milestoneOptions = [
    { value: '', label: 'No milestone' },
    ...planningMilestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
  ]

  return (
    <Dialog
      open
      size="lg"
      onClose={closeNextTasksDraft}
      canDismiss={!nextTasksBusy}
      closeOnBackdrop={false}
      title="Review the suggested tasks"
      description="Edit, keep or reject each one. Adding them creates tasks only; nothing is queued for an agent."
      footer={
        <>
          <Button onClick={closeNextTasksDraft} disabled={nextTasksBusy}>
            Cancel
          </Button>
          <Button variant="ai" disabled={nextTasksBusy} onClick={() => void generateNextTasks()}>
            Suggest again
          </Button>
          <Button
            variant="primary"
            loading={nextTasksBusy}
            disabled={included === 0 || missingTitle}
            disabledReason={
              included === 0 ? 'Keep at least one task' : 'Every kept task needs a title'
            }
            onClick={() => void approveNextTasks()}
          >
            {`Add ${plural(included, 'task')}`}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <AiByline model={nextTasksDraft.model} at={nextTasksDraft.generatedAt} />
        {nextTasksDraft.summary && <p>{nextTasksDraft.summary}</p>}
        <p className="dialog-muted">
          Read {plural(evidence.goals, 'goal')}, {plural(evidence.milestones, 'milestone')},{' '}
          {plural(evidence.workItems, 'task')}, {plural(evidence.watchEvents, 'file event')},{' '}
          {plural(evidence.gitCommits, 'commit')} and{' '}
          {plural(evidence.harnessEvents, 'agent event')} from the last{' '}
          {plural(evidence.windowDays, 'day')}.
        </p>
        <AiWarnings warnings={nextTasksDraft.warnings} assumptions={nextTasksDraft.assumptions} />
        {nextTasksError && <InlineAlert tone="danger">{nextTasksError}</InlineAlert>}

        <div className="suggestion__head">
          <p className="dialog-muted">
            {included} of {nextTaskReviews.length} kept
          </p>
          <div>
            <Button
              size="sm"
              variant="ghost"
              disabled={nextTasksBusy}
              onClick={() =>
                setNextTaskReviews((current) =>
                  current.map((item) => ({ ...item, included: false }))
                )
              }
            >
              Reject all
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={nextTasksBusy}
              onClick={() =>
                setNextTaskReviews((current) =>
                  current.map((item) => ({ ...item, included: true }))
                )
              }
            >
              Keep all
            </Button>
          </div>
        </div>

        <ol className="suggestion__list">
          {nextTaskReviews.map((review) => {
            const source = nextTasksDraft.suggestions[review.suggestionIndex]
            const locked = nextTasksBusy || !review.included
            return (
              <li
                key={review.suggestionIndex}
                className={`suggestion${review.included ? '' : ' is-excluded'}`}
                aria-label={`Suggested task ${review.suggestionIndex + 1}`}
              >
                <div className="suggestion__head">
                  <p className="dialog-muted">
                    {review.included ? 'Kept' : 'Rejected'}
                    {source.rationale ? `: ${source.rationale}` : ''}
                  </p>
                  <Button
                    size="sm"
                    disabled={nextTasksBusy}
                    onClick={() =>
                      updateNextTaskReview(review.suggestionIndex, { included: !review.included })
                    }
                  >
                    {review.included ? 'Reject' : 'Keep'}
                  </Button>
                </div>
                <TextField
                  label="Task title"
                  value={review.title}
                  disabled={locked}
                  onChange={(event) =>
                    updateNextTaskReview(review.suggestionIndex, { title: event.target.value })
                  }
                />
                <div className="dialog-form__row">
                  <Select
                    label="Priority"
                    value={review.priority}
                    disabled={locked}
                    options={PRIORITY_OPTIONS}
                    onChange={(event) =>
                      updateNextTaskReview(review.suggestionIndex, {
                        priority: event.target.value as PlanningPriority
                      })
                    }
                  />
                  <Select
                    label="Initial status"
                    value={review.status}
                    disabled={locked}
                    options={[
                      { value: 'backlog', label: 'Backlog' },
                      { value: 'ready', label: 'Ready' }
                    ]}
                    onChange={(event) =>
                      updateNextTaskReview(review.suggestionIndex, {
                        status: event.target.value as 'backlog' | 'ready'
                      })
                    }
                  />
                  <Select
                    label="Milestone"
                    value={review.milestoneId}
                    disabled={locked}
                    options={milestoneOptions}
                    onChange={(event) =>
                      updateNextTaskReview(review.suggestionIndex, {
                        milestoneId: event.target.value
                      })
                    }
                  />
                </div>
                <TextArea
                  label="Description"
                  rows={4}
                  value={review.description}
                  disabled={locked}
                  onChange={(event) =>
                    updateNextTaskReview(review.suggestionIndex, {
                      description: event.target.value
                    })
                  }
                />
                <TextArea
                  label="Checklist"
                  hint="One observable condition per line."
                  rows={3}
                  value={review.acceptanceCriteria}
                  disabled={locked}
                  onChange={(event) =>
                    updateNextTaskReview(review.suggestionIndex, {
                      acceptanceCriteria: event.target.value
                    })
                  }
                />
                <ProposedAttachments
                  projectId={nextTasksDraft.projectId}
                  proposed={source.attachments}
                  selected={review.attachments}
                  disabled={locked}
                  onChange={(ids) =>
                    updateNextTaskReview(review.suggestionIndex, { attachments: ids })
                  }
                />
                {source.evidence.length > 0 && (
                  <details className="dialog-disclosure">
                    <summary>Why Nexus AI suggested this</summary>
                    <ul className="dialog-list">
                      {source.evidence.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </Dialog>
  )
}
