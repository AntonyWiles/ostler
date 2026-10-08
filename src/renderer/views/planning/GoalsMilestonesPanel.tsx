import { useEffect, useState } from 'react'
import { useOptionalSearchParams } from '../../hooks/useOptionalSearchParams'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import type {
  AIMilestoneAdvisory,
  PlanningGoal,
  PlanningGoalStatus,
  PlanningMilestone,
  PlanningMilestoneStatus,
  TaskSplitJob
} from '@shared/nexus-api'
import type { PlanningWorkspace } from '../../hooks/usePlanningWorkspace'
import {
  Button,
  Dialog,
  EmptyState,
  IconButton,
  InlineAlert,
  Menu,
  Select,
  TextArea,
  TextField,
  toIsoDate,
  useConfirm,
  useToast
} from '../../ui'
import { Archive, Ellipsis, Milestone, Pencil, Plus, Target, Trash2 } from '../../ui/icons'
import { canPlanAndSplit, useFeatures } from '../../navigation/features'
import { MilestoneCard } from './MilestoneCard'
import { milestoneProgress } from './milestone-progress'
import './GoalsMilestonesPanel.css'
import './planning-dialogs.css'

const GOAL_STATUS_OPTIONS: { value: PlanningGoalStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'achieved', label: 'Achieved' },
  { value: 'archived', label: 'Archived' }
]

/**
 * The background task split for each goal that has one running or failed. The
 * split outlives the wizard ("Close and keep it running"), so the goal header
 * is where it stays visible and where the wizard is reopened from.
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
  if (job.status === 'failed') return 'Task split failed: open it'
  const done = job.phases.filter((phase) => phase.status === 'done').length
  return `Splitting into tasks, ${done} of ${job.phases.length} phases`
}

/**
 * Cached milestone advisories, keyed by milestone. Reviewing costs a model
 * call, so the last verdict is read back from disk and only refreshed on
 * request.
 */
function useMilestoneAdvisories(ws: PlanningWorkspace) {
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
    // milestoneIds stands in for the milestones: reload when the set changes.
  }, [ws.projectId, milestoneIds])

  const review = async (milestone: PlanningMilestone) => {
    if (!ws.projectId) return
    setReviewingId(milestone.id)
    setReviewError(null)
    try {
      const result = await window.nexusAPI.reviewAIMilestone(ws.projectId, milestone.id)
      if (!result.ok) throw new Error(result.error)
      setAdvisories((current) => ({ ...current, [milestone.id]: result.value }))
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : "Couldn't review the milestone.")
    } finally {
      setReviewingId(null)
    }
  }

  return { advisories, reviewingId, reviewError, setReviewError, review }
}

type Editing =
  { kind: 'goal'; record: PlanningGoal } | { kind: 'milestone'; record: PlanningMilestone }

// The service returns milestones by last-updated, so touching one moved it and
// the order looked random. Order by what needs attention instead.
const STATUS_RANK: Record<PlanningMilestoneStatus, number> = {
  active: 0,
  planned: 1,
  complete: 2,
  archived: 3
}

/**
 * The Milestones view: each goal as a section header with its milestones as
 * cards beneath it, and "No goal" last. Archived goals and milestones leave
 * the view for the Archived dialog.
 */
