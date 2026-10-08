/**
 * Calendar-date helpers for DateField. Dates are stored as `YYYY-MM-DD` in
 * local time; times and time zones never enter into it.
 */

/** `YYYY-MM-DD` for a local date. */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** The local date `days` after `from`. */
export function addDays(from: Date, days: number): Date {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  next.setDate(next.getDate() + days)
  return next
}

/** Parses `YYYY-MM-DD` as a local date, or null when it is not one. */
export function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return toIsoDate(date) === value ? date : null
}

/** Whole days from `today` to `value` (negative when it has passed). */
export function daysFromToday(value: string, today: Date = new Date()): number | null {
  const date = parseIsoDate(value)
  if (!date) return null
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((date.getTime() - start.getTime()) / 86_400_000)
}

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
