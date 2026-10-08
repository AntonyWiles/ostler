import { BRAND } from '@shared/brand'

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
    { label: `Open ${BRAND.name}`, action: 'open' },
    { label: 'Quick add', action: 'quick-add' },
    { label: state.unread > 0 ? `Inbox (${state.unread})` : 'Inbox', action: 'inbox' },
    separator,
    state.remindersPausedUntil === null
      ? { label: 'Pause reminders for 1 hour', action: 'pause-reminders' }
      : {
          label: `Resume reminders (paused until ${state.time(state.remindersPausedUntil)})`,
          action: 'resume-reminders'
        },
    ...(state.aiOn ? [{ label: 'Stop all AI', action: 'stop-ai' as const }] : []),
    separator,
    { label: `Quit ${BRAND.name}`, action: 'quit' }
  ]
}
