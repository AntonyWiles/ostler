import type { PlanningMilestoneStatus } from '@shared/nexus-api'
import { COLUMNS, type PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { buildReadinessReport } from '@shared/planning-readiness'

export function MilestonesPortfolio({ ws }: { ws: PlanningWorkspace }) {
  return (
    <section className="nexus-planning-milestones-view" aria-label="Milestone portfolio">
      <header>
        <div>
          <span className="nexus-planning-eyebrow">DELIVERY OUTCOMES</span>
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
      <div className="nexus-planning-milestone-grid">
        {ws.milestones.map((milestone) => {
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
          const readiness = buildReadinessReport(milestone.id, {
            items: linkedItems,
            metrics: new Map(),
            reviewCount: 0,
            pendingQuestionCount: 0,
            gitDirty: false,
            gitConflicted: 0
          })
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
        {ws.milestones.length === 0 && (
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
