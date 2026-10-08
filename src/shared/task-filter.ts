import type { PlanningPriority, PlanningWorkItem, PlanningWorkItemStatus } from './nexus-api'
import { isIsoDate, isoWeekday, shiftIsoDate, toIsoDate } from './dates'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabel, taskStatusLabel } from './task-labels'

/**
 * One filter model for every task view and the automation API (P5.7): a list
 * of conditions, all or any of which a task must meet. `matchesFilter` is the
 * only implementation: the Board, List, Calendar, Timeline, Home and
 * `GET /work-items?filter=` all call it, so a filter means the same thing
 * everywhere. `FIELD_SPECS` is the one description of the fields, their
 * operators and values; validation, the chips' words and the FilterBuilder
 * all read it.
 */

export type TaskFilterField =
  | 'text'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'labels'
  | 'milestone'
  | 'goal'
  | 'due'
  | 'start'
  | 'estimate'
  | 'checklist'
  | 'hasComments'
  | 'recurring'
  | 'created'
  | 'updated'

export type TaskFilterOp =
  | 'contains'
  | 'notContains'
  | 'is'
  | 'isNot'
  | 'hasAny'
  | 'hasAll'
  | 'hasNone'
  | 'before'
  | 'after'
  | 'equals'
  | 'lessThan'
  | 'greaterThan'

export type TaskFilterValue = string | number | boolean | string[]

export interface TaskFilterCondition {
  field: TaskFilterField
  op: TaskFilterOp
  value: TaskFilterValue
}

export interface TaskFilter {
  match: 'all' | 'any'
  conditions: TaskFilterCondition[]
}

export const EMPTY_TASK_FILTER: TaskFilter = { match: 'all', conditions: [] }

/** Relative date values. `next7Days` is the seven days after today, as Home's Upcoming. */
export type RelativeDate =
  'today' | 'overdue' | 'thisWeek' | 'next7Days' | 'last7Days' | 'none' | 'any'

/** Special values in an assignee list. */
export const ASSIGNEE_ME = 'me'
export const ASSIGNEE_NOBODY = 'nobody'
/** Special value in a milestone or goal list. */
export const NO_RECORD = 'none'

/** What kind of value an operator takes: the FilterBuilder shows the matching editor. */
export type FilterValueKind =
  | 'text'
  | 'statuses'
  | 'priorities'
  | 'people'
  | 'labels'
  | 'milestones'
  | 'goals'
  | 'relativeDate'
  | 'date'
  | 'number'
  | 'estimatePresence'
  | 'checklist'
  | 'boolean'

export interface FilterOpSpec {
  op: TaskFilterOp
  label: string
  kind: FilterValueKind
  /** For `relativeDate`: the values this field offers. */
  relative?: readonly RelativeDate[]
}

export interface FilterFieldSpec {
  field: TaskFilterField
  label: string
  ops: readonly FilterOpSpec[]
}

const DUE_RELATIVE: readonly RelativeDate[] = [
  'today',
  'overdue',
  'thisWeek',
  'next7Days',
  'none',
  'any'
]
const RECORDED_RELATIVE: readonly RelativeDate[] = ['today', 'thisWeek', 'last7Days']

const dateOps = (relative: readonly RelativeDate[]): FilterOpSpec[] => [
  { op: 'is', label: 'is', kind: 'relativeDate', relative },
  { op: 'before', label: 'is before', kind: 'date' },
  { op: 'after', label: 'is after', kind: 'date' }
]

