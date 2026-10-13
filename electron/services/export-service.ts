import type {
  CalendarExportOptions,
  PlanningWorkItem,
  ShareReportOptions,
  TaskCsvExportRequest,
  WatchedProject
} from '@shared/nexus-api'
import { buildCalendarFile } from '@shared/export/calendar-ics'
import { buildShareReport, normalizeShareReportOptions } from '@shared/export/share-report'
import { allTaskCsvColumns, isTaskCsvColumn, tasksToCsv } from '@shared/export/task-csv'
import { fieldIdOf } from '@shared/planning/list'
import type { PlanningService } from './planning-service'
import type { ReportService } from './report-service'
import { PeopleRepository } from './database/people-repository'
import { renderShareMarkdown } from './share-report-markdown'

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
  const fields = planning.listFields(project.id)
  const known = new Set(fields.map((field) => field.id))
  const columns = Array.isArray(request?.columns)
    ? [
        ...new Set(
          request.columns
            .filter(isTaskCsvColumn)
            // A column for a field the project no longer has is left out.
            .filter((column) => {
              const fieldId = fieldIdOf(column)
              return fieldId === null || known.has(fieldId)
            })
        )
      ]
    : allTaskCsvColumns(fields)
  if (columns.length === 0) throw new Error('Choose at least one column to export')

  const people = peopleNames(planning)
  const milestones = new Map(
    planning.listMilestones(project.id).map((milestone) => [milestone.id, milestone.name])
  )
  const comments = planning.commentCounts(project.id)
  const text = tasksToCsv(tasks, columns, {
    personName: (id) => people.get(id) ?? null,
    milestoneName: (id) => milestones.get(id) ?? null,
    commentCount: (id) => comments[id] ?? 0,
    estimateUnit: project.estimateUnit ?? 'points',
    fields
  })
  return { text, taskCount: tasks.length }
}

function peopleNames(planning: PlanningService): Map<string, string> {
  return new Map(
    new PeopleRepository(planning.database).list(true).map((person) => [person.id, person.name])
  )
}

/**
 * Due dates as a calendar file (R4.1, D37) for "Export to calendar file…"
 * and `GET /export?format=ics`: one builder over `buildCalendarFile`.
 */
export function buildProjectCalendarFile(
  planning: PlanningService,
  project: WatchedProject,
  options: CalendarExportOptions = {},
  now = Date.now()
): { text: string; eventCount: number } {
  const people = peopleNames(planning)
  return buildCalendarFile({
    project,
    tasks: planning.listWorkItems(project.id),
    milestones: planning.listMilestones(project.id),
    personName: (id) => people.get(id) ?? null,
    options: { includeFinished: options?.includeFinished === true },
    now
  })
}

/**
 * The project as one web page (R4.1, D37) for "Share as a web page…" and
 * `GET /export?format=html`. The key numbers are the Overview's own (the
 * last 30 days); Library files are never included.
 */
export function buildProjectShareReport(
  planning: PlanningService,
  reports: ReportService,
  project: WatchedProject,
  options: ShareReportOptions = {},
  now = Date.now()
): string {
  const resolved = normalizeShareReportOptions(options)
  const people = peopleNames(planning)
  return buildShareReport({
    project,
    keyNumbers: reports.getReport(project, '30d', now).keyNumbers,
    tasks: planning.listWorkItems(project.id),
    milestones: planning.listMilestones(project.id),
    decisions: resolved.decisions ? planning.listDecisions(project.id) : [],
    personName: (id) => people.get(id) ?? null,
    options: resolved,
    now,
    renderMarkdown: renderShareMarkdown
  })
}
