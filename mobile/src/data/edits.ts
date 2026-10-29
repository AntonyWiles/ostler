/**
 * The phone's edits to a task: status, title, assignee, due date, a checklist tick, a comment and
 * a new task. Each one writes the rows the desktop's `PlanningService` writes for the same edit
 * (the task row, `planning_field_changes`, `planning_status_history`, `planning_comments`,
 * `planning_checklist_checks`, `project_task_counters`, the order key), in one transaction, so a
 * task edited on the phone and the same task edited on the PC end up the same on both.
 *
 * Plain functions over anything shaped like a database (the phone's op-sqlite adapter, or
 * better-sqlite3 in the desktop tests), so this file imports no React Native code. After a
 * successful call the screen calls `PhoneSync.noteLocalWrite()` so the change is pushed.
 *
 * Not done on the phone, because each needs state the phone does not have: automation rules
 * (D45), the next occurrence of a repeating task, the search index and the planning of new due
 * reminders (a changed due date only drops the old one). A repeating task therefore cannot be marked Done here (`EditRefused('recurring')`).
 */
import { v4 as uuidv4 } from 'uuid'
import { compareIsoDates, isIsoDate } from '@shared/dates'
import { MAX_ORDER_KEY_LENGTH, orderKeyBetween, spacedOrderKeys } from '@shared/planning/order-key'
import { continuesSitting } from '@shared/planning/sitting'
import { MAX_COMMENT_LENGTH } from '@shared/ostler-api/activity-types'
import { TASK_STATUSES } from '@shared/task-labels'
import type { PlanningWorkItemStatus } from '@shared/ostler-api'

/** What the edits need of a database; `OstlerDatabase` and better-sqlite3 both fit. */
export interface EditDb {
  prepare(sql: string): {
    run(...args: unknown[]): unknown
    get(...args: unknown[]): unknown
    all(...args: unknown[]): unknown[]
  }
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R
}

export type EditRefusal =
  | 'read-only' // a Viewer of the project: the database refused the write
  | 'not-found' // the task, person or project is not on the phone
  | 'title-required'
  | 'title-too-long'
  | 'comment-required'
  | 'comment-too-long'
  | 'bad-date'
  | 'start-after-due'
  | 'bad-status'
  | 'bad-person'
  | 'bad-checklist-item'
  | 'recurring'

/** An edit that was refused; nothing was written. `reason` is what the screen shows. */
export class EditRefused extends Error {
  constructor(readonly reason: EditRefusal) {
    super(`Edit refused: ${reason}`)
    this.name = 'EditRefused'
  }
}

/** The phone is not signed in as a person of the project: the person is only a name on a row. */
export interface EditOptions {
  /** The person who is making the edit, when the phone knows one (the PC's Me never syncs). */
  personId?: string | null
  now?: number
}

interface TaskRow {
  id: string
  project_id: string
  title: string
  status: PlanningWorkItemStatus
  assignee_id: string | null
  target_date: string | null
  start_date: string | null
  milestone_id: string | null
  column_id: string | null
  archived_at: number | null
  deleted_at: number | null
  acceptance_criteria: string
}

const MAX_TITLE = 200

/** Runs an edit, turning the database's read-only refusal (a Viewer) into `EditRefused`. */
function guarded<T>(run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof EditRefused) throw error
    if (error instanceof Error && error.message.includes('ostler:read-only')) {
      throw new EditRefused('read-only')
    }
    throw error
  }
}

function requireTask(db: EditDb, taskId: string): TaskRow {
  const row = db.prepare('SELECT * FROM planning_work_items WHERE id = ?').get(taskId) as
    TaskRow | undefined
  if (!row || row.deleted_at !== null) throw new EditRefused('not-found')
  return row
}