export const FIELD_SPECS: readonly FilterFieldSpec[] = [
  {
    field: 'text',
    label: 'Text',
    ops: [
      { op: 'contains', label: 'contains', kind: 'text' },
      { op: 'notContains', label: 'does not contain', kind: 'text' }
    ]
  },
  {
    field: 'status',
    label: 'Status',
    ops: [
      { op: 'is', label: 'is', kind: 'statuses' },
      { op: 'isNot', label: 'is not', kind: 'statuses' }
    ]
  },
  {
    field: 'priority',
    label: 'Priority',
    ops: [
      { op: 'is', label: 'is', kind: 'priorities' },
      { op: 'isNot', label: 'is not', kind: 'priorities' }
    ]
  },
  {
    field: 'assignee',
    label: 'Assignee',
    ops: [
      { op: 'is', label: 'is', kind: 'people' },
      { op: 'isNot', label: 'is not', kind: 'people' }
    ]
  },
  {
    field: 'labels',
    label: 'Labels',
    ops: [
      { op: 'hasAny', label: 'include any of', kind: 'labels' },
      { op: 'hasAll', label: 'include all of', kind: 'labels' },
      { op: 'hasNone', label: 'include none of', kind: 'labels' }
    ]
  },
  {
    field: 'milestone',
    label: 'Milestone',
    ops: [
      { op: 'is', label: 'is', kind: 'milestones' },
      { op: 'isNot', label: 'is not', kind: 'milestones' }
    ]
  },
  {
    field: 'goal',
    label: 'Goal',
    ops: [
      { op: 'is', label: 'is', kind: 'goals' },
      { op: 'isNot', label: 'is not', kind: 'goals' }
    ]
  },
  { field: 'due', label: 'Due', ops: dateOps(DUE_RELATIVE) },
  { field: 'start', label: 'Start', ops: dateOps(DUE_RELATIVE) },
  {
    field: 'estimate',
    label: 'Estimate',
    ops: [
      { op: 'is', label: 'is', kind: 'estimatePresence' },
      { op: 'equals', label: 'equals', kind: 'number' },
      { op: 'lessThan', label: 'is less than', kind: 'number' },
      { op: 'greaterThan', label: 'is more than', kind: 'number' }
    ]
  },
  { field: 'checklist', label: 'Checklist', ops: [{ op: 'is', label: 'is', kind: 'checklist' }] },
  {
    field: 'hasComments',
    label: 'Has comments',
    ops: [{ op: 'is', label: 'is', kind: 'boolean' }]
  },
  { field: 'recurring', label: 'Repeats', ops: [{ op: 'is', label: 'is', kind: 'boolean' }] },
  { field: 'created', label: 'Created', ops: dateOps(RECORDED_RELATIVE) },
  { field: 'updated', label: 'Updated', ops: dateOps(RECORDED_RELATIVE) }
]

export const RELATIVE_DATE_LABELS: Record<RelativeDate, string> = {
  today: 'today',
  overdue: 'overdue',
  thisWeek: 'this week',
  next7Days: 'in the next 7 days',
  last7Days: 'in the last 7 days',
  none: 'not set',
  any: 'set'
}

export const CHECKLIST_VALUES = ['complete', 'incomplete'] as const
export const ESTIMATE_PRESENCE = ['set', 'empty'] as const

export function fieldSpec(field: TaskFilterField): FilterFieldSpec | undefined {
  return FIELD_SPECS.find((spec) => spec.field === field)
}

export function opSpec(field: TaskFilterField, op: TaskFilterOp): FilterOpSpec | undefined {
  return fieldSpec(field)?.ops.find((spec) => spec.op === op)
}

/** The fields a task needs for filtering; `recurring` comes from the repeat table. */
export type FilterableTask = Pick<
  PlanningWorkItem,
  | 'id'
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'labels'
  | 'acceptanceCriteria'
  | 'checkedCriteria'
  | 'milestoneId'
  | 'targetDate'
  | 'startDate'
  | 'assigneeId'
  | 'estimate'
  | 'createdAt'
  | 'updatedAt'
> & { recurring?: boolean }

export interface TaskFilterContext {
  /** Local today, `YYYY-MM-DD`. */
  today: string
  /** Me's person id, for "assignee is me"; null when there is no Me. */
  meId: string | null
  /** The status the views show (an agent run can move it ahead of the stored one). */
  projectedStatus?: (task: FilterableTask) => PlanningWorkItemStatus
  /** The goal a task is under (through its milestone). */
  goalIdForTask?: (task: FilterableTask) => string | null
  /** Comments on a task. */
  commentCount?: (task: FilterableTask) => number
}

