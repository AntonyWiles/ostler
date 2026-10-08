import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { HomeTask, NeedsYouEntry, PlanningWorkItemStatus } from '@shared/nexus-api'
import { parseIsoDate, todayIsoDate } from '@shared/dates'
import { TASK_STATUSES, taskStatusLabel } from '@shared/task-labels'
import { useNexus } from '../../context/NexusContext'
import { usePeople } from '../../context/PeopleContext'
import { PERF_MARKS } from '@shared/perf-marks'
import { useRenderedMark } from '../../lib/perf-marks'
import { useHomeFeed } from '../../hooks/useHomeFeed'
import { projectPath, taskPath } from '../../navigation/paths'
import { PortfolioView } from '../planning/PortfolioView'
import {
  Avatar,
  Button,
  EmptyState,
  IconButton,
  Menu,
  STATUS_ICONS,
  Section,
  Skeleton,
  relativeDateText,
  useToast
} from '../../ui'
import { FolderKanban, Plus } from '../../ui/icons'
import { NewProjectWizardLazy as NewProjectWizard } from '../../components/NewProjectWizardLazy'
import { useOpenSampleProject } from '../../hooks/useOpenSampleProject'
import { GettingStartedCard } from './GettingStartedCard'
import { NeedsYouList, type NeedsYouItem } from '../../components/NeedsYouList'
import { QuickAddForm } from '../../components/quick-add/QuickAddForm'
import './HomeView.css'

/**
 * Home, the start page (information-architecture.md, "Home and Inbox"): a
 * greeting with Me's name and the date, quick add, Today (overdue, due
 * today and in progress), Upcoming (the next seven days, by day), what needs
 * you and the projects, across every project. Main answers each list in one
 * call and pushes `home` when any of it may have changed.
 */
export function HomeView() {
  const { projects, loading, refreshProjects } = useNexus()
  const navigate = useNavigate()
  const openSampleProject = useOpenSampleProject()
  const [creatingProject, setCreatingProject] = useState(false)
  const people = usePeople()
  const today = todayIsoDate()
  const work = useHomeFeed(() => window.nexusAPI.getMyWork(today), [today])
  const needs = useHomeFeed(() => window.nexusAPI.getNeedsYou())
  const name = people.me?.name.split(/\s+/)[0]
  const empty = !loading && projects.length === 0
  useRenderedMark(
    PERF_MARKS.homeRendered,
    empty || (work.value !== null && needs.value !== null),
    'home'
  )

  return (
    <div className="nexus-home">
      <header className="nexus-home-header">
        <h1>{name ? `${greeting(new Date())}, ${name}` : greeting(new Date())}</h1>
        <p>
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long'
          })}
        </p>
      </header>

      {empty ? (
        <EmptyState
          icon={FolderKanban}
          title="Add a project to begin"
          description="A project holds your tasks, milestones, decisions and documents. Start one from scratch or a template, or look around the sample project first."
          action={
            <Button variant="primary" icon={Plus} onClick={() => setCreatingProject(true)}>
              New project…
            </Button>
          }
          secondaryAction={
            <Button onClick={() => void openSampleProject()}>Open the sample project</Button>
          }
        />
      ) : (
        <>
          <GettingStartedCard />
          <QuickAddForm />

          <div className="nexus-home-columns">
            <Section title="Today">
              {work.value === null ? (
                <Skeleton lines={3} />
              ) : work.value.today.length === 0 ? (
                <p className="nexus-home-quiet">
                  Nothing due today. Tasks with due dates show up here.
                </p>
              ) : (
                <TaskRows tasks={work.value.today} onChanged={() => void work.reload()} />
              )}
            </Section>

            <Section title="Upcoming" description="Due in the next 7 days and assigned to you.">
              {work.value === null ? (
                <Skeleton lines={3} />
              ) : work.value.upcoming.length === 0 ? (
                <p className="nexus-home-quiet">
                  Nothing due in the next 7 days. Assign tasks to yourself to see them here.
                </p>
              ) : (
                work.value.upcoming.map((day) => (
                  <section key={day.date} className="nexus-home-day" aria-label={dayName(day.date)}>
                    <h3>{dayName(day.date)}</h3>
                    <TaskRows tasks={day.tasks} onChanged={() => void work.reload()} />
                  </section>
                ))
              )}
            </Section>
          </div>

          <Section title="Needs you">
            {needs.value === null ? (
              <Skeleton lines={3} />
            ) : needs.value.length === 0 ? (
              <p className="nexus-home-quiet">Nothing is waiting for you.</p>
            ) : (
              <NeedsYouList items={needs.value.map((entry) => needsYouItem(entry, projects))} />
            )}
          </Section>

          <Section title="Projects">
            <PortfolioView projects={projects} />
          </Section>
        </>
      )}
      {creatingProject && (
        <NewProjectWizard
          onClose={() => setCreatingProject(false)}
          onCreated={() => void refreshProjects()}
          onOpen={(project) => {
            setCreatingProject(false)
            navigate(projectPath(project.id))
          }}
        />
      )}
    </div>
  )
}

