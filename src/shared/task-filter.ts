import type {
  PlanningColumnSettings,
  PlanningFieldDefinition,
  PlanningFieldType,
  PlanningPriority,
  PlanningWorkItem,
  PlanningWorkItemStatus
} from './ostler-api'
import { isIsoDate, isoWeekday, shiftIsoDate, toIsoDate } from './dates'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabel, taskStatusLabel } from './task-labels'
import { t } from './i18n'
import { columnIdOfKey, customColumns } from './board-columns'
import { ITERATION_CURRENT } from './planning/iterations'
import { PLANNING_RESOLUTIONS } from './ostler-api/planning-types'
import { isHiddenNow } from './planning/show-from'
import { contactRoleLabel, isTaskContactRole } from './contacts'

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
  /** The iteration a task is in (R6.1): ids, "none", or "current". */
  | 'iteration'
  /** The task's type (N2.7a): type ids or "none". */
  | 'type'
  /** The workstream a task is in: sub-project ids or "none". */
  | 'subproject'
  | 'due'
  | 'start'
  | 'estimate'
  | 'checklist'
  | 'hasComments'
  | 'recurring'
  /** How a closed task ended (N1.2): "wont-do". For the Archive and `?scope=archived`. */
  | 'resolution'
  /**
   * The show-from date (N1.1a): "hidden" or "shown" (through `isHiddenNow`,
   * so a Someday task is hidden too), "today", "none", "any", before or after.
   */
  | 'showFrom'
  /** In Someday (N1.1a): true or false. */
  | 'someday'
  /** Waiting in To triage (N4.3a): true or false. */
  | 'inTriage'
  /** An idea's scores (N1.1b): set or empty, equals, less than, greater than. */
  | 'impact'
  | 'effort'
  | 'created'
  | 'updated'
  /**
   * The contacts a task names (N6.5): each value is a contact id (in any
   * role) or `<contact id>:<role>` (in that role).
   */
  | 'contact'
  /** A project's custom field (R2.2): the condition's `fieldId` says which. */
  | 'custom'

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
  | 'between'
  | 'isEmpty'

export type TaskFilterValue = string | number | boolean | string[] | number[]

export interface TaskFilterCondition {
  field: TaskFilterField
  op: TaskFilterOp
  value: TaskFilterValue
  /** For `field: 'custom'`: the custom field's id. */
  fieldId?: string
}

export interface TaskFilter {
  match: 'all' | 'any'
  conditions: TaskFilterCondition[]
}

export const EMPTY_TASK_FILTER: TaskFilter = { match: 'all', conditions: [] }

/** Relative date values. `next7Days` is the seven days after today, as Home's Upcoming. */
export type RelativeDate =
  | 'today'
  | 'overdue'
  | 'thisWeek'
  | 'next7Days'
  | 'last7Days'
  | 'none'
  | 'any'
  /** Show from only (N1.1a): hidden today, by `isHiddenNow`. */
  | 'hidden'
  /** Show from only (N1.1a): not hidden today. */
  | 'shown'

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
  /** Iteration ids, "none" or "current" (R6.1). */
  | 'iterations'
  /** Task type ids or "none" (N2.7a). */
  | 'types'
  /** Sub-project ids or "none". */
  | 'subprojects'
  | 'relativeDate'
  | 'date'
  | 'number'
  | 'estimatePresence'
  | 'checklist'
  | 'boolean'
  /** Two numbers, low and high, both included. */
  | 'numberRange'
  /** "empty" or "set". */
  | 'presence'
  /** A custom Choice or Choices field's option ids. */
  | 'options'
  /** A resolution (N1.2): "wont-do". */
  | 'resolution'
  /** Contact ids, each alone or with `:<role>` (N6.5). */
  | 'contacts'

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
const SHOW_FROM_RELATIVE: readonly RelativeDate[] = ['hidden', 'shown', 'today', 'none', 'any']

const dateOps = (relative: readonly RelativeDate[]): FilterOpSpec[] => [
  { op: 'is', label: 'is', kind: 'relativeDate', relative },
  { op: 'before', label: t('tasks:taskFilter.before'), kind: 'date' },
  { op: 'after', label: t('tasks:taskFilter.after'), kind: 'date' }
]

