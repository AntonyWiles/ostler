import { isIsoDate, isoDaysBetween, isoWeekday, shiftIsoDate } from './dates'

/**
 * Recurring tasks (P5.6, data-model.md). A rule says how often a task comes
 * back; the dates it lands on are computed here, in main and the renderer
 * alike, on `YYYY-MM-DD` strings only, so no time zone can move a day.
 *
 * A rule is anchored on the occurrence it belongs to: "weekly on Monday and
 * Thursday, every 2 weeks" counts its weeks from the week of the task's due
 * date, and "monthly on day 31" lands on the 30th in a 30-day month and is
 * back on the 31st the month after.
 */

export type RecurrenceUnit = 'day' | 'week' | 'month' | 'year'
export const RECURRENCE_UNITS: readonly RecurrenceUnit[] = ['day', 'week', 'month', 'year']

/** As stored in `planning_recurrences.rule`. */
export interface RecurrenceRule {
  every: RecurrenceUnit
  /** Every 1, 2, 3… units. */
  interval: number
  /** Weekly rules: 0 (Sunday) to 6 (Saturday). Absent: the anchor's weekday. */
  weekdays?: number[]
  /** Monthly and yearly rules: the day of the month, 1 to 31. Absent: the anchor's day. */
  monthDay?: number
}

/** A rule with its end. */
export interface RecurrenceSettings {
  rule: RecurrenceRule
  /** No occurrence after this day, `YYYY-MM-DD`, or null. */
  endsOn: string | null
  /** How many more occurrences may follow this one, or null for no limit. */
  remaining: number | null
}

export const MAX_RECURRENCE_INTERVAL = 99
export const MAX_RECURRENCE_COUNT = 999

/** The checked form of what a caller sent, or an error saying what is wrong. */
export function normalizeRecurrence(value: unknown): RecurrenceSettings {
  if (!value || typeof value !== 'object') throw new Error('A repeat rule is required')
  const input = value as Record<string, unknown>
  const rule = normalizeRule(input.rule)
  let endsOn: string | null = null
  if (input.endsOn !== undefined && input.endsOn !== null && input.endsOn !== '') {
    if (!isIsoDate(input.endsOn)) throw new Error('The repeat end date must use YYYY-MM-DD')
    endsOn = input.endsOn
  }
  let remaining: number | null = null
  if (input.remaining !== undefined && input.remaining !== null) {
    if (
      typeof input.remaining !== 'number' ||
      !Number.isInteger(input.remaining) ||
      input.remaining < 0 ||
      input.remaining > MAX_RECURRENCE_COUNT
    ) {
      throw new Error(
        `The number of repeats must be a whole number from 0 to ${MAX_RECURRENCE_COUNT}`
      )
    }
    remaining = input.remaining
  }
  if (endsOn !== null && remaining !== null) {
    throw new Error('A repeat ends on a date or after a number of times, not both')
  }
  return { rule, endsOn, remaining }
}

export function normalizeRule(value: unknown): RecurrenceRule {
  if (!value || typeof value !== 'object') throw new Error('A repeat rule is required')
  const input = value as Record<string, unknown>
  if (!RECURRENCE_UNITS.includes(input.every as RecurrenceUnit)) {
    throw new Error('A repeat rule needs every: day, week, month or year')
  }
  const every = input.every as RecurrenceUnit
  const interval = input.interval === undefined ? 1 : input.interval
  if (
    typeof interval !== 'number' ||
    !Number.isInteger(interval) ||
    interval < 1 ||
    interval > MAX_RECURRENCE_INTERVAL
  ) {
    throw new Error(`A repeat interval must be a whole number from 1 to ${MAX_RECURRENCE_INTERVAL}`)
  }
  const rule: RecurrenceRule = { every, interval }
  if (input.weekdays !== undefined && input.weekdays !== null) {
    if (every !== 'week') throw new Error('Only a weekly repeat can choose weekdays')
    if (
      !Array.isArray(input.weekdays) ||
      input.weekdays.length === 0 ||
      input.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    ) {
      throw new Error('Weekdays must be numbers from 0 (Sunday) to 6 (Saturday)')
    }
    rule.weekdays = [...new Set(input.weekdays as number[])].sort((a, b) => a - b)
  }
  if (input.monthDay !== undefined && input.monthDay !== null) {
    if (every !== 'month' && every !== 'year') {
      throw new Error('Only a monthly or yearly repeat can choose a day of the month')
    }
    const day = input.monthDay
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) {
      throw new Error('The day of the month must be from 1 to 31')
    }
    rule.monthDay = day
  }
  return rule
}

