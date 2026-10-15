import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { planChanges, undoChanges } from '../../src/shared/planning/reschedule'

vi.mock('electron', () => ({
  Notification: class {
    static isSupported = () => false
  },
  BrowserWindow: class {}
}))

const { PlanningService } = await import('../../electron/services/planning-service')
const { PeopleService } = await import('../../electron/services/people-service')
const { RescheduleService } = await import('../../electron/services/reschedule-service')
const { createMigratedDatabase } = await import('../helpers/database')

const human = { kind: 'human' as const }
const today = '2026-10-15'

function project(id: string, extra: Partial<WatchedProject> = {}): WatchedProject {
  return { id, name: id, color: '#3b82f6', enabled: true, ...extra } as WatchedProject
}

describe('RescheduleService (N1.3)', () => {
  let tempDir: string
  let planning: InstanceType<typeof PlanningService>
  let people: InstanceType<typeof PeopleService>
  let projects: WatchedProject[]
  let meId: string
  let bobId: string

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-reschedule-'))
    const databasePath = await createMigratedDatabase(tempDir)
    projects = [project('p1', { estimateUnit: 'hours' }), project('p2'), project('off')]
    projects[2].enabled = false
    planning = new PlanningService(databasePath, () => projects.map((entry) => entry.id))
    people = new PeopleService(databasePath)
    meId = people.ensureMe('Jordan').id
    bobId = people.create({ name: 'Bob' }).id
  })

  afterEach(() => {
    planning.close()
    people.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  const service = () =>
    new RescheduleService({
      planning,
      getProjects: () => projects,
      getPerson: (id) => people.list({ includeArchived: true }).find((p) => p.id === id) ?? null,
      getMe: () => people.getMe()
    })
  const add = (projectId: string, title: string, extra: object = {}) =>
    planning.createWorkItem(projectId, { title, ...extra }, human)

  it('previews the overdue tasks Today counts: Me or nobody, open, in enabled projects', () => {
    add('p1', 'Mine', { targetDate: '2026-10-01', assigneeId: meId })
    add('p2', 'Nobody', { targetDate: '2026-10-10' })
    add('p1', "Bob's", { targetDate: '2026-10-01', assigneeId: bobId })
    add('p1', 'Done', { targetDate: '2026-10-01', status: 'done' })
    add('p1', 'Not yet', { targetDate: '2026-10-20' })
    add('off', 'Disabled', { targetDate: '2026-10-01' })
    const plan = service().preview({ today, mode: 'tomorrow' })
    expect(plan.entries.map((entry) => entry.title).sort()).toEqual(['Mine', 'Nobody'])
    // Nothing changed.
    expect(planning.listWorkItems('p1').find((item) => item.title === 'Mine')?.targetDate).toBe(
      '2026-10-01'
    )
  })

  it("spreads by Me's capacity, counting work already due and each project's unit", () => {
    people.update(meId, { weeklyCapacityHours: 20 })
    // Already 3 h due tomorrow (Friday) in the hours project.
    add('p1', 'Booked', { targetDate: '2026-10-16', estimate: 3, assigneeId: meId })
    add('p1', 'Two hours', { targetDate: '2026-10-01', estimate: 2, assigneeId: meId })
    add('p2', 'Points', { targetDate: '2026-10-02', estimate: 5, assigneeId: meId })
    const plan = service().preview({ today, mode: 'spread', days: 3 })
    const due = Object.fromEntries(plan.entries.map((entry) => [entry.title, entry.toDue]))
    // 4 h a day: Two hours does not fit beside the 3 h; the points task counts 1 h.
    expect(due).toEqual({ 'Two hours': '2026-10-19', Points: '2026-10-16' })
  })

  it('previews named tasks and marks a repeating one', () => {
    const item = add('p2', 'Weekly', { targetDate: '2026-10-08' })
    planning.setRecurrence(item.id, { rule: { every: 'week', interval: 1 } }, human)
    const plan = service().preview({ today, mode: 'today', workItemIds: [item.id] })
    expect(plan.entries).toMatchObject([{ id: item.id, toDue: today, recurring: true }])
  })

  it('applies a plan in one go, skips a task changed since the preview, and undo restores', () => {
    const a = add('p1', 'A', {
      targetDate: '2026-10-01',
      startDate: '2026-09-29',
      assigneeId: meId
    })
    const b = add('p2', 'B', { targetDate: '2026-10-05' })
    const c = add('p2', 'C', { targetDate: '2026-10-06' })
    const plan = service().preview({ today, mode: 'tomorrow' })
    // C moves on its own after the preview.
    planning.updateWorkItem(c.id, { targetDate: '2026-10-30' }, human)
    const result = service().apply(planChanges(plan.entries), human)
    expect(result.changed.map((change) => change.id).sort()).toEqual([a.id, b.id].sort())
    expect(result.skipped).toEqual([{ id: c.id, title: 'C', reason: 'changed' }])
    expect(planning.getWorkItem(a.id)).toMatchObject({
      targetDate: '2026-10-16',
      startDate: '2026-10-14'
    })
    expect(planning.getWorkItem(b.id).targetDate).toBe('2026-10-16')
    expect(planning.getWorkItem(c.id).targetDate).toBe('2026-10-30')
    // Each change went through the normal update: it is in the task's activity.
    expect(planning.listActivity('p2', b.id).entries.length).toBeGreaterThan(0)

    const undone = service().apply(undoChanges(result.changed), human)
    expect(undone.skipped).toEqual([])
    expect(planning.getWorkItem(a.id)).toMatchObject({
      targetDate: '2026-10-01',
      startDate: '2026-09-29'
    })
    expect(planning.getWorkItem(b.id).targetDate).toBe('2026-10-05')
  })

  it('changes nothing when one change in the plan is refused', () => {
    const a = add('p1', 'A', { targetDate: '2026-10-01' })
    const b = add('p1', 'B', { targetDate: '2026-10-02' })
    expect(() =>
      service().apply(
        [
          { id: a.id, fromDue: '2026-10-01', toDue: '2026-10-16', fromStart: null, toStart: null },
          // A start after the due date: the planning service refuses it.
          {
            id: b.id,
            fromDue: '2026-10-02',
            toDue: '2026-10-16',
            fromStart: null,
            toStart: '2026-10-20'
          }
        ],
        human
      )
    ).toThrow()
    expect(planning.getWorkItem(a.id).targetDate).toBe('2026-10-01')
    expect(planning.getWorkItem(b.id).targetDate).toBe('2026-10-02')
  })

  it('keeps an apply to one project when asked', () => {
    const other = add('p2', 'Other', { targetDate: '2026-10-01' })
    const result = service().apply(
      [{ id: other.id, fromDue: '2026-10-01', toDue: today, fromStart: null, toStart: null }],
      human,
      'p1'
    )
    expect(result.skipped).toMatchObject([{ id: other.id, reason: 'missing' }])
    expect(planning.getWorkItem(other.id).targetDate).toBe('2026-10-01')
  })
})