export const FIELD_SPECS: readonly FilterFieldSpec[] = [
  {
    field: 'text',
    get label() {
      return t('tasks:taskFilter.text')
    },
    ops: [
      { op: 'contains', label: 'contains', kind: 'text' },
      {
        op: 'notContains',
        get label() {
          return t('tasks:taskFilter.doesNotContain')
        },
        kind: 'text'
      }
    ]
  },
  {
    field: 'status',
    get label() {
      return t('tasks:taskFilter.status')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'statuses' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'statuses'
      }
    ]
  },
  {
    field: 'priority',
    get label() {
      return t('tasks:taskFilter.priority')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'priorities' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'priorities'
      }
    ]
  },
  {
    field: 'assignee',
    get label() {
      return t('tasks:taskFilter.assignee')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'people' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'people'
      }
    ]
  },
  {
    field: 'labels',
    get label() {
      return t('tasks:taskFilter.labels')
    },
    ops: [
      {
        op: 'hasAny',
        get label() {
          return t('tasks:taskFilter.includeAny')
        },
        kind: 'labels'
      },
      {
        op: 'hasAll',
        get label() {
          return t('tasks:taskFilter.includeAll')
        },
        kind: 'labels'
      },
      {
        op: 'hasNone',
        get label() {
          return t('tasks:taskFilter.includeNone')
        },
        kind: 'labels'
      }
    ]
  },
  {
    field: 'milestone',
    get label() {
      return t('tasks:taskFilter.milestone')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'milestones' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'milestones'
      }
    ]
  },
  {
    field: 'goal',
    get label() {
      return t('tasks:taskFilter.goal')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'goals' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'goals'
      }
    ]
  },
  {
    field: 'iteration',
    get label() {
      return t('tasks:taskFilter.iteration')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'iterations' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'iterations'
      }
    ]
  },
  {
    field: 'type',
    get label() {
      return t('tasks:taskFilter.type')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'types' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'types'
      }
    ]
  },
  {
    field: 'subproject',
    get label() {
      return t('tasks:taskFilter.subproject')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'subprojects' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'subprojects'
      }
    ]
  },
  {
    field: 'contact',
    get label() {
      return t('tasks:taskFilter.contact')
    },
    ops: [
      {
        op: 'hasAny',
        get label() {
          return t('tasks:taskFilter.contactIncludes')
        },
        kind: 'contacts'
      },
      {
        op: 'hasNone',
        get label() {
          return t('tasks:taskFilter.contactExcludes')
        },
        kind: 'contacts'
      }
    ]
  },
  {
    field: 'due',
    get label() {
      return t('tasks:taskFilter.due')
    },
    ops: dateOps(DUE_RELATIVE)
  },
  {
    field: 'start',
    get label() {
      return t('tasks:taskFilter.start')
    },
    ops: dateOps(DUE_RELATIVE)
  },
  {
    field: 'estimate',
    get label() {
      return t('tasks:taskFilter.estimate')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'estimatePresence' },
      { op: 'equals', label: 'equals', kind: 'number' },
      {
        op: 'lessThan',
        get label() {
          return t('tasks:taskFilter.lessThan')
        },
        kind: 'number'
      },
      {
        op: 'greaterThan',
        get label() {
          return t('tasks:taskFilter.moreThan')
        },
        kind: 'number'
      }
    ]
  },
  {
    field: 'checklist',
    get label() {
      return t('tasks:taskFilter.checklist')
    },
    ops: [{ op: 'is', label: 'is', kind: 'checklist' }]
  },
  {
    field: 'hasComments',
    get label() {
      return t('tasks:taskFilter.hasComments')
    },
    ops: [{ op: 'is', label: 'is', kind: 'boolean' }]
  },
  {
    field: 'recurring',
    get label() {
      return t('tasks:taskFilter.repeats')
    },
    ops: [{ op: 'is', label: 'is', kind: 'boolean' }]
  },
  {
    field: 'resolution',
    get label() {
      return t('tasks:taskFilter.resolution')
    },
    ops: [
      { op: 'is', label: 'is', kind: 'resolution' },
      {
        op: 'isNot',
        get label() {
          return t('tasks:taskFilter.not')
        },
        kind: 'resolution'
      }
    ]
  },
  {
    field: 'showFrom',
    get label() {
      return t('tasks:taskFilter.showFrom')
    },
    ops: dateOps(SHOW_FROM_RELATIVE)
  },
  {
    field: 'someday',
    get label() {
      return t('tasks:taskFilter.someday')
    },
    ops: [{ op: 'is', label: 'is', kind: 'boolean' }]
  },
  {
    field: 'inTriage',
    get label() {
      return t('tasks:taskFilter.inTriage')
    },
    ops: [{ op: 'is', label: 'is', kind: 'boolean' }]
  },
  {
    field: 'impact',
    get label() {
      return t('tasks:taskFilter.impact')
    },
    ops: scoreOps()
  },
  {
    field: 'effort',
    get label() {
      return t('tasks:taskFilter.effort')
    },
    ops: scoreOps()
  },
  {
    field: 'created',
    get label() {
      return t('tasks:taskFilter.created')
    },
    ops: dateOps(RECORDED_RELATIVE)
  },
  {
    field: 'updated',
    get label() {
      return t('tasks:taskFilter.updated')
    },
    ops: dateOps(RECORDED_RELATIVE)
  }
]