/** Whether `task` meets `filter`. The one implementation (see the file comment). */
export function matchesFilter(
  task: FilterableTask,
  filter: TaskFilter,
  ctx: TaskFilterContext
): boolean {
  if (filter.conditions.length === 0) return true
  const test = (condition: TaskFilterCondition) => matchesCondition(task, condition, ctx)
  return filter.match === 'any' ? filter.conditions.some(test) : filter.conditions.every(test)
}

/** Weeks run Monday to Sunday (ISO 8601), as the List's due groups do. */
function weekStartOf(date: string): string {
  return shiftIsoDate(date, -((isoWeekday(date) + 6) % 7))
}

function matchesDate(
  date: string | null,
  op: TaskFilterOp,
  value: TaskFilterValue,
  ctx: TaskFilterContext,
  done: boolean
): boolean {
  if (op === 'before') return date !== null && date < String(value)
  if (op === 'after') return date !== null && date > String(value)
  const today = ctx.today
  switch (value as RelativeDate) {
    case 'none':
      return date === null
    case 'any':
      return date !== null
    case 'today':
      return date === today
    case 'overdue':
      return date !== null && date < today && !done
    case 'thisWeek': {
      if (date === null) return false
      const start = weekStartOf(today)
      return date >= start && date <= shiftIsoDate(start, 6)
    }
    case 'next7Days':
      return date !== null && date > today && date <= shiftIsoDate(today, 7)
    case 'last7Days':
      return date !== null && date <= today && date > shiftIsoDate(today, -7)
    default:
      return false
  }
}

function inList(
  actual: string | null,
  values: string[],
  noneValue: string,
  op: TaskFilterOp
): boolean {
  const found = values.some((value) => (value === noneValue ? actual === null : value === actual))
  return op === 'isNot' ? !found : found
}

function matchesCondition(
  task: FilterableTask,
  condition: TaskFilterCondition,
  ctx: TaskFilterContext
): boolean {
  const { op, value } = condition
  const status = ctx.projectedStatus ? ctx.projectedStatus(task) : task.status
  const list = Array.isArray(value) ? value : []
  switch (condition.field) {
    case 'text': {
      const needle = String(value).trim().toLowerCase()
      if (!needle) return true
      const found = [task.title, task.description, ...task.labels, ...task.acceptanceCriteria].some(
        (text) => text.toLowerCase().includes(needle)
      )
      return op === 'notContains' ? !found : found
    }
    case 'status':
      return inList(status, list, '', op)
    case 'priority':
      return inList(task.priority, list, '', op)
    case 'assignee': {
      const ids = list.map((entry) => (entry === ASSIGNEE_ME ? (ctx.meId ?? '\u0000no-me') : entry))
      return inList(task.assigneeId, ids, ASSIGNEE_NOBODY, op)
    }
    case 'labels': {
      if (op === 'hasAll') return list.every((label) => task.labels.includes(label))
      const any = list.some((label) => task.labels.includes(label))
      return op === 'hasNone' ? !any : any
    }
    case 'milestone':
      return inList(task.milestoneId, list, NO_RECORD, op)
    case 'goal':
      return inList(ctx.goalIdForTask ? ctx.goalIdForTask(task) : null, list, NO_RECORD, op)
    case 'due':
      return matchesDate(task.targetDate, op, value, ctx, status === 'done')
    case 'start':
      return matchesDate(task.startDate, op, value, ctx, status === 'done')
    case 'created':
      return matchesDate(toIsoDate(new Date(task.createdAt)), op, value, ctx, false)
    case 'updated':
      return matchesDate(toIsoDate(new Date(task.updatedAt)), op, value, ctx, false)
    case 'estimate': {
      const estimate = task.estimate
      if (op === 'is') return value === 'set' ? estimate !== null : estimate === null
      if (estimate === null) return false
      const n = Number(value)
      if (op === 'equals') return estimate === n
      if (op === 'lessThan') return estimate < n
      return estimate > n
    }
    case 'checklist': {
      const total = task.acceptanceCriteria.length
      if (total === 0) return false
      const complete = task.checkedCriteria.length >= total
      return value === 'complete' ? complete : !complete
    }
    case 'hasComments': {
      const has = (ctx.commentCount ? ctx.commentCount(task) : 0) > 0
      return has === value
    }
    case 'recurring':
      return Boolean(task.recurring) === value
    default:
      return false
  }
}

