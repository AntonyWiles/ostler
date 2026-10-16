import { compareIsoDates, isIsoDate, isoDaysBetween, shiftIsoDate } from '../dates'
import { t } from '../i18n'

/*
 * Reading a calendar file (N3.2): a small iCalendar (RFC 5545) reader of our
 * own, with no dependency (decision N4). It unfolds lines, reads each
 * `VEVENT`'s `SUMMARY`, `DTSTART`, `DTEND`, `UID` and `RRULE`, and keeps
 * all-day events (`VALUE=DATE`, or a bare eight-digit date). `DTEND` is
 * exclusive, so an event ending on the 26th covers the 25th. A yearly repeat
 * on a fixed date (`RRULE:FREQ=YEARLY` with nothing but `UNTIL`, `COUNT` or
 * `INTERVAL`) is expanded for the next five years; any other repeat, and
 * every timed event, is listed as skipped.
 *
 * The file is untrusted data: its size, its number of events and the length
 * of its lines are limited, nothing in it is followed (no URL, no
 * attachment, no include), and its text is only ever shown as text. Pure, so
 * N3.3a can extend it to timed events and other repeats.
 */

/** The biggest calendar file read, in bytes of text. */
export const MAX_ICS_BYTES = 5 * 1024 * 1024
/** The most events one file may hold. */
export const MAX_ICS_EVENTS = 10_000
/** The longest unfolded line read. */
export const MAX_ICS_LINE_LENGTH = 10_000
/** How many years ahead a yearly repeat is expanded. */
export const ICS_REPEAT_YEARS = 5
/** The longest event name kept; longer ones are cut. */
const MAX_SUMMARY = 80

export interface IcsAllDayEvent {
  uid: string | null
  name: string
  /** `YYYY-MM-DD`, inclusive. */
  firstDate: string
  lastDate: string
}

export interface IcsSkippedEvent {
  name: string
  reason: 'timed' | 'repeat' | 'no-date'
}

export interface IcsReadResult {
  events: IcsAllDayEvent[]
  skipped: IcsSkippedEvent[]
}

/** A file the reader refuses, with a plain message. */
export class IcsReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IcsReadError'
  }
}

interface Property {
  name: string
  params: Record<string, string>
  value: string
}

/** Lines with their folds joined (RFC 5545 §3.1: CRLF then a space or tab continues a line). */
function unfold(text: string): string[] {
  const lines: string[] = []
  for (const raw of text.split(/\r\n|\n|\r/)) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += raw.slice(1)
    } else {
      lines.push(raw)
    }
    if (lines.length > 0 && lines[lines.length - 1].length > MAX_ICS_LINE_LENGTH)
      throw new IcsReadError(t('errors:icsRead.lineTooLong'))
  }
  return lines
}

/** `NAME;PARAM=VALUE:value`, or null for a line that is not a property. */
function parseLine(line: string): Property | null {
  // The first colon outside a quoted parameter value ends the name and parameters.
  let quoted = false
  let colon = -1
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (char === '"') quoted = !quoted
    else if (char === ':' && !quoted) {
      colon = index
      break
    }
  }
  if (colon <= 0) return null
  const [name, ...rawParams] = line.slice(0, colon).split(';')
  const params: Record<string, string> = {}
  for (const param of rawParams) {
    const equals = param.indexOf('=')
    if (equals > 0)
      params[param.slice(0, equals).toUpperCase()] = param.slice(equals + 1).replace(/"/g, '')
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) }
}