function recordChange(
  db: EditDb,
  task: Pick<TaskRow, 'id' | 'project_id'>,
  field: string,
  from: unknown,
  to: unknown,
  personId: string | null,
  at: number
): void {
  db.prepare(
    `INSERT INTO planning_field_changes
       (project_id, work_item_id, field, from_value, to_value, actor_kind, actor_person_id, metadata, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    task.project_id,
    task.id,
    field,
    from === undefined ? null : JSON.stringify(from),
    to === undefined ? null : JSON.stringify(to),
    'human',
    personId,
    null,
    at
  )
}

/** A title edited again within the same sitting by the same person is one history row. */
function recordTitle(
  db: EditDb,
  task: TaskRow,
  to: string,
  personId: string | null,
  at: number
): void {
  const sitting = db
    .prepare(
      `SELECT id, at FROM planning_field_changes
       WHERE work_item_id = ? AND field = ? AND actor_kind = ? AND actor_person_id IS ?
       ORDER BY at DESC, id DESC LIMIT 1`
    )
    .get(task.id, 'title', 'human', personId) as { id: number; at: number } | undefined
  if (sitting && continuesSitting(sitting.at, at)) {
    db.prepare('UPDATE planning_field_changes SET to_value = ?, at = ? WHERE id = ?').run(
      JSON.stringify(to),
      at,
      sitting.id
    )
    return
  }
  recordChange(db, task, 'title', task.title, to, personId, at)
}

interface TaskChanges {
  title?: string
  status?: PlanningWorkItemStatus
  assigneeId?: string | null
  targetDate?: string | null
}

/** The part of `PlanningService.updateWorkItem` the phone does, for the four fields it edits. */
function updateTask(db: EditDb, taskId: string, changes: TaskChanges, options: EditOptions): void {
  guarded(() => {
    const current = requireTask(db, taskId)
    const personId = options.personId ?? null
    const at = options.now ?? Date.now()

    const title = changes.title === undefined ? current.title : validTitle(changes.title)
    const status = changes.status === undefined ? current.status : changes.status
    if (!TASK_STATUSES.includes(status)) throw new EditRefused('bad-status')
    const assigneeId = changes.assigneeId === undefined ? current.assignee_id : changes.assigneeId
    if (assigneeId !== null && assigneeId !== current.assignee_id) {
      const person = db
        .prepare('SELECT id, project_id FROM people WHERE id = ?')
        .get(assigneeId) as { id: string; project_id: string | null } | undefined
      if (!person || (person.project_id !== null && person.project_id !== current.project_id)) {
        throw new EditRefused('bad-person')
      }
    }
    const targetDate = changes.targetDate === undefined ? current.target_date : changes.targetDate
    if (targetDate !== null) {
      if (typeof targetDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        throw new EditRefused('bad-date')
      }
      if (!isIsoDate(targetDate)) throw new EditRefused('bad-date')
    }
    if (current.start_date && targetDate && compareIsoDates(current.start_date, targetDate) > 0) {
      throw new EditRefused('start-after-due')
    }
    const statusChanged = status !== current.status
    if (
      statusChanged &&
      status === 'done' &&
      db.prepare('SELECT 1 FROM planning_recurrences WHERE work_item_id = ?').get(taskId)
    ) {
      throw new EditRefused('recurring')
    }

    db.transaction(() => {
      // A new status without a column is that status's own column.
      const columnId = statusChanged ? null : current.column_id
      db.prepare(
        `UPDATE planning_work_items
         SET title = ?, status = ?, assignee_id = ?, target_date = ?, column_id = ?, updated_at = ?
         WHERE id = ?`
      ).run(title, status, assigneeId, targetDate, columnId, at, taskId)

      // `PlanningActivity.recordUpdate`, for these fields, in its order.
      if (title !== current.title) recordTitle(db, current, title, personId, at)
      if (assigneeId !== current.assignee_id)
        recordChange(db, current, 'assignee', current.assignee_id, assigneeId, personId, at)
      if (targetDate !== current.target_date) {
        recordChange(db, current, 'dueDate', current.target_date, targetDate, personId, at)
        // A due reminder planned for the old date no longer fits (`PlanningReminders.syncTask`);
        // the phone plans no new one, so a moved date has none until the PC next plans it.
        db.prepare(
          "DELETE FROM reminders WHERE work_item_id = ? AND kind = 'due' AND delivered_at IS NULL"
        ).run(taskId)
      }

      if (statusChanged) {
        db.prepare(
          `INSERT INTO planning_status_history
             (work_item_id, from_status, to_status, at, actor_kind, actor_person_id, rule_name)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(taskId, current.status, status, at, 'human', personId, null)
        // A milestone is under way once any of its work is.
        if (current.milestone_id && ['active', 'review', 'done'].includes(status)) {
          db.prepare(
            "UPDATE planning_milestones SET status = 'active', updated_at = ? WHERE id = ? AND status = 'planned'"
          ).run(at, current.milestone_id)
        }
        // A task that is no longer open keeps no pending reminder (`PlanningReminders.syncTask`).
        if (status === 'done') {
          db.prepare('DELETE FROM reminders WHERE work_item_id = ? AND delivered_at IS NULL').run(
            taskId
          )
          db.prepare(
            `UPDATE reminders SET stopped_at = ? WHERE work_item_id = ? AND keep_reminding = 1
               AND delivered_at IS NOT NULL AND stopped_at IS NULL`
          ).run(at, taskId)
        }
      }
    })()
  })
}

