import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTempDir } from '../helpers/temp-dir'

vi.mock('electron', () => ({ Notification: class {}, BrowserWindow: class {} }))

const { PlanningService } = await import('../../electron/services/planning-service')
const { createMigratedDatabase } = await import('../helpers/database')

const P1 = '0f8fad5b-d9cb-469f-a165-70867728950e'
const P2 = '1f8fad5b-d9cb-469f-a165-70867728950e'
const human = { kind: 'human' } as const

/** Make subtask of: an existing task moves under another one, or back to the top. */
describe('PlanningService moving a task under a parent', () => {
  const tempDir = useTempDir('ostler-reparent-')
  let service: InstanceType<typeof PlanningService>

  beforeEach(async () => {
    service = new PlanningService(await createMigratedDatabase(tempDir()), () => [P1, P2])
  })

  afterEach(() => service.close())

  const task = (title: string, extra: Record<string, unknown> = {}, project = P1) =>
    service.createWorkItem(project, { title, ...extra }, human)

  it('moves a task under a parent and back, keeping its id and recording each move', () => {
    const parent = task('Phase 6a leftovers')
    const child = task('Railway pieces')
    const moved = service.updateWorkItem(child.id, { parentWorkItemId: parent.id }, human)
    expect(moved).toMatchObject({
      id: child.id,
      parentWorkItemId: parent.id,
      subtaskPhaseNumber: 1
    })
    expect(service.getWorkItem(child.id).parentWorkItemId).toBe(parent.id)

    const back = service.updateWorkItem(child.id, { parentWorkItemId: null }, human)
    expect(back).toMatchObject({ parentWorkItemId: null, subtaskPhaseNumber: null })

    const moves = service
      .listActivity(P1, child.id)
      .entries.filter((entry) => entry.field === 'parent')
    // Newest first: back to the top level, then under the parent.
    expect(moves.map((entry) => entry.summary)).toEqual([
      expect.stringMatching(/top-level task/),
      expect.stringMatching(/subtask of .*Phase 6a leftovers/)
    ])
  })

  it('leaves the parent alone on an update that does not name one', () => {
    const parent = task('Parent')
    const child = task('Child', { parentWorkItemId: parent.id })
    expect(service.updateWorkItem(child.id, { title: 'Renamed' }, human).parentWorkItemId).toBe(
      parent.id
    )
  })

  it('refuses a loop: under itself or under one of its own subtasks', () => {
    const top = task('Top')
    const mid = task('Mid', { parentWorkItemId: top.id })
    expect(() => service.updateWorkItem(top.id, { parentWorkItemId: top.id }, human)).toThrow(
      /own parent/
    )
    expect(() => service.updateWorkItem(top.id, { parentWorkItemId: mid.id }, human)).toThrow(
      /own subtasks/
    )
  })

  it('refuses a move that would nest deeper than three levels, its own subtasks counted', () => {
    const a = task('A')
    const b = task('B', { parentWorkItemId: a.id })
    const c = task('C')
    task('C1', { parentWorkItemId: c.id })
    expect(() => service.updateWorkItem(c.id, { parentWorkItemId: b.id }, human)).toThrow()
    expect(service.updateWorkItem(c.id, { parentWorkItemId: a.id }, human).parentWorkItemId).toBe(
      a.id
    )
  })

  it('refuses a parent in another project', () => {
    const other = task('Elsewhere', {}, P2)
    const child = task('Child')
    expect(() => service.updateWorkItem(child.id, { parentWorkItemId: other.id }, human)).toThrow(
      /another project/
    )
  })

  it('refuses a move that leaves the task waiting on a task that is not its sibling', () => {
    const parent = task('Parent')
    const outside = task('Outside')
    const child = task('Child', { dependencyIds: [outside.id] })
    expect(() => service.updateWorkItem(child.id, { parentWorkItemId: parent.id }, human)).toThrow()
    expect(service.getWorkItem(child.id).parentWorkItemId).toBeNull()
  })
})