/** TEXT unescaped (RFC 5545 §3.3.11), one line, cut to a name's length. */
function unescapeText(value: string): string {
  const text = value
    .replace(/\\[nN]/g, ' ')
    .replace(/\\([\\;,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return [...text].slice(0, MAX_SUMMARY).join('')
}

/** `20261225` as `2026-12-25`, or null. */
function dateValue(value: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim())
  if (!match) return null
  const date = `${match[1]}-${match[2]}-${match[3]}`
  return isIsoDate(date) ? date : null
}

/** Whether a DTSTART or DTEND holds a date, not a date and time. */
function isDateOnly(property: Property): boolean {
  return property.params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(property.value.trim())
}

interface YearlyRule {
  interval: number
  count: number | null
  until: string | null
}

/** A yearly repeat on a fixed date, or null for any other rule. */
function yearlyRule(value: string): YearlyRule | null {
  const parts = new Map<string, string>()
  for (const part of value.split(';')) {
    const equals = part.indexOf('=')
    if (equals <= 0) return null
    parts.set(part.slice(0, equals).toUpperCase(), part.slice(equals + 1).trim())
  }
  if (parts.get('FREQ')?.toUpperCase() !== 'YEARLY') return null
  for (const key of parts.keys())
    if (!['FREQ', 'UNTIL', 'COUNT', 'INTERVAL'].includes(key)) return null
  const interval = parts.has('INTERVAL') ? Number(parts.get('INTERVAL')) : 1
  const count = parts.has('COUNT') ? Number(parts.get('COUNT')) : null
  if (!Number.isInteger(interval) || interval < 1 || interval > 100) return null
  if (count !== null && (!Number.isInteger(count) || count < 1)) return null
  let until: string | null = null
  if (parts.has('UNTIL')) {
    until = dateValue(parts.get('UNTIL')!.slice(0, 8))
    if (!until) return null
  }
  return { interval, count, until }
}

/** `date` moved by whole years, or null when that day does not exist (29 February). */
function inYear(date: string, year: number): string | null {
  const moved = `${String(year).padStart(4, '0')}${date.slice(4)}`
  return isIsoDate(moved) ? moved : null
}

/** The occurrences of a yearly event from this year to five years ahead. */
function expandYearly(event: IcsAllDayEvent, rule: YearlyRule, today: string): IcsAllDayEvent[] {
  const firstYear = Number(event.firstDate.slice(0, 4))
  const fromYear = Number(today.slice(0, 4))
  const toYear = fromYear + ICS_REPEAT_YEARS
  const span = isoDaysBetween(event.firstDate, event.lastDate)
  const result: IcsAllDayEvent[] = []
  for (let index = 0; ; index++) {
    if (rule.count !== null && index >= rule.count) break
    const year = firstYear + index * rule.interval
    if (year > toYear) break
    const firstDate = inYear(event.firstDate, year)
    if (!firstDate) continue
    if (rule.until && compareIsoDates(firstDate, rule.until) > 0) break
    if (year < fromYear) continue
    result.push({ ...event, firstDate, lastDate: shiftIsoDate(firstDate, span) })
  }
  return result
}

/**
 * Reads a calendar file's all-day events. `today` (`YYYY-MM-DD`) is where
 * yearly repeats start from. Throws `IcsReadError` for a file that is too
 * big, has too many events or long lines, or is not a calendar at all.
 */
export function readIcs(text: string, options: { today: string }): IcsReadResult {
  if (typeof text !== 'string') throw new IcsReadError(t('errors:icsRead.notCalendar'))
  if (text.length > MAX_ICS_BYTES) throw new IcsReadError(t('errors:icsRead.tooBig'))
  const lines = unfold(text.replace(/^\uFEFF/, ''))
  if (!lines.some((line) => line.trim().toUpperCase() === 'BEGIN:VCALENDAR'))
    throw new IcsReadError(t('errors:icsRead.notCalendar'))

  const events: IcsAllDayEvent[] = []
  const skipped: IcsSkippedEvent[] = []
  let current: Property[] | null = null
  let depth = 0
  let eventCount = 0
  for (const line of lines) {
    const upper = line.trim().toUpperCase()
    if (upper === 'BEGIN:VEVENT' && current === null) {
      eventCount++
      if (eventCount > MAX_ICS_EVENTS) throw new IcsReadError(t('errors:icsRead.tooManyEvents'))
      current = []
      depth = 0
      continue
    }
    if (current === null) continue
    if (upper.startsWith('BEGIN:')) {
      // An alarm or other part inside the event: its lines are not the event's.
      depth++
      continue
    }
    if (upper.startsWith('END:') && depth > 0) {
      depth--
      continue
    }
    if (upper === 'END:VEVENT') {
      readEvent(current, options.today, events, skipped)
      current = null
      continue
    }
    if (depth > 0) continue
    const property = parseLine(line)
    if (property) current.push(property)
  }
  if (current !== null) throw new IcsReadError(t('errors:icsRead.unfinished'))
  events.sort((a, b) => compareIsoDates(a.firstDate, b.firstDate) || a.name.localeCompare(b.name))
  return { events, skipped }
}

function readEvent(
  properties: Property[],
  today: string,
  events: IcsAllDayEvent[],
  skipped: IcsSkippedEvent[]
): void {
  const find = (name: string) => properties.find((property) => property.name === name)
  const summary = find('SUMMARY')
  const name = summary ? unescapeText(summary.value) : ''
  const shownName = name || t('errors:icsRead.untitled')
  const start = find('DTSTART')
  if (!start) {
    skipped.push({ name: shownName, reason: 'no-date' })
    return
  }
  if (!isDateOnly(start)) {
    skipped.push({ name: shownName, reason: 'timed' })
    return
  }
  const firstDate = dateValue(start.value)
  if (!firstDate) {
    skipped.push({ name: shownName, reason: 'no-date' })
    return
  }
  // DTEND is exclusive: the day after the last day. Without one, a single day.
  const end = find('DTEND')
  let lastDate = firstDate
  if (end) {
    const endDate = isDateOnly(end) ? dateValue(end.value) : null
    if (!endDate) {
      skipped.push({ name: shownName, reason: 'timed' })
      return
    }
    const before = shiftIsoDate(endDate, -1)
    lastDate = compareIsoDates(before, firstDate) < 0 ? firstDate : before
  }
  const uid = find('UID')?.value.trim().slice(0, 255) || null
  const event: IcsAllDayEvent = { uid, name: shownName, firstDate, lastDate }
  const repeat = find('RRULE')
  if (!repeat) {
    events.push(event)
    return
  }
  // Exceptions and extra dates change a repeat in ways this reader does not follow.
  const rule = find('EXDATE') || find('RDATE') ? null : yearlyRule(repeat.value)
  if (!rule) {
    skipped.push({ name: shownName, reason: 'repeat' })
    return
  }
  events.push(...expandYearly(event, rule, today))
}
