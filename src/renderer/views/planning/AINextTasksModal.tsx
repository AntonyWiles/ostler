import React from 'react'
import { plural } from '@shared/plural'
import { AINextTasksDraft, PlanningMilestone, PlanningPriority } from '@shared/nexus-api'
import { TASK_PRIORITIES, taskPriorityLabel } from '@shared/task-labels'
import { NextTaskReviewItem } from '../project-detail/types'
import { ProposedAttachments } from '../../components/ProposedAttachments'
import { AiByline, AiWarnings } from '../../components/AiByline'
import { Button, Dialog, InlineAlert, Select, TextArea, TextField } from '../../ui'
import './planning-dialogs.css'
import { t } from '@shared/i18n'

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
    { value: '', label: t('ai:aINextTasksModal.noMilestone') },
    ...planningMilestones.map((milestone) => ({ value: milestone.id, label: milestone.name }))
  ]

  return (
    <Dialog
      open
      size="lg"
      onClose={closeNextTasksDraft}
      canDismiss={!nextTasksBusy}
      closeOnBackdrop={false}
      title={t('ai:aINextTasksModal.reviewSuggestedTasks')}
      description={t('ai:aINextTasksModal.editKeepRejectEach')}
      footer={
        <>
          <Button onClick={closeNextTasksDraft} disabled={nextTasksBusy}>
            {t('ai:aINextTasksModal.cancel')}
          </Button>
          <Button variant="ai" disabled={nextTasksBusy} onClick={() => void generateNextTasks()}>
            {t('ai:aINextTasksModal.suggestAgain')}
          </Button>
          <Button
            variant="primary"
            loading={nextTasksBusy}
            disabled={included === 0 || missingTitle}
            disabledReason={
              included === 0
                ? t('ai:aINextTasksModal.keepLeastOneTask')
                : t('ai:aINextTasksModal.everyKeptTaskNeeds')
            }
            onClick={() => void approveNextTasks()}
          >
            {t('ai:aINextTasksModal.addTasks', { count: included })}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <AiByline model={nextTasksDraft.model} at={nextTasksDraft.generatedAt} />
        {nextTasksDraft.summary && <p>{nextTasksDraft.summary}</p>}
        <p className="dialog-muted">
          {t('ai:aINextTasksModal.readLast', {
            goalCount: evidence.goals,
            milestoneCount: evidence.milestones,
            taskCount: evidence.workItems,
            fileEventCount: evidence.watchEvents,
            commitCount: evidence.gitCommits,
            agentEventCount: evidence.harnessEvents,
            dayCount: evidence.windowDays
          })}
        </p>
        <AiWarnings warnings={nextTasksDraft.warnings} assumptions={nextTasksDraft.assumptions} />
        {nextTasksError && <InlineAlert tone="danger">{nextTasksError}</InlineAlert>}

        <div className="suggestion__head">
          <p className="dialog-muted">
            {t('ai:aINextTasksModal.kept', {
              included,
              nextTaskReviewCount: nextTaskReviews.length
            })}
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
              {t('ai:aINextTasksModal.rejectAll')}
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
              {t('ai:aINextTasksModal.keepAll')}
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
                aria-label={t('ai:aINextTasksModal.suggestedTask', {
                  number: review.suggestionIndex + 1
                })}
              >
                <div className="suggestion__head">
                  <p className="dialog-muted">
                    {review.included
                      ? t('ai:aINextTasksModal.kept2')
                      : t('ai:aINextTasksModal.rejected')}
                    {source.rationale ? `: ${source.rationale}` : ''}
                  </p>
                  <Button
                    size="sm"
                    disabled={nextTasksBusy}
                    onClick={() =>
                      updateNextTaskReview(review.suggestionIndex, { included: !review.included })
                    }
                  >
                    {review.included
                      ? t('ai:aINextTasksModal.reject')
                      : t('ai:aINextTasksModal.keep')}
                  </Button>
                </div>
                <TextField
                  label={t('ai:aINextTasksModal.taskTitle')}
                  value={review.title}
                  disabled={locked}
                  onChange={(event) =>
                    updateNextTaskReview(review.suggestionIndex, { title: event.target.value })
                  }
                />
                <div className="dialog-form__row">
                  <Select
                    label={t('ai:aINextTasksModal.priority')}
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
                    label={t('ai:aINextTasksModal.initialStatus')}
                    value={review.status}
                    disabled={locked}
                    options={[
                      { value: 'backlog', label: t('ai:aINextTasksModal.backlog') },
                      { value: 'ready', label: t('ai:aINextTasksModal.ready') }
                    ]}
                    onChange={(event) =>
                      updateNextTaskReview(review.suggestionIndex, {
                        status: event.target.value as 'backlog' | 'ready'
                      })
                    }
                  />
                  <Select
                    label={t('ai:aINextTasksModal.milestone')}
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
                  label={t('ai:aINextTasksModal.description')}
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
                  label={t('ai:aINextTasksModal.checklist')}
                  hint={t('ai:aINextTasksModal.oneObservableConditionPer')}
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
                    <summary>{t('ai:aINextTasksModal.whyNexusAiSuggested')}</summary>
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
