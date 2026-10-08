/**
 * Calendar dates (`YYYY-MM-DD`): a due date is a day, not an instant
 * (data-model.md, rule 5). The one place they are parsed and compared, in
 * main and the renderer alike. A date string never goes through
 * `new Date(value)`, which reads it as UTC midnight and shifts the day east
 * or west of Greenwich; it is built from its parts in local time instead, or
 * compared as text.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** `YYYY-MM-DD` for a local date. */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Parses `YYYY-MM-DD` as a local date, or null when it is not a real day. */
export function parseIsoDate(value: string): Date | null {
  const match = ISO_DATE.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return toIsoDate(date) === value ? date : null
}

/** Whether `value` is a real calendar day written as `YYYY-MM-DD`. */
export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && parseIsoDate(value) !== null
}

/**
 * Orders two calendar dates: negative when `a` is earlier. `YYYY-MM-DD`
 * sorts as text, so no time zone can move either day.
 */
export function compareIsoDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** The local date `days` after `from`. */
export function addDays(from: Date, days: number): Date {
  const next = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  next.setDate(next.getDate() + days)
  return next
}

/** Whole days from `today` to `value` (negative when it has passed). */
export function daysFromToday(value: string, today: Date = new Date()): number | null {
  const date = parseIsoDate(value)
  if (!date) return null
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((date.getTime() - start.getTime()) / 86_400_000)
}