function validTitle(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new EditRefused('title-required')
  if (value.trim().length > MAX_TITLE) throw new EditRefused('title-too-long')
  return value.trim()
}

/** Moves a task to another status (`PlanningService.updateWorkItem`, `status`). */
export function setTaskStatus(
  db: EditDb,
  taskId: string,
  status: PlanningWorkItemStatus,
  options: EditOptions = {}
): void {
  updateTask(db, taskId, { status }, options)
}

/** Renames a task (`updateWorkItem`, `title`). */
export function renameTask(
  db: EditDb,
  taskId: string,
  title: string,
  options: EditOptions = {}
): void {
  updateTask(db, taskId, { title }, options)
}

/** Gives a task to a person of the project, or to nobody (`updateWorkItem`, `assigneeId`). */
export function setTaskAssignee(
  db: EditDb,
  taskId: string,
  personId: string | null,
  options: EditOptions = {}
): void {
  updateTask(db, taskId, { assigneeId: personId }, options)
}

/** Sets or clears a task's due date, `YYYY-MM-DD` (`updateWorkItem`, `targetDate`). */
export function setTaskDueDate(
  db: EditDb,
  taskId: string,
  date: string | null,
  options: EditOptions = {}
): void {
  updateTask(db, taskId, { targetDate: date }, options)
}

/** Ticks or unticks a checklist item (`PlanningService.setChecklistItemChecked`). */
export function setChecklistTick(
  db: EditDb,
  taskId: string,
  text: string,
  checked: boolean,
  options: EditOptions = {}
): void {
  guarded(() => {
    const current = requireTask(db, taskId)
    let criteria: unknown
    try {
      criteria = JSON.parse(current.acceptance_criteria)
    } catch {
      criteria = []
    }
    if (!Array.isArray(criteria) || !criteria.includes(text)) {
      throw new EditRefused('bad-checklist-item')
    }
    const isChecked = Boolean(
      db
        .prepare(
          'SELECT 1 FROM planning_checklist_checks WHERE work_item_id = ? AND criterion_text = ?'
        )
        .get(taskId, text)
    )
    if (isChecked === checked) return
    const at = options.now ?? Date.now()
    db.transaction(() => {
      if (checked) {
        db.prepare(
          `INSERT OR IGNORE INTO planning_checklist_checks
             (work_item_id, project_id, criterion_text, checked_at) VALUES (?, ?, ?, ?)`
        ).run(taskId, current.project_id, text, at)
      } else {
        db.prepare(
          'DELETE FROM planning_checklist_checks WHERE work_item_id = ? AND criterion_text = ?'
        ).run(taskId, text)
      }
      recordChange(
        db,
        current,
        'checklistTick',
        undefined,
        { text, checked },
        options.personId ?? null,
        at
      )
    })()
  })
}

