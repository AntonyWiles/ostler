import type Database from 'better-sqlite3'
import type {
  HomeDay,
  HomeTask,
  MyWork,
  NeedsYouEntry,
  PlanningPriority,
  PlanningWorkItemStatus,
  WatchedProject
} from '@shared/nexus-api'
import { isIsoDate, shiftIsoDate } from '@shared/dates'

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
  assignee_id: string | null
  linked_harness_task_id: string | null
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
   * Today: overdue, due today and in progress, assigned to Me, or to nobody.
   * Upcoming: due in the next seven days and assigned to Me (an unassigned
   * task is not counted as mine there). Done, archived and deleted tasks are
   * left out. `today` is the renderer's local date, so Home and its clock agree.
   */
  getMyWork({ today }: { today: string }): MyWork {
    if (!isIsoDate(today)) throw new Error('today must use YYYY-MM-DD')
    const projects = this.enabledProjects()
    if (projects.length === 0) return { today: [], upcoming: [] }
    const byId = new Map(projects.map((project) => [project.id, project]))
    const me = this.deps.getMeId()
    const last = shiftIsoDate(today, UPCOMING_DAYS)
    const rows = this.deps.db
      .prepare(
        `SELECT id, project_id, title, status, priority, target_date, assignee_id,
                linked_harness_task_id
         FROM planning_work_items
         WHERE project_id IN (${projects.map(() => '?').join(', ')})
           AND archived_at IS NULL AND deleted_at IS NULL AND status <> 'done'
           AND (assignee_id IS NULL OR assignee_id = ?)
           AND (status = 'active' OR (target_date IS NOT NULL AND target_date <= ?))`
      )
      .all(...projects.map((project) => project.id), me ?? '', last) as HomeTaskRow[]

    const todayTasks: HomeTask[] = []
    const upcoming = new Map<string, HomeTask[]>()
    for (const row of rows) {
      const task = toHomeTask(row, byId.get(row.project_id)!)
      const due = row.target_date
      if (due !== null && due < today) todayTasks.push({ ...task, reason: 'overdue' })
      else if (due === today) todayTasks.push({ ...task, reason: 'today' })
      else if (row.status === 'active') todayTasks.push({ ...task, reason: 'in-progress' })
      else if (due !== null && me !== null && row.assignee_id === me) {
        upcoming.set(due, [...(upcoming.get(due) ?? []), task])
      }
    }
    const reasonOrder = { overdue: 0, today: 1, 'in-progress': 2 }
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
