import { useEffect, useState } from 'react'
import { plural } from '@shared/plural'
import type {
  AIMilestoneAdvisory,
  PlanningMilestone,
  PlanningMilestoneStatus,
  PlanningWorkItem
} from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { buildReadinessReport } from '@shared/planning-readiness'
import { useFeatures } from '../../navigation/features'

/**
 * The one thing to do next on a milestone. Green metrics and a row of passing
 * checks say nothing is wrong; they never say what to do, which left a healthy
 * milestone looking finished when its work had not started. Deterministic and
 * ordered most-urgent first, so the card never argues with the risk flag.
 */
interface NextStep {
  label: string
  detail: string
  tone: 'blocked' | 'act' | 'steady'
  action?: { label: string; run: () => void }
}

function nextStepFor(
  milestone: PlanningMilestone,
  items: {
    linked: PlanningWorkItem[]
    done: PlanningWorkItem[]
    active: PlanningWorkItem[]
    blocked: PlanningWorkItem[]
    ready: PlanningWorkItem[]
    review: PlanningWorkItem[]
    backlog: PlanningWorkItem[]
  },
  overdue: boolean,
  ws: PlanningWorkspace
): NextStep {
  if (items.linked.length === 0)
    return {
      label: 'Link some work',
      detail: 'This milestone has no linked tasks, so nothing can measure its progress.',
      tone: 'act',
      action: {
        label: 'Add the first item…',
        run: () => ws.openWorkItemCreate('backlog', milestone.id)
      }
    }

  if (items.blocked.length > 0)
    return {
      label: `Unblock ${items.blocked.length} item${items.blocked.length === 1 ? '' : 's'}`,
      detail: 'Blocked work stops this milestone regardless of how the rest looks.',
      tone: 'blocked',
      action: {
        label: `Open "${items.blocked[0].title}"`,
        run: () => ws.openWorkItem(items.blocked[0])
      }
    }

  if (overdue)
    return {
      label: 'Past its due date',
      detail: 'Move the target or cut scope — the date no longer describes the plan.',
      tone: 'blocked'
    }

  if (items.done.length === items.linked.length && milestone.status !== 'complete')
    return {
      label: 'Every linked item is done',
      detail: 'Nothing is left to deliver, but the milestone is still open.',
      tone: 'act',
      action: {
        label: 'Mark complete',
        run: () => void ws.setMilestoneStatus(milestone, 'complete')
      }
    }

  if (items.done.length === items.linked.length)
    return {
      label: 'Complete',
      detail: 'Every linked item is done and the milestone is marked complete.',
      tone: 'steady'
    }

  if (items.review.length > 0)
    return {
      label: `Review ${plural(items.review.length, 'task')}`,
      detail: 'Finished work is waiting for you to check it.',
      tone: 'act',
      action: {
        label: `Open "${items.review[0].title}"`,
        run: () => ws.openWorkItem(items.review[0])
      }
    }

  if (items.active.length === 0 && items.ready.length > 0)
    return {
      label: 'Nothing is in progress',
      detail: `${plural(items.ready.length, 'task')} ${items.ready.length === 1 ? 'is' : 'are'} ready to start.`,
      tone: 'act',
      action: {
        label: `Start "${items.ready[0].title}"`,
        run: () => ws.openWorkItem(items.ready[0])
      }
    }

  if (items.active.length === 0)
    return {
      label: 'Nothing is in progress',
      detail: `${items.backlog.length === 1 ? 'The 1 remaining task is' : `All ${items.backlog.length} remaining tasks are`} still in the backlog. Refine one until it is ready to start.`,
      tone: 'act',
      action: {
        label: `Refine "${items.backlog[0].title}"`,
        run: () => ws.openWorkItem(items.backlog[0])
      }
    }

  if (milestone.status === 'planned')
    return {
      label: 'Work has started',
      detail: 'The milestone still reads as Planned.',
      tone: 'act',
      action: {
        label: 'Mark as active',
        run: () => void ws.setMilestoneStatus(milestone, 'active')
      }
    }

  return {
    label: `${items.active.length} in progress`,
    detail: 'Nothing needs a decision right now.',
    tone: 'steady'
  }
}