export function GoalsMilestonesPanel({ ws }: { ws: PlanningWorkspace }) {
  const features = useFeatures()
  const confirm = useConfirm()
  const { toastUndo } = useToast()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  // `?edit=goal:<id>` or `?edit=milestone:<id>` (a search result, P5.7) opens its editor.
  const [params, setParams] = useOptionalSearchParams()
  const requestedEdit = params.get('edit')
  useEffect(() => {
    if (!requestedEdit) return
    const [kind, id] = requestedEdit.split(':')
    const goal = kind === 'goal' ? ws.goals.find((candidate) => candidate.id === id) : undefined
    const milestone =
      kind === 'milestone' ? ws.milestones.find((candidate) => candidate.id === id) : undefined
    if (!goal && !milestone && ws.loading) return
    if (goal) setEditing({ kind: 'goal', record: goal })
    if (milestone) setEditing({ kind: 'milestone', record: milestone })
    const next = new URLSearchParams(params)
    next.delete('edit')
    setParams(next, { replace: true })
    // Runs when the requested record can be found.
  }, [requestedEdit, ws.goals, ws.milestones, ws.loading])
  const { advisories, reviewingId, reviewError, setReviewError, review } =
    useMilestoneAdvisories(ws)
  const today = toIsoDate(new Date())

  const goals = ws.goals.filter((goal) => goal.status !== 'archived')
  const archivedGoals = ws.goals.filter((goal) => goal.status === 'archived')
  const archivedMilestones = ws.milestones.filter((milestone) => milestone.status === 'archived')
  const splitJobs = useActiveSplitJobs(goals)
  const goalIds = new Set(goals.map((goal) => goal.id))
  const visibleMilestones = ws.milestones
    .filter((milestone) => milestone.status !== 'archived')
    .sort(
      (left, right) =>
        STATUS_RANK[left.status] - STATUS_RANK[right.status] || left.name.localeCompare(right.name)
    )
  const milestonesOf = (goalId: string | null) =>
    visibleMilestones.filter((milestone) =>
      goalId === null
        ? milestone.goalId === null || !goalIds.has(milestone.goalId)
        : milestone.goalId === goalId
    )
  const ungrouped = milestonesOf(null)

  // Archiving is reversible, so it happens at once. It hides the record from
  // this view, so the toast says where it went, and Undo puts it back.
  const archivedToast = (kind: 'goal' | 'milestone', name: string, undo: () => void) =>
    toastUndo(
      `Archived the ${kind} "${name}"`,
      undo,
      'It is under Archived, where you can restore or delete it.'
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

  const newMilestone = (goalId = '') => {
    ws.setMilestoneGoalId(goalId)
    ws.setCreateMode('milestone')
  }

  const milestoneCards = (milestones: PlanningMilestone[]) => (
    <div className="milestones-view__grid">
      {milestones.map((milestone) => (
        <MilestoneCard
          key={milestone.id}
          ws={ws}
          milestone={milestone}
          progress={milestoneProgress(milestone, ws.workItems, ws.projectedStatus, today)}
          advisory={advisories[milestone.id] ?? null}
          reviewing={reviewingId === milestone.id}
          reviewDisabled={reviewingId !== null && reviewingId !== milestone.id}
          onReview={() => void review(milestone)}
          onEdit={() => setEditing({ kind: 'milestone', record: milestone })}
          onStatusChange={(status) => void changeMilestoneStatus(milestone, status)}
          onDelete={() => void removeMilestone(milestone)}
        />
      ))}
    </div>
  )

  const archivedCount = archivedGoals.length + archivedMilestones.length
  const empty = goals.length === 0 && visibleMilestones.length === 0

  return (
    <section className="milestones-view" aria-label="Goals and milestones">
      <header className="milestones-view__header">
        <p className="milestones-view__intro">
          Goals are the outcomes you are after. Milestones are the points you deliver by, measured
          by their linked tasks.
        </p>
        <div className="milestones-view__actions">
          {archivedCount > 0 && (
            <Button variant="ghost" icon={Archive} onClick={() => setArchiveOpen(true)}>
              Archived ({archivedCount})
            </Button>
          )}
          <Button icon={Plus} onClick={() => ws.setCreateMode('goal')}>
            Goal
          </Button>
          <Button variant="primary" icon={Plus} onClick={() => newMilestone()}>
            Milestone
          </Button>
        </div>
      </header>

      {reviewError && (
        <InlineAlert tone="danger" onDismiss={() => setReviewError(null)}>
          {reviewError}
        </InlineAlert>
      )}

      {empty && (
        <EmptyState
          icon={Target}
          title="No goals or milestones yet"
          description="Start with a goal, the outcome you are after, then add the milestones that deliver it."
          action={
            <Button variant="primary" onClick={() => ws.setCreateMode('goal')}>
              Create goal
            </Button>
          }
          secondaryAction={
            <Button variant="ghost" onClick={() => newMilestone()}>
              Create milestone
            </Button>
          }
        />
      )}

      {goals.map((goal) => {
        const job = splitJobs.get(goal.id)
        const milestones = milestonesOf(goal.id)
        return (
          <section
            key={goal.id}
            className="milestones-view__group"
            aria-label={`Goal: ${goal.title}`}
          >
            <header className="goal-header">
              <div className="goal-header__titles">
                <h2 className="goal-header__title">{goal.title}</h2>
                {goal.outcome && (
                  <p className="goal-header__outcome" title={goal.outcome}>
                    {goal.outcome}
                  </p>
                )}
              </div>
              <div className="goal-header__actions">
                {job && canPlanAndSplit(features) && (
                  <Button
                    size="sm"
                    variant={job.status === 'failed' ? 'danger' : 'ghost'}
                    title="Reopen the plan and task split"
                    onClick={() => ws.openAgentPlanWizard(goal)}
                  >
                    {splitBadgeLabel(job)}
                  </Button>
                )}
                {features.ai && (
                  <Button
                    size="sm"
                    variant="ai"
                    loading={ws.isBusyOn(goal.id)}
                    disabled={ws.busy}
                    onClick={() => void ws.breakDownGoal(goal)}
                  >
                    Break down with AI…
                  </Button>
                )}
                {canPlanAndSplit(features) && (
                  <Button size="sm" disabled={ws.busy} onClick={() => ws.openAgentPlanWizard(goal)}>
                    Plan and split…
                  </Button>
                )}
                <Select
                  label={`Goal status ${goal.title}`}
                  hideLabel
                  size="sm"
                  value={goal.status}
                  disabled={ws.busy}
                  options={GOAL_STATUS_OPTIONS}
                  onChange={(event) =>
                    void changeGoalStatus(goal, event.target.value as PlanningGoalStatus)
                  }
                />
                <Menu
                  label={`More actions for ${goal.title}`}
                  placement="bottom-end"
                  items={[
                    { label: 'Add milestone', icon: Plus, onSelect: () => newMilestone(goal.id) },
                    {
                      label: 'Edit…',
                      icon: Pencil,
                      onSelect: () => setEditing({ kind: 'goal', record: goal })
                    },
                    {
                      label: 'Delete…',
                      icon: Trash2,
                      tone: 'danger',
                      onSelect: () => void removeGoal(goal)
                    }
                  ]}
                  renderTrigger={(trigger) => (
                    <IconButton
                      {...trigger}
                      label={`More actions for ${goal.title}`}
                      icon={Ellipsis}
                      size="sm"
                    />
                  )}
                />
              </div>
            </header>
            {milestones.length > 0 ? (
              milestoneCards(milestones)
            ) : (
              <p className="milestones-view__quiet">
                No milestones for this goal yet.{' '}
                <Button size="sm" variant="ghost" icon={Plus} onClick={() => newMilestone(goal.id)}>
                  Add milestone
                </Button>
              </p>
            )}
          </section>
        )
      })}

      {ungrouped.length > 0 && (
        <section className="milestones-view__group" aria-label="No goal">
          <header className="goal-header">
            <div className="goal-header__titles">
              <h2 className="goal-header__title">No goal</h2>
              <p className="goal-header__outcome">
                {plural(ungrouped.length, 'milestone')} not linked to a goal.
              </p>
            </div>
          </header>
          {milestoneCards(ungrouped)}
        </section>
      )}

      {!empty && visibleMilestones.length === 0 && (
        <EmptyState
          headingLevel={3}
          icon={Milestone}
          title="No milestones yet"
          description="Create a milestone and link tasks to it to start measuring delivery progress."
          action={<Button onClick={() => newMilestone()}>Create milestone</Button>}
        />
      )}

      {editing && (
        <RecordEditDialog
          editing={editing}
          busy={ws.busy}
          onClose={() => setEditing(null)}
          onSave={(name, outcome) =>
            editing.kind === 'goal'
              ? ws.editGoalDetails(editing.record, { title: name, outcome })
              : ws.editMilestoneDetails(editing.record, { name, outcome })
          }
        />
      )}

      <ArchivedDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        ws={ws}
        goals={archivedGoals}
        milestones={archivedMilestones}
        onDeleteGoal={removeGoal}
        onDeleteMilestone={removeMilestone}
      />
    </section>
  )
}

/** Edit a goal's title or a milestone's name, and its outcome. */
function RecordEditDialog({
  editing,
  busy,
  onClose,
  onSave
}: {
  editing: Editing
  busy: boolean
  onClose: () => void
  onSave: (name: string, outcome: string) => Promise<boolean>
}) {
  const isGoal = editing.kind === 'goal'
  const [name, setName] = useState(
    editing.kind === 'goal' ? editing.record.title : editing.record.name
  )
  const [outcome, setOutcome] = useState(editing.record.outcome ?? '')
  const formId = `edit-${editing.kind}-${editing.record.id}`

  return (
    <Dialog
      open
      onClose={onClose}
      canDismiss={!busy}
      closeOnBackdrop={false}
      title={isGoal ? 'Edit goal' : 'Edit milestone'}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            {isGoal ? 'Save goal' : 'Save milestone'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault()
          void onSave(name, outcome).then((saved) => {
            if (saved) onClose()
          })
        }}
      >
        <TextField
          label={isGoal ? 'Goal title' : 'Milestone name'}
          data-autofocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <TextArea
          label="Outcome"
          rows={3}
          value={outcome}
          onChange={(event) => setOutcome(event.target.value)}
        />
      </form>
    </Dialog>
  )
}

