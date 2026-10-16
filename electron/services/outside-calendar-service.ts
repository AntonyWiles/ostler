import Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import {
  MAX_CALENDAR_NAME,
  MAX_EVENTS_RANGE_DAYS,
  type AddCalendarTextInput,
  type CalendarEventsQuery,
  type CalendarFilePreview,
  type CalendarOccurrence,
  type OutsideCalendar,
  type StoredCalendar,
  type UpdateCalendarInput
} from '@shared/nexus-api'
import { compareIsoDates, isIsoDate, isoDaysBetween, shiftIsoDate } from '@shared/dates'
import { readIcsCalendar, type IcsCalendarRead } from '@shared/import/ics-read'
import { expandCalendarEvents } from '@shared/calendar/expand-events'
import { DAY_MS, parseRRule, wallDate, wallFromKey } from '@shared/calendar/ics-rrule'
import { isIanaZone, systemTimeZone } from '@shared/calendar/ics-time'
import { PROJECT_COLORS, isHexColor } from '@shared/project-colors'
import { t } from '@shared/i18n'
import {
  OutsideCalendarRepository,
  type EventWithBounds
} from './database/outside-calendar-repository'

export interface OutsideCalendarServiceDependencies {
  /** Reads a calendar file the person chose, after a size check. Main only. */
  readFile(path: string): string
  /** The person's IANA time zone; the computer's by default. */
  timeZone?(): string
  now?(): number
}

/** A calendar as callers see it: its stored time zones stay inside. */
function shown(calendar: StoredCalendar): OutsideCalendar {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { timeZones, ...rest } = calendar
  return rest
}

/**
 * Outside calendars (N3.3a, decision N26): `.ics` files whose events show
 * read-only beside tasks. Every surface (IPC, the automation API) goes
 * through here. A file is read only when it is added or reloaded; reloading
 * replaces that calendar's events and nothing else. Events never become
 * work by themselves, and never reach search, exports or the project file:
 * nothing outside this service and its repository reads their tables.
 * Removing a calendar can be undone until Nexus next starts.
 */
export class OutsideCalendarService {
  private readonly db: Database.Database
  private readonly repository: OutsideCalendarRepository

