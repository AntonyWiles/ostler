import type Database from 'better-sqlite3'
import type {
  AssignedTask,
  AssignedTasksQuery,
  WorkloadTasksQuery,
  HomeDay,
  HomeTask,
  MyWork,
  NeedsYouEntry,
  PlanningPriority,
  PlanningWorkItemStatus,
  WatchedProject
} from '@shared/nexus-api'
import { isIsoDate, shiftIsoDate } from '@shared/dates'
import { matchesFilter, type FilterableTask, type TaskFilter } from '@shared/task-filter'
import { isNewToday } from '@shared/planning/show-from'
import { queryAssignedTasks, queryWorkloadTasks } from './assigned-tasks'

/** What agents want from the person in one project, read from the harness. */
export interface AgentAttention {
  questions: { id: string; text: string; at: number; taskId: string | null }[]
  reviews: { id: string; title: string; at: number; taskId: string | null }[]
}

export interface HomeServiceDependencies {
  db: Database.Database
  /** Every project; the service keeps the enabled ones. */
  getProjects(): WatchedProject[]
  getMeId(): string | null
  /** "Use AI agents" is on. */
  agentsOn(): boolean
  /** The harness's questions and reviews for a project with a folder, or null. */
  agentAttention(project: WatchedProject): AgentAttention | null
}

interface HomeTaskRow {
  id: string
  project_id: string
  title: string
  status: PlanningWorkItemStatus
  priority: PlanningPriority
  target_date: string | null
  start_date: string | null
  assignee_id: string | null
  milestone_id: string | null
  estimate: number | null
  created_at: number
  updated_at: number
  linked_harness_task_id: string | null
  show_from: string | null
  someday: number
}

/**
 * Home's lists as filters (P5.7), through the one `matchesFilter` every view
 * and the automation API use. Today: overdue, due today, in progress or shown
 * from today, assigned to Me or to nobody. Upcoming: due in the next seven
 * days and assigned to Me. Both leave out hidden tasks (N1.1a): in Someday,
 * or shown from a later day.
 */
export const HOME_TODAY_FILTERS: readonly TaskFilter[] = [
  {
    match: 'any',
    conditions: [
      { field: 'due', op: 'is', value: 'overdue' },
      { field: 'due', op: 'is', value: 'today' },
      { field: 'status', op: 'is', value: ['active'] },
      { field: 'showFrom', op: 'is', value: 'today' }
    ]
  },
  { match: 'all', conditions: [{ field: 'assignee', op: 'is', value: ['me', 'nobody'] }] },
  { match: 'all', conditions: [{ field: 'showFrom', op: 'is', value: 'shown' }] }
]

export const HOME_UPCOMING_FILTER: TaskFilter = {
  match: 'all',
  conditions: [
    { field: 'assignee', op: 'is', value: ['me'] },
    { field: 'due', op: 'is', value: 'next7Days' },
    { field: 'showFrom', op: 'is', value: 'shown' }
  ]
}

/** Only the columns Home's filters read; the rest are empty. */
function filterable(row: HomeTaskRow): FilterableTask {
  return {
    id: row.id,
    title: row.title,
    description: '',
    status: row.status,
    priority: row.priority,
    labels: [],
    acceptanceCriteria: [],
    checkedCriteria: [],
    milestoneId: row.milestone_id,
    targetDate: row.target_date,
    startDate: row.start_date,
    assigneeId: row.assignee_id,
    estimate: row.estimate,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    showFrom: row.show_from,
    someday: Boolean(row.someday)
  }
}

const PRIORITY_ORDER: Record<PlanningPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3
}

/** How many days Upcoming covers, after today. */
export const UPCOMING_DAYS = 7

/**
 * Home's cross-project queries (P5.6): one SQL query each across the enabled
 * projects, rather than one call per project from the renderer.
 */
export class HomeService {
  constructor(private readonly deps: HomeServiceDependencies) {}

  private enabledProjects(): WatchedProject[] {
    return this.deps.getProjects().filter((project) => project.enabled)
  }

