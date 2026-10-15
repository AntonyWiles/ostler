import type { RecurrenceRule } from '../recurrence'
import type { TaskFilter } from '../task-filter'
import type { PlanningPriority, PlanningWorkItemStatus } from './planning-types'
import type { EstimateUnit } from './people-types'

// ─── Home, Inbox, reminders and recurring tasks (P5.6) ──────────────────────

/** A task as Home lists it, with its project's name and colour. */
export interface HomeTask {
  id: string
  projectId: string
  projectName: string
  projectColor: string
  title: string
  status: PlanningWorkItemStatus
  priority: PlanningPriority
  /** The due date, `YYYY-MM-DD`. */
  targetDate: string | null
  assigneeId: string | null
  /** Queued for an agent: its status follows the agent run. */
  linked: boolean
  /** Why it is in Today. Absent in Upcoming. */
  reason?: 'overdue' | 'today' | 'new-today' | 'in-progress'
}

/** How many days Upcoming covers, after today (Home and Print my week). */
export const UPCOMING_DAYS = 7

/** One day of Upcoming. */
export interface HomeDay {
  date: string
  tasks: HomeTask[]
}

/**
 * Home's Today and Upcoming (`getMyWork`), across every enabled project.
 * Today: overdue, due today and in progress, assigned to Me or to nobody.
 * Upcoming: due in the next 7 days, assigned to Me only.
 */
export interface MyWork {
  today: HomeTask[]
  upcoming: HomeDay[]
}

/**
 * A task as My work lists it (R3.1): a live task assigned to one person, with
 * its project's name, colour and estimate unit and its milestone's name.
 */
export interface AssignedTask {
  id: string
  projectId: string
  projectName: string
  projectColor: string
  estimateUnit: EstimateUnit
  title: string
  status: PlanningWorkItemStatus
  priority: PlanningPriority
  /** The due date, `YYYY-MM-DD`. */
  targetDate: string | null
  startDate: string | null
  assigneeId: string | null
  milestoneId: string | null
  milestoneName: string | null
  estimate: number | null
  labels: string[]
  /** Queued for an agent: its status follows the agent run. */
  linked: boolean
  createdAt: number
  updatedAt: number
}

/** What My work asks for (`getAssignedTasks`). */
export interface AssignedTasksQuery {
  /** The person whose tasks to list; an archived person is allowed. */
  personId: string
  /** One project only; null or absent for every enabled project. */
  projectId?: string | null
  /** Leave out done tasks. */
  hideDone?: boolean
  /** Words the title or description contains. */
  query?: string
  filter?: TaskFilter
  /** The renderer's local date, `YYYY-MM-DD`, for relative date filters. */
  today: string
}

/** What Workload asks for (`getWorkloadTasks`, R3.2). */
export interface WorkloadTasksQuery {
  /** Only these projects; null or absent for every enabled project. */
  projectIds?: string[] | null
  /** The last day shown, `YYYY-MM-DD`: tasks starting later are left out. */
  through: string
}

/**
 * What Reschedule plans (N1.3, `previewReschedule`): the overdue tasks named,
 * or, when none are, the person's overdue tasks as Home's Today counts them.
 */
export interface RescheduleQuery {
  /** The renderer's local date, `YYYY-MM-DD`. */
  today: string
  mode: 'today' | 'tomorrow' | 'date' | 'spread'
  /** The day for `date`. */
  date?: string
  /** Working days for `spread`, 1 to 30; 5 by default. */
  days?: number
  workItemIds?: string[]
  /** Whose capacity and working days count; Me when left out. */
  personId?: string | null
}

export type NeedsYouKind = 'blocked' | 'question' | 'review'

/** Something waiting for the person (`getNeedsYou`). */
export interface NeedsYouEntry {
  key: string
  kind: NeedsYouKind
  projectId: string
  title: string
  /** The task it is about, when there is one. */
  taskId: string | null
}

export type InboxItemKind =
  | 'reminder'
  | 'question'
  | 'review'
  | 'blocker'
  | 'import'
  | 'update'
  /** A project's built-in agent reached a token limit (R5.3). */
  | 'agentLimit'
  /** A rule's "Notify me" (R6.2). */
  | 'rule'
  /** Backups could not be copied to the second place (N6.1). */
  | 'backupCopy'

/**
 * One thing that happened and wants attention. Every source returns this
 * shape; P6.1 (imports) and P10.1 (updates) add sources through the same
 * registry (`InboxService.registerSource`).
 */
export interface InboxItem {
  /** Stable across reloads: `reminder:<id>`, `question:<projectId>:<id>`… */
  key: string
  kind: InboxItemKind
  title: string
  body: string
  projectId: string | null
  taskId: string | null
  createdAt: number
}

/** An Inbox item with its stored state. */
export interface InboxEntry extends InboxItem {
  readAt: number | null
}

export interface InboxList {
  /** Newest first; archived items left out. */
  items: InboxEntry[]
  unreadCount: number
}

/** When a snoozed reminder comes back. */
export type InboxSnooze = 'hour' | 'tomorrow'

export type ReminderKind = 'due' | 'custom'

export interface PlanningReminder {
  id: string
  projectId: string
  workItemId: string
  /** The instant, in ms. */
  remindAt: number
  kind: ReminderKind
  deliveredAt: number | null
  dismissedAt: number | null
}

/** A task's repeat rule (`planning_recurrences`). */
export interface PlanningRecurrence {
  workItemId: string
  projectId: string
  rule: RecurrenceRule
  endsOn: string | null
  /** Occurrences still to come after this one; null for no limit. */
  remaining: number | null
}

/** What `setPlanningRecurrence` accepts. Null removes the repeat. */
export interface PlanningRecurrenceInput {
  rule: RecurrenceRule
  endsOn?: string | null
  remaining?: number | null
}

/** "Remind me about due tasks" (Settings › Notifications). */
export const DUE_REMINDER_MODES = ['off', 'dueDate', 'dayBefore', 'both'] as const
export type DueReminderMode = (typeof DUE_REMINDER_MODES)[number]

/**
 * A navigate event from main: a notification was clicked, or a deep link
 * (`src/shared/deep-link.ts`) or jump-list entry arrived. The renderer builds
 * the path itself (`navigation/paths.ts`) and checks a project view against
 * the registry.
 */
export type NavigateRequest =
  | { kind: 'task'; projectId: string; taskId: string }
  | { kind: 'project'; projectId: string; view: string }
  | { kind: 'inbox' }
  | { kind: 'quick-add' }