export function MilestonesPortfolio({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  // Cached advisories, keyed by milestone. Reviewing costs a model call, so
  // the last verdict is read back from disk and only refreshed on request.
  const [advisories, setAdvisories] = useState<Record<string, AIMilestoneAdvisory | null>>({})
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)

  const milestoneIds = ws.milestones.map((milestone) => milestone.id).join(',')
  useEffect(() => {
    if (!ws.projectId) return
    let cancelled = false
    void (async () => {
      const loaded: Record<string, AIMilestoneAdvisory | null> = {}
      for (const milestone of ws.milestones) {
        const result = await window.nexusAPI.getAIMilestoneAdvisory(ws.projectId, milestone.id)
        loaded[milestone.id] = result.ok ? result.value : null
      }
      if (!cancelled) setAdvisories(loaded)
    })()
    return () => {
      cancelled = true
    }
  }, [ws.projectId, milestoneIds])

  const reviewMilestone = async (milestone: PlanningMilestone) => {
    if (!ws.projectId) return
    setReviewingId(milestone.id)
    setReviewError(null)
    try {
      const result = await window.nexusAPI.reviewAIMilestone(ws.projectId, milestone.id)
      if (!result.ok) throw new Error(result.error)
      setAdvisories((current) => ({ ...current, [milestone.id]: result.value }))
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Milestone review failed')
    } finally {
      setReviewingId(null)
    }
  }

  // Archived milestones belong in Today's Archived drawer, not in the middle
  // of the portfolio where they read as live work.
  const archivedCount = ws.milestones.filter((milestone) => milestone.status === 'archived').length

  // The service returns milestones by last-updated, so touching one moved it
  // and the row order looked random. Order by what needs attention instead.
  const statusRank: Record<PlanningMilestoneStatus, number> = {
    active: 0,
    planned: 1,
    complete: 2,
    archived: 3
  }
  const visibleMilestones = ws.milestones
    .filter((milestone) => milestone.status !== 'archived')
    .slice()
    .sort(
      (left, right) =>
        statusRank[left.status] - statusRank[right.status] || left.name.localeCompare(right.name)
    )

  return (
    <section className="nexus-planning-milestones-view" aria-label="Milestone portfolio">
      <header>
        <div>
          <span className="nexus-planning-eyebrow">Delivery outcomes</span>
          <h2>Milestone portfolio</h2>
          <p>Progress is derived from linked work; risk flags are deterministic.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => ws.setCreateMode('milestone')}
        >
          + New milestone
        </button>
      </header>
      {reviewError && (
        <p className="nexus-planning-milestone-advisory-error" role="alert">
          {reviewError}
        </p>
      )}
      {archivedCount > 0 && (
        <p className="nexus-planning-milestones-archived-note">
          {archivedCount} archived milestone{archivedCount === 1 ? ' is' : 's are'} hidden here.
          Restore one from Today ▸ Archived.
        </p>
      )}
      <div className="nexus-planning-milestone-grid">
        {visibleMilestones.map((milestone) => {
          const linkedItems = ws.workItems.filter((item) => item.milestoneId === milestone.id)
          const doneItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'done')
          const blockedItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'blocked')
          const activeItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'active')
          const progress =
            linkedItems.length === 0 ? 0 : Math.round((doneItems.length / linkedItems.length) * 100)
          const overdue =
            milestone.targetDate !== null &&
            milestone.status !== 'complete' &&
            milestone.status !== 'archived' &&
            milestone.targetDate < new Date().toISOString().slice(0, 10)
          const risk = overdue
            ? 'Overdue'
            : blockedItems.length > 0
              ? `${blockedItems.length} blocked`
              : linkedItems.length === 0
                ? 'No linked work'
                : 'On track'
          const readyItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'ready')
          const reviewItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'review')
          const backlogItems = linkedItems.filter((item) => ws.projectedStatus(item) === 'backlog')
          // Real counts: these checks used to be handed zeroes, so they passed
          // on every card and the whole row read green no matter the state.
          const readiness = buildReadinessReport(milestone.id, {
            items: linkedItems,
            metrics: new Map(),
            reviewCount: ws.reviewSessions.length,
            pendingQuestionCount: ws.pendingQuestions.length,
            gitDirty: false,
            gitConflicted: 0
          })
          const advisory = advisories[milestone.id] ?? null
          // Evidence moved on if anything linked changed after the review, so
          // an old verdict is labelled rather than shown as current.
          const advisoryStale =
            advisory !== null &&
            [milestone.updatedAt, ...linkedItems.map((item) => item.updatedAt)].some(
              (updatedAt) => updatedAt > Date.parse(advisory.generatedAt)
            )
          const nextStep = nextStepFor(
            milestone,
            {
              linked: linkedItems,
              done: doneItems,
              active: activeItems,
              blocked: blockedItems,
              ready: readyItems,
              review: reviewItems,
              backlog: backlogItems
            },
            overdue,
            ws
          )
          return (
            <article className="nexus-planning-milestone-card" key={milestone.id}>
              <header>
                <div>
                  <span
                    className={`nexus-planning-milestone-risk nexus-planning-milestone-risk--${overdue || blockedItems.length > 0 ? 'risk' : risk === 'On track' ? 'healthy' : 'empty'}`}
                  >
                    {risk}
                  </span>
                  <h3>{milestone.name}</h3>
                </div>
                <select
                  aria-label={`Milestone portfolio status ${milestone.name}`}
                  value={milestone.status}
                  disabled={ws.busy}
                  onChange={(event) =>
                    void ws.setMilestoneStatus(
                      milestone,
                      event.target.value as PlanningMilestoneStatus
                    )
                  }
                >
                  <option value="planned">Planned</option>
                  <option value="active">Active</option>
                  <option value="complete">Complete</option>
                  <option value="archived">Archived</option>
                </select>
              </header>
              {milestone.outcome && <p>{milestone.outcome}</p>}
              <div className="nexus-planning-milestone-progress-label">
                <span>
                  {doneItems.length} of {linkedItems.length} complete
                </span>
                <strong>{progress}%</strong>
              </div>
              <div className="nexus-planning-milestone-progress">
                <span style={{ width: `${progress}%` }} />
              </div>
              <div className="nexus-planning-milestone-metrics">
                <span>
                  <strong>{activeItems.length}</strong> active
                </span>
                <span>
                  <strong>{blockedItems.length}</strong> blocked
                </span>
                <span>
                  <strong>{linkedItems.length}</strong> total
                </span>
              </div>
              {milestone.targetDate && (
                <div className="nexus-planning-milestone-target">Target {milestone.targetDate}</div>
              )}
              <div
                className={`nexus-planning-milestone-next nexus-planning-milestone-next--${nextStep.tone}`}
                aria-label="Next step"
              >
                <span className="nexus-planning-milestone-next-kicker">Next step</span>
                <strong>{nextStep.label}</strong>
                <p>{nextStep.detail}</p>
                {nextStep.action && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={ws.busy}
                    onClick={nextStep.action.run}
                  >
                    {nextStep.action.label}
                  </button>
                )}
              </div>
              {features.ai && (
                <div className="nexus-planning-milestone-advisory" aria-label="AI review">
                  <header>
                    <span className="nexus-planning-milestone-next-kicker">AI review</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm btn-ai"
                      disabled={reviewingId !== null}
                      onClick={() => void reviewMilestone(milestone)}
                    >
                      {reviewingId === milestone.id
                        ? 'Reviewing…'
                        : advisory
                          ? 'Review again'
                          : 'Ask AI to review…'}
                    </button>
                  </header>
                  {!advisory && (
                    <p className="nexus-planning-milestone-advisory-empty">
                      Not reviewed yet. The AI reads only this milestone and its linked items, and
                      suggests nothing it cannot point at.
                    </p>
                  )}
                  {advisory && (
                    <>
                      <div className="nexus-planning-milestone-advisory-head">
                        <span
                          className={`nexus-planning-milestone-risk nexus-planning-milestone-risk--${advisory.health === 'on-track' ? 'healthy' : 'risk'}`}
                        >
                          {advisory.health}
                        </span>
                        <strong>{advisory.headline}</strong>
                      </div>
                      <p>{advisory.summary}</p>
                      {advisory.recommendations.map((recommendation) => (
                        <div
                          className="nexus-planning-milestone-advisory-item"
                          key={recommendation.title}
                        >
                          <strong>{recommendation.title}</strong>
                          <p>{recommendation.rationale}</p>
                        </div>
                      ))}
                      {advisory.risks.length > 0 && (
                        <ul className="nexus-planning-milestone-advisory-risks">
                          {advisory.risks.map((risk) => (
                            <li key={risk}>{risk}</li>
                          ))}
                        </ul>
                      )}
                      {advisory.warnings.length > 0 && (
                        <ul className="nexus-planning-milestone-advisory-risks">
                          {advisory.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      )}
                      <footer>
                        {advisoryStale ? 'Work has changed since this review · ' : ''}
                        Reviewed {new Date(advisory.generatedAt).toLocaleString()} ·{' '}
                        {advisory.model}
                      </footer>
                    </>
                  )}
                </div>
              )}
              <div className="nexus-planning-milestone-readiness" aria-label="Release readiness">
                <strong>Release readiness</strong>
                {readiness.checks.map((check) => (
                  <span key={check.id} data-state={check.state} title={check.detail}>
                    {check.state === 'pass' ? '✓' : check.state === 'fail' ? '!' : '△'}{' '}
                    {check.label}
                  </span>
                ))}
              </div>
              <div className="nexus-planning-milestone-work">
                {linkedItems.map((item) => (
                  <button key={item.id} type="button" onClick={() => ws.openWorkItem(item)}>
                    <span>{item.title}</span>
                    <small>
                      {COLUMNS.find((column) => column.status === ws.projectedStatus(item))?.label}
                    </small>
                  </button>
                ))}
                {linkedItems.length === 0 && (
                  <button
                    type="button"
                    onClick={() => ws.openWorkItemCreate('backlog', milestone.id)}
                  >
                    + Add the first linked work item…
                  </button>
                )}
              </div>
            </article>
          )
        })}
        {visibleMilestones.length === 0 && (
          <div className="nexus-planning-milestones-empty">
            <h3>No milestones yet</h3>
            <p>Create an outcome and link work to start measuring delivery progress.</p>
            <button className="btn btn-primary" onClick={() => ws.setCreateMode('milestone')}>
              Create milestone
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
