import type { RecurrenceRule } from '../recurrence'
import type { PlanningPriority, PlanningWorkItemStatus } from './planning-types'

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
  reason?: 'overdue' | 'today' | 'in-progress'
}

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

export type InboxItemKind = 'reminder' | 'question' | 'review' | 'blocker' | 'import' | 'update'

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