  constructor(
    dbPath: string,
    private readonly deps: OutsideCalendarServiceDependencies
  ) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.repository = new OutsideCalendarRepository(this.db)
    // A removal is undoable only while Nexus runs.
    this.repository.purgeRemoved()
  }

  close(): void {
    this.db.close()
  }

  list(): OutsideCalendar[] {
    return this.repository.list().map(shown)
  }

  get(id: string): OutsideCalendar {
    return shown(this.require(id))
  }

  /** What a file holds, without adding it. */
  preview(text: string, fileName = ''): CalendarFilePreview {
    const read = this.read(text)
    return {
      fileName,
      readCount: read.readCount,
      skippedCount: read.skippedCount,
      shownOnceCount: read.shownOnceCount
    }
  }

  /** Adds a calendar from a file the person chose; its path is kept for Reload. */
  addFile(input: { path: string; name: string; color?: string }): OutsideCalendar {
    if (typeof input?.path !== 'string' || !input.path)
      throw new Error(t('errors:outsideCalendars.needsFile'))
    return this.add(
      { name: input.name, color: input.color, text: this.deps.readFile(input.path) },
      input.path
    )
  }

  /** Adds a calendar from `.ics` text (the automation API); it has no path to reload from. */
  addText(input: AddCalendarTextInput): OutsideCalendar {
    return this.add(input, null)
  }

  /** Reads the calendar's file again and replaces its events. */
  reload(id: string): OutsideCalendar {
    const calendar = this.require(id)
    if (!calendar.path) throw new Error(t('errors:outsideCalendars.noFile'))
    return this.replace(calendar, this.deps.readFile(calendar.path))
  }

  /** Replaces a calendar's events from new `.ics` text. */
  replaceText(id: string, text: string): OutsideCalendar {
    return this.replace(this.require(id), text)
  }

  update(id: string, updates: UpdateCalendarInput): OutsideCalendar {
    const current = this.require(id)
    const next: StoredCalendar = {
      ...current,
      name: updates?.name === undefined ? current.name : this.name(updates.name),
      color: updates?.color === undefined ? current.color : this.color(updates.color),
      hidden: updates?.hidden === undefined ? current.hidden : updates.hidden === true,
      updatedAt: this.now()
    }
    this.repository.update(next)
    return shown(next)
  }

  /** Removes a calendar; `restore` puts it back until Nexus next starts. */
  remove(id: string): OutsideCalendar {
    const calendar = this.require(id)
    this.repository.setRemoved(id, this.now())
    return shown(calendar)
  }

  restore(id: string): OutsideCalendar {
    if (typeof id !== 'string' || !id) throw new Error(t('errors:outsideCalendars.notFound'))
    const calendar = this.repository.get(id)
    if (!calendar) throw new Error(t('errors:outsideCalendars.notFound'))
    this.repository.setRemoved(id, null)
    return shown(calendar)
  }

  /**
   * The occurrences between two dates in the person's time zone: one query
   * for the range, then repeats expanded for that range only.
   */
  events(query: CalendarEventsQuery): CalendarOccurrence[] {
    if (!isIsoDate(query?.from) || !isIsoDate(query?.to))
      throw new Error(t('errors:outsideCalendars.badRange'))
    if (compareIsoDates(query.to, query.from) < 0)
      throw new Error(t('errors:outsideCalendars.badRange'))
    if (isoDaysBetween(query.from, query.to) > MAX_EVENTS_RANGE_DAYS)
      throw new Error(t('errors:outsideCalendars.rangeTooWide', { max: MAX_EVENTS_RANGE_DAYS }))
    if (query.calendarId !== undefined) this.require(query.calendarId)
    const timeZone =
      typeof query.timeZone === 'string' && isIanaZone(query.timeZone)
        ? query.timeZone
        : this.timeZone()
    // A day either side, for events written in other zones.
    const events = this.repository.eventsBetween(
      shiftIsoDate(query.from, -1),
      shiftIsoDate(query.to, 1),
      query.calendarId
    )
    if (events.length === 0) return []
    const zones = new Map(
      this.repository.list().map((calendar) => [calendar.id, calendar.timeZones])
    )
    return expandCalendarEvents(events, {
      from: query.from,
      to: query.to,
      timeZone,
      zonesFor: (calendarId) => zones.get(calendarId) ?? []
    })
  }

  private add(input: AddCalendarTextInput, path: string | null): OutsideCalendar {
    const name = this.name(input?.name)
    const color = input?.color === undefined ? this.nextColor() : this.color(input.color)
    const read = this.read(typeof input?.text === 'string' ? input.text : '')
    const now = this.now()
    const calendar: StoredCalendar = {
      id: uuidv4(),
      name,
      color,
      kind: 'file',
      path,
      hidden: false,
      loadedAt: now,
      readCount: read.readCount,
      skippedCount: read.skippedCount,
      shownOnceCount: read.shownOnceCount,
      createdAt: now,
      updatedAt: now,
      timeZones: read.timeZones
    }
    this.db.transaction(() => {
      this.repository.insert(calendar)
      this.repository.replaceEvents(calendar.id, this.withBounds(read))
    })()
    return shown(calendar)
  }

  private replace(current: StoredCalendar, text: string): OutsideCalendar {
    const read = this.read(text)
    const now = this.now()
    const next: StoredCalendar = {
      ...current,
      loadedAt: now,
      readCount: read.readCount,
      skippedCount: read.skippedCount,
      shownOnceCount: read.shownOnceCount,
      timeZones: read.timeZones,
      updatedAt: now
    }
    this.db.transaction(() => {
      this.repository.update(next)
      this.repository.replaceEvents(current.id, this.withBounds(read))
    })()
    return shown(next)
  }

  private read(text: string): IcsCalendarRead {
    return readIcsCalendar(typeof text === 'string' ? text : '', { timeZone: this.timeZone() })
  }

  /** Each event with the days it can touch: a day either side for time zones. */
  private withBounds(read: IcsCalendarRead): EventWithBounds[] {
    return read.events.map((event) => {
      const firstDate = shiftIsoDate(event.start.slice(0, 10), -1)
      const endDate = event.end.slice(0, 10)
      let lastDate: string | null = shiftIsoDate(endDate, 1)
      if (event.rrule) {
        const rule = parseRRule(event.rrule)
        const length = Math.max(0, wallFromKey(event.end) - wallFromKey(event.start))
        // A repeat with an end is bounded by it; one with only a COUNT or no end is open.
        lastDate =
          rule && rule.until !== null
            ? shiftIsoDate(wallDate(rule.until + length + DAY_MS), 2)
            : null
      }
      return { ...event, id: uuidv4(), calendarId: '', firstDate, lastDate }
    })
  }

  private require(id: string): StoredCalendar {
    if (typeof id !== 'string' || !id) throw new Error(t('errors:outsideCalendars.notFound'))
    const calendar = this.repository.get(id)
    if (!calendar || calendar.removed) throw new Error(t('errors:outsideCalendars.notFound'))
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { removed, ...rest } = calendar
    return rest
  }

  private name(value: unknown): string {
    if (typeof value !== 'string' || !value.trim())
      throw new Error(t('errors:outsideCalendars.needsName'))
    const name = value.trim().replace(/\s+/g, ' ')
    if ([...name].length > MAX_CALENDAR_NAME)
      throw new Error(t('errors:outsideCalendars.nameTooLong', { max: MAX_CALENDAR_NAME }))
    return name
  }

  private color(value: unknown): string {
    if (!isHexColor(value) || !PROJECT_COLORS.includes(value.toLowerCase()))
      throw new Error(t('errors:outsideCalendars.badColor'))
    return value.toLowerCase()
  }

  /** The next palette colour after the ones in use. */
  private nextColor(): string {
    const used = new Set(this.repository.list().map((calendar) => calendar.color))
    return (
      PROJECT_COLORS.find((color) => !used.has(color)) ??
      PROJECT_COLORS[used.size % PROJECT_COLORS.length]
    )
  }

  private timeZone(): string {
    const zone = this.deps.timeZone?.() ?? systemTimeZone()
    return isIanaZone(zone) ? zone : 'UTC'
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }
}
