import { t } from '@shared/i18n'

/**
 * The tray's menu (P8.2), as data, so it is testable: Open, Quick add, Snip
 * to task (N4.2a), Inbox
 * with its count, Pause reminders for 1 hour, Stop all AI (only while AI or
 * agents are on), and Quit. While a timer runs (R2.3), Stop timer comes
 * first, naming its task.
 */

export type TrayAction =
  | 'open'
  | 'quick-add'
  | 'snip'
  | 'inbox'
  | 'stop-timer'
  | 'pause-reminders'
  | 'resume-reminders'
  | 'stop-ai'
  | 'quit'

export type TrayMenuItem = { type: 'separator' } | { label: string; action: TrayAction }

export interface TrayMenuState {
  unread: number
  /** Nexus AI is set up or AI agents are on. */
  aiOn: boolean
  /** When paused reminders resume, or null. */
  remindersPausedUntil: number | null
  /** The running timer's task title, or null when no timer runs. */
  timerTask?: string | null
  /** Formats a moment as a short local time ("14:05"). */
  time: (at: number) => string
}

export const PAUSE_REMINDERS_MS = 60 * 60 * 1000

export function buildTrayMenu(state: TrayMenuState): TrayMenuItem[] {
  const separator = { type: 'separator' } as const
  const timer: TrayMenuItem[] =
    state.timerTask === null || state.timerTask === undefined
      ? []
      : [
          {
            label: t('desktop:trayMenu.stopTimer', { task: shortTitle(state.timerTask) }),
            action: 'stop-timer'
          },
          separator
        ]
  return [
    ...timer,
    { label: t('desktop:trayMenu.open'), action: 'open' },
    { label: t('desktop:trayMenu.quickAdd'), action: 'quick-add' },
    { label: t('desktop:trayMenu.snipToTask'), action: 'snip' },
    {
      label:
        state.unread > 0
          ? t('desktop:trayMenu.inbox', { unread: state.unread })
          : t('desktop:trayMenu.inbox2'),
      action: 'inbox'
    },
    separator,
    state.remindersPausedUntil === null
      ? { label: t('desktop:trayMenu.pauseReminders1Hour'), action: 'pause-reminders' }
      : {
          label: t('desktop:trayMenu.resumeRemindersPausedUntil', {
            time: state.time(state.remindersPausedUntil)
          }),
          action: 'resume-reminders'
        },
    ...(state.aiOn ? [{ label: t('desktop:trayMenu.stopAllAi'), action: 'stop-ai' as const }] : []),
    separator,
    { label: t('desktop:trayMenu.quit'), action: 'quit' }
  ]
}

/**
 * A task title short enough for a menu item, with each "&" doubled: Windows
 * reads a single "&" in a menu label as the next letter's access key and hides it.
 */
function shortTitle(title: string): string {
  const clean = title.replace(/\s+/g, ' ').trim()
  const short = clean.length > 40 ? `${clean.slice(0, 39)}…` : clean
  return short.replace(/&/g, '&&')
}