/** "Good morning" and so on, by the hour. */
export function greeting(now: Date): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/** "Tomorrow", or "Friday 9 October". */
function dayName(date: string): string {
  if (relativeDateText(date) === 'Tomorrow') return 'Tomorrow'
  const day = parseIsoDate(date)
  return day
    ? day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    : date
}

function needsYouItem(
  entry: NeedsYouEntry,
  projects: ReturnType<typeof useNexus>['projects']
): NeedsYouItem {
  const project = projects.find((candidate) => candidate.id === entry.projectId)
  return {
    id: entry.key,
    kind: entry.kind,
    title: entry.title,
    context: project?.name,
    color: project?.color,
    to:
      entry.kind === 'blocked' && entry.taskId
        ? taskPath(entry.projectId, entry.taskId)
        : projectPath(entry.projectId, 'agents')
  }
}

const REASON_TEXT: Record<NonNullable<HomeTask['reason']>, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  'in-progress': 'In progress'
}

/** Task rows: status (changed in place), title, project, due and assignee. */
function TaskRows({ tasks, onChanged }: { tasks: HomeTask[]; onChanged: () => void }) {
  const people = usePeople()
  const { toast } = useToast()

  const setStatus = async (task: HomeTask, status: PlanningWorkItemStatus) => {
    const result = await window.nexusAPI.updatePlanningWorkItem(task.id, { status })
    if (!result.ok) {
      toast({ title: `Couldn't change "${task.title}"`, body: result.error, tone: 'danger' })
      return
    }
    if (result.value.repeatError)
      toast({ title: `“${task.title}” is done`, body: result.value.repeatError, tone: 'danger' })
    else if (result.value.repeatedAs)
      toast({ title: 'Next occurrence added', body: `“${task.title}” repeats.` })
    onChanged()
  }

  return (
    <ul className="nexus-home-tasks" aria-label="Tasks">
      {tasks.map((task) => {
        const assignee = task.assigneeId ? people.byId.get(task.assigneeId) : undefined
        const due = task.targetDate ? relativeDateText(task.targetDate) || task.targetDate : null
        return (
          <li key={task.id} className="nexus-home-task">
            <Menu
              label="Status"
              renderTrigger={(trigger) => (
                <IconButton
                  {...trigger}
                  size="sm"
                  className={`nexus-home-task__status ui-status-badge--${task.status}`}
                  icon={STATUS_ICONS[task.status]}
                  disabled={task.linked}
                  label={
                    task.linked
                      ? `${taskStatusLabel(task.status)}. Queued for an agent: its status follows the agent run`
                      : `${taskStatusLabel(task.status)}. Change status`
                  }
                />
              )}
              items={TASK_STATUSES.map((status) => ({
                label: taskStatusLabel(status),
                icon: STATUS_ICONS[status],
                disabled: status === task.status,
                onSelect: () => void setStatus(task, status)
              }))}
            />
            <Link className="nexus-home-task__title" to={taskPath(task.projectId, task.id)}>
              {task.title}
            </Link>
            <span className="nexus-home-task__meta">
              <span className="nexus-home-task__project">
                <span
                  className="nexus-home-task__dot"
                  style={{ background: task.projectColor }}
                  aria-hidden="true"
                />
                {task.projectName}
              </span>
              {task.reason === 'in-progress' && !due ? (
                <span>{REASON_TEXT['in-progress']}</span>
              ) : due ? (
                <span className={task.reason === 'overdue' ? 'is-overdue' : undefined}>{due}</span>
              ) : null}
              {assignee ? (
                <Avatar
                  size="sm"
                  name={assignee.name}
                  initials={assignee.initials}
                  color={assignee.color}
                />
              ) : (
                <span className="nexus-home-task__nobody">Unassigned</span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