function parts(value: string): [number, number, number] {
  const [y, m, d] = value.split('-').map(Number)
  return [y, m, d]
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** The given day in month `m` of year `y`, or the month's last day when it is shorter. */
function clampedDay(y: number, m: number, day: number): string {
  return iso(y, m, Math.min(day, daysInMonth(y, m)))
}

/** Monday of the week `value` falls in. */
function mondayOf(value: string): string {
  return shiftIsoDate(value, -((isoWeekday(value) + 6) % 7))
}

/**
 * The first day on the rule's schedule, anchored at `anchor`, that is after
 * `anchor` and on or after `from`.
 */
export function firstRuleDateFrom(rule: RecurrenceRule, anchor: string, from: string): string {
  const start = from > anchor ? from : shiftIsoDate(anchor, 1)
  const n = rule.interval
  switch (rule.every) {
    case 'day': {
      const k = Math.max(1, Math.ceil(isoDaysBetween(anchor, start) / n))
      return shiftIsoDate(anchor, k * n)
    }
    case 'week': {
      const weekdays = rule.weekdays?.length ? rule.weekdays : [isoWeekday(anchor)]
      const anchorWeek = mondayOf(anchor)
      // Jump to the first week on the schedule at or before `start`'s week.
      const weeks = Math.floor(isoDaysBetween(anchorWeek, mondayOf(start)) / 7)
      let week = shiftIsoDate(anchorWeek, Math.max(0, weeks - (weeks % n)) * 7)
      for (;;) {
        for (let offset = 0; offset < 7; offset += 1) {
          const day = shiftIsoDate(week, offset)
          if (day >= start && weekdays.includes(isoWeekday(day))) return day
        }
        week = shiftIsoDate(week, 7 * n)
      }
    }
    case 'month': {
      const [ay, am, ad] = parts(anchor)
      const day = rule.monthDay ?? ad
      const [sy, sm] = parts(start)
      const months = (sy - ay) * 12 + (sm - am)
      let k = Math.max(0, months - (months % n))
      for (;;) {
        const index = am - 1 + k
        const candidate = clampedDay(ay + Math.floor(index / 12), (index % 12) + 1, day)
        if (candidate >= start) return candidate
        k += n
      }
    }
    case 'year': {
      const [ay, am, ad] = parts(anchor)
      const day = rule.monthDay ?? ad
      const [sy] = parts(start)
      const years = sy - ay
      let k = Math.max(0, years - (years % n))
      for (;;) {
        const candidate = clampedDay(ay + k, am, day)
        if (candidate >= start) return candidate
        k += n
      }
    }
  }
}

/**
 * When the next occurrence of a finished recurring task is due (P5.6): the
 * first rule date after the old due date that is today or later, so a task
 * finished late catches up rather than arriving already overdue. A task with
 * no due date counts from today. Null when the repeat has ended.
 */
export function nextOccurrenceDate(
  settings: RecurrenceSettings,
  dueDate: string | null,
  today: string
): string | null {
  if (settings.remaining !== null && settings.remaining <= 0) return null
  const anchor = dueDate ?? today
  const next = firstRuleDateFrom(settings.rule, anchor, today)
  if (settings.endsOn !== null && next > settings.endsOn) return null
  return next
}

/** The settings the next occurrence carries: one fewer remaining when counted. */
export function advanceRecurrence(settings: RecurrenceSettings): RecurrenceSettings {
  return {
    rule: settings.rule,
    endsOn: settings.endsOn,
    remaining: settings.remaining === null ? null : Math.max(0, settings.remaining - 1)
  }
}

function weekdayName(day: number, locale?: string): string {
  // 2026-10-04 was a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(2026, 9, 4 + day))
}

function ordinalDay(day: number): string {
  const tens = day % 100
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : day % 10 === 1
        ? 'st'
        : day % 10 === 2
          ? 'nd'
          : day % 10 === 3
            ? 'rd'
            : 'th'
  return `${day}${suffix}`
}

const UNIT_NAMES: Record<RecurrenceUnit, [string, string]> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
  year: ['year', 'years']
}

const SIMPLE: Record<RecurrenceUnit, string> = {
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
  year: 'Yearly'
}

/** "Weekly on Mon and Thu", "Every 2 weeks on Mon", "Monthly on the 31st", "Every 3 days". */
export function describeRecurrence(rule: RecurrenceRule, locale?: string): string {
  const head =
    rule.interval === 1 ? SIMPLE[rule.every] : `Every ${rule.interval} ${UNIT_NAMES[rule.every][1]}`
  if (rule.every === 'week' && rule.weekdays?.length) {
    if (rule.interval === 1 && rule.weekdays.join(',') === '1,2,3,4,5') return 'Every weekday'
    const names = rule.weekdays.map((day) => weekdayName(day, locale))
    const list =
      names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    return `${head} on ${list}`
  }
  if (rule.every === 'month' && rule.monthDay) return `${head} on the ${ordinalDay(rule.monthDay)}`
  return head
}
