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
