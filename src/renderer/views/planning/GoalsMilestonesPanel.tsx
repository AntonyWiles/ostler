import type { PlanningGoalStatus, PlanningMilestoneStatus } from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'

export function GoalsMilestonesPanel({ ws }: { ws: PlanningWorkspace }) {
  return (
    <section className="nexus-planning-structure" aria-label="Goals and milestones">
      <div className="nexus-planning-structure-panel">
        <header>
          <div>
            <span className="nexus-planning-eyebrow">OUTCOMES</span>
            <h2>Goals</h2>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => ws.setCreateMode('goal')}>
            + Add…
          </button>
        </header>
        <div className="nexus-planning-structure-list">
          {ws.goals.map((goal) => (
            <article key={goal.id}>
              <div>
                <strong>{goal.title}</strong>
                {goal.outcome && <p>{goal.outcome}</p>}
              </div>
              <div className="nexus-planning-goal-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-ai"
                  disabled={ws.busy}
                  onClick={() => void ws.breakDownGoal(goal)}
                >
                  {ws.busy ? 'Working…' : 'Break down with AI…'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={ws.busy}
                  onClick={() => ws.openAgentPlanWizard(goal)}
                >
                  Agent plan &amp; split…
                </button>
                <select
                  aria-label={`Goal status ${goal.title}`}
                  value={goal.status}
                  disabled={ws.busy}
                  onChange={(event) =>
                    void ws.setGoalStatus(goal, event.target.value as PlanningGoalStatus)
                  }
                >
                  <option value="active">Active</option>
                  <option value="achieved">Achieved</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </article>
          ))}
          {ws.goals.length === 0 && <p className="nexus-planning-structure-empty">No goals yet.</p>}
        </div>
      </div>
      <div className="nexus-planning-structure-panel">
        <header>
          <div>
            <span className="nexus-planning-eyebrow">DELIVERY</span>
            <h2>Milestones</h2>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => ws.setCreateMode('milestone')}>
            + Add…
          </button>
        </header>
        <div className="nexus-planning-structure-list">
          {ws.milestones.map((milestone) => (
            <article key={milestone.id}>
              <div>
                <strong>{milestone.name}</strong>
                <p>
                  {milestone.targetDate ? `Target ${milestone.targetDate}` : 'No target date'}
                  {milestone.goalId
                    ? ` · ${ws.goals.find((goal) => goal.id === milestone.goalId)?.title ?? 'Goal'}`
                    : ''}
                </p>
              </div>
              <select
                aria-label={`Milestone status ${milestone.name}`}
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
            </article>
          ))}
          {ws.milestones.length === 0 && (
            <p className="nexus-planning-structure-empty">No milestones yet.</p>
          )}
        </div>
        {ws.projectMetrics && (
          <div className="nexus-planning-metrics" aria-label="Planning metrics">
            <span>
              <strong>{ws.projectMetrics.completedCount}</strong> done
            </span>
            <span>
              <strong>{ws.projectMetrics.itemCount}</strong> items
            </span>
            <span>
              <strong>{Math.round(ws.projectMetrics.totalBlockedTimeMs / 60000)}m</strong> blocked
            </span>
            <span>
              <strong>
                {ws.projectMetrics.throughput.reduce((sum, bucket) => sum + bucket.count, 0)}
              </strong>{' '}
              recent throughput
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