// ─── Validation ─────────────────────────────────────────────────────────────

const MAX_CONDITIONS = 30
const MAX_LIST = 100

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_LIST &&
    value.every((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 200)
  )
}

function checkValue(spec: FilterOpSpec, value: unknown): string | null {
  switch (spec.kind) {
    case 'text':
      return typeof value === 'string' && value.length <= 200
        ? null
        : 'a piece of text (up to 200 characters)'
    case 'statuses':
      return isStringList(value) &&
        value.length > 0 &&
        value.every((entry) => (TASK_STATUSES as readonly string[]).includes(entry))
        ? null
        : `a list of statuses from: ${TASK_STATUSES.join(', ')}`
    case 'priorities':
      return isStringList(value) &&
        value.length > 0 &&
        value.every((entry) => (TASK_PRIORITIES as readonly string[]).includes(entry))
        ? null
        : `a list of priorities from: ${TASK_PRIORITIES.join(', ')}`
    case 'people':
      return isStringList(value) && value.length > 0
        ? null
        : `a list of person ids, "${ASSIGNEE_ME}" or "${ASSIGNEE_NOBODY}"`
    case 'labels':
      return isStringList(value) && value.length > 0 ? null : 'a list of labels'
    case 'milestones':
      return isStringList(value) && value.length > 0
        ? null
        : `a list of milestone ids or "${NO_RECORD}"`
    case 'goals':
      return isStringList(value) && value.length > 0 ? null : `a list of goal ids or "${NO_RECORD}"`
    case 'relativeDate':
      return typeof value === 'string' && (spec.relative ?? []).includes(value as RelativeDate)
        ? null
        : `one of: ${(spec.relative ?? []).join(', ')}`
    case 'date':
      return isIsoDate(value) ? null : 'a date written YYYY-MM-DD'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'a number'
    case 'estimatePresence':
      return value === 'set' || value === 'empty' ? null : '"set" or "empty"'
    case 'checklist':
      return value === 'complete' || value === 'incomplete' ? null : '"complete" or "incomplete"'
    case 'boolean':
      return typeof value === 'boolean' ? null : 'true or false'
  }
}

/**
 * A filter from untrusted input (a saved view, `?filter=`), checked field by
 * field. Throws an Error whose message says, in plain words, what is wrong.
 */
export function parseTaskFilter(raw: unknown): TaskFilter {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('A filter must be an object: { match: "all" | "any", conditions: [...] }')
  const input = raw as { match?: unknown; conditions?: unknown }
  const match = input.match ?? 'all'
  if (match !== 'all' && match !== 'any')
    throw new Error('A filter\'s match must be "all" or "any"')
  const list = input.conditions ?? []
  if (!Array.isArray(list)) throw new Error("A filter's conditions must be a list")
  if (list.length > MAX_CONDITIONS)
    throw new Error(`A filter can have at most ${MAX_CONDITIONS} conditions`)
  const conditions = list.map((entry, index): TaskFilterCondition => {
    const where = `Filter condition ${index + 1}`
    if (!entry || typeof entry !== 'object')
      throw new Error(`${where} must be an object: { field, op, value }`)
    const { field, op, value } = entry as Record<string, unknown>
    const spec = fieldSpec(field as TaskFilterField)
    if (!spec)
      throw new Error(
        `${where}: unknown field "${String(field)}". Use one of: ${FIELD_SPECS.map((s) => s.field).join(', ')}`
      )
    const operator = spec.ops.find((candidate) => candidate.op === op)
    if (!operator)
      throw new Error(
        `${where}: "${spec.field}" can't use "${String(op)}". Use one of: ${spec.ops.map((s) => s.op).join(', ')}`
      )
    const problem = checkValue(operator, value)
    if (problem)
      throw new Error(`${where}: the value for "${spec.field} ${operator.op}" must be ${problem}`)
    return {
      field: spec.field,
      op: operator.op,
      value: Array.isArray(value) ? [...new Set(value as string[])] : (value as TaskFilterValue)
    }
  })
  return { match, conditions }
}

