import { useEffect, useState } from 'react'
import { BRAND } from '@shared/brand'
import type {
  PlanningGoal,
  PlanningGoalStatus,
  PlanningMilestone,
  PlanningMilestoneStatus,
  TaskSplitJob
} from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import { ModalBackdrop } from '../../components/ModalBackdrop'
import { useConfirm, useToast } from '../../ui'
import { useFeatures } from '../../navigation/features'

/**
 * Inline editor shared by both lists. Goals and milestones each have a name
 * field and an outcome, so one editor covers both rather than two near-copies.
 */
function InlineEditor({
  nameLabel,
  initialName,
  initialOutcome,
  busy,
  onSave,
  onCancel
}: {
  nameLabel: string
  initialName: string
  initialOutcome: string
  busy: boolean
  onSave: (name: string, outcome: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const [outcome, setOutcome] = useState(initialOutcome)

  return (
    <form
      className="nexus-planning-structure-editor"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave(name, outcome).then((saved) => {
          if (saved) onCancel()
        })
      }}
    >
      <label>
        {nameLabel}
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} required />
      </label>
      <label>
        Outcome
        <textarea value={outcome} onChange={(event) => setOutcome(event.target.value)} rows={3} />
      </label>
      <div className="nexus-planning-goal-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/**
 * The background task split for each goal that has one running or failed. The
 * split outlives the wizard ("Close — keep it running"), so the goal row is
 * where it stays visible and where the wizard is reopened from.
 */
function useActiveSplitJobs(goals: PlanningGoal[]): Map<string, TaskSplitJob> {
  const [jobs, setJobs] = useState<Map<string, TaskSplitJob>>(new Map())
  const goalKey = goals.map((goal) => `${goal.projectId}:${goal.id}`).join(',')

  useEffect(() => {
    let active = true
    const put = (job: TaskSplitJob) =>
      setJobs((current) => {
        const next = new Map(current)
        if (job.status === 'running' || job.status === 'failed') next.set(job.goalId, job)
        else next.delete(job.goalId)
        return next
      })
    void Promise.all(
      goals.map((goal) => window.nexusAPI.getAITaskSplitJob(goal.projectId, goal.id))
    ).then((results) => {
      if (!active) return
      for (const result of results) if (result.ok && result.value) put(result.value)
    })
    const unsubscribe = window.nexusAPI.onTaskSplitProgress((job) => {
      if (active) put(job)
    })
    return () => {
      active = false
      unsubscribe()
    }
    // goalKey stands in for goals: re-query only when the set of goals changes.
  }, [goalKey])

  return jobs
}

function splitBadgeLabel(job: TaskSplitJob): string {
  if (job.status === 'failed') return 'Split failed — open'
  const done = job.phases.filter((phase) => phase.status === 'done').length
  return `Splitting… ${done}/${job.phases.length}`
}

export function GoalsMilestonesPanel({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  const confirm = useConfirm()
  const { toastUndo } = useToast()
  // One id at a time: editing two records at once has no meaning here, and a
  // single slot keeps a deleted record from leaving an orphaned editor open.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)

  // Archived records leave Today entirely. They are still the project's
  // history, so they move to the drawer rather than being deleted, and the
  // lists above stay short enough to read at a glance.
  const goals = ws.goals.filter((goal) => goal.status !== 'archived')
  const milestones = ws.milestones.filter((milestone) => milestone.status !== 'archived')
  const archivedGoals = ws.goals.filter((goal) => goal.status === 'archived')
  const splitJobs = useActiveSplitJobs(goals)
  const archivedMilestones = ws.milestones.filter((milestone) => milestone.status === 'archived')

  // Archiving is reversible, so it happens at once. It hides the record from
  // this panel, so the toast says where it went (rather than leaving someone
  // hunting for it), and Undo puts the previous status back.
  const archivedToast = (kind: 'goal' | 'milestone', name: string, undo: () => void) =>
    toastUndo(
      `Archived the ${kind} "${name}"`,
      undo,
      'It left the Today panel and is under Archived, where you can restore or delete it.'
    )

  const changeGoalStatus = async (goal: PlanningGoal, status: PlanningGoalStatus) => {
    await ws.setGoalStatus(goal, status)
    if (status === 'archived' && goal.status !== 'archived') {
      archivedToast('goal', goal.title, () => void ws.setGoalStatus(goal, goal.status))
    }
  }

  const changeMilestoneStatus = async (
    milestone: PlanningMilestone,
    status: PlanningMilestoneStatus
  ) => {
    await ws.setMilestoneStatus(milestone, status)
    if (status === 'archived' && milestone.status !== 'archived') {
      archivedToast(
        'milestone',
        milestone.name,
        () => void ws.setMilestoneStatus(milestone, milestone.status)
      )
    }
  }

  const confirmDelete = (kind: 'goal' | 'milestone', name: string, contains: string) =>
    confirm({
      title: `Delete the ${kind} "${name}"?`,
      body: `This can't be undone. Its ${contains} are not deleted with it; if ${BRAND.name} won't delete the ${kind}, reassign or delete those first.`,
      confirmLabel: `Delete ${kind}`,
      tone: 'danger'
    })

  const removeGoal = async (goal: PlanningGoal) => {
    if (!(await confirmDelete('goal', goal.title, 'milestones'))) return
    void ws.deleteGoal(goal)
  }

  const removeMilestone = async (milestone: PlanningMilestone) => {
    if (!(await confirmDelete('milestone', milestone.name, 'tasks'))) return
    void ws.deleteMilestone(milestone)
  }

  return (
    <section className="nexus-planning-structure" aria-label="Goals and milestones">
      <div className="nexus-planning-structure-panel">
        <header>
          <div>
            <span className="nexus-planning-eyebrow">Outcomes</span>
            <h2>Goals</h2>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => ws.setCreateMode('goal')}>
            + Add…
          </button>
          {archivedGoals.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setArchiveOpen(true)}>
              Archived ({archivedGoals.length})
            </button>
          )}
        </header>
        <div className="nexus-planning-structure-list">
          {goals.map((goal) => (
            <article key={goal.id}>
              {editingId === goal.id ? (
                <InlineEditor
                  nameLabel="Goal title"
                  initialName={goal.title}
                  initialOutcome={goal.outcome ?? ''}
                  busy={ws.busy}
                  onSave={(title, outcome) => ws.editGoalDetails(goal, { title, outcome })}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <>
                  <div>
                    <strong>{goal.title}</strong>
                    {goal.outcome && <p title={goal.outcome}>{goal.outcome}</p>}
                  </div>
                  <div className="nexus-planning-goal-actions">
                    {splitJobs.get(goal.id) && (
                      <button
                        type="button"
                        className={`nexus-planning-split-badge${splitJobs.get(goal.id)!.status === 'failed' ? ' is-failed' : ''}`}
                        title="Reopen the agent plan & split"
                        onClick={() => ws.openAgentPlanWizard(goal)}
                      >
                        {splitBadgeLabel(splitJobs.get(goal.id)!)}
                      </button>
                    )}
                    {features.ai && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-ai"
                        disabled={ws.busy}
                        onClick={() => void ws.breakDownGoal(goal)}
                      >
                        {ws.isBusyOn(goal.id) ? 'Working…' : 'Break down with AI…'}
                      </button>
                    )}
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
                        changeGoalStatus(goal, event.target.value as PlanningGoalStatus)
                      }
                    >
                      <option value="active">Active</option>
                      <option value="achieved">Achieved</option>
                      <option value="archived">Archived</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={ws.busy}
                      onClick={() => setEditingId(goal.id)}
                    >
                      Edit…
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm nexus-planning-structure-delete"
                      disabled={ws.busy}
                      onClick={() => removeGoal(goal)}
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
          {goals.length === 0 && <p className="nexus-planning-structure-empty">No goals yet.</p>}
        </div>
      </div>
      <div className="nexus-planning-structure-panel">
        <header>
          <div>
            <span className="nexus-planning-eyebrow">Delivery</span>
            <h2>Milestones</h2>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => ws.setCreateMode('milestone')}>
            + Add…
          </button>
          {archivedMilestones.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setArchiveOpen(true)}>
              Archived ({archivedMilestones.length})
            </button>
          )}
        </header>
        <div className="nexus-planning-structure-list">
          {milestones.map((milestone) => (
            <article key={milestone.id}>
              {editingId === milestone.id ? (
                <InlineEditor
                  nameLabel="Milestone name"
                  initialName={milestone.name}
                  initialOutcome={milestone.outcome ?? ''}
                  busy={ws.busy}
                  onSave={(name, outcome) => ws.editMilestoneDetails(milestone, { name, outcome })}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <>
                  <div>
                    <strong>{milestone.name}</strong>
                    {milestone.outcome && <p title={milestone.outcome}>{milestone.outcome}</p>}
                    <p>
                      {milestone.targetDate ? `Due ${milestone.targetDate}` : 'No due date'}
                      {milestone.goalId
                        ? ` · ${ws.goals.find((goal) => goal.id === milestone.goalId)?.title ?? 'Goal'}`
                        : ''}
                    </p>
                  </div>
                  <div className="nexus-planning-goal-actions">
                    <select
                      aria-label={`Milestone status ${milestone.name}`}
                      value={milestone.status}
                      disabled={ws.busy}
                      onChange={(event) =>
                        changeMilestoneStatus(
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
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={ws.busy}
                      onClick={() => setEditingId(milestone.id)}
                    >
                      Edit…
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm nexus-planning-structure-delete"
                      disabled={ws.busy}
                      onClick={() => removeMilestone(milestone)}
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
          {milestones.length === 0 && (
            <p className="nexus-planning-structure-empty">No milestones yet.</p>
          )}
        </div>
        {ws.projectMetrics && (
          <div className="nexus-planning-metrics tabular-nums" aria-label="Planning metrics">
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

      {archiveOpen && (
        <ModalBackdrop
          className="nexus-project-detail-modal-backdrop"
          onClose={() => setArchiveOpen(false)}
        >
          <section
            className="nexus-project-detail-modal nexus-planning-archive-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="planning-archive-title"
          >
            <header className="nexus-harness-automation-header">
              <div>
                <span className="nexus-project-task-kicker">Out of the way</span>
                <h2 id="planning-archive-title">Archived</h2>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setArchiveOpen(false)}>
                Close
              </button>
            </header>
            <p className="nexus-planning-archive-intro">
              Archived goals and milestones are hidden from Today. Restore one to bring it back, or
              delete it for good.
            </p>
            <h3>Goals</h3>
            <div className="nexus-planning-structure-list">
              {archivedGoals.map((goal) => (
                <article key={goal.id}>
                  <div>
                    <strong>{goal.title}</strong>
                    {goal.outcome && <p>{goal.outcome}</p>}
                  </div>
                  <div className="nexus-planning-goal-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={ws.busy}
                      onClick={() => void ws.setGoalStatus(goal, 'active')}
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm nexus-planning-structure-delete"
                      disabled={ws.busy}
                      onClick={() => removeGoal(goal)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
              {archivedGoals.length === 0 && (
                <p className="nexus-planning-structure-empty">No archived goals.</p>
              )}
            </div>
            <h3>Milestones</h3>
            <div className="nexus-planning-structure-list">
              {archivedMilestones.map((milestone) => (
                <article key={milestone.id}>
                  <div>
                    <strong>{milestone.name}</strong>
                    {milestone.outcome && <p title={milestone.outcome}>{milestone.outcome}</p>}
                    <p>{milestone.targetDate ? `Due ${milestone.targetDate}` : 'No due date'}</p>
                  </div>
                  <div className="nexus-planning-goal-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={ws.busy}
                      onClick={() => void ws.setMilestoneStatus(milestone, 'planned')}
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm nexus-planning-structure-delete"
                      disabled={ws.busy}
                      onClick={() => removeMilestone(milestone)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
              {archivedMilestones.length === 0 && (
                <p className="nexus-planning-structure-empty">No archived milestones.</p>
              )}
            </div>
          </section>
        </ModalBackdrop>
      )}
    </section>
  )
}
