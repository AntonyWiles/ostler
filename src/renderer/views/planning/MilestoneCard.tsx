import { formatDistanceToNow } from 'date-fns'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type {
  AIMilestoneAdvisory,
  PlanningMilestone,
  PlanningMilestoneStatus,
  PlanningReadinessReport
} from '@shared/nexus-api'
import { buildReadinessReport } from '@shared/planning-readiness'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { useFeatures } from '../../navigation/features'
import { AiWarnings } from '../../components/AiByline'
import {
  Badge,
  Button,
  Card,
  IconButton,
  InlineAlert,
  Menu,
  ProgressBar,
  Select,
  StatusBadge,
  type BadgeTone
} from '../../ui'
import {
  CircleAlert,
  ChevronRight,
  CircleCheck,
  Ellipsis,
  Icon,
  Pencil,
  Trash2,
  TriangleAlert
} from '../../ui/icons'
import { HealthBadge } from './HealthBadge'
import { MilestoneDue } from './MilestoneDue'
import type { MilestoneProgress } from './milestone-progress'
import './MilestoneCard.css'

export const MILESTONE_STATUS_OPTIONS: { value: PlanningMilestoneStatus; label: string }[] = [
  { value: 'planned', label: 'Planned' },
  { value: 'active', label: 'Active' },
  { value: 'complete', label: 'Complete' },
  { value: 'archived', label: 'Archived' }
]

/**
 * The one thing to do next on a milestone. Green metrics and a row of passing
 * checks say nothing is wrong; they never say what to do, which left a healthy
 * milestone looking finished when its work had not started. Deterministic and
 * ordered most-urgent first, so the card never argues with the health badge.
 */
interface NextStep {
  label: string
  detail: string
  action?: { label: string; run: () => void }
}

export function nextStepFor(
  milestone: PlanningMilestone,
  progress: MilestoneProgress,
  ws: Pick<PlanningWorkspace, 'openWorkItemCreate' | 'openWorkItem' | 'setMilestoneStatus'>
): NextStep {
  const { linked, byStatus, overdue } = progress
  if (linked.length === 0)
    return {
      label: 'Link some work',
      detail: 'This milestone has no linked tasks, so nothing can measure its progress.',
      action: {
        label: 'Add the first task…',
        run: () => ws.openWorkItemCreate('backlog', milestone.id)
      }
    }

  if (byStatus.blocked.length > 0)
    return {
      label: `Unblock ${plural(byStatus.blocked.length, 'task')}`,
      detail: 'Blocked work stops this milestone regardless of how the rest looks.',
      action: {
        label: `Open "${byStatus.blocked[0].title}"`,
        run: () => ws.openWorkItem(byStatus.blocked[0])
      }
    }

  if (overdue)
    return {
      label: 'Past its due date',
      detail: 'Move the date or cut scope: the date no longer describes the plan.'
    }

  if (byStatus.done.length === linked.length && milestone.status !== 'complete')
    return {
      label: 'Every linked task is done',
      detail: 'Nothing is left to deliver, but the milestone is still open.',
      action: {
        label: 'Mark complete',
        run: () => void ws.setMilestoneStatus(milestone, 'complete')
      }
    }

  if (byStatus.done.length === linked.length)
    return {
      label: 'Complete',
      detail: 'Every linked item is done and the milestone is marked complete.'
    }

  if (byStatus.review.length > 0)
    return {
      label: `Review ${plural(byStatus.review.length, 'task')}`,
      detail: 'Finished work is waiting for you to check it.',
      action: {
        label: `Open "${byStatus.review[0].title}"`,
        run: () => ws.openWorkItem(byStatus.review[0])
      }
    }

  if (byStatus.active.length === 0 && byStatus.ready.length > 0)
    return {
      label: 'Nothing is in progress',
      detail: `${plural(byStatus.ready.length, 'task')} ${byStatus.ready.length === 1 ? 'is' : 'are'} ready to start.`,
      action: {
        label: `Start "${byStatus.ready[0].title}"`,
        run: () => ws.openWorkItem(byStatus.ready[0])
      }
    }

  if (byStatus.active.length === 0)
    return {
      label: 'Nothing is in progress',
      detail: `${byStatus.backlog.length === 1 ? 'The 1 remaining task is' : `All ${byStatus.backlog.length} remaining tasks are`} still in the backlog. Refine one until it is ready to start.`,
      action: {
        label: `Refine "${byStatus.backlog[0].title}"`,
        run: () => ws.openWorkItem(byStatus.backlog[0])
      }
    }

  if (milestone.status === 'planned')
    return {
      label: 'Work has started',
      detail: 'The milestone still reads as Planned.',
      action: {
        label: 'Mark as active',
        run: () => void ws.setMilestoneStatus(milestone, 'active')
      }
    }

  return {
    label: `${byStatus.active.length} in progress`,
    detail: 'Nothing needs a decision right now.'
  }
}

