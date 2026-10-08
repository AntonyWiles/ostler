import { IPC_CHANNELS } from '@shared/nexus-api'
import type { InboxSnooze, PlanningRecurrenceInput, WatchedProject } from '@shared/nexus-api'
import { shiftIsoDate, todayIsoDate } from '@shared/dates'
import { localInstant } from '@shared/reminder-settings'
import type { GettingStartedActivity } from '@shared/getting-started'
import type { HomeService } from '../services/home-service'
import type { GettingStartedService } from '../services/getting-started-service'
import type { InboxService } from '../services/inbox-service'
import type { PlanningService } from '../services/planning-service'
import { handleIpc } from './handle-ipc'

export interface HomeHandlerDependencies {
  homeService: HomeService
  gettingStartedService: GettingStartedService
  inboxService: InboxService
  planningService: PlanningService
  /** Resolves an enabled project or throws: the access check. */
  getProject(projectId: string): WatchedProject
  /** Something Home, the Inbox or the reminder timer reads changed. */
  notifyHomeChanged(): void
}

const SNOOZES: readonly InboxSnooze[] = ['hour', 'tomorrow']

/** When a snooze ends: an hour from now, or tomorrow at 09:00 local time. */
export function snoozeUntil(until: InboxSnooze, now: Date): number {
  return until === 'hour'
    ? now.getTime() + 60 * 60 * 1000
    : localInstant(shiftIsoDate(todayIsoDate(now), 1), '09:00')
}

/**
 * Home, the Inbox, and a task's repeat and reminders (P5.6). Home and the
 * Inbox are personal and cross-project; a task's calls resolve its project
 * first, as every planning call does.
 */
export function registerHomeHandlers({
  homeService,
  gettingStartedService,
  inboxService,
  planningService,
  getProject,
  notifyHomeChanged
}: HomeHandlerDependencies): void {
  const keys = (value: unknown): string[] => {
    if (!Array.isArray(value) || value.length > 500) throw new Error('Send a list of Inbox items')
    return value as string[]
  }
  const inboxChange = (change: () => void) => {
    change()
    notifyHomeChanged()
    return inboxService.list()
  }
  const task = (workItemId: string) => {
    const item = planningService.getWorkItem(workItemId)
    getProject(item.projectId)
    return item
  }

  handleIpc(IPC_CHANNELS.GET_MY_WORK, async (_event, today: string) =>
    homeService.getMyWork({ today })
  )
  handleIpc(IPC_CHANNELS.GET_NEEDS_YOU, async () => homeService.getNeedsYou())
  handleIpc(IPC_CHANNELS.GET_GETTING_STARTED, async () => gettingStartedService.read())
  handleIpc(IPC_CHANNELS.RECORD_GETTING_STARTED, async (_event, activity: unknown) =>
    gettingStartedService.record(activity as GettingStartedActivity)
  )
  handleIpc(IPC_CHANNELS.DISMISS_GETTING_STARTED, async () => gettingStartedService.dismiss())
  handleIpc(IPC_CHANNELS.GET_INBOX, async () => inboxService.list())
  handleIpc(IPC_CHANNELS.SET_INBOX_READ, async (_event, list: string[], read: boolean) =>
    inboxChange(() => inboxService.setRead(keys(list), read === true))
  )
  handleIpc(IPC_CHANNELS.ARCHIVE_INBOX_ITEMS, async (_event, list: string[]) =>
    inboxChange(() => inboxService.archive(keys(list)))
  )
  handleIpc(IPC_CHANNELS.UNARCHIVE_INBOX_ITEMS, async (_event, list: string[]) =>
    inboxChange(() => inboxService.unarchive(keys(list)))
  )
  handleIpc(IPC_CHANNELS.MARK_ALL_INBOX_READ, async () =>
    inboxChange(() => inboxService.markAllRead())
  )
  handleIpc(IPC_CHANNELS.SNOOZE_INBOX_REMINDER, async (_event, key: string, until: InboxSnooze) => {
    if (!SNOOZES.includes(until)) throw new Error('Snooze for an hour or until tomorrow')
    const match = typeof key === 'string' ? /^reminder:(.+)$/.exec(key) : null
    const reminder = match ? planningService.reminders.get(match[1]) : null
    if (!reminder) throw new Error('Only a reminder can be snoozed')
    getProject(reminder.projectId)
    return inboxChange(() => {
      planningService.reminders.reschedule(reminder.id, snoozeUntil(until, new Date()))
      // It comes back as a new, unread item.
      inboxService.forget(key)
    })
  })

  handleIpc(IPC_CHANNELS.GET_PLANNING_RECURRENCE, async (_event, workItemId: string) =>
    planningService.getRecurrence(task(workItemId).id)
  )
  handleIpc(
    IPC_CHANNELS.SET_PLANNING_RECURRENCE,
    async (_event, workItemId: string, input: PlanningRecurrenceInput | null) =>
      planningService.setRecurrence(
        task(workItemId).id,
        input ?? null,
        planningService.humanActor()
      )
  )
  handleIpc(IPC_CHANNELS.GET_PLANNING_REMINDERS, async (_event, workItemId: string) =>
    planningService.listReminders(task(workItemId).id)
  )
  handleIpc(
    IPC_CHANNELS.ADD_PLANNING_REMINDER,
    async (_event, workItemId: string, remindAt: number) =>
      planningService.addReminder(task(workItemId).id, remindAt)
  )
  handleIpc(
    IPC_CHANNELS.DELETE_PLANNING_REMINDER,
    async (_event, workItemId: string, reminderId: string) => {
      planningService.deleteReminder(task(workItemId).id, reminderId)
      return undefined
    }
  )
}