const presenceOp: FilterOpSpec = {
  op: 'isEmpty',
  get label() {
    return t('tasks:taskFilter.isEmptyOp')
  },
  kind: 'presence'
}

/**
 * The operators a custom field offers, by its type (R2.2): text contains,
 * number between, date before or after, choice is one of, and "is empty"
 * for every type but a checkbox.
 */
export const CUSTOM_FIELD_OPS: Record<PlanningFieldType, readonly FilterOpSpec[]> = {
  text: [
    { op: 'contains', label: 'contains', kind: 'text' },
    {
      op: 'notContains',
      get label() {
        return t('tasks:taskFilter.doesNotContain')
      },
      kind: 'text'
    },
    presenceOp
  ],
  number: [
    {
      op: 'between',
      get label() {
        return t('tasks:taskFilter.between')
      },
      kind: 'numberRange'
    },
    { op: 'equals', label: 'equals', kind: 'number' },
    {
      op: 'lessThan',
      get label() {
        return t('tasks:taskFilter.lessThan')
      },
      kind: 'number'
    },
    {
      op: 'greaterThan',
      get label() {
        return t('tasks:taskFilter.moreThan')
      },
      kind: 'number'
    },
    presenceOp
  ],
  date: [
    {
      op: 'before',
      get label() {
        return t('tasks:taskFilter.before')
      },
      kind: 'date'
    },
    {
      op: 'after',
      get label() {
        return t('tasks:taskFilter.after')
      },
      kind: 'date'
    },
    presenceOp
  ],
  choice: [
    {
      op: 'is',
      get label() {
        return t('tasks:taskFilter.isOneOf')
      },
      kind: 'options'
    },
    {
      op: 'isNot',
      get label() {
        return t('tasks:taskFilter.not')
      },
      kind: 'options'
    },
    presenceOp
  ],
  choices: [
    {
      op: 'hasAny',
      get label() {
        return t('tasks:taskFilter.includeAny')
      },
      kind: 'options'
    },
    {
      op: 'hasAll',
      get label() {
        return t('tasks:taskFilter.includeAll')
      },
      kind: 'options'
    },
    {
      op: 'hasNone',
      get label() {
        return t('tasks:taskFilter.includeNone')
      },
      kind: 'options'
    },
    presenceOp
  ],
  checkbox: [{ op: 'is', label: 'is', kind: 'boolean' }]
}

/** The custom-field spec for a condition, by its field's type; undefined when the field is gone. */
export function customOpSpec(
  field: Pick<PlanningFieldDefinition, 'type'> | undefined,
  op: TaskFilterOp
): FilterOpSpec | undefined {
  return field ? CUSTOM_FIELD_OPS[field.type].find((spec) => spec.op === op) : undefined
}

