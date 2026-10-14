import type { NavigateRequest, NotificationType, WatchedProject } from '@shared/nexus-api'
import type { PlanningReminders } from './planning-reminders'
import { reminderText } from './inbox-sources'
import { t } from '@shared/i18n'

/** The timer never waits longer than this, and the hourly check runs this often. */
export const REMINDER_CHECK_MS = 60 * 60 * 1000

export interface ReminderServiceDependencies {
  reminders: PlanningReminders
  getProjects(): WatchedProject[]
  /** The task's title and due date, or null when it is gone. */
  getTask(workItemId: string): { title: string; targetDate: string | null } | null
  /** Plans every open task's due reminders again (`PlanningService.replanDueReminders`). */
  replanDueReminders(): void
  /** Runs the rules whose trigger is a due date being reached (R6.2), on this schedule. */
  runDueRules?(): void
  notify(
    type: NotificationType,
    title: string,
    body: string,
    projectId: string | null,
    target: NavigateRequest
  ): void
  /** Reminders were delivered: Home and the Inbox reload. */
  onDelivered(): void
  now?: () => number
  /** The system time zone, to notice a change (a reminder time is wall-clock). */
  timeZone?: () => string
}

/**
 * Fires reminders while Nexus runs (P5.6). One timer is set for the next
 * pending reminder and planned again whenever reminders change; an hourly
 * check backs it up and notices a time zone change. Reminders that came due
 * while Nexus was closed are delivered at start as one summary notification.
 *
 * Delivering a reminder marks it delivered, which makes it an Inbox item;
 * the desktop notification is shown only if the settings allow it (the gate
 * is `NotificationService.shouldNotify`: on, this source on, not quiet hours,
 * the project enabled). Reminders fire only while Nexus is running; with
 * background mode (P8.2) that includes while its window is closed.
 */
export class ReminderService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private hourly: ReturnType<typeof setInterval> | null = null
  private zone = ''
  /** Reminders wait until this moment (the tray's "Pause reminders for 1 hour"); in memory only. */
  private paused: number | null = null
  private readonly now: () => number
  private readonly timeZone: () => string

  constructor(private readonly deps: ReminderServiceDependencies) {
    this.now = deps.now ?? Date.now
    this.timeZone =
      deps.timeZone ??
      (() =>
        `${Intl.DateTimeFormat().resolvedOptions().timeZone}|${new Date().getTimezoneOffset()}`)
  }

  start(): void {
    this.zone = this.timeZone()
    this.runDueRules()
    this.deliverMissed()
    this.plan()
    this.hourly = setInterval(() => this.check(), REMINDER_CHECK_MS)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.hourly) clearInterval(this.hourly)
    this.timer = null
    this.hourly = null
  }

  private enabledIds(): string[] {
    return this.deps
      .getProjects()
      .filter((project) => project.enabled)
      .map((project) => project.id)
  }

  /**
   * Holds every reminder until `until` (or releases them, with null). What
   * comes due meanwhile is delivered when the pause ends, as usual.
   */
  pauseUntil(until: number | null): void {
    this.paused = until
    this.plan()
  }

  /** When a pause ends, or null when reminders are not paused. */
  pausedUntil(): number | null {
    if (this.paused !== null && this.paused <= this.now()) this.paused = null
    return this.paused
  }

  /** Sets the timer for the next pending reminder. Call after anything changes. */
  plan(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const next = this.deps.reminders.nextAt(this.enabledIds())
    if (next === null) return
    const at = Math.max(next, this.pausedUntil() ?? 0)
    const delay = Math.min(Math.max(0, at - this.now()), REMINDER_CHECK_MS)
    this.timer = setTimeout(() => {
      this.timer = null
      this.fire()
      this.plan()
    }, delay)
  }

  /** The hourly check: a time zone change re-plans due reminders, then anything due fires. */
  check(): void {
    const zone = this.timeZone()
    if (zone !== this.zone) {
      this.zone = zone
      this.deps.replanDueReminders()
    }
    this.runDueRules()
    this.fire()
    this.plan()
  }

  /** Due-date rules (R6.2) run at start and with every hourly check; a failure waits for the next. */
  private runDueRules(): void {
    try {
      this.deps.runDueRules?.()
    } catch (error) {
      console.error('Due-date rules failed:', error)
    }
  }

  /** The system clock or zone may have moved (resume from sleep, a zone change). */
  systemTimeChanged(): void {
    this.check()
  }

  /** The reminder setting or time changed: due reminders are planned again. */
  settingsChanged(): void {
    this.deps.replanDueReminders()
    this.plan()
  }

  /** Delivers everything due now, one notification each. */
  fire(): number {
    if (this.pausedUntil() !== null) return 0
    const due = this.deps.reminders.dueBy(this.now(), this.enabledIds())
    if (due.length === 0) return 0
    this.deps.reminders.markDelivered(
      due.map((reminder) => reminder.id),
      this.now()
    )
    for (const reminder of due) {
      const task = this.deps.getTask(reminder.workItemId)
      if (!task) continue
      const project = this.deps.getProjects().find((entry) => entry.id === reminder.projectId)
      this.deps.notify(
        'reminder',
        reminderText(task.targetDate, this.now(), project?.name ?? ''),
        task.title,
        reminder.projectId,
        { kind: 'task', projectId: reminder.projectId, taskId: reminder.workItemId }
      )
    }
    this.deps.onDelivered()
    return due.length
  }

  /** At start: reminders missed while Nexus was closed, as one summary notification. */
  deliverMissed(): number {
    const due = this.deps.reminders.dueBy(this.now(), this.enabledIds())
    if (due.length === 0) return 0
    this.deps.reminders.markDelivered(
      due.map((reminder) => reminder.id),
      this.now()
    )
    const [first] = due
    const task = due.length === 1 ? this.deps.getTask(first.workItemId) : null
    this.deps.notify(
      'reminder',
      t('desktop:reminderService.missedWhileClosed', { count: due.length }),
      task ? task.title : t('desktop:reminderService.openInboxSeeThem'),
      task ? first.projectId : null,
      task
        ? { kind: 'task', projectId: first.projectId, taskId: first.workItemId }
        : { kind: 'inbox' }
    )
    this.deps.onDelivered()
    return due.length
  }
}
