import type {
  PlanningChangeField,
  PlanningComment,
  PlanningPriority,
  PlanningVerificationStatus,
  PlanningWorkItemStatus
} from './nexus-api'
import { BRAND } from './brand'
import { parseIsoDate } from './dates'
import { plural } from './plural'
import { describeRecurrence, type RecurrenceRule } from './recurrence'
import { taskPriorityLabel, taskStatusLabel } from './task-labels'

/** What an agent run did, as the activity feed tells it (P5.2). */
export type AgentActivityAction =
  | 'queued'
  | 'started'
  | 'question-asked'
  | 'question-answered'
  | 'report-submitted'
  | 'accepted'
  | 'discarded'
  | 'rejected'

/** One stored fact, before it is named and worded. */
export type ActivityRecord =
  | { kind: 'status'; from: PlanningWorkItemStatus | null; to: PlanningWorkItemStatus }
  | {
      kind: 'change'
      field: PlanningChangeField
      from: unknown
      to: unknown
      metadata: { draftId?: string; template?: string } | null
    }
  | { kind: 'comment'; comment: PlanningComment }
  | { kind: 'agent'; action: AgentActivityAction }

/** Looks names up for the summary; every lookup falls back to something readable. */
export interface ActivitySummaryContext {
  /** The actor, already named: "Alex", "Built-in agent", "Automation API". */
  actorName: string
  personName(personId: string): string
  milestoneName(milestoneId: string): string
  workItemTitle(workItemId: string): string
}

const VERIFICATION_LABELS: Record<PlanningVerificationStatus, string> = {
  unverified: 'Not checked',
  pending: 'Checking',
  passed: 'Passed',
  failed: 'Failed',
  'needs-rework': 'Needs rework'
}

/** "3 Oct", in the computer's locale. */
export function formatActivityDate(value: string): string {
  const date = parseIsoDate(value)
  if (!date) return value
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(date)
}

