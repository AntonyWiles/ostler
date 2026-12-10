import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { AutomationHttpServer } from '../../../electron/services/automation-http-server'
import { PlanningService } from '../../../electron/services/planning-service'
import { WORKING_ON_TTL_MS } from '../../../electron/services/planning-work-context'
import { formatPlanningTaskDetails } from '../../../electron/services/task-intake'
import type { WatchedProject } from '../../../src/shared/ostler-api'
import { useAutomationServer } from '../../helpers/automation-fixture'
import { createMigratedDatabase } from '../../helpers/database'
import { makeWatchedProject } from '../../helpers/projects'
import { useTempDir } from '../../helpers/temp-dir'

describe('work context: branch, owning doc and who is working on a task', () => {
  const temp = useTempDir('ostler-work-context-')
  const http = useAutomationServer()
  let project: WatchedProject
  let planning: PlanningService

  beforeEach(async () => {
    const root = temp()
    project = makeWatchedProject({
      id: 'context-project',
      name: 'Context project',
      path: path.join(root, 'project'),
      addedAt: Date.now(),
      automationToken: 'automation-token'
    })
    fs.mkdirSync(project.path!, { recursive: true })
    planning = new PlanningService(await createMigratedDatabase(root), () => [project.id])
    const server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning
    )
    await http.start(server, planning)
  })

  async function call(method: string, route: string, body?: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return http.route<any>(project.id, project.automationToken, method, route, body)
  }

  it('keeps a branch and owning doc on a task, and puts them in the brief', async () => {
    const created = await call('POST', '/work-items', {
      title: 'Check the sim speeds',
      branch: 'decoupled-speeds',
      docPath: 'docs\\Handoffs\\sim-speed-HANDOFF.md',
      acceptanceCriteria: ['0 races', '0 wrong-thread calls']
    })
    expect(created.ok).toBe(true)
    expect(created.value.branch).toBe('decoupled-speeds')
    expect(created.value.docPath).toBe('docs/Handoffs/sim-speed-HANDOFF.md')
    expect(created.value.warnings).toBeUndefined()

    const one = await call('GET', `/work-items/${created.value.id}`)
    expect(one.value.branch).toBe('decoupled-speeds')
    const brief = formatPlanningTaskDetails(planning.getWorkItem(created.value.id))
    expect(brief).toContain('Branch: decoupled-speeds')
    expect(brief).toContain('Owning doc: docs/Handoffs/sim-speed-HANDOFF.md')

    const cleared = await call('PATCH', `/work-items/${created.value.id}`, { branch: '' })
    expect(cleared.value.branch).toBeUndefined()
    expect(cleared.value.docPath).toBe('docs/Handoffs/sim-speed-HANDOFF.md')
    const listed = await call('GET', '/work-items')
    expect(listed.value[0].docPath).toBe('docs/Handoffs/sim-speed-HANDOFF.md')
  })

  it('refuses a branch git would not take and a doc outside the project', async () => {
    expect((await call('POST', '/work-items', { title: 'A', branch: 'two words' })).ok).toBe(false)
    expect((await call('POST', '/work-items', { title: 'A', docPath: '../secret.md' })).ok).toBe(
      false
    )
    expect((await call('POST', '/work-items', { title: 'A', docPath: 'C:/x.md' })).ok).toBe(false)
  })

  it('warns when a task is created with no acceptance criteria', async () => {
    const created = await call('POST', '/work-items', { title: 'Vague task' })
    expect(created.ok).toBe(true)
    expect(created.value.warnings.join(' ')).toContain('acceptanceCriteria')
  })

  it('shows who is working on what, and flags agents sharing a game window', async () => {
    const first = (await call('POST', '/work-items', { title: 'One', acceptanceCriteria: ['x'] }))
      .value
    const second = (await call('POST', '/work-items', { title: 'Two', acceptanceCriteria: ['x'] }))
      .value

    const claimed = await call('POST', `/work-items/${first.id}/working-on`, {
      agent: 'agent-a',
      checkout: 'C:/work/a',
      uses: 'Game window'
    })
    expect(claimed.ok).toBe(true)
    expect(claimed.value.workItem.workingOn).toMatchObject({
      agent: 'agent-a',
      uses: 'Game window'
    })
    expect(claimed.value.overlaps).toEqual([])

    const clash = await call('POST', `/work-items/${second.id}/working-on`, {
      agent: 'agent-b',
      checkout: 'C:/work/b',
      uses: 'game window'
    })
    expect(clash.value.overlaps).toEqual([
      expect.objectContaining({ workItemId: first.id, agent: 'agent-a', shares: ['uses'] })
    ])
    expect(
      (await call('GET', '/working-on')).value.map((claim: { agent: string }) => claim.agent)
    ).toEqual(['agent-b', 'agent-a'])

    expect((await call('POST', `/work-items/${second.id}/working-on`, {})).ok).toBe(false)
    const released = await call('DELETE', `/work-items/${second.id}/working-on`)
    expect(released.value.workingOn).toBeUndefined()

    // Done ends the claim.
    await call('PATCH', `/work-items/${first.id}`, { status: 'done' })
    expect((await call('GET', '/working-on')).value).toEqual([])
  })

  it('lets a claim lapse after its time', () => {
    const task = planning.createWorkItem(
      project.id,
      { title: 'Old claim' },
      { kind: 'automation' },
      'human'
    )
    planning.workContext.claim(task.id, project.id, { agent: 'agent-a' }, 1000)
    expect(planning.workContext.claims(project.id, 1000 + WORKING_ON_TTL_MS + 1)).toEqual([])
    expect(planning.workContext.claims(project.id, 2000)).toHaveLength(1)
  })
})
