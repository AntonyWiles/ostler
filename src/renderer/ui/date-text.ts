/**
 * Date words for DateField and cards. Dates are stored as `YYYY-MM-DD` in
 * local time; times and time zones never enter into it (`@shared/dates`).
 */

import { daysFromToday } from '@shared/dates'

// The calendar-date helpers live in one module for main and the renderer.
export { addDays, daysFromToday, parseIsoDate, toIsoDate } from '@shared/dates'

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/**
 * Words for a date relative to today: "Today", "Tomorrow", "In 3 days",
 * "Overdue by 2 days" (for due dates) or "2 days ago". Empty beyond a week
 * ahead, where the date itself says enough.
 */
export function relativeDateText(
  value: string,
  { today = new Date(), due = true }: { today?: Date; due?: boolean } = {}
): string {
  const days = daysFromToday(value, today)
  if (days === null) return ''
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return due ? 'Overdue by 1 day' : 'Yesterday'
  if (days < 0) return due ? `Overdue by ${plural(-days, 'day')}` : `${plural(-days, 'day')} ago`
  if (days <= 7) return `In ${plural(days, 'day')}`
  return ''
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * When something happened, in words for the near term ("just now", "5
 * minutes ago", "yesterday", "3 days ago") and as a date beyond a week. The
 * locale comes from the OS.
 */
export function relativeTimeText(at: number, now: number = Date.now()): string {
  const elapsed = Math.max(0, now - at)
  if (elapsed < MINUTE) return 'just now'
  const words = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  if (elapsed < HOUR) return words.format(-Math.floor(elapsed / MINUTE), 'minute')
  if (elapsed < DAY) return words.format(-Math.floor(elapsed / HOUR), 'hour')
  if (elapsed < 7 * DAY) return words.format(-Math.floor(elapsed / DAY), 'day')
  const date = new Date(at)
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' })
  })
}

/** The exact moment, for a tooltip: "8 Oct 2026, 14:05". */
export function absoluteTimeText(at: number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