export const RELATIVE_DATE_LABELS: Record<RelativeDate, string> = {
  today: 'today',
  overdue: 'overdue',
  get thisWeek() {
    return t('tasks:taskFilter.week')
  },
  get next7Days() {
    return t('tasks:taskFilter.next7Days')
  },
  get last7Days() {
    return t('tasks:taskFilter.last7Days')
  },
  get none() {
    return t('tasks:taskFilter.notSet')
  },
  any: 'set',
  get hidden() {
    return t('tasks:taskFilter.hiddenNow')
  },
  get shown() {
    return t('tasks:taskFilter.shownNow')
  }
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
  | 'columnId'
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
  | 'iterationId'
  | 'typeId'
  | 'subprojectId'
  | 'resolution'
  | 'showFrom'
  | 'someday'
  | 'inTriage'
  | 'impact'
  | 'effort'
> & { recurring?: boolean; fieldValues?: PlanningWorkItem['fieldValues'] }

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
  /**
   * The project's current iteration (R6.1, `currentIteration`), for
   * "iteration is current"; null or absent when it has none.
   */
  currentIterationId?: string | null
  /** The contacts a task names, with their roles (N6.5). */
  contactsOf?: (task: FilterableTask) => readonly { contactId: string; role: string }[]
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
  const list = Array.isArray(value) ? (value as unknown[]).map(String) : []
  switch (condition.field) {
    case 'text': {
      const needle = String(value).trim().toLowerCase()
      if (!needle) return true
      const found = [task.title, task.description, ...task.labels, ...task.acceptanceCriteria].some(
        (text) => text.toLowerCase().includes(needle)
      )
      return op === 'notContains' ? !found : found
    }
    case 'status': {
      // A status takes every task counting as it, its own columns' too; a
      // column of the project's own (`custom:<id>`, MOP-26) only its tasks.
      const column = status === task.status ? (task.columnId ?? null) : null
      const found = list.some((entry) => {
        const columnId = columnIdOfKey(entry)
        return columnId === null ? entry === status : columnId === column
      })
      return op === 'isNot' ? !found : found
    }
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
    case 'subproject':
      return inList(task.subprojectId ?? null, list, NO_RECORD, op)
    case 'goal':
      return inList(ctx.goalIdForTask ? ctx.goalIdForTask(task) : null, list, NO_RECORD, op)
    case 'iteration': {
      // With no current iteration, "current" matches no task.
      const ids = list.map((entry) =>
        entry === ITERATION_CURRENT ? (ctx.currentIterationId ?? ' no-iteration') : entry
      )
      return inList(task.iterationId ?? null, ids, NO_RECORD, op)
    }
    case 'type':
      return inList(task.typeId ?? null, list, NO_RECORD, op)
    case 'due':
      return matchesDate(task.targetDate, op, value, ctx, status === 'done')
    case 'start':
      return matchesDate(task.startDate, op, value, ctx, status === 'done')
    case 'created':
      return matchesDate(toIsoDate(new Date(task.createdAt)), op, value, ctx, false)
    case 'updated':
      return matchesDate(toIsoDate(new Date(task.updatedAt)), op, value, ctx, false)
    case 'estimate':
      return matchesNumber(task.estimate, op, value)
    case 'impact':
      return matchesNumber(task.impact ?? null, op, value)
    case 'effort':
      return matchesNumber(task.effort ?? null, op, value)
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
    case 'showFrom':
      if (value === 'hidden' || value === 'shown')
        return isHiddenNow(task, ctx.today) === (value === 'hidden')
      return matchesDate(task.showFrom ?? null, op, value, ctx, false)
    case 'someday':
      return Boolean(task.someday) === value
    case 'inTriage':
      return Boolean(task.inTriage) === value
    case 'resolution': {
      const is = (task.resolution ?? null) === value
      return op === 'isNot' ? !is : is
    }
    case 'contact': {
      const named = ctx.contactsOf ? ctx.contactsOf(task) : []
      const found = list.some((entry) => {
        const [contactId, role] = entry.split(':')
        return named.some(
          (link) => link.contactId === contactId && (role === undefined || link.role === role)
        )
      })
      return op === 'hasNone' ? !found : found
    }
    case 'custom':
      return matchesCustom(task, condition)
    default:
      return false
  }
}

/**
 * A custom field condition (R2.2). The operator and the value's shape say
 * what to compare, so no field definition is needed here: a field's type
 * never changes, and a deleted field's values are gone (only "is empty"
 * still matches).
 */
