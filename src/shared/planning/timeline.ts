import type { PlanningWorkItem } from '../nexus-api'
import { compareIsoDates, isIsoDate, shiftIsoDate } from '../dates'

/**
 * The Timeline view's rules (P5.5): what bar a task draws, what an edit to
 * that bar writes, and which dependencies are out of order. Pure and on
 * `YYYY-MM-DD` strings only, like the Calendar's moves (`calendar.ts`), so
 * every edit gives the same dates in every time zone.
 */

type TaskDates = Pick<PlanningWorkItem, 'startDate' | 'targetDate'>

/**
 * A task on the timeline:
 * - `range`: from the start to the due date; a task with a due date only is
 *   a one-day range ending on it (`hasStart` false).
 * - `start`: a start date only, drawn as a marker with a fade.
 * Null for a task with neither, which is listed under Unscheduled.
 */
export type TaskTimelineBar =
  | { kind: 'range'; start: string; end: string; hasStart: boolean }
  | { kind: 'start'; start: string }

export function taskTimelineBar(item: TaskDates): TaskTimelineBar | null {
  const due = item.targetDate && isIsoDate(item.targetDate) ? item.targetDate : null
  const start = item.startDate && isIsoDate(item.startDate) ? item.startDate : null
  if (due) {
    const hasStart = start !== null && compareIsoDates(start, due) <= 0
    return { kind: 'range', start: hasStart ? start! : due, end: due, hasStart }
  }
  if (start) return { kind: 'start', start }
  return null
}

/** The first and last day a bar covers (a start marker covers its day). */
export function timelineBarSpan(bar: TaskTimelineBar): { start: string; end: string } {
  return bar.kind === 'range'
    ? { start: bar.start, end: bar.end }
    : { start: bar.start, end: bar.start }
}

/** The dates a timeline edit writes, as the update call takes them. */
export interface TaskDateChange {
  targetDate?: string | null
  startDate?: string | null
}

/** Which part of a bar an edit moves: the whole bar, its start or its due end. */
export type TimelineEdit = 'move' | 'start' | 'due'

/**
 * What moving part of a task's bar by `days` writes, or null when nothing
 * would change or the result would put the start after the due date.
 * - `move`: both dates by the same number of days (a start-only task moves
 *   its start).
 * - `start`: the start date. On a due-only task the bar's left end is the
 *   due day, so dragging it earlier gives the task a start date.
 * - `due`: the due date. On a due-only task, lengthening it keeps the left
 *   end where it was by writing that day as the start; on a start-only task
 *   it gives the task a due date on or after its start.
 */
export function editTaskDates(
  item: TaskDates,
  edit: TimelineEdit,
  days: number
): TaskDateChange | null {
  const bar = taskTimelineBar(item)
  if (!bar || days === 0) return null
  if (bar.kind === 'start') {
    if (edit !== 'due') return { startDate: shiftIsoDate(bar.start, days) }
    return days < 0 ? null : { targetDate: shiftIsoDate(bar.start, days) }
  }
  if (edit === 'move') {
    const change: TaskDateChange = { targetDate: shiftIsoDate(bar.end, days) }
    if (bar.hasStart) change.startDate = shiftIsoDate(bar.start, days)
    return change
  }
  if (edit === 'start') {
    const start = shiftIsoDate(bar.start, days)
    if (compareIsoDates(start, bar.end) > 0) return null
    return { startDate: start }
  }
  const due = shiftIsoDate(bar.end, days)
  if (compareIsoDates(due, bar.start) < 0) return null
  const change: TaskDateChange = { targetDate: due }
  if (!bar.hasStart && days > 0) change.startDate = bar.start
  return change
}

/** An unscheduled task dropped on `date`: one day long, starting and due there. */
export function scheduleTaskOn(date: string): Required<TaskDateChange> {
  return { startDate: date, targetDate: date }
}

/** The dates a change replaces, as they were: what undo puts back. */
export function previousTaskDateChange(item: TaskDates, change: TaskDateChange): TaskDateChange {
  const previous: TaskDateChange = {}
  if (change.targetDate !== undefined) previous.targetDate = item.targetDate
  if (change.startDate !== undefined) previous.startDate = item.startDate
  return previous
}

/** A dependent that starts before one of its dependencies is due. */
export interface DependencyConflict {
  /** The task that starts too early. */
  taskId: string
  /** The dependency it starts before. */
  dependencyId: string
  /** The dependent's first day. */
  start: string
  /** The dependency's due date. */
  dependencyDue: string
}

/**
 * Every dependency a task starts before (P5.5; P6.2's risk list reads the
 * same rule). A task starts on its start date, or on its due date when it
 * has none; a dependency ends on its due date. A pair with either date
 * missing, or a dependency that is not among `tasks`, is no conflict, and
 * starting on the day a dependency is due is not "before" it. Each edge is
 * judged on its own, in the order the tasks and their dependencies are
 * listed.
 */
export function dependencyConflicts(
  tasks: readonly Pick<PlanningWorkItem, 'id' | 'dependencyIds' | 'startDate' | 'targetDate'>[]
): DependencyConflict[] {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const conflicts: DependencyConflict[] = []
  for (const task of tasks) {
    const bar = taskTimelineBar(task)
    if (!bar) continue
    const start = bar.start
    for (const dependencyId of task.dependencyIds) {
      if (dependencyId === task.id) continue
      const dependency = byId.get(dependencyId)
      const due = dependency?.targetDate
      if (!due || !isIsoDate(due)) continue
      if (compareIsoDates(start, due) < 0)
        conflicts.push({ taskId: task.id, dependencyId, start, dependencyDue: due })
    }
  }
  return conflicts
}
