import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'

/**
 * The tray's menu (P8.2), as data, so it is testable: Open, Quick add, Inbox
 * with its count, Pause reminders for 1 hour, Stop all AI (only while AI or
 * agents are on), and Quit.
 */

export type TrayAction =
  'open' | 'quick-add' | 'inbox' | 'pause-reminders' | 'resume-reminders' | 'stop-ai' | 'quit'

export type TrayMenuItem = { type: 'separator' } | { label: string; action: TrayAction }

export interface TrayMenuState {
  unread: number
  /** Nexus AI is set up or AI agents are on. */
  aiOn: boolean
  /** When paused reminders resume, or null. */
  remindersPausedUntil: number | null
  /** Formats a moment as a short local time ("14:05"). */
  time: (at: number) => string
}

export const PAUSE_REMINDERS_MS = 60 * 60 * 1000

export function buildTrayMenu(state: TrayMenuState): TrayMenuItem[] {
  const separator = { type: 'separator' } as const
  return [
    { label: t('desktop:trayMenu.open'), action: 'open' },
    { label: t('desktop:trayMenu.quickAdd'), action: 'quick-add' },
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
