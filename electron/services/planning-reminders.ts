import type Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import type {
  NexusConfig,
  PlanningReminder,
  PlanningWorkItem,
  ReminderKind
} from '@shared/nexus-api'
import { dueReminderInstants } from '@shared/reminder-settings'
import { t } from '@shared/i18n'

interface ReminderRow {
  id: string
  project_id: string
  work_item_id: string
  remind_at: number
  kind: ReminderKind
  delivered_at: number | null
  dismissed_at: number | null
}

export type ReminderSettings = Pick<NexusConfig['notifications'], 'dueReminders' | 'reminderTime'>

/** The longest a custom reminder may be set ahead: ten years. */
const MAX_AHEAD_MS = 10 * 366 * 24 * 60 * 60 * 1000

/**
 * The `reminders` table (P5.6). Plain reads and writes, plus the one rule
 * that keeps a task's due reminders in step with it: `syncTask` runs inside
 * `PlanningService`'s write transaction for every create, edit, archive,
 * delete and restore, so no surface can leave a reminder behind.
 *
 * A due reminder is planned from the due date and the reminder time in local
 * time; a custom one is the instant the person chose. Neither survives the
 * task being done, archived or in the recycle bin. Delivered rows stay: they
 * are the Inbox's reminder items.
 */
export class PlanningReminders {
  constructor(
    private readonly db: Database.Database,
    private readonly getSettings: () => ReminderSettings
  ) {}

  /** Brings a task's pending reminders in line with the task. */
  syncTask(item: PlanningWorkItem, now: number): void {
    const open = item.status !== 'done' && !item.archivedAt && !item.deletedAt
    if (!open) {
      this.db
        .prepare('DELETE FROM reminders WHERE work_item_id = ? AND delivered_at IS NULL')
        .run(item.id)
      return
    }
    const settings = this.getSettings()
    const wanted =
      item.targetDate && settings.dueReminders !== 'off'
        ? dueReminderInstants(item.targetDate, settings.dueReminders, settings.reminderTime).filter(
            (at) => at > now
          )
        : []
    const rows = this.db
      .prepare("SELECT * FROM reminders WHERE work_item_id = ? AND kind = 'due'")
      .all(item.id) as ReminderRow[]
    const remove = this.db.prepare('DELETE FROM reminders WHERE id = ?')
    for (const row of rows) {
      if (row.delivered_at === null && !wanted.includes(row.remind_at)) remove.run(row.id)
    }
    const known = new Set(rows.map((row) => row.remind_at))
    for (const at of wanted) {
      if (!known.has(at)) this.insert(item, at, 'due')
    }
  }

  addCustom(item: PlanningWorkItem, remindAt: number, now: number): PlanningReminder {
    if (!Number.isFinite(remindAt) || !Number.isInteger(remindAt)) {
      throw new Error(t('errors:planningReminders.reminderNeedsTime'))
    }
    if (remindAt <= now) throw new Error(t('errors:planningReminders.chooseTimeFuture'))
    if (remindAt > now + MAX_AHEAD_MS)
      throw new Error(t('errors:planningReminders.chooseTimeWithinTen'))
    if (item.status === 'done' || item.archivedAt || item.deletedAt) {
      throw new Error(t('errors:planningReminders.finishedArchivedDeletedTask'))
    }
    return this.insert(item, remindAt, 'custom')
  }

  private insert(item: PlanningWorkItem, remindAt: number, kind: ReminderKind): PlanningReminder {
    const reminder: PlanningReminder = {
      id: uuidv4(),
      projectId: item.projectId,
      workItemId: item.id,
      remindAt,
      kind,
      deliveredAt: null,
      dismissedAt: null
    }
    this.db
      .prepare(
        `INSERT INTO reminders (id, project_id, work_item_id, remind_at, kind, delivered_at, dismissed_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL)`
      )
      .run(reminder.id, reminder.projectId, reminder.workItemId, remindAt, kind)
    return reminder
  }

  get(id: string): PlanningReminder | null {
    const row = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as
      ReminderRow | undefined
    return row ? toReminder(row) : null
  }

  /** A task's reminders still to come, soonest first. */
  pendingForTask(workItemId: string): PlanningReminder[] {
    return (
      this.db
        .prepare(
          'SELECT * FROM reminders WHERE work_item_id = ? AND delivered_at IS NULL ORDER BY remind_at'
        )
        .all(workItemId) as ReminderRow[]
    ).map(toReminder)
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
  }

  /** Every pending reminder in these projects due by `now`, oldest first. */
  dueBy(now: number, projectIds: string[]): PlanningReminder[] {
    if (projectIds.length === 0) return []
    return (
      this.db
        .prepare(
          `SELECT * FROM reminders WHERE delivered_at IS NULL AND remind_at <= ?
             AND project_id IN (${projectIds.map(() => '?').join(', ')})
           ORDER BY remind_at`
        )
        .all(now, ...projectIds) as ReminderRow[]
    ).map(toReminder)
  }

  /** The soonest pending reminder in these projects, or null. */
  nextAt(projectIds: string[]): number | null {
    if (projectIds.length === 0) return null
    const row = this.db
      .prepare(
        `SELECT MIN(remind_at) AS at FROM reminders WHERE delivered_at IS NULL
           AND project_id IN (${projectIds.map(() => '?').join(', ')})`
      )
      .get(...projectIds) as { at: number | null }
    return row.at
  }

  markDelivered(ids: string[], at: number): void {
    const update = this.db.prepare('UPDATE reminders SET delivered_at = ? WHERE id = ?')
    this.db.transaction(() => ids.forEach((id) => update.run(at, id)))()
  }

  /** Delivered, not dismissed, in these projects: the Inbox's reminder items. */
  delivered(projectIds: string[]): PlanningReminder[] {
    if (projectIds.length === 0) return []
    return (
      this.db
        .prepare(
          `SELECT * FROM reminders WHERE delivered_at IS NOT NULL AND dismissed_at IS NULL
             AND project_id IN (${projectIds.map(() => '?').join(', ')})
           ORDER BY delivered_at DESC`
        )
        .all(...projectIds) as ReminderRow[]
    ).map(toReminder)
  }

  /**
   * Back to pending, at a new time: a snooze. It becomes a custom reminder,
   * so editing the task's due date does not plan it away.
   */
  reschedule(id: string, remindAt: number): void {
    this.db
      .prepare(
        "UPDATE reminders SET remind_at = ?, delivered_at = NULL, kind = 'custom' WHERE id = ?"
      )
      .run(remindAt, id)
  }
}

function toReminder(row: ReminderRow): PlanningReminder {
  return {
    id: row.id,
    projectId: row.project_id,
    workItemId: row.work_item_id,
    remindAt: row.remind_at,
    kind: row.kind,
    deliveredAt: row.delivered_at,
    dismissedAt: row.dismissed_at
  }
}