function quoted(text: string): string {
  return `“${text}”`
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function added(from: unknown, to: unknown): string[] {
  const before = new Set(stringList(from))
  return stringList(to).filter((item) => !before.has(item))
}

function removed(from: unknown, to: unknown): string[] {
  return added(to, from)
}

function dateChange(who: string, what: string, from: unknown, to: unknown): string {
  const before = textOrNull(from)
  const after = textOrNull(to)
  if (!after) return `${who} removed the ${what}`
  if (!before) return `${who} set the ${what} to ${formatActivityDate(after)}`
  return `${who} changed the ${what} from ${formatActivityDate(before)} to ${formatActivityDate(after)}`
}

function listChange(
  who: string,
  addedItems: string[],
  removedItems: string[],
  one: (item: string) => { add: string; remove: string },
  many: (count: number) => { add: string; remove: string }
): string {
  const addText = addedItems.length === 1 ? one(addedItems[0]).add : many(addedItems.length).add
  const removeText =
    removedItems.length === 1 ? one(removedItems[0]).remove : many(removedItems.length).remove
  if (addedItems.length > 0 && removedItems.length > 0) return `${who} ${addText} and ${removeText}`
  if (addedItems.length > 0) return `${who} ${addText}`
  return `${who} ${removeText}`
}

function changeSummary(
  record: Extract<ActivityRecord, { kind: 'change' }>,
  context: ActivitySummaryContext
): string {
  const who = context.actorName
  const { from, to } = record
  switch (record.field) {
    case 'created':
      if (record.metadata?.draftId)
        return `${who} created the task from a ${BRAND.aiName} suggestion`
      if (record.metadata?.template)
        return `${who} created the task from template ${quoted(record.metadata.template)}`
      return `${who} created the task`
    case 'title':
      return `${who} renamed the task from ${quoted(String(from ?? ''))} to ${quoted(String(to ?? ''))}`
    case 'description':
      return `${who} edited the description`
    case 'priority':
      return `${who} changed the priority from ${taskPriorityLabel(from as PlanningPriority)} to ${taskPriorityLabel(to as PlanningPriority)}`
    case 'assignee': {
      const before = textOrNull(from)
      const after = textOrNull(to)
      if (!after) return `${who} unassigned ${context.personName(before ?? '')}`
      if (!before) return `${who} assigned the task to ${context.personName(after)}`
      return `${who} reassigned the task from ${context.personName(before)} to ${context.personName(after)}`
    }
    case 'startDate':
      return dateChange(who, 'start date', from, to)
    case 'dueDate':
      return dateChange(who, 'due date', from, to)
    case 'estimate': {
      if (typeof to !== 'number') return `${who} removed the estimate`
      if (typeof from !== 'number') return `${who} set the estimate to ${to}`
      return `${who} changed the estimate from ${from} to ${to}`
    }
    case 'milestone': {
      const before = textOrNull(from)
      const after = textOrNull(to)
      if (!after)
        return `${who} took the task out of ${quoted(context.milestoneName(before ?? ''))}`
      if (!before) return `${who} added the task to ${quoted(context.milestoneName(after))}`
      return `${who} moved the task from ${quoted(context.milestoneName(before))} to ${quoted(context.milestoneName(after))}`
    }
    case 'labels':
      return listChange(
        who,
        added(from, to),
        removed(from, to),
        (label) => ({ add: `added the label ${label}`, remove: `removed the label ${label}` }),
        (count) => ({
          add: `added ${plural(count, 'label')}`,
          remove: `removed ${plural(count, 'label')}`
        })
      )
    case 'dependencies':
      return listChange(
        who,
        added(from, to),
        removed(from, to),
        (id) => ({
          add: `made the task wait for ${quoted(context.workItemTitle(id))}`,
          remove: `stopped the task waiting for ${quoted(context.workItemTitle(id))}`
        }),
        (count) => ({
          add: `added ${plural(count, 'dependency', 'dependencies')}`,
          remove: `removed ${plural(count, 'dependency', 'dependencies')}`
        })
      )
    case 'checklist':
      return listChange(
        who,
        added(from, to),
        removed(from, to),
        (text) => ({
          add: `added ${quoted(text)} to the checklist`,
          remove: `removed ${quoted(text)} from the checklist`
        }),
        (count) => ({
          add: `added ${plural(count, 'checklist item')}`,
          remove: `removed ${plural(count, 'checklist item')}`
        })
      )
    case 'checklistTick': {
      const value = (to ?? {}) as { text?: unknown; checked?: unknown }
      const text = quoted(String(value.text ?? ''))
      return value.checked ? `${who} ticked ${text}` : `${who} unticked ${text}`
    }
    case 'verification':
      return `${who} marked the check as ${VERIFICATION_LABELS[to as PlanningVerificationStatus] ?? String(to)}`
    case 'archived':
      return `${who} archived the task`
    case 'unarchived':
      return `${who} took the task out of the archive`
    case 'deleted':
      return `${who} moved the task to the recycle bin`
    case 'restored':
      return `${who} restored the task from the recycle bin`
    case 'repeat': {
      if (!to) return `${who} stopped the task repeating`
      const text = describeRecurrence(to as RecurrenceRule)
      return `${who} set the task to repeat: ${text[0].toLowerCase()}${text.slice(1)}`
    }
    case 'repeated': {
      const next = (to ?? {}) as { title?: unknown; dueDate?: unknown }
      const due = typeof next.dueDate === 'string' ? formatActivityDate(next.dueDate) : ''
      return `Repeated as ${quoted(String(next.title ?? ''))}, due ${due}`
    }
  }
}

function agentSummary(action: AgentActivityAction, who: string): string {
  switch (action) {
    case 'queued':
      return 'The task was queued for an agent'
    case 'started':
      return `${who} started work`
    case 'question-asked':
      return `${who} asked a question`
    case 'question-answered':
      return `${who} got an answer to its question`
    case 'report-submitted':
      return `${who} submitted its report`
    case 'accepted':
      return `${who}’s changes were accepted`
    case 'discarded':
      return `${who}’s changes were discarded`
    case 'rejected':
      return `${who}’s work was sent back`
  }
}

/**
 * The one place an activity entry is worded, for the drawer, Overview and the
 * automation API alike: "Alex changed the due date from 3 Oct to 10 Oct".
 */
export function summarizeActivity(record: ActivityRecord, context: ActivitySummaryContext): string {
  const who = context.actorName
  switch (record.kind) {
    case 'status':
      return record.from === null
        ? `${who} created the task`
        : `${who} moved the task from ${taskStatusLabel(record.from)} to ${taskStatusLabel(record.to)}`
    case 'change':
      return changeSummary(record, context)
    case 'comment':
      return record.comment.updatedAt > record.comment.createdAt
        ? `${who} commented (edited)`
        : `${who} commented`
    case 'agent':
      return agentSummary(record.action, who)
  }
}