function matchesCustom(task: FilterableTask, condition: TaskFilterCondition): boolean {
  const { op, value } = condition
  const actual = condition.fieldId ? task.fieldValues?.[condition.fieldId] : undefined
  const list = Array.isArray(value) ? (value as unknown[]).map(String) : []
  switch (op) {
    case 'isEmpty':
      return value === 'set' ? actual !== undefined : actual === undefined
    case 'contains':
    case 'notContains': {
      const needle = String(value).trim().toLowerCase()
      if (!needle) return true
      const found = typeof actual === 'string' && actual.toLowerCase().includes(needle)
      return op === 'notContains' ? !found : found
    }
    case 'equals':
    case 'lessThan':
    case 'greaterThan':
    case 'between': {
      if (typeof actual !== 'number') return false
      if (op === 'equals') return actual === Number(value)
      if (op === 'lessThan') return actual < Number(value)
      if (op === 'greaterThan') return actual > Number(value)
      const [low, high] = (value as number[]).map(Number)
      return actual >= Math.min(low, high) && actual <= Math.max(low, high)
    }
    case 'before':
      return typeof actual === 'string' && actual < String(value)
    case 'after':
      return typeof actual === 'string' && actual > String(value)
    case 'is':
    case 'isNot': {
      if (typeof value === 'boolean') return (actual === true) === value
      const found = typeof actual === 'string' && list.includes(actual)
      return op === 'isNot' ? !found : found
    }
    case 'hasAny':
    case 'hasAll':
    case 'hasNone': {
      const chosen = Array.isArray(actual) ? actual : []
      if (op === 'hasAll') return list.every((id) => chosen.includes(id))
      const any = list.some((id) => chosen.includes(id))
      return op === 'hasNone' ? !any : any
    }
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
        value.every(
          (entry) =>
            (TASK_STATUSES as readonly string[]).includes(entry) || columnIdOfKey(entry) !== null
        )
        ? null
        : `a list of statuses from: ${TASK_STATUSES.join(', ')}, or custom:<column id> for a column of the project's own (GET /columns)`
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
    case 'iterations':
      return isStringList(value) && value.length > 0
        ? null
        : `a list of iteration ids, "${ITERATION_CURRENT}" or "${NO_RECORD}"`
    case 'types':
      return isStringList(value) && value.length > 0
        ? null
        : `a list of task type ids or "${NO_RECORD}"`
    case 'subprojects':
      return isStringList(value) && value.length > 0
        ? null
        : `a list of sub-project ids or "${NO_RECORD}"`
    case 'contacts':
      return isStringList(value) &&
        value.length > 0 &&
        value.every((entry) => {
          const [id, role, extra] = entry.split(':')
          return id !== '' && extra === undefined && (role === undefined || isTaskContactRole(role))
        })
        ? null
        : 'a list of contact ids, each alone or as "<contact id>:<role>" (asked-for-it, supplier or other)'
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
    case 'resolution':
      return (PLANNING_RESOLUTIONS as readonly string[]).includes(String(value))
        ? null
        : `one of: ${PLANNING_RESOLUTIONS.join(', ')}`
    case 'boolean':
      return typeof value === 'boolean' ? null : 'true or false'
    case 'numberRange':
      return Array.isArray(value) &&
        value.length === 2 &&
        value.every((entry) => typeof entry === 'number' && Number.isFinite(entry))
        ? null
        : 'two numbers, [low, high]'
    case 'presence':
      return value === 'empty' || value === 'set' ? null : '"empty" or "set"'
    case 'options':
      return isStringList(value) && value.length > 0 ? null : 'a list of option ids'
  }
}

