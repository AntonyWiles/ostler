import { useId, useMemo, useState, type ComponentType } from 'react'
import { planProgress, type PlanProgress, type PlanStep } from '@shared/planning/plan-steps'
import type { ProjectViewProps } from '../../navigation/view-props'
import { Icon, Spinner } from '../../ui'
import { Check, Circle } from '../../ui/icons'
import type { PlanStepProps } from './plan/plan-step-props'
import { PlanGoalStep } from './plan/PlanGoalStep'
import { PlanMilestonesStep } from './plan/PlanMilestonesStep'
import { PlanTasksStep } from './plan/PlanTasksStep'
import { PlanScheduleStep } from './plan/PlanScheduleStep'
import { PlanPeopleStep } from './plan/PlanPeopleStep'
import { PlanStartStep } from './plan/PlanStartStep'
import { usePlanPeople } from './plan/usePlanPeople'
import './plan/PlanTab.css'
import { t } from '@shared/i18n'

const STEP_PANES: Record<PlanStep, ComponentType<PlanStepProps>> = {
  goal: PlanGoalStep,
  milestones: PlanMilestonesStep,
  tasks: PlanTasksStep,
  schedule: PlanScheduleStep,
  people: PlanPeopleStep,
  start: PlanStartStep
}

/**
 * The project's Plan: its steps in a list beside the selected step's pane.
 * The Done / To do marks come from `planProgress` and are advice only; any
 * step can be opened at any time.
 */
export function PlanTab({ project, ws, features, suggestTasks }: ProjectViewProps) {
  const planPeople = usePlanPeople(project, ws)
  const overCapacityCount = planPeople.show ? planPeople.overWeeks.length : null
  const progress = useMemo(
    () =>
      planProgress({
        goals: ws.goals,
        milestones: ws.milestones,
        workItems: ws.workItems,
        people: overCapacityCount === null ? null : { overCapacityCount }
      }),
    [ws.goals, ws.milestones, ws.workItems, overCapacityCount]
  )

  if (!ws.loaded && !ws.error) {
    return (
      <div className="ostler-workspace-loading">
        <Spinner label={t('navigation:projectWorkspace.loading')} />
      </div>
    )
  }

  return (
    <PlanPage
      project={project}
      ws={ws}
      features={features}
      suggestTasks={suggestTasks}
      progress={progress}
      people={planPeople.show ? planPeople : null}
    />
  )
}

/** Mounts once loaded, so the page opens on the first open step and then stays where it is put. */
function PlanPage(props: PlanStepProps) {
  const { progress } = props
  const headingId = useId()
  const [chosen, setChosen] = useState<PlanStep>(() => progress.firstOpenStep)
  const step = progress.steps.includes(chosen) ? chosen : 'start'
  const Pane = STEP_PANES[step]

  return (
    <div className="plan-page">
      <nav aria-label={t('views:planView.stepsLabel')}>
        <ol className="plan-page__steps">
          {progress.steps.map((item) => {
            const done = progress.done[item]
            const summary = stepSummary(item, progress)
            return (
              <li key={item}>
                <button
                  type="button"
                  className="plan-page__step"
                  aria-current={item === step ? 'step' : undefined}
                  onClick={() => setChosen(item)}
                >
                  <span className="plan-page__step-name">
                    {t(`views:planView.step.${item}.name`)}
                  </span>
                  <span className="plan-page__step-mark" data-done={done}>
                    <Icon icon={done ? Check : Circle} />
                    {done ? t('views:planView.done') : t('views:planView.toDo')}
                  </span>
                  {summary && <span className="plan-page__step-summary">{summary}</span>}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>
      <section aria-labelledby={headingId} className="plan-page__pane">
        <div className="plan-page__pane-head">
          <h2 id={headingId}>{t(`views:planView.step.${step}.name`)}</h2>
          <p>{t(`views:planView.step.${step}.description`)}</p>
        </div>
        <Pane {...props} />
      </section>
    </div>
  )
}

/** The one line under a step's name in the list; null when it has nothing to say. */
function stepSummary(step: PlanStep, progress: PlanProgress): string | null {
  switch (step) {
    case 'goal':
      return t('views:planView.summary.goals', { count: progress.goalCount })
    case 'milestones':
      return t('views:planView.summary.milestones', { count: progress.milestoneCount })
    case 'tasks':
      return t('views:planView.summary.tasks', { count: progress.taskCount })
    case 'schedule':
      if (progress.scheduleIssueCount > 0)
        return t('views:planView.summary.toFix', { count: progress.scheduleIssueCount })
      return progress.taskCount > 0 ? t('views:planView.summary.scheduled') : null
    case 'people':
      return progress.overCapacityCount > 0
        ? t('views:planView.summary.overCapacity', { count: progress.overCapacityCount })
        : t('views:planView.summary.noOverload')
    case 'start': {
      if (progress.done.start) return t('views:planView.summary.ready')
      const count = progress.steps.filter((s) => s !== 'start' && !progress.done[s]).length
      return t('views:planView.summary.stepsToGo', { count })
    }
  }
}