const VERDICT: Record<
  PlanningReadinessReport['verdict'],
  { tone: BadgeTone; label: string; icon: typeof CircleCheck }
> = {
  ready: { tone: 'success', label: 'Ready to release', icon: CircleCheck },
  attention: { tone: 'warning', label: 'Needs a look', icon: TriangleAlert },
  'not-ready': { tone: 'danger', label: 'Not ready', icon: CircleAlert }
}

const CHECK_ICON = { pass: CircleCheck, warning: TriangleAlert, fail: CircleAlert } as const

/**
 * One milestone: its name and outcome, progress from linked tasks, due date,
 * health, the readiness verdict with its checks behind a disclosure, the next
 * step, and with AI on the advisory with its age.
 */
export function MilestoneCard({
  ws,
  milestone,
  progress,
  advisory,
  reviewing,
  reviewDisabled,
  onReview,
  onEdit,
  onStatusChange,
  onDelete
}: {
  ws: PlanningWorkspace
  milestone: PlanningMilestone
  progress: MilestoneProgress
  advisory: AIMilestoneAdvisory | null
  reviewing: boolean
  reviewDisabled: boolean
  onReview: () => void
  onEdit: () => void
  onStatusChange: (status: PlanningMilestoneStatus) => void
  onDelete: () => void
}) {
  const features = useFeatures()
  // Real counts: these checks used to be handed zeroes, so they passed on
  // every card and the whole row read green no matter the state.
  const readiness = buildReadinessReport(milestone.id, {
    items: progress.linked,
    metrics: new Map(),
    reviewCount: ws.reviewSessions.length,
    pendingQuestionCount: ws.pendingQuestions.length,
    gitDirty: false,
    gitConflicted: 0
  })
  const verdict = VERDICT[readiness.verdict]
  const nextStep = nextStepFor(milestone, progress, ws)
  // Evidence moved on if anything linked changed after the review, so an old
  // verdict is labelled rather than shown as current.
  const advisoryStale =
    advisory !== null &&
    [milestone.updatedAt, ...progress.linked.map((item) => item.updatedAt)].some(
      (updatedAt) => updatedAt > Date.parse(advisory.generatedAt)
    )
  const done = progress.byStatus.done.length

  return (
    <Card as="article" className="milestone-card" aria-label={milestone.name}>
      <header className="milestone-card__head">
        <h3 className="milestone-card__name" title={milestone.name}>
          {milestone.name}
        </h3>
        <HealthBadge verdict={progress.health} />
        <Menu
          label={`More actions for ${milestone.name}`}
          placement="bottom-end"
          items={[
            { label: 'Edit…', icon: Pencil, onSelect: onEdit },
            { label: 'Delete…', icon: Trash2, tone: 'danger', onSelect: onDelete }
          ]}
          renderTrigger={(trigger) => (
            <IconButton
              {...trigger}
              label={`More actions for ${milestone.name}`}
              icon={Ellipsis}
              size="sm"
            />
          )}
        />
      </header>
      {milestone.outcome && <p className="milestone-card__outcome">{milestone.outcome}</p>}

      <ProgressBar
        label="Progress"
        showLabel
        value={done}
        max={Math.max(progress.linked.length, 1)}
        valueText={`${done} of ${plural(progress.linked.length, 'task')} done`}
        tone={progress.health.health === 'on-track' ? 'success' : 'accent'}
      />

      <div className="milestone-card__meta">
        <MilestoneDue milestone={milestone} />
        <Select
          label={`Milestone status ${milestone.name}`}
          hideLabel
          size="sm"
          value={milestone.status}
          disabled={ws.busy}
          options={MILESTONE_STATUS_OPTIONS}
          onChange={(event) => onStatusChange(event.target.value as PlanningMilestoneStatus)}
        />
      </div>

      <div className="milestone-card__next" aria-label="Next step">
        <p>
          <strong>{nextStep.label}.</strong> {nextStep.detail}
        </p>
        {nextStep.action && (
          <Button size="sm" disabled={ws.busy} onClick={nextStep.action.run}>
            {nextStep.action.label}
          </Button>
        )}
      </div>

      <details className="milestone-card__disclosure">
        <summary>
          <Icon icon={ChevronRight} className="milestone-card__chevron" />
          <Badge tone={verdict.tone} icon={verdict.icon}>
            {verdict.label}
          </Badge>
          <span>Readiness checks</span>
        </summary>
        <ul className="milestone-card__checks" aria-label="Release readiness">
          {readiness.checks.map((check) => (
            <li key={check.id} data-state={check.state}>
              <Icon icon={CHECK_ICON[check.state]} />
              <span>
                <strong>{check.label}</strong>
                <span className="milestone-card__muted"> {check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </details>

      {progress.linked.length > 0 && (
        <details className="milestone-card__disclosure">
          <summary>
            <Icon icon={ChevronRight} className="milestone-card__chevron" />
            Tasks ({progress.linked.length})
          </summary>
          <ul className="milestone-card__tasks">
            {progress.linked.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => ws.openWorkItem(item)}>
                  <StatusBadge status={ws.projectedStatus(item)} iconOnly />
                  <span title={item.title}>{item.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {features.ai && (
        <section className="milestone-card__advisory" aria-label="AI review">
          <div className="milestone-card__advisory-head">
            <h4>AI review</h4>
            <Button
              size="sm"
              variant="ai"
              loading={reviewing}
              disabled={reviewDisabled}
              onClick={onReview}
            >
              {advisory ? 'Review again' : 'Review with AI'}
            </Button>
          </div>
          {!advisory ? (
            <p className="milestone-card__muted">
              Not reviewed yet. {BRAND.aiName} reads only this milestone and its linked tasks, and
              suggests nothing it cannot point at.
            </p>
          ) : (
            <>
              {advisoryStale && (
                <InlineAlert tone="warning">
                  Work has changed since this review. Review again before relying on it.
                </InlineAlert>
              )}
              <div className="milestone-card__advisory-headline">
                <HealthBadge
                  verdict={{ health: advisory.health, reason: `${BRAND.aiName}'s view` }}
                />
                <strong>{advisory.headline}</strong>
              </div>
              <p>{advisory.summary}</p>
              {advisory.recommendations.length > 0 && (
                <ul className="milestone-card__list">
                  {advisory.recommendations.map((recommendation) => (
                    <li key={recommendation.title}>
                      <strong>{recommendation.title}.</strong> {recommendation.rationale}
                    </li>
                  ))}
                </ul>
              )}
              {advisory.risks.length > 0 && (
                <ul className="milestone-card__list">
                  {advisory.risks.map((risk) => (
                    <li key={risk}>{risk}</li>
                  ))}
                </ul>
              )}
              <AiWarnings warnings={advisory.warnings} />
              <p
                className="milestone-card__muted"
                title={new Date(advisory.generatedAt).toLocaleString()}
              >
                Reviewed {formatDistanceToNow(new Date(advisory.generatedAt), { addSuffix: true })}{' '}
                · {advisory.model}
              </p>
            </>
          )}
        </section>
      )}
    </Card>
  )
}