/** Every operator custom fields use, for checking a stored condition without its field. */
const CUSTOM_OPS: FilterOpSpec[] = Object.values(CUSTOM_FIELD_OPS).flat()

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
    const { field, op, value, fieldId } = entry as Record<string, unknown>
    if (field === 'custom') return parseCustomCondition(where, op, value, fieldId)
    const spec = fieldSpec(field as TaskFilterField)
    if (!spec)
      throw new Error(
        `${where}: unknown field "${String(field)}". Use one of: ${FIELD_SPECS.map((s) => s.field).join(', ')}, custom`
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

/**
 * A custom field condition from untrusted input: `{ field: "custom", fieldId,
 * op, value }`. The value must fit one of the operator's kinds; whether the
 * field still exists is the view's business (a deleted field matches only
 * "is empty").
 */
function parseCustomCondition(
  where: string,
  op: unknown,
  value: unknown,
  fieldId: unknown
): TaskFilterCondition {
  if (typeof fieldId !== 'string' || fieldId.length === 0 || fieldId.length > 200)
    throw new Error(`${where}: a "custom" condition needs the field's id as "fieldId"`)
  const specs = CUSTOM_OPS.filter((spec) => spec.op === op)
  if (specs.length === 0)
    throw new Error(
      `${where}: "custom" can't use "${String(op)}". Use one of: ${[
        ...new Set(CUSTOM_OPS.map((spec) => spec.op))
      ].join(', ')}`
    )
  const problems = specs.map((spec) => checkValue(spec, value))
  if (problems.every((problem) => problem !== null))
    throw new Error(
      `${where}: the value for "custom ${String(op)}" must be ${[...new Set(problems)].join(' or ')}`
    )
  return {
    field: 'custom',
    fieldId,
    op: op as TaskFilterOp,
    value:
      Array.isArray(value) && value.every((entry) => typeof entry === 'string')
        ? [...new Set(value as string[])]
        : (value as TaskFilterValue)
  }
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
  /** An iteration's name by id (R6.1). */
  iteration?: (id: string) => string | undefined
  /** A task type's name by id (N2.7a). */
  taskType?: (id: string) => string | undefined
  /** A sub-project's (workstream's) name by id. */
  subproject?: (id: string) => string | undefined
  /** A contact's name by id (N6.5). */
  contact?: (id: string) => string | undefined
  /** A custom field by id (R2.2), for its name and option names. */
  customField?: (id: string) => PlanningFieldDefinition | undefined
  /** The project's column settings (R2.4): status words, and the statuses offered. */
  columns?: PlanningColumnSettings | null
}

/** One value as words: a status, a priority, a person, "no milestone". */
export function describeValue(
  condition: Pick<TaskFilterCondition, 'field'>,
  value: string,
  names: FilterNames = {}
): string {
  switch (condition.field) {
    case 'status': {
      const columnId = columnIdOfKey(value)
      if (columnId === null) return taskStatusLabel(value as PlanningWorkItemStatus, names.columns)
      return (
        customColumns(names.columns).find((column) => column.id === columnId)?.name ??
        t('tasks:taskFilter.deletedColumn')
      )
    }
    case 'priority':
      return taskPriorityLabel(value as PlanningPriority)
    case 'assignee':
      if (value === ASSIGNEE_ME) return 'me'
      if (value === ASSIGNEE_NOBODY) return 'nobody'
      return names.person?.(value) ?? t('tasks:taskFilter.someoneRemoved')
    case 'milestone':
      return value === NO_RECORD
        ? t('tasks:taskFilter.noMilestone')
        : (names.milestone?.(value) ?? t('tasks:taskFilter.deletedMilestone'))
    case 'goal':
      return value === NO_RECORD
        ? t('tasks:taskFilter.noGoal')
        : (names.goal?.(value) ?? t('tasks:taskFilter.deletedGoal'))
    case 'iteration':
      if (value === ITERATION_CURRENT) return t('tasks:taskFilter.currentIteration')
      return value === NO_RECORD
        ? t('tasks:taskFilter.noIteration')
        : (names.iteration?.(value) ?? t('tasks:taskFilter.deletedIteration'))
    case 'type':
      return value === NO_RECORD
        ? t('tasks:taskFilter.noType')
        : (names.taskType?.(value) ?? t('tasks:taskFilter.deletedType'))
    case 'subproject':
      return value === NO_RECORD
        ? t('tasks:taskFilter.noSubproject')
        : (names.subproject?.(value) ?? t('tasks:taskFilter.deletedSubproject'))
    case 'contact': {
      const [contactId, role] = value.split(':')
      const name = names.contact?.(contactId) ?? t('tasks:taskFilter.deletedContact')
      return isTaskContactRole(role)
        ? t('tasks:taskFilter.contactInRole', { name, role: contactRoleLabel(role) })
        : name
    }
    default:
      return value
  }
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? ''
  if (words.length === 2) return t('tasks:taskFilter.or', { words: words[0], words2: words[1] })
  return t('tasks:taskFilter.or2', {
    join: words.slice(0, -1).join(', '),
    words: words[words.length - 1]
  })
}

/** A condition as a chip's words: "Due is this week", "Priority is High or Critical". */
export function describeCondition(condition: TaskFilterCondition, names: FilterNames = {}): string {
  if (condition.field === 'custom') return describeCustomCondition(condition, names)
  const spec = fieldSpec(condition.field)
  const operator = opSpec(condition.field, condition.op)
  if (!spec || !operator) return t('tasks:taskFilter.unknownFilter')
  const { value } = condition
  let words: string
  if (Array.isArray(value)) {
    const parts = (value as unknown[])
      .map(String)
      .map((entry) => describeValue(condition, entry, names))
    words = condition.op === 'hasAll' ? parts.join(' and ') : joinWords(parts)
  } else if (operator.kind === 'relativeDate') words = RELATIVE_DATE_LABELS[value as RelativeDate]
  else if (operator.kind === 'boolean') words = value ? 'yes' : 'no'
  else if (operator.kind === 'resolution') words = t('tasks:taskFilter.wontDo')
  else if (operator.kind === 'text') words = `"${String(value)}"`
  else words = String(value)
  return `${spec.label} ${operator.label} ${words}`
}

/** A custom field condition's words: "Room is one of Kitchen or Hall", "Version between 1 and 3". */
function describeCustomCondition(condition: TaskFilterCondition, names: FilterNames): string {
  const field = condition.fieldId ? names.customField?.(condition.fieldId) : undefined
  if (!field) return t('tasks:taskFilter.deletedField')
  const operator = customOpSpec(field, condition.op)
  if (!operator) return t('tasks:taskFilter.unknownFilter')
  const { value } = condition
  let words: string
  switch (operator.kind) {
    case 'options': {
      const parts = (Array.isArray(value) ? value : []).map(
        (id) =>
          field.options.find((option) => option.id === id)?.name ??
          t('tasks:taskFilter.deletedOption')
      )
      words = condition.op === 'hasAll' ? parts.join(' and ') : joinWords(parts)
      break
    }
    case 'numberRange': {
      const [low, high] = Array.isArray(value) ? value : []
      words = t('tasks:taskFilter.andRange', { low, high })
      break
    }
    case 'presence':
      return value === 'set'
        ? t('tasks:taskFilter.isSetWords', { field: field.name })
        : t('tasks:taskFilter.isEmptyWords', { field: field.name })
    case 'boolean':
      words = value ? 'yes' : 'no'
      break
    case 'text':
      words = `"${String(value)}"`
      break
    default:
      words = String(value)
  }
  return `${field.name} ${operator.label} ${words}`
}

/** The first condition "Add filter" makes for a custom field. */
export function defaultCustomCondition(field: PlanningFieldDefinition): TaskFilterCondition {
  const operator = CUSTOM_FIELD_OPS[field.type][0]
  return {
    field: 'custom',
    fieldId: field.id,
    op: operator.op,
    value: defaultValueOfKind(operator)
  }
}

/** A first value for an operator's kind, so a chip is valid (or nearly) as soon as it exists. */
export function defaultValueOfKind(operator: FilterOpSpec): TaskFilterValue {
  switch (operator.kind) {
    case 'text':
    case 'date':
      return ''
    case 'number':
      return 1
    case 'numberRange':
      return [0, 10]
    case 'presence':
      return 'empty'
    case 'options':
      return []
    case 'boolean':
      return true
    default:
      return ''
  }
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
      case 'contacts':
        return []
      case 'milestones':
      case 'goals':
      case 'types':
      case 'subprojects':
        return [NO_RECORD]
      case 'iterations':
        return [ITERATION_CURRENT]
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
      case 'resolution':
        return 'wont-do'
      case 'boolean':
        return true
      default:
        return defaultValueOfKind(operator)
    }
  })()
  return { field, op: operator.op, value }
}