/** Adds a comment to a task (`PlanningService.addComment`). Returns the new comment's id. */
export function addTaskComment(
  db: EditDb,
  taskId: string,
  body: string,
  options: EditOptions = {}
): string {
  return guarded(() => {
    const current = requireTask(db, taskId)
    if (typeof body !== 'string' || !body.trim()) throw new EditRefused('comment-required')
    if (body.trim().length > MAX_COMMENT_LENGTH) throw new EditRefused('comment-too-long')
    const at = options.now ?? Date.now()
    const id = uuidv4()
    db.transaction(() => {
      db.prepare(
        `INSERT INTO planning_comments
           (id, project_id, work_item_id, author_person_id, author_kind, body, created_at, updated_at, deleted_at, rule_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      ).run(
        id,
        current.project_id,
        taskId,
        options.personId ?? null,
        'human',
        body.trim(),
        at,
        at,
        null
      )
    })()
    return id
  })
}

function lastOrderKey(db: EditDb, projectId: string): string | null {
  const row = db
    .prepare('SELECT MAX(order_key) AS key FROM planning_work_items WHERE project_id = ?')
    .get(projectId) as { key: string | null }
  return row.key || null
}

/** The key of a task made now: after every other task of the project (`PlanningOrder.nextKey`). */
function nextOrderKey(db: EditDb, projectId: string): string {
  const key = orderKeyBetween(lastOrderKey(db, projectId), null)
  if (key.length <= MAX_ORDER_KEY_LENGTH) return key
  const rows = db
    .prepare('SELECT id FROM planning_work_items WHERE project_id = ? ORDER BY order_key, id')
    .all(projectId) as { id: string }[]
  const keys = spacedOrderKeys(rows.length)
  const write = db.prepare('UPDATE planning_work_items SET order_key = ? WHERE id = ?')
  rows.forEach((row, index) => write.run(keys[index], row.id))
  return orderKeyBetween(lastOrderKey(db, projectId), null)
}

/** The project's next task number, taken (`PlanningService.takeTaskNumber`). */
function takeTaskNumber(db: EditDb, projectId: string): number {
  db.prepare(
    `INSERT INTO project_task_counters (project_id, next_number)
     VALUES (?, COALESCE((SELECT MAX(number) FROM planning_work_items WHERE project_id = ?), 0) + 1)
     ON CONFLICT (project_id) DO NOTHING`
  ).run(projectId, projectId)
  const { next_number: next } = db
    .prepare('SELECT next_number FROM project_task_counters WHERE project_id = ?')
    .get(projectId) as { next_number: number }
  db.prepare('UPDATE project_task_counters SET next_number = ? WHERE project_id = ?').run(
    next + 1,
    projectId
  )
  return next
}

/**
 * Adds a task to a project, in Backlog, medium priority, at the end of the project's order
 * (`PlanningService.createWorkItem` with only a title). Returns the new task's id.
 */
export function addTask(
  db: EditDb,
  projectId: string,
  title: string,
  options: EditOptions = {}
): string {
  return guarded(() => {
    const text = validTitle(title)
    const personId = options.personId ?? null
    const at = options.now ?? Date.now()
    const id = uuidv4()
    db.transaction(() => {
      const orderKey = nextOrderKey(db, projectId)
      const number = takeTaskNumber(db, projectId)
      db.prepare(
        `INSERT INTO planning_work_items
          (id, project_id, milestone_id, title, description, status, priority, labels,
           acceptance_criteria, target_date, start_date, assignee_id, estimate, origin,
           linked_harness_task_id, auto_queue, rating, rating_note,
           parent_work_item_id, task_code, phase_code, phase_name, subtask_phase_number, subtask_phase_name,
           verification_status, verified_by, verified_at, verification_notes, created_at, updated_at,
           import_batch_id, order_key, iteration_id, show_from, someday, type_id, plan_first, number,
           impact, effort, in_triage, captured_by, column_id, subproject_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        projectId,
        null,
        text,
        '',
        'backlog',
        'medium',
        '[]',
        '[]',
        null,
        null,
        null,
        null,
        'human',
        null,
        0,
        0,
        '',
        null,
        '',
        '',
        '',
        null,
        '',
        'unverified',
        null,
        null,
        '',
        at,
        at,
        null,
        orderKey,
        null,
        null,
        0,
        null,
        'default',
        number,
        null,
        null,
        0,
        null,
        null,
        null
      )
      db.prepare(
        `INSERT INTO planning_status_history
           (work_item_id, from_status, to_status, at, actor_kind, actor_person_id, rule_name)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, null, 'backlog', at, 'human', personId, null)
      recordChange(db, { id, project_id: projectId }, 'created', undefined, undefined, personId, at)
    })()
    return id
  })
}