/** `parseTaskFilter` that falls back to no filter, for stored state the renderer reads. */
export function normalizeTaskFilter(raw: unknown): TaskFilter {
  try {
    return parseTaskFilter(raw)
  } catch {
    return EMPTY_TASK_FILTER
  }
}

// ─── Words ──────────────────────────────────────────────────────────────────

/** Names for ids, so a chip says "Assignee is Sam" rather than an id. */
export interface FilterNames {
  person?: (id: string) => string | undefined
  milestone?: (id: string) => string | undefined
  goal?: (id: string) => string | undefined
}

/** One value as words: a status, a priority, a person, "no milestone". */
export function describeValue(
  condition: Pick<TaskFilterCondition, 'field'>,
  value: string,
  names: FilterNames = {}
): string {
  switch (condition.field) {
    case 'status':
      return taskStatusLabel(value as PlanningWorkItemStatus)
    case 'priority':
      return taskPriorityLabel(value as PlanningPriority)
    case 'assignee':
      if (value === ASSIGNEE_ME) return 'me'
      if (value === ASSIGNEE_NOBODY) return 'nobody'
      return names.person?.(value) ?? 'someone removed'
    case 'milestone':
      return value === NO_RECORD
        ? 'no milestone'
        : (names.milestone?.(value) ?? 'a deleted milestone')
    case 'goal':
      return value === NO_RECORD ? 'no goal' : (names.goal?.(value) ?? 'a deleted goal')
    default:
      return value
  }
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? ''
  if (words.length === 2) return `${words[0]} or ${words[1]}`
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`
}

/** A condition as a chip's words: "Due is this week", "Priority is High or Critical". */
export function describeCondition(condition: TaskFilterCondition, names: FilterNames = {}): string {
  const spec = fieldSpec(condition.field)
  const operator = opSpec(condition.field, condition.op)
  if (!spec || !operator) return 'Unknown filter'
  const { value } = condition
  let words: string
  if (Array.isArray(value)) {
    const parts = value.map((entry) => describeValue(condition, entry, names))
    words = condition.op === 'hasAll' ? parts.join(' and ') : joinWords(parts)
  } else if (operator.kind === 'relativeDate') words = RELATIVE_DATE_LABELS[value as RelativeDate]
  else if (operator.kind === 'boolean') words = value ? 'yes' : 'no'
  else if (operator.kind === 'text') words = `"${String(value)}"`
  else words = String(value)
  return `${spec.label} ${operator.label} ${words}`
}

/** A sensible first value for a new condition, so a chip is valid as soon as it exists. */
export function defaultCondition(field: TaskFilterField): TaskFilterCondition {
  const spec = fieldSpec(field)!
  const operator = spec.ops[0]
  const value: TaskFilterValue = (() => {
    switch (operator.kind) {
      case 'text':
        return ''
      case 'statuses':
        return ['done']
      case 'priorities':
        return ['high']
      case 'people':
        return [ASSIGNEE_ME]
      case 'labels':
        return []
      case 'milestones':
      case 'goals':
        return [NO_RECORD]
      case 'relativeDate':
        return operator.relative![0]
      case 'date':
        return ''
      case 'number':
        return 1
      case 'estimatePresence':
        return 'set'
      case 'checklist':
        return 'incomplete'
      case 'boolean':
        return true
    }
  })()
  return { field, op: operator.op, value }
}

/** Whether a condition is complete enough to apply (an empty list or text is not yet). */
export function isConditionComplete(condition: TaskFilterCondition): boolean {
  const operator = opSpec(condition.field, condition.op)
  return (
    !!operator &&
    checkValue(operator, condition.value) === null &&
    !(operator.kind === 'text' && String(condition.value).trim() === '')
  )
}

/** The conditions that apply: incomplete ones (still being edited) are left out. */
export function effectiveFilter(filter: TaskFilter): TaskFilter {
  return { match: filter.match, conditions: filter.conditions.filter(isConditionComplete) }
}