/** Whether a condition is complete enough to apply (an empty list or text is not yet). */
export function isConditionComplete(condition: TaskFilterCondition): boolean {
  const operator =
    condition.field === 'custom'
      ? CUSTOM_OPS.find(
          (spec) => spec.op === condition.op && checkValue(spec, condition.value) === null
        )
      : opSpec(condition.field, condition.op)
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

/** The operators of a number that may be empty: the estimate, and an idea's scores (N1.1b). */
function scoreOps(): FilterOpSpec[] {
  return [
    { op: 'is', label: 'is', kind: 'estimatePresence' },
    { op: 'equals', label: 'equals', kind: 'number' },
    {
      op: 'lessThan',
      get label() {
        return t('tasks:taskFilter.lessThan')
      },
      kind: 'number'
    },
    {
      op: 'greaterThan',
      get label() {
        return t('tasks:taskFilter.moreThan')
      },
      kind: 'number'
    }
  ]
}

/** "is set/empty", equals, less than, greater than, for a number that may be null. */
function matchesNumber(n: number | null, op: string, value: unknown): boolean {
  if (op === 'is') return value === 'set' ? n !== null : n === null
  if (n === null) return false
  const target = Number(value)
  if (op === 'equals') return n === target
  if (op === 'lessThan') return n < target
  return n > target
}
