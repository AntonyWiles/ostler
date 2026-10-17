import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AutomationHttpServer } from '../../electron/services/automation-http-server'
import { OutsideCalendarService } from '../../electron/services/outside-calendar-service'
import { fetchCalendarLink } from '../../electron/services/calendar-link-fetch'
import { PlanningService } from '../../electron/services/planning-service'
import type { OutsideCalendar, WatchedProject } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'
import { startOnFreePort } from '../helpers/http-port'

let PORT = 0
/** The secret part of the test link: it must never come back. */
const SECRET = 'Okapi9Secret'

const project: WatchedProject = {
  id: 'calendar-link-project',
  name: 'Home',
  path: null,
  color: '#3b82f6',
  enabled: true,
  customIgnorePatterns: [],
  notes: '',
  tags: [],
  addedAt: 0,
  lastActivity: null,
  automationToken: 'token-links',
  estimateUnit: 'hours'
}

const ICS = (title: string) =>
  [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:okapi',
    `SUMMARY:${title}`,
    'DTSTART:20261021T130000Z',
    'DTEND:20261021T140000Z',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n')

describe('automation-http-server.ts calendar links (N3.3b)', () => {
  let root: string
  let calendars: OutsideCalendarService
  let planning: PlanningService
  let server: AutomationHttpServer
  let feed: http.Server
  let feedPort = 0
  let body = ICS('Quagga planning')
  let status = 200
  let seen: http.IncomingHttpHeaders[] = []

  beforeEach(async () => {
    seen = []
    status = 200
    body = ICS('Quagga planning')
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-calendar-links-'))
    // A local stand-in for the calendar's server: nothing here reaches the internet.
    feed = http.createServer((req, res) => {
      seen.push(req.headers)
      if (status !== 200) {
        res.writeHead(status)
        return res.end()
      }
      if (req.headers['if-none-match'] === '"v1"') {
        res.writeHead(304)
        return res.end()
      }
      res.writeHead(200, { 'Content-Type': 'text/calendar', ETag: '"v1"' })
      res.end(body)
    })
    await new Promise<void>((resolve) => feed.listen(0, '127.0.0.1', resolve))
    feedPort = (feed.address() as AddressInfo).port
    const databasePath = await createMigratedDatabase(root)
    calendars = new OutsideCalendarService(databasePath, {
      readFile: () => {
        throw new Error('no files here')
      },
      timeZone: () => 'Europe/London',
      sealLink: (link) => `nexus-secure:v1:${Buffer.from(link).toString('base64')}`,
      openLink: (secret) =>
        Buffer.from(secret.slice('nexus-secure:v1:'.length), 'base64').toString(),
      // The real fetch module; only the transport is pointed at the local server.
      fetchLink: (link, conditions) =>
        fetchCalendarLink(link, conditions, {
          userAgent: 'Nexus test',
          fetch: (url, init) =>
            fetch(url.replace(/^https:\/\/calendar\.test/, `http://127.0.0.1:${feedPort}`), init)
        })
    })
    planning = new PlanningService(databasePath, () => [project.id])
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning
    )
    server.calendars = { service: calendars, notify: () => {} }
    PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(async () => {
    server?.stop()
    calendars?.close()
    planning?.close()
    await new Promise((resolve) => feed.close(resolve))
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function call<T = unknown>(
    route: string,
    payload?: unknown,
    method = 'POST'
  ): Promise<{ status: number; ok: boolean; value: T; error?: string; text: string }> {
    const response = await fetch(`http://127.0.0.1:${PORT}/automation/${project.id}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${project.automationToken}`
      },
      body: payload === undefined ? undefined : JSON.stringify(payload)
    })
    const text = await response.text()
    const json = JSON.parse(text) as { ok: boolean; value: T; error?: string }
    return { status: response.status, text, ...json }
  }

  const LINK = `webcal://calendar.test/feeds/${SECRET}/work.ics`

  it('lists the refresh route in help', async () => {
    const help = await call<{ routes: { method: string; path: string }[] }>(
      '/help',
      undefined,
      'GET'
    )
    expect(help.value.routes.map((route) => `${route.method} ${route.path}`)).toContain(
      'POST /calendars/:calendarId/refresh'
    )
  })

  it('adds a calendar from a link, refreshes it, and never returns the link', async () => {
    const added = await call<OutsideCalendar>('/calendars', { name: 'Work', link: LINK })
    expect(added.status).toBe(200)
    expect(added.value).toMatchObject({
      kind: 'link',
      readCount: 1,
      linkShown: 'calendar.test/…/work.ics',
      failure: null
    })
    expect(seen[0]['user-agent']).toBe('Nexus test')
    expect(seen[0].cookie).toBeUndefined()
    expect(seen[0].authorization).toBeUndefined()

    const id = added.value.id
    const refreshed = await call<OutsideCalendar>(`/calendars/${id}/refresh`)
    expect(refreshed.status).toBe(200)
    expect(seen[1]['if-none-match']).toBe('"v1"')
    expect(refreshed.value.failure).toBeNull()

    status = 404
    const failed = await call<OutsideCalendar>(`/calendars/${id}/refresh`)
    expect(failed.status).toBe(200)
    expect(failed.value.failure).toBe('refused')
    const events = await call<{ title: string }[]>(
      `/calendars/${id}/events?from=2026-10-21&to=2026-10-21`,
      undefined,
      'GET'
    )
    expect(events.value.map((event) => event.title)).toEqual(['Quagga planning'])

    for (const text of [added.text, refreshed.text, failed.text]) expect(text).not.toContain(SECRET)
    for (const route of [
      '/help',
      '/calendars',
      `/calendars/${id}`,
      '/work-items',
      '/search?q=Okapi'
    ])
      expect((await call(route, undefined, 'GET')).text, route).not.toContain(SECRET)
  })

  it('refuses http, a failing first fetch and a file refresh, without the link in the error', async () => {
    const plain = await call('/calendars', {
      name: 'Plain',
      link: `http://calendar.test/feeds/${SECRET}/work.ics`
    })
    expect(plain.status).toBe(400)
    expect(plain.text).not.toContain(SECRET)

    status = 500
    const broken = await call('/calendars', { name: 'Broken', link: LINK })
    expect(broken.status).toBe(400)
    expect(broken.error).toBe("The calendar's server had a problem")
    expect(broken.text).not.toContain(SECRET)
    expect((await call<OutsideCalendar[]>('/calendars', undefined, 'GET')).value).toEqual([])

    expect((await call('/calendars', { name: 'Both', link: LINK, text: ICS('x') })).status).toBe(
      400
    )
    status = 200
    const file = await call<OutsideCalendar>('/calendars', { name: 'File', text: ICS('x') })
    expect((await call(`/calendars/${file.value.id}/refresh`)).status).toBe(400)
  })

  it('replaces a link with PUT', async () => {
    const added = await call<OutsideCalendar>('/calendars', { name: 'Work', link: LINK })
    body = ICS('Tapir review')
    const replaced = await call<OutsideCalendar>(
      `/calendars/${added.value.id}`,
      { link: `https://calendar.test/other/${SECRET}/home.ics` },
      'PUT'
    )
    expect(replaced.status).toBe(200)
    expect(replaced.value.linkShown).toBe('calendar.test/…/home.ics')
    expect(replaced.text).not.toContain(SECRET)
    expect((await call(`/calendars/${added.value.id}`, { text: ICS('x') }, 'PUT')).status).toBe(400)
  })
})