/** Archived goals and milestones: out of the view, restorable or deletable. */
function ArchivedDialog({
  open,
  onClose,
  ws,
  goals,
  milestones,
  onDeleteGoal,
  onDeleteMilestone
}: {
  open: boolean
  onClose: () => void
  ws: PlanningWorkspace
  goals: PlanningGoal[]
  milestones: PlanningMilestone[]
  onDeleteGoal: (goal: PlanningGoal) => Promise<void>
  onDeleteMilestone: (milestone: PlanningMilestone) => Promise<void>
}) {
  const { toastUndo } = useToast()
  const restoreGoal = async (goal: PlanningGoal) => {
    await ws.setGoalStatus(goal, 'active')
    toastUndo(`Restored the goal "${goal.title}"`, () => void ws.setGoalStatus(goal, 'archived'))
  }
  const restoreMilestone = async (milestone: PlanningMilestone) => {
    await ws.setMilestoneStatus(milestone, 'planned')
    toastUndo(
      `Restored the milestone "${milestone.name}"`,
      () => void ws.setMilestoneStatus(milestone, 'archived')
    )
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="Archived goals and milestones"
      description="Restore one to bring it back to the Milestones view, or delete it for good."
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <div className="archived-records">
        <h3>Goals</h3>
        {goals.length === 0 ? (
          <p className="milestones-view__quiet">No archived goals.</p>
        ) : (
          <ul>
            {goals.map((goal) => (
              <li key={goal.id}>
                <span title={goal.outcome || goal.title}>{goal.title}</span>
                <Button size="sm" disabled={ws.busy} onClick={() => void restoreGoal(goal)}>
                  Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={ws.busy}
                  onClick={() => void onDeleteGoal(goal)}
                >
                  Delete…
                </Button>
              </li>
            ))}
          </ul>
        )}
        <h3>Milestones</h3>
        {milestones.length === 0 ? (
          <p className="milestones-view__quiet">No archived milestones.</p>
        ) : (
          <ul>
            {milestones.map((milestone) => (
              <li key={milestone.id}>
                <span title={milestone.outcome || milestone.name}>{milestone.name}</span>
                <Button
                  size="sm"
                  disabled={ws.busy}
                  onClick={() => void restoreMilestone(milestone)}
                >
                  Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={ws.busy}
                  onClick={() => void onDeleteMilestone(milestone)}
                >
                  Delete…
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  )
}
