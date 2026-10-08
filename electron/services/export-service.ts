import type { PlanningWorkItem, TaskCsvExportRequest, WatchedProject } from '@shared/nexus-api'
import { isTaskCsvColumn, tasksToCsv, TASK_CSV_COLUMNS } from '@shared/export/task-csv'
import type { PlanningService } from './planning-service'
import { PeopleRepository } from './database/people-repository'

/**
 * Tasks as CSV (P6.1) for the List's "Export to CSV…", "Export all tasks"
 * and `GET /export?format=csv`: one builder over `tasksToCsv`, so every
 * surface writes the same file. Main resolves names itself; the renderer
 * sends only ids and column names.
 */
export function buildTasksCsv(
  planning: PlanningService,
  project: WatchedProject,
  request: TaskCsvExportRequest = {}
): { text: string; taskCount: number } {
  const live = planning.listWorkItems(project.id)
  let tasks: PlanningWorkItem[]
  if (Array.isArray(request?.taskIds)) {
    const byId = new Map(live.map((task) => [task.id, task]))
    tasks = request.taskIds.flatMap((id) => {
      const task = typeof id === 'string' ? byId.get(id) : undefined
      return task ? [task] : []
    })
  } else {
    tasks = [...live].sort((a, b) => a.createdAt - b.createdAt)
  }
  const columns = Array.isArray(request?.columns)
    ? [...new Set(request.columns.filter(isTaskCsvColumn))]
    : [...TASK_CSV_COLUMNS]
  if (columns.length === 0) throw new Error('Choose at least one column to export')

  const people = new Map(
    new PeopleRepository(planning.database).list(true).map((person) => [person.id, person.name])
  )
  const milestones = new Map(
    planning.listMilestones(project.id).map((milestone) => [milestone.id, milestone.name])
  )
  const comments = planning.commentCounts(project.id)
  const text = tasksToCsv(tasks, columns, {
    personName: (id) => people.get(id) ?? null,
    milestoneName: (id) => milestones.get(id) ?? null,
    commentCount: (id) => comments[id] ?? 0,
    estimateUnit: project.estimateUnit ?? 'points'
  })
  return { text, taskCount: tasks.length }
}
