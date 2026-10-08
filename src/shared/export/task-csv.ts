import type { EstimateUnit, PlanningWorkItem, PlanningWorkItemStatus } from '../nexus-api'
import { LIST_COLUMN_IDS, LIST_COLUMN_LABELS, type ListColumnId } from '../planning/list'
import { taskPriorityLabel, taskStatusLabel } from '../task-labels'

/**
 * Tasks as CSV (P6.1): the current List view (its rows, in order, and its
 * visible columns) or every task. RFC 4180 (every field that needs it
 * quoted, quotes doubled, CRLF between records) and UTF-8 with a BOM, so
 * Excel opens accents correctly. The one writer: the app, "Export all
 * tasks" and `GET /export?format=csv` all call it. Its Checklist and Labels
 * read back in through the CSV import.
 */

/** Every column the export knows: the List's, plus the description after the title. */
export type TaskCsvColumn = ListColumnId | 'description'

export const TASK_CSV_COLUMNS: readonly TaskCsvColumn[] = [
  'title',
  'description',
  ...LIST_COLUMN_IDS.filter((id) => id !== 'title')
]

export const TASK_CSV_LABELS: Record<TaskCsvColumn, string> = {
  ...LIST_COLUMN_LABELS,
  description: 'Description'
}

export function isTaskCsvColumn(value: unknown): value is TaskCsvColumn {
  return (TASK_CSV_COLUMNS as readonly unknown[]).includes(value)
}

export interface TaskCsvContext {
  personName: (personId: string) => string | null
  milestoneName: (milestoneId: string) => string | null
  commentCount: (taskId: string) => number
  projectedStatus?: (task: PlanningWorkItem) => PlanningWorkItemStatus
  estimateUnit: EstimateUnit
}

const UTF8_BOM = '\ufeff'

/** A moment as local `YYYY-MM-DD HH:mm`, which Excel reads as a date and time. */
function moment(value: number): string {
  const date = new Date(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** One task's value in one column, as the export and the printed List write it. */
export function taskCellText(
  task: PlanningWorkItem,
  column: TaskCsvColumn,
  context: TaskCsvContext
): string {
  switch (column) {
    case 'title':
      return task.title
    case 'description':
      return task.description
    case 'status':
      return taskStatusLabel(context.projectedStatus?.(task) ?? task.status)
    case 'priority':
      return taskPriorityLabel(task.priority)
    case 'assignee':
      return task.assigneeId ? (context.personName(task.assigneeId) ?? '') : ''
    case 'start':
      return task.startDate ?? ''
    case 'due':
      return task.targetDate ?? ''
    case 'estimate':
      return task.estimate === null ? '' : String(task.estimate)
    case 'milestone':
      return task.milestoneId ? (context.milestoneName(task.milestoneId) ?? '') : ''
    case 'labels':
      return task.labels.join('; ')
    case 'checklist':
      return task.acceptanceCriteria
        .map((text) => `${task.checkedCriteria.includes(text) ? '[x]' : '[ ]'} ${text}`)
        .join('\n')
    case 'comments':
      return String(context.commentCount(task.id))
    case 'updated':
      return moment(task.updatedAt)
    case 'created':
      return moment(task.createdAt)
  }
}

/**
 * One field, quoted when it holds a comma, semicolon, quote or line break
 * (RFC 4180). Text that a spreadsheet would run as a formula (`=`, `+`, `-`,
 * `@` at the start) gets a leading apostrophe, so opening an export never
 * runs anything.
 */
export function csvField(value: string): string {
  let text = value
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text)) text = `'${text}`
  return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function csvRecord(values: string[]): string {
  return values.map(csvField).join(',')
}

/** The file's text: BOM, header, then a record per task, each line ending in CRLF. */
export function tasksToCsv(
  tasks: readonly PlanningWorkItem[],
  columns: readonly TaskCsvColumn[],
  context: TaskCsvContext
): string {
  const header = csvRecord(
    columns.map((column) =>
      column === 'estimate'
        ? `${TASK_CSV_LABELS.estimate} (${context.estimateUnit})`
        : TASK_CSV_LABELS[column]
    )
  )
  const records = tasks.map((task) =>
    csvRecord(columns.map((column) => taskCellText(task, column, context)))
  )
  return `${UTF8_BOM}${[header, ...records].join('\r\n')}\r\n`
}