  /**
   * Today: overdue, due today, in progress and shown from today, assigned to Me, or to nobody.
   * Upcoming: due in the next seven days and assigned to Me (an unassigned
   * task is not counted as mine there). Done, archived and deleted tasks are
   * left out. `today` is the renderer's local date, so Home and its clock agree.
   */
  getMyWork({ today }: { today: string }): MyWork {
    if (!isIsoDate(today)) throw new Error('today must use YYYY-MM-DD')
    const projects = this.enabledProjects()
    if (projects.length === 0) return { today: [], upcoming: [] }
    const byId = new Map(projects.map((project) => [project.id, project]))
    const context = { today, meId: this.deps.getMeId() }
    // SQL narrows to open work that could be in either list; the filters decide.
    const rows = this.deps.db
      .prepare(
        `SELECT id, project_id, title, status, priority, target_date, start_date, assignee_id,
                milestone_id, estimate, created_at, updated_at, linked_harness_task_id,
                show_from, someday
         FROM planning_work_items
         WHERE project_id IN (${projects.map(() => '?').join(', ')})
           AND archived_at IS NULL AND deleted_at IS NULL AND status <> 'done' AND someday = 0
           AND (status = 'active' OR (target_date IS NOT NULL AND target_date <= ?)
                OR show_from = ?)`
      )
      .all(
        ...projects.map((project) => project.id),
        shiftIsoDate(today, UPCOMING_DAYS),
        today
      ) as HomeTaskRow[]

    const todayTasks: HomeTask[] = []
    const upcoming = new Map<string, HomeTask[]>()
    for (const row of rows) {
      const candidate = filterable(row)
      const task = toHomeTask(row, byId.get(row.project_id)!)
      const due = row.target_date
      if (HOME_TODAY_FILTERS.every((filter) => matchesFilter(candidate, filter, context))) {
        const reason =
          due !== null && due < today
            ? 'overdue'
            : due === today
              ? 'today'
              : isNewToday(candidate, today)
                ? 'new-today'
                : 'in-progress'
        todayTasks.push({ ...task, reason })
      } else if (due !== null && matchesFilter(candidate, HOME_UPCOMING_FILTER, context)) {
        upcoming.set(due, [...(upcoming.get(due) ?? []), task])
      }
    }
    const reasonOrder = { overdue: 0, today: 1, 'new-today': 2, 'in-progress': 3 }
    todayTasks.sort(
      (a, b) =>
        reasonOrder[a.reason!] - reasonOrder[b.reason!] ||
        (a.targetDate ?? '').localeCompare(b.targetDate ?? '') ||
        PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
        a.title.localeCompare(b.title)
    )
    const days: HomeDay[] = [...upcoming.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, tasks]) => ({
        date,
        tasks: tasks.sort(
          (a, b) =>
            PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
            a.title.localeCompare(b.title)
        )
      }))
    return { today: todayTasks, upcoming: days }
  }

  /**
   * My work (R3.1): every live task assigned to one person across the enabled
   * projects, in one query (`assigned-tasks.ts`).
   */
  getAssignedTasks(query: AssignedTasksQuery): AssignedTask[] {
    if (!isIsoDate(query.today)) throw new Error('today must use YYYY-MM-DD')
    return queryAssignedTasks(this.deps.db, this.enabledProjects(), query, this.deps.getMeId())
  }

  /** Workload (R3.2): every unfinished task that can count up to `through`, in one query. */
  getWorkloadTasks(query: WorkloadTasksQuery): AssignedTask[] {
    if (!isIsoDate(query.through)) throw new Error('through must use YYYY-MM-DD')
    return queryWorkloadTasks(this.deps.db, this.enabledProjects(), query)
  }

  /** Blocked tasks, and, while agents are on, agent questions and reviews waiting. */
  getNeedsYou(): NeedsYouEntry[] {
    const projects = this.enabledProjects()
    if (projects.length === 0) return []
    const rows = this.deps.db
      .prepare(
        `SELECT id, project_id, title FROM planning_work_items
         WHERE project_id IN (${projects.map(() => '?').join(', ')})
           AND archived_at IS NULL AND deleted_at IS NULL AND status = 'blocked'
         ORDER BY updated_at DESC`
      )
      .all(...projects.map((project) => project.id)) as {
      id: string
      project_id: string
      title: string
    }[]
    const entries: NeedsYouEntry[] = rows.map((row) => ({
      key: `blocked:${row.id}`,
      kind: 'blocked',
      projectId: row.project_id,
      title: row.title,
      taskId: row.id
    }))
    if (!this.deps.agentsOn()) return entries
    for (const project of projects) {
      const attention = this.deps.agentAttention(project)
      if (!attention) continue
      for (const question of attention.questions) {
        entries.push({
          key: `question:${project.id}:${question.id}`,
          kind: 'question',
          projectId: project.id,
          title: question.text,
          taskId: question.taskId
        })
      }
      for (const review of attention.reviews) {
        entries.push({
          key: `review:${project.id}:${review.id}`,
          kind: 'review',
          projectId: project.id,
          title: review.title,
          taskId: review.taskId
        })
      }
    }
    return entries
  }
}

function toHomeTask(row: HomeTaskRow, project: WatchedProject): HomeTask {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: project.name,
    projectColor: project.color,
    title: row.title,
    status: row.status,
    priority: row.priority,
    targetDate: row.target_date,
    assigneeId: row.assignee_id,
    linked: row.linked_harness_task_id !== null
  }
}
