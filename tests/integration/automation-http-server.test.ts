import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventDatabase } from '../../electron/services/event-database'
import { AutomationHttpServer } from '../../electron/services/automation-http-server'
import { HarnessService } from '../../electron/services/harness-service'
import { PlanningService } from '../../electron/services/planning-service'
import { PeopleService } from '../../electron/services/people-service'
import { BriefingService } from '../../electron/services/briefing-service'
import { runWorkItemHousekeeping } from '../../electron/services/work-item-housekeeping'
import type { WatchedProject } from '../../src/shared/ostler-api'
import { createMigratedDatabase } from '../helpers/database'
import { startOnFreePort } from '../helpers/http-port'
import { LibraryService } from '../../electron/services/library-service'
import { pdf } from '../helpers/office-files'
import { initProjectRepository, startTaskSession } from '../helpers/harness'
import { GettingStartedService } from '../../electron/services/getting-started-service'
import { shiftIsoDate, todayIsoDate } from '../../src/shared/dates'
import { DEFAULT_CONFIG, type OstlerConfig } from '../../src/shared/ostler-api'

// Choosing a run's model asks the provider which efforts the model takes, as
// Settings does. Here the provider says: low and high, never anything else.
vi.mock('../../electron/services/ai-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../electron/services/ai-access')>()),
  aiModelEffortSupport: async () => ({ model: '', levels: ['low', 'high'], source: 'listing' })
}))

describe('automation-http-server.ts planning routes', () => {
  let PORT = 0
  let root: string
  let project: WatchedProject
  let planning: PlanningService
  let server: AutomationHttpServer

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-http-'))
    project = {
      id: 'automation-project',
      name: 'Automation project',
      path: path.join(root, 'project'),
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      automationToken: 'automation-token'
    }
    fs.mkdirSync(project.path!, { recursive: true })
    planning = new PlanningService(await createMigratedDatabase(root), () => [
      project.id,
      'other-project'
    ])
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning
    )
    PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  function call(method: string, urlPath: string, body?: unknown, token = project.automationToken) {
    return fetch(`http://127.0.0.1:${PORT}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }

  async function json<T>(response: Response): Promise<T> {
    return (await response.json()) as T
  }

  it('ticks "Create a task" on getting started when a task is created through the API (P8.1)', async () => {
    const gettingStarted = new GettingStartedService({
      db: planning.database,
      getProjectIds: () => [project.id],
      aiConfigured: () => false,
      getProgress: () => ({
        dismissed: false,
        triedView: false,
        usedSearch: false,
        sawBackups: false
      }),
      saveProgress: () => {}
    })
    const step = () => gettingStarted.read().steps.find((entry) => entry.id === 'createTask')!
    expect(step().done).toBe(false)

    const response = await call('POST', `/automation/${project.id}/work-items`, {
      title: 'Write the agenda'
    })
    expect(response.ok).toBe(true)
    expect(step().done).toBe(true)
  })

  it('lists the planning routes with usable request and response examples', async () => {
    const response = await call('GET', `/automation/${project.id}/help`, undefined, '')
    expect(response.status).toBe(200)
    const body = await json<{
      ok: boolean
      value: {
        routes: Array<{
          method: string
          path: string
          request?: string
          response: string
          exampleBody?: unknown
        }>
      }
    }>(response)

    expect(body.ok).toBe(true)
    for (const route of [
      ['GET', '/projects'],
      ['GET', '/status'],
      ['GET', '/report'],
      ['GET', '/goals'],
      ['POST', '/goals'],
      ['PATCH', '/goals/:goalId'],
      ['POST', '/goals/:goalId/split'],
      ['GET', '/milestones'],
      ['POST', '/milestones'],
      ['PATCH', '/milestones/:milestoneId'],
      ['GET', '/work-items'],
      ['POST', '/work-items'],
      ['PATCH', '/work-items/:workItemId'],
      ['GET', '/dependency-conflicts'],
      ['GET', '/critical-path'],
      ['GET', '/blockers'],
      ['POST', '/blockers'],
      ['POST', '/blockers/:blockerId/resolve']
    ]) {
      const found = body.value.routes.find(
        (candidate) => candidate.method === route[0] && candidate.path === route[1]
      )
      expect(found).toBeDefined()
      expect(found?.response).toBeTruthy()
      if (route[0] !== 'GET') expect(found?.request).toBeTruthy()
    }

    const splitRoute = body.value.routes.find(
      (candidate) => candidate.method === 'POST' && candidate.path === '/goals/:goalId/split'
    )
    expect(splitRoute?.exampleBody).toEqual(expect.objectContaining({ items: expect.any(Array) }))
  })

  it('creates, lists, and updates goals, milestones, and work items through PlanningService', async () => {
    const goalResponse = await call('POST', `/automation/${project.id}/goals`, {
      title: 'Launch the beta',
      outcome: 'Users can complete the first trip.'
    })
    expect(goalResponse.status).toBe(200)
    const goalBody = await json<{ value: { id: string; status: string } }>(goalResponse)
    expect(goalBody.value.status).toBe('active')

    const goalId = goalBody.value.id
    const goalUpdate = await call('PATCH', `/automation/${project.id}/goals/${goalId}`, {
      status: 'achieved'
    })
    expect(goalUpdate.status).toBe(200)
    expect((await json<{ value: { status: string } }>(goalUpdate)).value.status).toBe('achieved')

    const milestoneResponse = await call('POST', `/automation/${project.id}/milestones`, {
      name: 'Sea trials',
      goalId,
      targetDate: '2026-09-30',
      successCriteria: ['The trial completes without critical findings']
    })
    expect(milestoneResponse.status).toBe(200)
    const milestone = (await json<{ value: { id: string } }>(milestoneResponse)).value

    const milestoneUpdate = await call(
      'PATCH',
      `/automation/${project.id}/milestones/${milestone.id}`,
      { status: 'complete' }
    )
    expect(milestoneUpdate.status).toBe(200)

    const workItemResponse = await call('POST', `/automation/${project.id}/work-items`, {
      title: 'Document the checklist',
      milestoneId: milestone.id,
      status: 'ready',
      priority: 'high',
      labels: ['documentation'],
      acceptanceCriteria: ['The checklist is reviewed']
    })
    expect(workItemResponse.status).toBe(200)
    const workItem = (await json<{ value: { id: string; origin: string } }>(workItemResponse)).value
    expect(workItem.origin).toBe('human')

    const workItemUpdate = await call(
      'PATCH',
      `/automation/${project.id}/work-items/${workItem.id}`,
      { status: 'done', priority: 'critical' }
    )
    expect(workItemUpdate.status).toBe(200)
    expect((await json<{ value: { status: string } }>(workItemUpdate)).value.status).toBe('done')

    const [goals, milestones, workItems] = await Promise.all([
      call('GET', `/automation/${project.id}/goals`),
      call('GET', `/automation/${project.id}/milestones`),
      call('GET', `/automation/${project.id}/work-items`)
    ])
    expect((await json<{ value: unknown[] }>(goals)).value).toHaveLength(1)
    expect((await json<{ value: unknown[] }>(milestones)).value).toHaveLength(1)
    expect((await json<{ value: unknown[] }>(workItems)).value).toHaveLength(1)
  })

  it('manages rules, and a change made through the API sets them off (R6.2)', async () => {
    const base = `/automation/${project.id}`
    const created = await call('POST', `${base}/rules`, {
      name: 'Escalate',
      trigger: { kind: 'statusChanged', to: 'blocked' },
      conditions: [{ kind: 'label', op: 'is', label: 'urgent' }],
      actions: [{ kind: 'setPriority', priority: 'critical' }]
    })
    expect(created.status).toBe(200)
    const rule = (await json<{ value: { id: string; enabled: boolean } }>(created)).value
    expect(rule.enabled).toBe(true)
    // Only the actions D45 lists exist.
    expect(
      (
        await call('POST', `${base}/rules`, {
          name: 'Bad',
          trigger: { kind: 'taskCreated' },
          actions: [{ kind: 'queueForAgents' }]
        })
      ).status
    ).toBe(400)

    const task = (
      await json<{ value: { id: string } }>(
        await call('POST', `${base}/work-items`, { title: 'Urgent', labels: ['urgent'] })
      )
    ).value
    const preview = await call('POST', `${base}/rules/preview`, {
      workItemId: task.id,
      conditions: [{ kind: 'label', op: 'is', label: 'urgent' }],
      actions: [{ kind: 'setPriority', priority: 'critical' }]
    })
    expect((await json<{ value: { matches: boolean } }>(preview)).value.matches).toBe(true)

    const blocked = await call('PATCH', `${base}/work-items/${task.id}`, { status: 'blocked' })
    const moved = (
      await json<{ value: { priority: string; ruleRun: { id: string; ruleNames: string[] } } }>(
        blocked
      )
    ).value
    expect(moved.priority).toBe('critical')
    expect(moved.ruleRun.ruleNames).toEqual(['Escalate'])
    const undone = await call('PATCH', `${base}/work-items/${task.id}`, {
      status: 'backlog',
      undoRuleRun: moved.ruleRun.id
    })
    expect((await json<{ value: { priority: string } }>(undone)).value.priority).toBe('medium')

    const off = await call('PATCH', `${base}/rules/${rule.id}`, { enabled: false })
    expect((await json<{ value: { enabled: boolean } }>(off)).value.enabled).toBe(false)
    const listed = await json<{ value: unknown[] }>(await call('GET', `${base}/rules`))
    expect(listed.value).toHaveLength(1)
    const deleted = await call('DELETE', `${base}/rules/${rule.id}`)
    const deletion = (await json<{ value: unknown }>(deleted)).value
    expect((await json<{ value: unknown[] }>(await call('GET', `${base}/rules`))).value).toEqual([])
    expect((await call('POST', `${base}/rules/restore`, deletion as object)).status).toBe(200)
    expect(
      (await json<{ value: unknown[] }>(await call('GET', `${base}/rules`))).value
    ).toHaveLength(1)
  })

  it('saves, lists, changes, uses and deletes task templates (N2.1)', async () => {
    const base = `/automation/${project.id}`
    type Template = { id: string; name: string; projectId: string | null }
    const created = await call('POST', `${base}/task-templates`, {
      name: 'Invoice run',
      body: {
        title: 'Send invoices',
        checklist: ['Export', 'Send'],
        dueDate: '+2d',
        subtasks: [{ title: 'Chase unpaid' }]
      }
    })
    expect(created.status).toBe(200)
    const template = (await json<{ value: Template }>(created)).value
    expect(template.projectId).toBe(project.id)
    // The same name in the same scope is refused, a bad body too.
    expect(
      (await call('POST', `${base}/task-templates`, { name: 'invoice RUN', body: { title: 'x' } }))
        .status
    ).toBe(400)
    expect(
      (
        await call('POST', `${base}/task-templates`, {
          name: 'Bad',
          body: { title: 'x', dueDate: '2026-01-01' }
        })
      ).status
    ).toBe(400)

    // From a task, for every project; another project's template is not listed.
    const task = (
      await json<{ value: { id: string } }>(
        await call('POST', `${base}/work-items`, { title: 'Bug', labels: ['bug'] })
      )
    ).value
    const fromTask = await call('POST', `${base}/task-templates`, {
      fromWorkItemId: task.id,
      scope: 'every'
    })
    expect((await json<{ value: Template }>(fromTask)).value).toMatchObject({
      name: 'Bug',
      projectId: null
    })
    planning.taskTemplates.save({
      name: 'Theirs',
      projectId: 'other-project',
      body: { title: 'x' }
    })
    const listed = await json<{ value: Template[] }>(await call('GET', `${base}/task-templates`))
    expect(listed.value.map((entry) => entry.name)).toEqual(['Bug', 'Invoice run'])

    const renamed = await call('PATCH', `${base}/task-templates/${template.id}`, {
      name: 'Weekly invoices',
      scope: 'every'
    })
    expect((await json<{ value: Template }>(renamed)).value).toMatchObject({
      name: 'Weekly invoices',
      projectId: null
    })

    const used = await call('POST', `${base}/task-templates/${template.id}/use`, {
      overrides: { title: 'This week’s invoices' }
    })
    expect(used.status).toBe(200)
    const made = (
      await json<{
        value: {
          workItem: { id: string; title: string; targetDate: string }
          subtasks: { parentWorkItemId: string }[]
        }
      }>(used)
    ).value
    expect(made.workItem.title).toBe('This week’s invoices')
    expect(made.workItem.targetDate).toBe(shiftIsoDate(todayIsoDate(), 2))
    expect(made.subtasks.map((subtask) => subtask.parentWorkItemId)).toEqual([made.workItem.id])

    expect((await call('DELETE', `${base}/task-templates/${template.id}`)).status).toBe(200)
    expect((await call('POST', `${base}/task-templates/${template.id}/use`, {})).status).toBe(400)
  })

  it('plans, starts, finishes and deletes iterations, with the app rules (R6.1)', async () => {
    const base = `/automation/${project.id}`
    const create = (name: string, startDate: string, endDate: string) =>
      call('POST', `${base}/iterations`, { name, startDate, endDate })
    const one = (
      await json<{ value: { id: string } }>(await create('One', '2026-10-01', '2026-10-14'))
    ).value
    const two = (
      await json<{ value: { id: string } }>(await create('Two', '2026-10-15', '2026-10-28'))
    ).value
    expect((await create('Clash', '2026-10-14', '2026-10-20')).status).toBe(400)

    const renamed = await call('PATCH', `${base}/iterations/${two.id}`, { goal: 'Ship it' })
    expect((await json<{ value: { goal: string } }>(renamed)).value.goal).toBe('Ship it')

    const task = (
      await json<{ value: { id: string; iterationId: string } }>(
        await call('POST', `${base}/work-items`, { title: 'Open', iterationId: one.id })
      )
    ).value
    expect(task.iterationId).toBe(one.id)

    expect((await call('POST', `${base}/iterations/${one.id}/start`, {})).status).toBe(200)
    expect((await call('POST', `${base}/iterations/${two.id}/start`, {})).status).toBe(400)
    const filtered = await call(
      'GET',
      `${base}/work-items?filter=${encodeURIComponent(
        JSON.stringify({
          match: 'all',
          conditions: [{ field: 'iteration', op: 'is', value: ['current'] }]
        })
      )}`
    )
    expect((await json<{ value: unknown[] }>(filtered)).value).toHaveLength(1)

    const finished = await call('POST', `${base}/iterations/${one.id}/finish`, {
      carryOver: 'next'
    })
    expect(finished.status).toBe(200)
    const finish = (
      await json<{ value: { iteration: { status: string }; movedTaskIds: string[] } }>(finished)
    ).value
    expect(finish.iteration.status).toBe('finished')
    expect(finish.movedTaskIds).toEqual([task.id])
    expect(
      (await call('POST', `${base}/iterations/${two.id}/finish`, { carryOver: 'x' })).status
    ).toBe(400)

    expect((await call('DELETE', `${base}/iterations/${two.id}`)).status).toBe(200)
    const listed = await json<{ value: Array<{ name: string }> }>(
      await call('GET', `${base}/iterations`)
    )
    expect(listed.value.map((iteration) => iteration.name)).toEqual(['One'])
    expect(planning.listWorkItems(project.id)[0].iterationId).toBeNull()
    expect((await call('PATCH', `${base}/iterations/nope`, { name: 'X' })).status).toBe(400)
  })

  it('returns the critical path for the project and for a milestone (N7.3)', async () => {
    const base = `/automation/${project.id}`
    const create = async (body: Record<string, unknown>) =>
      (await json<{ value: { id: string } }>(await call('POST', `${base}/work-items`, body))).value
    const milestone = (
      await json<{ value: { id: string } }>(
        await call('POST', `${base}/milestones`, { name: 'Launch', targetDate: '2026-10-20' })
      )
    ).value
    const design = await create({
      title: 'Design',
      startDate: '2026-10-01',
      targetDate: '2026-10-05'
    })
    const build = await create({
      title: 'Build',
      milestoneId: milestone.id,
      startDate: '2026-10-05',
      targetDate: '2026-10-15',
      dependencyIds: [design.id]
    })
    const notes = await create({ title: 'Notes', targetDate: '2026-10-03' })
    const later = await create({ title: 'Party', targetDate: '2026-10-25' })
    const undated = await create({ title: 'Someday' })

    type Result = {
      milestoneId: string | null
      end: string | null
      endFrom: string
      chains: string[][]
      tasks: Array<{ taskId: string; slackDays: number; critical: boolean }>
      undatedTaskIds: string[]
    }
    const whole = await json<{ value: Result }>(await call('GET', `${base}/critical-path`))
    expect(whole.value.end).toBe('2026-10-25')
    expect(whole.value.chains).toEqual([[later.id]])
    expect(whole.value.undatedTaskIds).toEqual([undated.id])
    const slack = Object.fromEntries(whole.value.tasks.map((task) => [task.taskId, task.slackDays]))
    expect(slack[notes.id]).toBe(22)
    expect(slack[build.id]).toBe(10)

    const forMilestone = await json<{ value: Result }>(
      await call('GET', `${base}/critical-path?milestoneId=${milestone.id}`)
    )
    expect(forMilestone.value).toMatchObject({
      milestoneId: milestone.id,
      end: '2026-10-20',
      endFrom: 'milestone',
      chains: [],
      undatedTaskIds: []
    })
    expect(forMilestone.value.tasks.map((task) => [task.taskId, task.slackDays])).toEqual([
      [design.id, 5],
      [build.id, 5]
    ])

    expect((await call('GET', `${base}/critical-path?milestoneId=nope`)).status).toBe(404)
  })

  it('lists the tasks that start before a dependency is due, as the Timeline flags them', async () => {
    const create = async (body: Record<string, unknown>) =>
      (
        await json<{ value: { id: string } }>(
          await call('POST', `/automation/${project.id}/work-items`, body)
        )
      ).value
    const design = await create({
      title: 'Design review',
      startDate: '2026-10-05',
      targetDate: '2026-10-12'
    })
    const build = await create({
      title: 'Build stage',
      startDate: '2026-10-10',
      targetDate: '2026-10-15',
      dependencyIds: [design.id]
    })
    await create({
      title: 'Print badges',
      targetDate: '2026-10-20',
      dependencyIds: [build.id]
    })
    const response = await call('GET', `/automation/${project.id}/dependency-conflicts`)
    expect(response.status).toBe(200)
    expect((await json<{ value: unknown[] }>(response)).value).toEqual([
      {
        taskId: build.id,
        dependencyId: design.id,
        start: '2026-10-10',
        dependencyDue: '2026-10-12'
      }
    ])
  })

  it('returns PlanningService validation errors for each mutation family', async () => {
    const invalidGoal = await call('POST', `/automation/${project.id}/goals`, { title: '   ' })
    expect(invalidGoal.status).toBe(400)
    expect((await json<{ error: string }>(invalidGoal)).error).toContain('Goal title is required')

    const goal = planning.createGoal(project.id, { title: 'Existing goal' })
    const invalidGoalUpdate = await call('PATCH', `/automation/${project.id}/goals/${goal.id}`, {
      status: 'complete'
    })
    expect(invalidGoalUpdate.status).toBe(400)

    const invalidMilestone = await call('POST', `/automation/${project.id}/milestones`, {
      name: 'Bad date',
      targetDate: '2026-02-30'
    })
    expect(invalidMilestone.status).toBe(400)

    const milestone = planning.createMilestone(project.id, { name: 'Existing milestone' })
    const invalidMilestoneUpdate = await call(
      'PATCH',
      `/automation/${project.id}/milestones/${milestone.id}`,
      { status: 'complete-ish' }
    )
    expect(invalidMilestoneUpdate.status).toBe(400)

    const invalidWorkItem = await call('POST', `/automation/${project.id}/work-items`, {
      title: 'Bad priority',
      priority: 'urgent'
    })
    expect(invalidWorkItem.status).toBe(400)

    const workItem = planning.createWorkItem(
      project.id,
      { title: 'Existing work item' },
      { kind: 'human' }
    )
    const invalidWorkItemUpdate = await call(
      'PATCH',
      `/automation/${project.id}/work-items/${workItem.id}`,
      { dependencyIds: ['missing-dependency'] }
    )
    expect(invalidWorkItemUpdate.status).toBe(400)
  })

  it('reads and replaces the project conventions, as Project settings does', async () => {
    const saved: string[] = []
    server.stop()
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        update: (_projectId: string, text: string) => {
          saved.push(text)
          project.agentConventions = text
          return text
        }
      }
    )
    PORT = await startOnFreePort((port) => server.start(port))

    const empty = await call('GET', `/automation/${project.id}/conventions`)
    await expect(empty.json()).resolves.toEqual({
      ok: true,
      value: { agentConventions: '', lessons: [] }
    })
    const changed = await call('PATCH', `/automation/${project.id}/conventions`, {
      agentConventions: '- Use tabs'
    })
    await expect(changed.json()).resolves.toEqual({
      ok: true,
      value: { agentConventions: '- Use tabs' }
    })
    expect(saved).toEqual(['- Use tabs'])
    const refused = await call('PATCH', `/automation/${project.id}/conventions`, {})
    expect(refused.status).toBe(400)
  })

  describe('split with batch references', () => {
    type SplitBody = {
      ok: boolean
      error?: string
      value?: Array<{
        index: number
        ok: boolean
        value: {
          id: string
          milestoneId?: string | null
          parentWorkItemId?: string | null
          dependencyIds?: string[]
        }
      }>
    }
    const splitWith = async (items: unknown[]) => {
      const goal = planning.createGoal(project.id, { title: 'Ship it' })
      const response = await call('POST', `/automation/${project.id}/goals/${goal.id}/split`, {
        items
      })
      return { goal, status: response.status, body: await json<SplitBody>(response) }
    }

    it('builds a goal, milestones and dependent tasks in one call, in any order', async () => {
      const { goal, status, body } = await splitWith([
        {
          type: 'work-item',
          ref: 'page',
          title: 'Build the page',
          milestoneRef: 'design',
          dependencyRefs: ['mock', 'api']
        },
        { type: 'milestone', ref: 'design', name: 'Design' },
        { type: 'milestone', ref: 'backend', name: 'Backend' },
        { type: 'work-item', ref: 'mock', title: 'Mock it', milestoneRef: 'design' },
        { type: 'work-item', ref: 'api', title: 'Add the API', milestoneRef: 'backend' },
        { type: 'work-item', title: 'Write the copy', parentRef: 'page' }
      ])
      expect(status).toBe(200)
      const results = body.value!
      expect(results.map((result) => [result.index, result.ok])).toEqual(
        [0, 1, 2, 3, 4, 5].map((index) => [index, true])
      )
      const [page, design, backend, mock, api, copy] = results.map((result) => result.value)
      expect(planning.listMilestones(project.id).find((m) => m.id === design.id)?.goalId).toBe(
        goal.id
      )
      expect(page.milestoneId).toBe(design.id)
      expect(api.milestoneId).toBe(backend.id)
      expect(page.dependencyIds).toEqual([mock.id, api.id])
      expect(copy.parentWorkItemId).toBe(page.id)
    })

    it('refuses an unknown ref and creates nothing', async () => {
      const { status, body } = await splitWith([
        { type: 'milestone', ref: 'design', name: 'Design' },
        { type: 'work-item', ref: 'a', title: 'A', milestoneRef: 'nope' }
      ])
      expect(status).toBe(400)
      expect(body.error).toBe("items[1].milestoneRef 'nope' does not match any milestone")
      expect(planning.listMilestones(project.id)).toHaveLength(0)
      expect(planning.listWorkItems(project.id)).toHaveLength(0)
    })

    it('refuses a dependency loop', async () => {
      const { status, body } = await splitWith([
        { type: 'work-item', ref: 'a', title: 'A', dependencyRefs: ['b'] },
        { type: 'work-item', ref: 'b', title: 'B', dependencyRefs: ['a'] }
      ])
      expect(status).toBe(400)
      expect(body.error).toMatch(/is part of a dependency loop/)
      expect(planning.listWorkItems(project.id)).toHaveLength(0)
    })

    it('rolls the whole batch back when one item fails to create', async () => {
      const { status, body } = await splitWith([
        { type: 'milestone', ref: 'design', name: 'Design' },
        { type: 'work-item', ref: 'a', title: 'A', milestoneRef: 'design' },
        { type: 'work-item', ref: 'b', title: '   ', dependencyRefs: ['a'] }
      ])
      expect(status).toBe(400)
      expect(body.error).toMatch(/^items\[2\]: .*Nothing was created\.$/)
      expect(planning.listMilestones(project.id)).toHaveLength(0)
      expect(planning.listWorkItems(project.id)).toHaveLength(0)
    })
  })

  it('returns per-item split results and keeps valid records when one item fails', async () => {
    const goal = planning.createGoal(project.id, { title: 'Split this goal' })
    const response = await call('POST', `/automation/${project.id}/goals/${goal.id}/split`, {
      items: [
        { type: 'milestone', name: 'Valid milestone', goalId: 'ignored-by-route' },
        { type: 'work-item', title: '   ' },
        { type: 'unknown', title: 'Unsupported definition' },
        { type: 'work-item', title: 'Valid work item', status: 'ready' }
      ]
    })

    expect(response.status).toBe(200)
    const body = await json<{
      ok: boolean
      value: Array<{
        index: number
        ok: boolean
        value?: { title?: string; goalId?: string }
        error?: string
      }>
    }>(response)
    expect(body.value).toHaveLength(4)
    expect(body.value.map((item) => item.ok)).toEqual([true, false, false, true])
    expect(body.value[0].value?.goalId).toBe(goal.id)
    expect(body.value[3].value?.title).toBe('Valid work item')
    expect(planning.listMilestones(project.id)).toHaveLength(1)
    expect(planning.listWorkItems(project.id)).toHaveLength(1)

    const missingItems = await call('POST', `/automation/${project.id}/goals/${goal.id}/split`, {})
    expect(missingItems.status).toBe(400)
    expect((await json<{ error: string }>(missingItems)).error).toContain(
      'Split items must be an array'
    )
  })

  it('pushes a planning change for each successful mutation and none for a read', async () => {
    server.stop()
    const changed: string[] = []
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (changedProject) => changed.push(changedProject.id)
    )
    PORT = await startOnFreePort((port) => server.start(port))

    expect((await call('GET', `/automation/${project.id}/goals`)).status).toBe(200)
    expect(changed).toEqual([])
    const created = await call('POST', `/automation/${project.id}/goals`, {
      title: 'Ship it',
      outcome: 'Shipped'
    })
    expect(created.status).toBe(200)
    expect((await call('POST', `/automation/${project.id}/goals`, { title: '' })).status).toBe(400)
    expect(changed).toEqual([project.id])
  })

  it('writes a credential-free audit entry for each successful planning mutation', async () => {
    const goal = await call('POST', `/automation/${project.id}/goals`, {
      title: 'Audited goal',
      outcome: 'No request body is copied to the audit log.'
    })
    const goalId = (await json<{ value: { id: string } }>(goal)).value.id
    await call('PATCH', `/automation/${project.id}/goals/${goalId}`, { status: 'achieved' })

    const auditPath = path.join(root, 'runtime', 'logs', 'automation-audit.log')
    const entries = fs
      .readFileSync(auditPath, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as { route: string; summary: string })
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ route: '/goals', summary: 'POST planning goals' }),
        expect.objectContaining({ route: `/goals/${goalId}`, summary: 'PATCH planning goals' })
      ])
    )
    expect(fs.readFileSync(auditPath, 'utf8')).not.toContain('No request body is copied')
    expect(fs.readFileSync(auditPath, 'utf8')).not.toContain(project.automationToken!)
  })

  it('keeps authenticated planning routes separate from help and rejects wrong tokens', async () => {
    const missing = await call('GET', `/automation/${project.id}/goals`, undefined, '')
    expect(missing.status).toBe(401)

    const wrong = await call('GET', `/automation/${project.id}/goals`, undefined, 'harness-token')
    expect(wrong.status).toBe(401)

    const help = await call('GET', `/automation/${project.id}/help`, undefined, '')
    expect(help.status).toBe(200)

    const missingProjectsToken = await call('GET', '/automation/projects', undefined, '')
    expect(missingProjectsToken.status).toBe(401)
  })

  it('rejects mutations for a disabled project but still allows reads', async () => {
    project.enabled = false

    const create = await call('POST', `/automation/${project.id}/work-items`, {
      title: 'Should not be created'
    })
    expect(create.status).toBe(403)
    const createBody = await json<{ ok: boolean; error: string }>(create)
    expect(createBody.ok).toBe(false)
    expect(createBody.error).toMatch(/disabled/i)

    const read = await call('GET', `/automation/${project.id}/work-items`)
    expect(read.status).toBe(200)

    expect(planning.listWorkItems(project.id)).toHaveLength(0)
  })

  it('reports, lists, and resolves blockers, restoring dispatch eligibility', async () => {
    const item = planning.createWorkItem(
      project.id,
      { title: 'Blockable work', status: 'ready' },
      { kind: 'human' }
    )
    expect(planning.isWorkItemEligibleForDispatch(project.id, item.id)).toBe(true)

    const reportResponse = await call('POST', `/automation/${project.id}/blockers`, {
      workItemId: item.id,
      description: 'Waiting on a design decision.',
      resolutionOptions: ['Proceed with option A', 'Cancel']
    })
    expect(reportResponse.status).toBe(200)
    const reportBody = await json<{
      ok: boolean
      value: { id: string; workItemId: string; reportedBy: string; status: string }
    }>(reportResponse)
    expect(reportBody.value).toMatchObject({
      workItemId: item.id,
      reportedBy: 'agent',
      status: 'open'
    })
    expect(planning.isWorkItemEligibleForDispatch(project.id, item.id)).toBe(false)

    const listResponse = await call('GET', `/automation/${project.id}/blockers`)
    const listBody = await json<{
      ok: boolean
      value: Array<{ id: string; workItemTitle: string }>
    }>(listResponse)
    expect(listBody.value).toEqual([
      expect.objectContaining({ id: reportBody.value.id, workItemTitle: 'Blockable work' })
    ])

    const resolveResponse = await call(
      'POST',
      `/automation/${project.id}/blockers/${reportBody.value.id}/resolve`,
      { choice: 'Proceed with option A', note: 'Confirmed with the team.' }
    )
    expect(resolveResponse.status).toBe(200)
    const resolveBody = await json<{
      ok: boolean
      value: { status: string; resolutionChoice: string; resolvedBy: string }
    }>(resolveResponse)
    expect(resolveBody.value).toMatchObject({
      status: 'resolved',
      resolutionChoice: 'Proceed with option A',
      resolvedBy: 'automation-api'
    })

    expect(planning.isWorkItemEligibleForDispatch(project.id, item.id)).toBe(true)
    const emptyList = await json<{ ok: boolean; value: unknown[] }>(
      await call('GET', `/automation/${project.id}/blockers`)
    )
    expect(emptyList.value).toEqual([])
  })

  it('reads, adds, moves and removes My day entries for its own project only (N1.4)', async () => {
    const human = { kind: 'human' as const }
    const a = planning.createWorkItem(project.id, { title: 'A' }, human)
    const b = planning.createWorkItem(project.id, { title: 'B', someday: true }, human)
    const other = planning.createWorkItem('other-project', { title: 'Theirs' }, human)
    planning.database
      .prepare(
        "INSERT INTO my_day_entries (day, work_item_id, project_id, order_key, added_at) VALUES ('2026-10-16', ?, 'other-project', 'A', 1)"
      )
      .run(other.id)
    const base = `/automation/${project.id}/my-day`
    const titles = async () =>
      (
        await json<{ value: { title: string }[] }>(await call('GET', `${base}?date=2026-10-16`))
      ).value.map((task) => task.title)

    const added = await json<{ value: { broughtBack: string | null; already: boolean } }>(
      await call('POST', base, { workItemId: a.id, date: '2026-10-16' })
    )
    expect(added.value).toMatchObject({ broughtBack: null, already: false })
    const back = await json<{ value: { broughtBack: string | null } }>(
      await call('POST', base, { workItemId: b.id, date: '2026-10-16', beforeId: a.id })
    )
    expect(back.value.broughtBack).toBe('someday')
    expect(planning.getWorkItem(b.id).someday).toBe(false)
    expect(await titles()).toEqual(['B', 'A'])

    await call('POST', base, { workItemId: b.id, date: '2026-10-16', afterId: a.id, move: true })
    expect(await titles()).toEqual(['A', 'B'])

    // Another project's task and entries are out of reach.
    expect(
      (await call('POST', base, { workItemId: other.id, date: '2026-10-16' })).status
    ).toBeGreaterThanOrEqual(400)
    expect(
      (
        await json<{ value: { removed: boolean } }>(
          await call('DELETE', `${base}/${other.id}?date=2026-10-16`)
        )
      ).value.removed
    ).toBe(false)

    const removed = await json<{ value: { removed: boolean } }>(
      await call('DELETE', `${base}/${a.id}?date=2026-10-16`)
    )
    expect(removed.value.removed).toBe(true)
    expect(await titles()).toEqual(['B'])
    expect(planning.database.prepare('SELECT COUNT(*) AS n FROM my_day_entries').get()).toEqual({
      n: 2
    })
  })

  it('rejects a blocker report for a work item that belongs to another project', async () => {
    const other = planning.createWorkItem(
      'other-project',
      { title: 'Other project work' },
      { kind: 'human' }
    )
    const response = await call('POST', `/automation/${project.id}/blockers`, {
      workItemId: other.id,
      description: 'Should be rejected'
    })
    expect(response.status).toBe(400)
    const body = await json<{ ok: boolean; error: string }>(response)
    expect(body.error).toContain('another project')
  })

  describe('task and milestone fields, and plan batches (R1.1)', () => {
    it('creates a task with every field the New task form sets in one call', async () => {
      const milestone = planning.createMilestone(project.id, { name: 'Launch' })
      const parent = planning.createWorkItem(
        project.id,
        { title: 'Build the page' },
        { kind: 'human' }
      )
      // A subtask may only wait on its siblings in the same phase.
      const dependency = planning.createWorkItem(
        project.id,
        {
          title: 'Write the brief',
          parentWorkItemId: parent.id,
          subtaskPhaseNumber: 2,
          subtaskPhaseName: 'Review'
        },
        { kind: 'human' }
      )
      const response = await call('POST', `/automation/${project.id}/work-items`, {
        title: 'Review the page',
        description: 'Before the launch',
        status: 'ready',
        priority: 'high',
        milestoneId: milestone.id,
        labels: ['review'],
        acceptanceCriteria: ['Copy is approved'],
        dependencyIds: [dependency.id],
        startDate: '2026-10-01',
        targetDate: '2026-10-05',
        assigneeId: null,
        estimate: 2.5,
        parentWorkItemId: parent.id,
        subtaskPhaseNumber: 2,
        subtaskPhaseName: 'Review'
      })
      expect(response.status).toBe(200)
      const body = await json<{ ok: boolean; value: Record<string, unknown> }>(response)
      expect(body.value).toMatchObject({
        title: 'Review the page',
        milestoneId: milestone.id,
        priority: 'high',
        labels: ['review'],
        acceptanceCriteria: ['Copy is approved'],
        dependencyIds: [dependency.id],
        startDate: '2026-10-01',
        targetDate: '2026-10-05',
        estimate: 2.5,
        parentWorkItemId: parent.id,
        subtaskPhaseNumber: 2,
        subtaskPhaseName: 'Review'
      })
    })

    it('refuses a start date after the due date on the create route with the app wording', async () => {
      const response = await call('POST', `/automation/${project.id}/work-items`, {
        title: 'Backwards',
        startDate: '2026-10-09',
        targetDate: '2026-10-01'
      })
      expect(response.status).toBe(400)
      const body = await json<{ ok: boolean; error: string }>(response)
      expect(body.error).toBe('The start date is after the due date')
      expect(planning.listWorkItems(project.id).map((item) => item.title)).not.toContain(
        'Backwards'
      )
    })

    it('creates a milestone with its success criteria', async () => {
      const response = await call('POST', `/automation/${project.id}/milestones`, {
        name: 'Sea trials',
        targetDate: '2026-09-30',
        successCriteria: ['The first trial completes without critical findings']
      })
      expect(response.status).toBe(200)
      const body = await json<{ ok: boolean; value: { successCriteria: string[] } }>(response)
      expect(body.value.successCriteria).toEqual([
        'The first trial completes without critical findings'
      ])
      expect(planning.listMilestones(project.id)[0].successCriteria).toEqual([
        'The first trial completes without critical findings'
      ])
    })

    it('creates a whole plan in one call, with subtasks, dependencies and a milestone', async () => {
      const milestone = planning.createMilestone(project.id, { name: 'Launch' })
      const response = await call('POST', `/automation/${project.id}/work-items/batch`, {
        items: [
          { ref: 'design', title: 'Design', milestoneId: milestone.id },
          { ref: 'build', title: 'Build', dependencyRefs: ['design'] },
          { ref: 'tests', title: 'Tests', parentRef: 'build' }
        ]
      })
      expect(response.status).toBe(200)
      const body = await json<{ ok: boolean; value: Array<{ id: string; title: string }> }>(
        response
      )
      expect(body.value.map((item) => item.title)).toEqual(['Design', 'Build', 'Tests'])
      const [design, build, tests] = body.value
      expect(planning.getWorkItem(build.id).dependencyIds).toEqual([design.id])
      expect(planning.getWorkItem(tests.id)).toMatchObject({
        parentWorkItemId: build.id,
        milestoneId: null
      })
      expect(planning.listWorkItems(project.id)).toHaveLength(3)
    })

    it('refuses a batch with one bad row and creates nothing, naming the row', async () => {
      const response = await call('POST', `/automation/${project.id}/work-items/batch`, {
        items: [
          { title: 'Fine' },
          { title: 'Backwards', startDate: '2026-10-09', targetDate: '2026-10-01' }
        ]
      })
      expect(response.status).toBe(400)
      expect(planning.listWorkItems(project.id)).toHaveLength(0)
    })

    it('checks a plan with ?dryRun=1 and writes nothing', async () => {
      const response = await call('POST', `/automation/${project.id}/work-items/batch?dryRun=1`, {
        items: [
          { ref: 'a', title: 'A', dependencyRefs: ['b'] },
          { ref: 'b', title: 'B', dependencyRefs: ['a'] }
        ]
      })
      expect(response.status).toBe(200)
      const body = await json<{
        ok: boolean
        value: { valid: boolean; errors: Array<{ index: number; message: string }> }
      }>(response)
      expect(body.value.valid).toBe(false)
      expect(body.value.errors.length).toBeGreaterThan(0)
      expect(planning.listWorkItems(project.id)).toHaveLength(0)
    })

    it('lists the plan route in /help with the batch rules', async () => {
      const response = await call('GET', `/automation/${project.id}/help`)
      const body = await json<{ value: { routes: Array<{ path: string; description: string }> } }>(
        response
      )
      const route = body.value.routes.find((entry) => entry.path === '/work-items/batch')
      expect(route?.description).toContain('one transaction')
    })
  })
})

describe('automation-http-server.ts task queue routes', () => {
  let queuePort = 0
  let root: string
  let project: WatchedProject
  let database: EventDatabase
  let harness: HarnessService
  let planning: PlanningService
  let server: AutomationHttpServer
  const embeddedStarts: string[] = []
  const stoppedSessions: { sessionId: string; note?: string }[] = []

  beforeEach(async () => {
    embeddedStarts.length = 0
    stoppedSessions.length = 0
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-queue-http-'))
    project = {
      id: 'automation-queue-project',
      name: 'Automation queue project',
      path: path.join(root, 'project'),
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      automationToken: 'automation-token'
    }
    await initProjectRepository(project.path!)
    database = new EventDatabase(await createMigratedDatabase(root))
    harness = new HarnessService(path.join(root, 'harness'), database)
    planning = new PlanningService(await createMigratedDatabase(root, 'planning.db'), () => [
      project.id
    ])
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning,
      harness,
      undefined,
      undefined,
      async (_project, taskId) => {
        embeddedStarts.push(taskId)
        return { id: 'embedded-session', taskId, provenance: 'embedded' }
      },
      async (_project, sessionId) => [
        {
          role: 'assistant',
          content: `live transcript for ${sessionId}`,
          timestamp: new Date().toISOString()
        }
      ],
      async (answerProject, questionId, answer) =>
        harness.answerQuestion(answerProject, questionId, answer),
      async (_project, sessionId, note) => {
        stoppedSessions.push({ sessionId, note })
      }
    )
    queuePort = await startOnFreePort((port) => server.start(port))
  })

  it('lists sessions and reads a running session transcript', async () => {
    const session = await startTaskSession(harness, project, 'Embedded agent')

    const listed = await call('GET', `/automation/${project.id}/sessions`)
    expect(listed.status).toBe(200)
    const value = (await json<{ value: { active: { id: string }[]; review: unknown[] } }>(listed))
      .value
    expect(value.active.map((entry) => entry.id)).toContain(session.id)

    const transcript = await call(
      'GET',
      `/automation/${project.id}/sessions/${session.id}/transcript`
    )
    expect(transcript.status).toBe(200)
    expect((await json<{ value: { content: string }[] }>(transcript)).value[0].content).toContain(
      session.id
    )
  })

  it("returns a session's report with its walkthrough and pictures, and each picture (N9.1)", async () => {
    const session = await startTaskSession(harness, project, 'Pictured agent')
    const copy = session.workspace!.worktreePath
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7])
    fs.writeFileSync(path.join(copy, 'shot.png'), png)
    const taskId = harness.getState(project).taskQueue.find((t) => t.claimedBy === session.id)!.id
    await harness.completeSessionWithAutoContinuation(project, session.id, 'Done', taskId, {
      summary: 'Done.',
      filesChanged: [],
      submittedAt: new Date().toISOString(),
      pictureRequests: [{ path: 'shot.png', caption: 'After' }],
      walkthrough: [{ path: 'a.ts', startLine: 1, endLine: 2, note: 'Start here.' }]
    })

    const listed = await call('GET', `/automation/${project.id}/sessions`)
    const value = (
      await json<{
        value: { review: { id: string; report: { pictures: unknown; walkthrough: unknown } }[] }
      }>(listed)
    ).value
    const reviewed = value.review.find((entry) => entry.id === session.id)!
    expect(reviewed.report.pictures).toEqual([
      { name: '1-shot.png', path: 'shot.png', caption: 'After', size: png.length }
    ])
    expect(reviewed.report.walkthrough).toEqual([
      { path: 'a.ts', startLine: 1, endLine: 2, note: 'Start here.' }
    ])

    const picture = await call(
      'GET',
      `/automation/${project.id}/sessions/${session.id}/pictures/1-shot.png`
    )
    expect(picture.status).toBe(200)
    expect(picture.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await picture.arrayBuffer()).equals(png)).toBe(true)

    const missing = await call(
      'GET',
      `/automation/${project.id}/sessions/${session.id}/pictures/..%2Fstate.json`
    )
    expect(missing.status).toBe(404)
  })

  it('lists pending agent questions and answers one, unblocking the agent', async () => {
    const session = await startTaskSession(harness, project, 'Asking agent')
    const asked = harness.askQuestion(project, session.id, 'Which migration should I use?')

    const pending = await call('GET', `/automation/${project.id}/questions?status=pending`)
    expect(pending.status).toBe(200)
    expect((await json<{ value: { id: string }[] }>(pending)).value.map((q) => q.id)).toEqual([
      asked.id
    ])

    const answered = await call('POST', `/automation/${project.id}/questions/${asked.id}/answer`, {
      answer: 'Use the existing migration.'
    })
    expect(answered.status).toBe(200)
    const question = (await json<{ value: { status: string; answer: string } }>(answered)).value
    expect(question.status).toBe('answered')
    expect(question.answer).toBe('Use the existing migration.')
    expect(
      (
        await json<{ value: unknown[] }>(
          await call('GET', `/automation/${project.id}/questions?status=pending`)
        )
      ).value
    ).toEqual([])
  })

  it('rejects an empty answer instead of unblocking the agent with nothing', async () => {
    const session = await startTaskSession(harness, project, 'Asking agent')
    const asked = harness.askQuestion(project, session.id, 'Proceed?')

    const response = await call('POST', `/automation/${project.id}/questions/${asked.id}/answer`, {
      answer: '   '
    })

    // A blank answer is a bad request, not a server fault: the route catch
    // maps every thrown validation error to 400.
    expect(response.status).toBe(400)
    expect(harness.getState(project).questions[0].status).toBe('pending')
  })

  it('stops a running agent through the runner callback and puts its task back', async () => {
    const session = await startTaskSession(harness, project, 'Superseded task')
    const response = await call('POST', `/automation/${project.id}/sessions/${session.id}/stop`, {
      note: 'Superseded by a newer task.'
    })

    expect(response.status).toBe(200)
    expect(stoppedSessions).toEqual([
      { sessionId: session.id, note: 'Superseded by a newer task.' }
    ])
    const state = harness.getState(project)
    expect(state.activeSessions).toEqual([])
    expect(state.taskQueue[0]).toMatchObject({ status: 'pending', claimedBy: null })
  })

  it('starts a queued task through the embedded runner callback', async () => {
    const added = await call('POST', `/automation/${project.id}/tasks`, {
      title: 'Embedded smoke test'
    })
    const task = (await json<{ value: { id: string } }>(added)).value

    const started = await call('POST', `/automation/${project.id}/tasks/${task.id}/start-embedded`)

    expect(started.status).toBe(200)
    expect((await json<{ value: { provenance: string } }>(started)).value.provenance).toBe(
      'embedded'
    )
    expect(embeddedStarts).toEqual([task.id])
  })

  it("queues with the run's model and effort, checked as the app checks them (D42)", async () => {
    const config: OstlerConfig = {
      ...DEFAULT_CONFIG,
      ai: { ...DEFAULT_CONFIG.ai, provider: 'anthropic', model: 'claude-sonnet-5-5' }
    }
    server.getConfig = () => config
    const tasks = `/automation/${project.id}/tasks`

    const added = await call('POST', tasks, {
      title: 'Rename a file',
      model: 'claude-haiku-5-5',
      effort: 'low'
    })
    expect(added.status).toBe(200)
    const task = (await json<{ value: { id: string; model: string; effort: string } }>(added)).value
    expect(task).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low' })
    const listed = (
      await json<{ value: { id: string; model?: string }[] }>(await call('GET', tasks))
    ).value
    expect(listed.find((entry) => entry.id === task.id)).toMatchObject({
      model: 'claude-haiku-5-5',
      effort: 'low'
    })

    // Refused before anything is created: no work item is left behind.
    const before = planning.listWorkItems(project.id).length
    const wrongModel = await call('POST', tasks, { title: 'Hard work', model: 'gpt-5' })
    expect(wrongModel.status).toBe(400)
    expect((await json<{ error: string }>(wrongModel)).error).toBe(
      '"gpt-5" is not a model Settings offers for anthropic.'
    )
    const wrongEffort = await call('POST', tasks, {
      title: 'Hard work',
      model: 'claude-opus-5-5',
      effort: 'max'
    })
    expect(wrongEffort.status).toBe(400)
    expect((await json<{ error: string }>(wrongEffort)).error).toBe(
      'claude-opus-5-5 does not take the effort "max".'
    )
    expect(planning.listWorkItems(project.id)).toHaveLength(before)

    // Changed while it waits, back to the default.
    const changed = await call('PATCH', `${tasks}/${task.id}/model`, { model: '', effort: '' })
    expect(changed.status).toBe(200)
    const cleared = (await json<{ value: { model?: string; effort?: string } }>(changed)).value
    expect(cleared.model).toBeUndefined()
    expect(cleared.effort).toBeUndefined()

    // Not once an agent has taken it.
    const session = await harness.startSessionForTask(project, task.id)
    const late = await call('PATCH', `${tasks}/${task.id}/model`, { model: 'claude-opus-5-5' })
    expect(late.status).toBe(400)
    expect((await json<{ error: string }>(late)).error).toMatch(/already started/)

    // "Run again with…" names a model only when the task goes back to the queue.
    const held = await call('POST', `/automation/${project.id}/sessions/${session.id}/send-back`, {
      reason: 'Too slow',
      disposition: 'hold',
      model: 'claude-opus-5-5'
    })
    expect(held.status).toBe(400)

    const help = (
      await json<{ value: { routes: { method: string; path: string }[] } }>(
        await call('GET', `/automation/${project.id}/help`)
      )
    ).value.routes
    expect(help).toContainEqual(
      expect.objectContaining({ method: 'PATCH', path: '/tasks/:taskId/model' })
    )
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    database?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  function call(method: string, urlPath: string, body?: unknown, token = project.automationToken) {
    return fetch(`http://127.0.0.1:${queuePort}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }

  async function json<T>(response: Response): Promise<T> {
    return (await response.json()) as T
  }

  describe('run history and token limits (R5.3)', () => {
    function record(sessionId: string, overrides: Record<string, unknown> = {}) {
      const startedAt = Date.now() - 60_000
      database.agentRuns!.upsert({
        sessionId,
        projectId: project.id,
        taskId: null,
        title: `Run ${sessionId}`,
        provenance: 'embedded',
        model: 'gpt-5',
        effort: null,
        startedAt,
        endedAt: startedAt + 30_000,
        outcome: 'accepted',
        endedAs: 'in_review',
        detail: '',
        stalls: 0,
        nudges: 0,
        guidance: 0,
        commits: 1,
        filesChanged: 2,
        inputTokens: 1000,
        outputTokens: 500,
        usageReported: false,
        ...overrides
      })
    }

    it('reads the run history as JSON, filtered, and as CSV', async () => {
      record('a')
      record('b', { outcome: 'failed', endedAs: 'failed', model: 'claude-sonnet-5-5' })

      const all = await json<{
        ok: boolean
        value: { runs: { sessionId: string }[]; totals: { runs: number; successRate: number } }
      }>(await call('GET', `/automation/${project.id}/agent-runs`))
      expect(all.ok).toBe(true)
      expect(all.value.runs.map((run) => run.sessionId).sort()).toEqual(['a', 'b'])
      expect(all.value.totals).toMatchObject({ runs: 2, successRate: 0.5 })

      const failed = await json<{ value: { runs: { sessionId: string }[] } }>(
        await call('GET', `/automation/${project.id}/agent-runs?outcome=failed`)
      )
      expect(failed.value.runs.map((run) => run.sessionId)).toEqual(['b'])

      const csv = await call('GET', `/automation/${project.id}/agent-runs?format=csv`)
      expect(csv.status).toBe(200)
      expect(csv.headers.get('content-type')).toContain('text/csv')
      const text = await csv.text()
      expect(text).toContain('Run a')
      expect(text).toContain('Run b')
    })

    it('reads token usage against the limits, and never changes the limits', async () => {
      project.agentLimits = { tokensPerDay: 1000, tokensPerMonth: null }
      record('a')

      const usage = await json<{
        value: {
          limits: { tokensPerDay: number | null }
          day: { used: number; reached: boolean }
        }
      }>(await call('GET', `/automation/${project.id}/agent-usage`))
      expect(usage.value.limits).toEqual({ tokensPerDay: 1000, tokensPerMonth: null })
      expect(usage.value.day).toMatchObject({ used: 1500, reached: true })

      for (const method of ['PATCH', 'PUT', 'POST', 'DELETE']) {
        const refused = await call(method, `/automation/${project.id}/agent-usage`, {
          limits: { tokensPerDay: null }
        })
        expect(refused.status).toBe(405)
      }
      expect(project.agentLimits).toEqual({ tokensPerDay: 1000, tokensPerMonth: null })
    })
  })

  it('adds standalone tasks, lists the queue, reorders it, and changes priority', async () => {
    const added = await Promise.all(
      [
        { title: 'First task', description: 'first', priority: 'low' },
        { title: 'Second task', details: 'second', priority: 'medium' },
        { title: 'Third task', description: 'third', priority: 'high' }
      ].map((body) => call('POST', `/automation/${project.id}/tasks`, body))
    )
    expect(added.every((response) => response.status === 200)).toBe(true)
    const tasks = await Promise.all(
      added.map(async (response) => (await json<{ value: { id: string } }>(response)).value)
    )

    const listed = await call('GET', `/automation/${project.id}/tasks`)
    expect(listed.status).toBe(200)
    expect(
      (await json<{ value: Array<{ id: string }> }>(listed)).value.map((task) => task.id)
    ).toEqual(tasks.map((task) => task.id))

    const reordered = await call('POST', `/automation/${project.id}/tasks/reorder`, {
      taskIds: [tasks[2].id, tasks[0].id, tasks[1].id]
    })
    expect(reordered.status).toBe(200)
    expect(
      (await json<{ value: Array<{ id: string }> }>(reordered)).value.map((task) => task.id)
    ).toEqual([tasks[2].id, tasks[0].id, tasks[1].id])

    const priority = await call(
      'PATCH',
      `/automation/${project.id}/tasks/${tasks[0].id}/priority`,
      { priority: 'critical' }
    )
    expect(priority.status).toBe(200)
    expect((await json<{ value: { priority: string } }>(priority)).value.priority).toBe('critical')

    const auditPath = path.join(root, 'runtime', 'logs', 'automation-audit.log')
    const entries = fs
      .readFileSync(auditPath, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line) as { origin: string; route: string })
    expect(entries).toHaveLength(5)
    expect(entries.every((entry) => entry.origin === 'automation-api')).toBe(true)
  })

  it('moves work items through the recycle bin and archive', async () => {
    const base = `/automation/${project.id}/work-items`
    const ids = async (scope?: string) => {
      const response = await call('GET', scope ? `${base}?scope=${scope}` : base)
      return (await json<{ value: Array<{ id: string }> }>(response)).value.map((item) => item.id)
    }
    const item = planning.createWorkItem(
      project.id,
      { title: 'Recyclable', status: 'done' },
      { kind: 'human' }
    )

    // Permanent delete is only for items already in the bin.
    expect((await call('DELETE', `${base}/${item.id}?permanent=true`)).status).toBe(400)

    expect((await call('DELETE', `${base}/${item.id}`)).status).toBe(200)
    expect(await ids()).not.toContain(item.id)
    expect(await ids('deleted')).toContain(item.id)

    expect((await call('POST', `${base}/${item.id}/restore`)).status).toBe(200)
    expect(await ids()).toContain(item.id)

    expect((await call('POST', `${base}/${item.id}/archive`)).status).toBe(200)
    expect(await ids()).not.toContain(item.id)
    expect(await ids('archived')).toContain(item.id)
    expect((await call('POST', `${base}/${item.id}/unarchive`)).status).toBe(200)
    expect(await ids()).toContain(item.id)

    await call('DELETE', `${base}/${item.id}`)
    expect((await call('DELETE', `${base}/${item.id}?permanent=true`)).status).toBe(200)
    expect([...(await ids()), ...(await ids('deleted')), ...(await ids('archived'))]).not.toContain(
      item.id
    )
  })

  it('refuses to archive or bin work an agent still has queued', async () => {
    const item = planning.createWorkItem(
      project.id,
      { title: 'In flight', status: 'ready' },
      { kind: 'human' }
    )
    await call('POST', `/automation/${project.id}/tasks`, { workItemId: item.id })
    const archive = await call('POST', `/automation/${project.id}/work-items/${item.id}/archive`)
    expect(archive.status).toBe(400)
    expect((await json<{ error: string }>(archive)).error).toMatch(/cannot be archived/)
    expect((await call('DELETE', `/automation/${project.id}/work-items/${item.id}`)).status).toBe(
      400
    )
  })

  it('creates, updates and filters tasks by showFrom and someday (N1.1a)', async () => {
    const base = `/automation/${project.id}/work-items`
    const created = await call('POST', base, { title: 'Renew', showFrom: '2999-03-01' })
    expect(created.status).toBe(200)
    const renew = (
      await json<{ value: { id: string; showFrom: string; someday: boolean } }>(created)
    ).value
    expect(renew).toMatchObject({ showFrom: '2999-03-01', someday: false })

    const idea = (
      await json<{ value: { id: string } }>(await call('POST', base, { title: 'Cello' }))
    ).value
    const parked = await call('PATCH', `${base}/${idea.id}`, { someday: true })
    expect((await json<{ value: { someday: boolean } }>(parked)).value.someday).toBe(true)
    expect((await call('PATCH', `${base}/${idea.id}`, { someday: 'yes' })).status).toBe(400)
    const shown = (
      await json<{ value: { id: string } }>(await call('POST', base, { title: 'Now' }))
    ).value

    const list = async (conditions: unknown[]) =>
      (
        await json<{ value: Array<{ id: string }> }>(
          await call('GET', `${base}?filter=${encodeURIComponent(JSON.stringify({ conditions }))}`)
        )
      ).value
        .map((entry) => entry.id)
        .filter((id) => [renew.id, idea.id, shown.id].includes(id))
        .sort()
    expect(await list([{ field: 'showFrom', op: 'is', value: 'hidden' }])).toEqual(
      [renew.id, idea.id].sort()
    )
    expect(await list([{ field: 'showFrom', op: 'is', value: 'shown' }])).toEqual([shown.id])
    expect(await list([{ field: 'someday', op: 'is', value: true }])).toEqual([idea.id])
    expect(await list([{ field: 'showFrom', op: 'after', value: '2999-01-01' }])).toEqual([
      renew.id
    ])
  })

  it('closes a task as won’t do, refuses what it must, and reopens it (N1.2)', async () => {
    const base = `/automation/${project.id}/work-items`
    const item = planning.createWorkItem(
      project.id,
      { title: 'Maybe never', status: 'active' },
      { kind: 'human' }
    )
    const child = planning.createWorkItem(
      project.id,
      { title: 'Its part', parentWorkItemId: item.id },
      { kind: 'human' }
    )

    const closed = await call('POST', `${base}/${item.id}/wont-do`, {
      reason: 'Out of scope',
      includeSubtasks: true
    })
    expect(closed.status).toBe(200)
    const value = (
      await json<{
        value: {
          workItem: { status: string; resolution: string; resolutionReason: string }
          closedIds: string[]
          cancelledTask: boolean
        }
      }>(closed)
    ).value
    expect(value.workItem).toMatchObject({
      status: 'active',
      resolution: 'wont-do',
      resolutionReason: 'Out of scope'
    })
    expect(value.closedIds).toEqual([item.id, child.id])
    expect(value.cancelledTask).toBe(false)

    const archived = await call(
      'GET',
      `${base}?scope=archived&filter=${encodeURIComponent(
        JSON.stringify({ conditions: [{ field: 'resolution', op: 'is', value: 'wont-do' }] })
      )}`
    )
    const listed = (await json<{ value: Array<{ id: string; resolution: string }> }>(archived))
      .value
    expect(listed.map((entry) => entry.id).sort()).toEqual([item.id, child.id].sort())

    // Already closed, and bad options, are refused.
    expect((await call('POST', `${base}/${item.id}/wont-do`, {})).status).toBe(400)
    const done = planning.createWorkItem(
      project.id,
      { title: 'Finished', status: 'done' },
      { kind: 'human' }
    )
    expect((await call('POST', `${base}/${done.id}/wont-do`, {})).status).toBe(400)
    expect(
      (await call('POST', `${base}/${child.id}/wont-do`, { includeSubtasks: 'yes' })).status
    ).toBe(400)

    // Unarchive reopens it, with the status it had.
    const reopened = await call('POST', `${base}/${item.id}/unarchive`)
    expect(reopened.status).toBe(200)
    expect(
      (await json<{ value: { status: string; resolution: string | null } }>(reopened)).value
    ).toMatchObject({ status: 'active', resolution: null })
  })

  it('links tasks, marks a duplicate and copies a task (N2.4)', async () => {
    const base = `/automation/${project.id}/work-items`
    const human = { kind: 'human' as const }
    const original = planning.createWorkItem(project.id, { title: 'Login fails' }, human)
    const other = planning.createWorkItem(project.id, { title: 'Sign-in broken' }, human)
    const third = planning.createWorkItem(
      project.id,
      { title: 'Write the guide', labels: ['docs'], acceptanceCriteria: ['Outline'] },
      human
    )
    type Link = { id: string; kind: string; role: string; otherWorkItemId: string }

    const added = await call('POST', `${base}/${original.id}/links`, {
      toWorkItemId: third.id,
      kind: 'relates'
    })
    expect(added.status).toBe(200)
    const link = (await json<{ value: Link }>(added)).value
    expect(link).toMatchObject({ kind: 'relates', role: 'relates', otherWorkItemId: third.id })
    // Read from the other end too.
    const fromThird = (
      await json<{ value: Link[] }>(await call('GET', `${base}/${third.id}/links`))
    ).value
    expect(fromThird.map((entry) => [entry.role, entry.otherWorkItemId])).toEqual([
      ['relates', original.id]
    ])
    // Refusals: twice, itself, a bad kind.
    expect(
      (
        await call('POST', `${base}/${third.id}/links`, {
          toWorkItemId: original.id,
          kind: 'relates'
        })
      ).status
    ).toBe(400)
    expect(
      (await call('POST', `${base}/${third.id}/links`, { toWorkItemId: third.id, kind: 'relates' }))
        .status
    ).toBe(400)
    expect(
      (await call('POST', `${base}/${third.id}/links`, { toWorkItemId: other.id, kind: 'blocks' }))
        .status
    ).toBe(400)
    const removed = await call('DELETE', `${base}/${third.id}/links/${link.id}`)
    expect(removed.status).toBe(200)
    expect(planning.listWorkItemLinks(original.id)).toEqual([])

    // Mark as duplicate: linked and closed as won't do.
    const marked = await call('POST', `${base}/${other.id}/duplicate-of`, {
      originalId: original.id
    })
    expect(marked.status).toBe(200)
    const result = (
      await json<{
        value: { workItem: { resolution: string; resolutionReason: string }; link: Link }
      }>(marked)
    ).value
    expect(result.workItem).toMatchObject({
      resolution: 'wont-do',
      resolutionReason: 'Duplicate of Login fails'
    })
    expect(result.link.role).toBe('duplicate-of')
    const done = planning.createWorkItem(project.id, { title: 'Done', status: 'done' }, human)
    expect(
      (await call('POST', `${base}/${done.id}/duplicate-of`, { originalId: original.id })).status
    ).toBe(400)
    expect(planning.listWorkItemLinks(done.id)).toEqual([])

    // Copy task.
    const copied = await call('POST', `${base}/${third.id}/copy`)
    expect(copied.status).toBe(200)
    const copy = (
      await json<{
        value: { workItem: { title: string; status: string; labels: string[] }; link: Link }
      }>(copied)
    ).value
    expect(copy.workItem).toMatchObject({
      title: 'Write the guide (copy)',
      status: 'backlog',
      labels: ['docs']
    })
    expect(copy.link).toMatchObject({ kind: 'copied-from', role: 'copied-from' })
    expect((await call('POST', `${base}/missing/copy`)).status).toBeGreaterThanOrEqual(400)
  })

  it('lists a task’s description versions, and a PATCH restores one (N2.6)', async () => {
    const base = `/automation/${project.id}/work-items`
    const item = planning.createWorkItem(
      project.id,
      { title: 'Brief', description: 'The first text' },
      { kind: 'human' }
    )
    planning.updateWorkItem(item.id, { description: 'Typed over' }, { kind: 'human' })
    type Version = { id: number; text: string; actor: { kind: string; name: string } }

    const listed = await call('GET', `${base}/${item.id}/description-versions`)
    expect(listed.status).toBe(200)
    const versions = (await json<{ value: Version[] }>(listed)).value
    expect(versions.map((version) => [version.actor.kind, version.text])).toEqual([
      ['human', 'The first text']
    ])

    // Restoring is a normal PATCH: the text it replaces becomes a version too, newest first.
    const patched = await call('PATCH', `${base}/${item.id}`, { description: versions[0].text })
    expect(patched.status).toBe(200)
    const after = (
      await json<{ value: Version[] }>(await call('GET', `${base}/${item.id}/description-versions`))
    ).value
    expect(after.map((version) => [version.actor.kind, version.text])).toEqual([
      ['automation', 'Typed over'],
      ['human', 'The first text']
    ])
    expect((await call('POST', `${base}/${item.id}/description-versions`)).status).toBe(404)
    expect(
      (await call('GET', `${base}/missing/description-versions`)).status
    ).toBeGreaterThanOrEqual(400)
  })

  it('refuses won’t do for queued agent work unless asked to cancel it (N1.2)', async () => {
    const item = planning.createWorkItem(
      project.id,
      { title: 'Queued', status: 'ready' },
      { kind: 'human' }
    )
    await call('POST', `/automation/${project.id}/tasks`, { workItemId: item.id })
    const base = `/automation/${project.id}/work-items/${item.id}/wont-do`
    const refused = await call('POST', base, {})
    expect(refused.status).toBe(400)
    expect((await json<{ error: string }>(refused)).error).toMatch(/cannot be archived/)

    const closed = await call('POST', base, { cancelQueuedWork: true })
    expect(closed.status).toBe(200)
    const value = (
      await json<{ value: { cancelledTask: boolean; workItem: { linkedHarnessTaskId: null } } }>(
        closed
      )
    ).value
    expect(value.cancelledTask).toBe(true)
    expect(value.workItem.linkedHarnessTaskId).toBeNull()
  })

  it('purges old recycle-bin entries and auto-archives done work when enabled', () => {
    const day = 24 * 60 * 60 * 1000
    const now = Date.now()
    const stale = planning.createWorkItem(project.id, { title: 'Old bin entry' }, { kind: 'human' })
    planning.moveWorkItemToBin(stale.id, { kind: 'human' }, now - 31 * day)
    const fresh = planning.createWorkItem(project.id, { title: 'New bin entry' }, { kind: 'human' })
    planning.moveWorkItemToBin(fresh.id, { kind: 'human' }, now - 2 * day)
    const done = planning.createWorkItem(
      project.id,
      { title: 'Finished', status: 'done' },
      { kind: 'human' }
    )
    const open = planning.createWorkItem(
      project.id,
      { title: 'Still open', status: 'ready' },
      { kind: 'human' }
    )

    // Off: only the bin is emptied.
    expect(
      runWorkItemHousekeeping(planning, harness, project, { autoArchiveDoneAfterDays: 0 }, now)
    ).toEqual({ archived: 0, purged: 1 })
    expect(() => planning.getWorkItem(stale.id)).toThrow(/not found/)
    expect(planning.getWorkItem(fresh.id).deletedAt).not.toBeNull()

    // On: done work untouched for the window is archived; open work is not.
    const later = now + 8 * day
    expect(
      runWorkItemHousekeeping(planning, harness, project, { autoArchiveDoneAfterDays: 7 }, later)
    ).toEqual({ archived: 1, purged: 0 })
    expect(planning.getWorkItem(done.id).archivedAt).toBe(later)
    expect(planning.getWorkItem(open.id).archivedAt).toBeNull()
  })

  it('backs a title-only task with a work item and reports its Board column', async () => {
    const added = await call('POST', `/automation/${project.id}/tasks`, {
      title: 'Board-visible task',
      description: 'Should be a card',
      priority: 'high'
    })
    expect(added.status).toBe(200)
    const task = (await json<{ value: { id: string; planningWorkItemId: string } }>(added)).value
    expect(task.planningWorkItemId).toBeTruthy()

    const columnOf = async () => {
      const listed = await call('GET', `/automation/${project.id}/work-items`)
      const items = (
        await json<{ value: Array<{ id: string; status: string; linkedHarnessTaskId: string }> }>(
          listed
        )
      ).value
      return items.find((item) => item.linkedHarnessTaskId === task.id)?.status
    }
    expect(await columnOf()).toBe('ready')

    await harness.startSessionForTask(project, task.id)
    expect(await columnOf()).toBe('active')
  })

  it('adds a planning-linked task idempotently and reuses the reserved task id', async () => {
    const workItem = planning.createWorkItem(
      project.id,
      {
        title: 'Ship the linked task',
        description: 'The linked execution scope.',
        status: 'ready',
        priority: 'high',
        acceptanceCriteria: ['The queue link is stable across retries']
      },
      { kind: 'human' }
    )

    const first = await call('POST', `/automation/${project.id}/tasks`, {
      workItemId: workItem.id
    })
    const second = await call('POST', `/automation/${project.id}/tasks`, {
      workItemId: workItem.id
    })
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)

    const firstTask = (
      await json<{ value: { id: string; planningWorkItemId: string | null } }>(first)
    ).value
    const secondTask = (await json<{ value: { id: string } }>(second)).value
    expect(secondTask.id).toBe(firstTask.id)
    expect(firstTask.planningWorkItemId).toBe(workItem.id)
    expect(planning.getWorkItem(workItem.id).linkedHarnessTaskId).toBe(firstTask.id)
    expect(harness.getState(project).taskQueue).toHaveLength(1)
  })

  it('synchronizes priority changes for planning-linked tasks', async () => {
    const workItem = planning.createWorkItem(
      project.id,
      {
        title: 'Prioritize the linked task',
        status: 'ready',
        priority: 'low'
      },
      { kind: 'human' }
    )
    const added = await call('POST', `/automation/${project.id}/tasks`, {
      workItemId: workItem.id
    })
    const taskId = (await json<{ value: { id: string } }>(added)).value.id

    const priority = await call('PATCH', `/automation/${project.id}/tasks/${taskId}/priority`, {
      priority: 'critical'
    })

    expect(priority.status).toBe(200)
    expect(planning.getWorkItem(workItem.id).priority).toBe('critical')
    expect(harness.getState(project).taskQueue[0].priority).toBe('critical')
  })

  it('delegates queue validation and exposes no ownership routes', async () => {
    const add = await call('POST', `/automation/${project.id}/tasks`, { title: 'Protected task' })
    const taskId = (await json<{ value: { id: string } }>(add)).value.id

    const invalidOrder = await call('POST', `/automation/${project.id}/tasks/reorder`, {
      taskIds: [taskId, taskId]
    })
    expect(invalidOrder.status).toBe(400)

    const invalidPriority = await call(
      'PATCH',
      `/automation/${project.id}/tasks/${taskId}/priority`,
      { priority: 'urgent' }
    )
    expect(invalidPriority.status).toBe(400)

    const help = await call('GET', `/automation/${project.id}/help`, undefined, '')
    const routes = (await json<{ value: { routes: Array<{ path: string }> } }>(help)).value.routes
    expect(routes.map((route) => route.path).join(' ')).not.toMatch(
      /(?:claim|complete|force-release|force-end)/i
    )

    for (const forbidden of ['claim', 'complete', 'release', 'force-release']) {
      const response = await call(
        'POST',
        `/automation/${project.id}/tasks/${taskId}/${forbidden}`,
        { sessionId: 'not-an-automation-session' }
      )
      expect(response.status).toBe(404)
    }
    const forceEnd = await call(
      'POST',
      `/automation/${project.id}/sessions/session-id/force-end`,
      {}
    )
    expect(forceEnd.status).toBe(404)
  })

  it('cancels a queued task through POST cancel and DELETE', async () => {
    const first = await call('POST', `/automation/${project.id}/tasks`, { title: 'Cancel me' })
    const firstId = (await json<{ value: { id: string } }>(first)).value.id
    const second = await call('POST', `/automation/${project.id}/tasks`, { title: 'Delete me' })
    const secondId = (await json<{ value: { id: string } }>(second)).value.id

    const cancelled = await call('POST', `/automation/${project.id}/tasks/${firstId}/cancel`)
    expect(cancelled.status).toBe(200)
    const cancelledValue = (
      await json<{ value: { task: { status: string }; workItem: unknown } }>(cancelled)
    ).value
    expect(cancelledValue.task.status).toBe('cancelled')
    // Every task is backed by a work item, which returns to Ready on cancel.
    expect(cancelledValue.workItem).not.toBeNull()

    const deleted = await call('DELETE', `/automation/${project.id}/tasks/${secondId}`)
    expect(deleted.status).toBe(200)
    expect((await json<{ value: { task: { status: string } } }>(deleted)).value.task.status).toBe(
      'cancelled'
    )

    const again = await call('POST', `/automation/${project.id}/tasks/${firstId}/cancel`)
    expect(again.status).toBe(400)
  })

  it('clears the planning handoff when a linked task is cancelled', async () => {
    const item = planning.createWorkItem(
      project.id,
      { title: 'Linked', status: 'ready' },
      { kind: 'human' }
    )
    const queued = await call('POST', `/automation/${project.id}/tasks`, { workItemId: item.id })
    const taskId = (await json<{ value: { id: string } }>(queued)).value.id

    const cancelled = await call('DELETE', `/automation/${project.id}/tasks/${taskId}`)
    expect(cancelled.status).toBe(200)
    const workItem = (
      await json<{ value: { workItem: { id: string; linkedHarnessTaskId: string | null } } }>(
        cancelled
      )
    ).value.workItem
    expect(workItem.id).toBe(item.id)
    expect(planning.getWorkItem(item.id).linkedHarnessTaskId).toBeNull()
  })

  it('validates review routes and refuses them while the agent is still working', async () => {
    const session = await startTaskSession(harness, project, 'Working agent')
    const base = `/automation/${project.id}/sessions/${session.id}`

    for (const action of ['apply', 'discard']) {
      const response = await call('POST', `${base}/${action}`)
      expect(response.status).toBe(400)
    }

    const noReason = await call('POST', `${base}/send-back`, {})
    expect(noReason.status).toBe(400)
    expect((await json<{ error: string }>(noReason)).error).toMatch(/reason is required/)

    const badDisposition = await call('POST', `${base}/send-back`, {
      reason: 'Wrong',
      disposition: 'later'
    })
    expect(badDisposition.status).toBe(400)
    expect((await json<{ error: string }>(badDisposition)).error).toMatch(/disposition/)

    const help = await call('GET', `/automation/${project.id}/help`, undefined, '')
    const paths = (
      await json<{ value: { routes: Array<{ path: string }> } }>(help)
    ).value.routes.map((route) => route.path)
    for (const expected of [
      '/tasks/:taskId/cancel',
      '/tasks/:taskId',
      '/sessions/:sessionId/apply',
      '/sessions/:sessionId/send-back',
      '/sessions/:sessionId/discard',
      '/sessions/:sessionId/stop'
    ])
      expect(paths).toContain(expected)
    for (const removed of ['/sessions/:sessionId/merge', '/checkout', '/checkout/export'])
      expect(paths).not.toContain(removed)
  })

  it('applies finished work to the project folder and records it in the history', async () => {
    const task = harness.addTask(project, 'Agent change', '')
    const session = await harness.startSessionForTask(project, task.id)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'app.txt'), 'agent\n')
    await harness.completeSessionWithAutoContinuation(project, session.id, 'Done', task.id)

    const applied = await call('POST', `/automation/${project.id}/sessions/${session.id}/apply`)
    expect(applied.status).toBe(200)
    expect((await json<{ value: { outcome: string } }>(applied)).value.outcome).toBe('applied')
    expect(fs.readFileSync(path.join(project.path!, 'app.txt'), 'utf8')).toBe('agent\n')
  }, 30_000)

  it('sends work back with line comments, and lists drafts and earlier comments with sessions (N9.2a)', async () => {
    const task = harness.addTask(project, 'Commented change', '')
    const session = await harness.startSessionForTask(project, task.id)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'app.txt'), 'agent\n')
    await harness.completeSessionWithAutoContinuation(project, session.id, 'Done', task.id)
    harness.saveReviewDrafts(project, session.id, [
      { id: 'draft-1', file: 'app.txt', side: 'new', firstLine: 1, lastLine: 1, comment: 'Draft' }
    ])
    const sessions = `/automation/${project.id}/sessions`

    type Listed = {
      value: {
        review: { id: string; reviewDrafts?: { id: string }[]; lastReviewComments: unknown[] }[]
      }
    }
    const listed = (await json<Listed>(await call('GET', sessions))).value.review
    expect(listed.find((item) => item.id === session.id)?.reviewDrafts).toEqual([
      expect.objectContaining({ id: 'draft-1', comment: 'Draft' })
    ])

    const notShown = await call('POST', `${sessions}/${session.id}/send-back`, {
      comments: [{ file: 'app.txt', firstLine: 9, comment: 'Nowhere' }]
    })
    expect(notShown.status).toBe(400)
    expect((await json<{ error: string }>(notShown)).error).toMatch(/does not show/)

    const sent = await call('POST', `${sessions}/${session.id}/send-back`, {
      comments: [{ file: 'app.txt', side: 'new', firstLine: 1, lastLine: 1, comment: 'Say more' }]
    })
    expect(sent.status).toBe(200)
    const queued = harness.getState(project).taskQueue.find((item) => item.id === task.id)!
    expect(queued.details).toContain('[Sent back 1] See the line comments (1 line comment)')
    expect(queued.rejections?.at(-1)?.comments).toEqual([
      expect.objectContaining({ comment: 'Say more', excerpt: expect.stringContaining('+agent') })
    ])

    // The next attempt's session lists them as the last review's comments.
    const next = await harness.startSessionForTask(project, task.id)
    const active = (
      await json<{ value: { active: { id: string; lastReviewComments: unknown[] }[] } }>(
        await call('GET', sessions)
      )
    ).value.active
    expect(active.find((item) => item.id === next.id)?.lastReviewComments).toEqual([
      expect.objectContaining({ file: 'app.txt', comment: 'Say more' })
    ])
  }, 30_000)

  it('returns the answers to line comments with each report, and the alert (N9.2b)', async () => {
    const task = harness.addTask(project, 'Answered change', '')
    const session = await harness.startSessionForTask(project, task.id)
    fs.writeFileSync(path.join(session.workspace!.worktreePath, 'app.txt'), 'agent\n')
    await harness.completeSessionWithAutoContinuation(project, session.id, 'Done', task.id)
    const sessions = `/automation/${project.id}/sessions`
    const sent = await call('POST', `${sessions}/${session.id}/send-back`, {
      comments: [
        { id: 'c1', file: 'app.txt', firstLine: 1, comment: 'Say more' },
        { id: 'c2', file: 'app.txt', firstLine: 1, comment: 'And less' }
      ]
    })
    expect(sent.status).toBe(200)

    const next = await harness.startSessionForTask(project, task.id)
    fs.writeFileSync(path.join(next.workspace!.worktreePath, 'app.txt'), 'agent, more\n')
    await harness.completeSessionWithAutoContinuation(project, next.id, 'Done', task.id, {
      filesChanged: ['app.txt'],
      summary: 'Said more',
      submittedAt: new Date().toISOString(),
      outcome: 'reported',
      commentAnswers: [{ id: 'c1', status: 'done', note: 'Said more', path: 'app.txt' }]
    })

    type Listed = {
      value: {
        review: {
          id: string
          report: { commentAnswers?: unknown[] } | null
          commentAnswerAlerts: string[]
        }[]
      }
    }
    const listed = (await json<Listed>(await call('GET', sessions))).value.review.find(
      (item) => item.id === next.id
    )
    expect(listed?.report?.commentAnswers).toEqual([
      { id: 'c1', status: 'done', note: 'Said more', path: 'app.txt' }
    ])
    expect(listed?.commentAnswerAlerts).toEqual(['1 of 2 comments answered'])

    const help = await call('GET', `/automation/${project.id}/help`, undefined, '')
    expect(JSON.stringify(await help.json())).toContain('commentAnswerAlerts')
  }, 30_000)

  it('returns read-only status, report, and project directory data without credentials', async () => {
    planning.createGoal(project.id, { title: 'Active goal' })
    const achievedGoal = planning.createGoal(project.id, { title: 'Achieved goal' })
    planning.updateGoal(achievedGoal.id, { status: 'achieved' })
    planning.createMilestone(project.id, { name: 'Planned milestone' })
    const activeMilestone = planning.createMilestone(project.id, { name: 'Active milestone' })
    planning.updateMilestone(activeMilestone.id, { status: 'active' })
    planning.createWorkItem(project.id, { title: 'Backlog item' }, { kind: 'human' })
    planning.createWorkItem(project.id, { title: 'Ready item', status: 'ready' }, { kind: 'human' })
    planning.createWorkItem(
      project.id,
      { title: 'Blocked item', status: 'blocked' },
      { kind: 'human' }
    )

    const queued = harness.addTask(project, 'Pending task', 'Wait for an agent')
    const statusResponse = await call('GET', `/automation/${project.id}/status`)
    expect(statusResponse.status, await statusResponse.clone().text()).toBe(200)
    const status = (
      await json<{
        ok: boolean
        value: {
          harness: {
            queue: { pending: number; active: number; review: number; done: number }
            unansweredQuestions: number
            workspacesAwaitingReview: number
          }
          planning: {
            goals: Record<string, number>
            milestones: Record<string, number>
            workItems: Record<string, number>
            metrics: { itemCount: number }
          }
          readinessReports?: unknown
        }
      }>(statusResponse)
    ).value
    expect(status.harness).toMatchObject({
      queue: { pending: 1, active: 0, review: 0, done: 0 },
      unansweredQuestions: 0,
      workspacesAwaitingReview: 0
    })
    expect(status.planning).toMatchObject({
      goals: { active: 1, achieved: 1, archived: 0 },
      milestones: { planned: 1, active: 1, complete: 0, archived: 0 },
      workItems: { backlog: 1, ready: 1, blocked: 1, active: 0, review: 0, done: 0 },
      metrics: { itemCount: 3 }
    })
    expect(queued.status).toBe('pending')
    expect(status.readinessReports).toBeUndefined()

    const reportResponse = await call('GET', `/automation/${project.id}/report`)
    expect(reportResponse.status).toBe(200)
    const report = await json<{ ok: boolean; value: { projectId: string; metrics: unknown } }>(
      reportResponse
    )
    expect(report.value).toMatchObject({ projectId: project.id, metrics: expect.any(Object) })

    const projectsResponse = await call('GET', '/automation/projects')
    expect(projectsResponse.status).toBe(200)
    const projectsBody = await json<{
      value: Array<{
        id: string
        name: string
        enabled: boolean
        automationTokenConfigured: boolean
      }>
    }>(projectsResponse)
    expect(projectsBody.value).toEqual([
      {
        id: project.id,
        name: project.name,
        enabled: true,
        hasFolder: true,
        automationTokenConfigured: true,
        areaId: null,
        icon: null,
        stage: 'active'
      }
    ])
    const serialized = JSON.stringify({ status, report, projectsBody })
    expect(serialized).not.toContain(project.automationToken!)
    expect(serialized).not.toContain('apiKey')
  })

  it('answers folder routes with 409 for a project without a folder, and planning routes as usual', async () => {
    project.path = null
    const workItem = planning.createWorkItem(
      project.id,
      {
        title: 'Book the venue',
        status: 'ready'
      },
      { kind: 'human' }
    )

    const queued = await call('POST', `/automation/${project.id}/tasks`, {
      workItemId: workItem.id
    })
    expect(queued.status).toBe(409)
    expect((await json<{ error: string }>(queued)).error).toBe(
      "Queuing a task for an agent needs a linked folder. Link one in the project's settings."
    )
    const titled = await call('POST', `/automation/${project.id}/tasks`, { title: 'Order cake' })
    expect(titled.status).toBe(409)
    const started = await call('POST', `/automation/${project.id}/tasks/any/start-embedded`)
    expect(started.status).toBe(409)
    expect(embeddedStarts).toEqual([])

    // Nothing was created by the refused title-only queue call.
    const items = await call('GET', `/automation/${project.id}/work-items`)
    expect(items.status).toBe(200)
    expect((await json<{ value: { title: string }[] }>(items)).value.map((i) => i.title)).toEqual([
      'Book the venue'
    ])
    const created = await call('POST', `/automation/${project.id}/work-items`, { title: 'Guests' })
    expect(created.status).toBe(200)
    expect((await call('GET', `/automation/${project.id}/status`)).status).toBe(200)

    const listed = await call('GET', '/automation/projects')
    expect((await json<{ value: { hasFolder: boolean }[] }>(listed)).value[0].hasFolder).toBe(false)
    const help = await json<{ value: { instructions: string } }>(
      await call('GET', `/automation/${project.id}/help`, undefined, '')
    )
    expect(help.value.instructions).toContain('HTTP 409')
  })
})

describe('automation-http-server.ts people, task fields, checklist and label routes', () => {
  let ESSENTIALS_PORT = 0
  let root: string
  let project: WatchedProject
  let planning: PlanningService
  let people: PeopleService
  let server: AutomationHttpServer
  let peopleNotified: number
  let essentialsDatabasePath: string

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-essentials-'))
    project = {
      id: 'essentials-project',
      name: 'Essentials',
      path: null,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      automationToken: 'automation-token',
      estimateUnit: 'points'
    }
    const databasePath = await createMigratedDatabase(root)
    essentialsDatabasePath = databasePath
    planning = new PlanningService(databasePath, () => [project.id])
    people = new PeopleService(databasePath)
    peopleNotified = 0
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { service: people, notify: () => peopleNotified++ }
    )
    ESSENTIALS_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    people?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function call<T = unknown>(
    method: string,
    route: string,
    body?: unknown
  ): Promise<{ status: number; ok: boolean; value: T; error?: string }> {
    const response = await fetch(
      `http://127.0.0.1:${ESSENTIALS_PORT}/automation/${project.id}${route}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${project.automationToken}`
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      }
    )
    const json = (await response.json()) as { ok: boolean; value: T; error?: string }
    return { status: response.status, ...json }
  }

  it('GET /search gives the page of a match in a Library PDF (N4.5)', async () => {
    const library = new LibraryService(essentialsDatabasePath, root)
    try {
      await library.importFiles(project.id, [
        {
          fileName: 'plan.pdf',
          mimeType: 'application/pdf',
          bytes: pdf(['Welcome', 'Parking behind the hall'])
        }
      ])
    } finally {
      library.close()
    }
    const found = await call<Array<{ type: string; location?: unknown; snippet: unknown[] }>>(
      'GET',
      '/search?q=parking&types=library'
    )
    expect(found.value).toHaveLength(1)
    expect(found.value[0]).toMatchObject({
      type: 'library',
      location: { kind: 'page', label: '2' }
    })
    expect(found.value[0].snippet).toContainEqual({ text: 'Parking', match: true })
  })

  it('lists the new routes in /help', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/people'],
      ['POST', '/people'],
      ['PATCH', '/people/:personId'],
      ['POST', '/work-items/:workItemId/checklist'],
      ['GET', '/labels'],
      ['PATCH', '/labels/:name'],
      ['DELETE', '/labels/:name'],
      ['POST', '/labels/restore']
    ]) {
      expect(
        help.value.routes.some(
          (candidate) => candidate.method === method && candidate.path === route
        )
      ).toBe(true)
    }
  })

  it('adds, renames, archives and chooses Me through /people', async () => {
    const created = await call<{ id: string; name: string; initials: string }>('POST', '/people', {
      name: 'Alex Chen'
    })
    expect(created).toMatchObject({ status: 200, ok: true })
    expect(created.value).toMatchObject({ name: 'Alex Chen', initials: 'AC' })
    const id = created.value.id

    const renamed = await call<{ name: string }>('PATCH', `/people/${id}`, { name: 'Alex Kim' })
    expect(renamed.value.name).toBe('Alex Kim')
    const me = await call<{ isMe: boolean }>('PATCH', `/people/${id}`, { isMe: true })
    expect(me.value.isMe).toBe(true)
    const listed = await call<Array<{ id: string }>>('GET', '/people')
    expect(listed.value.map((person) => person.id)).toEqual([id])

    const other = await call<{ id: string }>('POST', '/people', { name: 'Sam' })
    await call('PATCH', `/people/${other.value.id}`, { archived: true })
    expect((await call<unknown[]>('GET', '/people')).value).toHaveLength(1)
    expect((await call<unknown[]>('GET', '/people?includeArchived=true')).value).toHaveLength(2)
    expect(peopleNotified).toBe(5)

    expect(await call('POST', '/people', { name: '' })).toMatchObject({
      status: 400,
      error: 'A person needs a name'
    })
    expect(await call('PATCH', '/people/nobody', { name: 'X' })).toMatchObject({
      status: 400,
      error: 'Person not found'
    })
    expect(await call('PATCH', `/people/${id}`, {})).toMatchObject({ status: 400 })
    // A refused part keeps the whole edit out: Me cannot be archived, so the rename is not saved.
    expect(await call('PATCH', `/people/${id}`, { name: 'Renamed', archived: true })).toMatchObject(
      { status: 400 }
    )
    expect((await call<{ name: string }>('GET', '/people')).value).toMatchObject([
      { name: 'Alex Kim' }
    ])
  })

  it('reads and sets weekly capacity and working days through /people (R3.2)', async () => {
    const created = await call<{ id: string; weeklyCapacityHours: null; workingDays: number[] }>(
      'POST',
      '/people',
      { name: 'Ada', weeklyCapacityHours: 32, workingDays: [4, 1, 2, 3] }
    )
    expect(created.value).toMatchObject({ weeklyCapacityHours: 32, workingDays: [1, 2, 3, 4] })
    const plain = await call<{ weeklyCapacityHours: null; workingDays: number[] }>(
      'POST',
      '/people',
      { name: 'Bo' }
    )
    expect(plain.value).toMatchObject({ weeklyCapacityHours: null, workingDays: [1, 2, 3, 4, 5] })

    const id = created.value.id
    const cleared = await call('PATCH', `/people/${id}`, { weeklyCapacityHours: null })
    expect(cleared.value).toMatchObject({ weeklyCapacityHours: null, workingDays: [1, 2, 3, 4] })
    const listed = await call<Array<{ id: string; workingDays: number[] }>>('GET', '/people')
    expect(listed.value.find((person) => person.id === id)?.workingDays).toEqual([1, 2, 3, 4])

    expect(await call('PATCH', `/people/${id}`, { weeklyCapacityHours: 169 })).toMatchObject({
      status: 400
    })
    expect(await call('PATCH', `/people/${id}`, { workingDays: [] })).toMatchObject({
      status: 400
    })
  })

  it('creates, reads and updates assignee, start date and estimate, with the same refusals as the app', async () => {
    const person = await call<{ id: string }>('POST', '/people', { name: 'Ada' })
    const created = await call<{ id: string; assigneeId: string; estimate: number }>(
      'POST',
      '/work-items',
      {
        title: 'Plan the launch',
        assigneeId: person.value.id,
        startDate: '2026-10-12',
        targetDate: '2026-10-20',
        estimate: 3
      }
    )
    expect(created.value).toMatchObject({
      assigneeId: person.value.id,
      startDate: '2026-10-12',
      targetDate: '2026-10-20',
      estimate: 3,
      checkedCriteria: []
    })
    const id = created.value.id

    const listed = await call<Array<{ id: string; estimate: number }>>('GET', '/work-items')
    expect(listed.value.find((item) => item.id === id)?.estimate).toBe(3)

    expect(await call('PATCH', `/work-items/${id}`, { startDate: '2026-10-21' })).toMatchObject({
      status: 400,
      error: 'The start date is after the due date'
    })
    expect(await call('PATCH', `/work-items/${id}`, { estimate: 5000 })).toMatchObject({
      status: 400,
      error: 'The estimate must be from 0 to 1000'
    })
    expect(await call('PATCH', `/work-items/${id}`, { assigneeId: 'nobody' })).toMatchObject({
      status: 400,
      error: 'That person does not exist'
    })
    const cleared = await call<{ assigneeId: string | null }>('PATCH', `/work-items/${id}`, {
      assigneeId: null
    })
    expect(cleared.value.assigneeId).toBeNull()
  })

  it('sets a repeat and custom reminders, and repeats the task when it is done', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/work-items/:workItemId/recurrence'],
      ['POST', '/work-items/:workItemId/recurrence'],
      ['DELETE', '/work-items/:workItemId/recurrence'],
      ['GET', '/work-items/:workItemId/reminders'],
      ['POST', '/work-items/:workItemId/reminders'],
      ['DELETE', '/work-items/:workItemId/reminders/:reminderId']
    ]) {
      expect(help.value.routes).toContainEqual(expect.objectContaining({ method, path: route }))
    }
    const created = await call<{ id: string }>('POST', '/work-items', {
      title: 'Water plants',
      targetDate: '2099-01-07'
    })
    const id = created.value.id
    expect((await call('GET', `/work-items/${id}/recurrence`)).value).toBeNull()
    const set = await call<{ rule: unknown }>('POST', `/work-items/${id}/recurrence`, {
      rule: { every: 'week', weekdays: [3] }
    })
    expect(set.value.rule).toEqual({ every: 'week', interval: 1, weekdays: [3] })
    expect(
      await call('POST', `/work-items/${id}/recurrence`, { rule: { every: 'hourly' } })
    ).toMatchObject({ status: 400 })

    const reminder = await call<{ id: string; kind: string }>(
      'POST',
      `/work-items/${id}/reminders`,
      {
        remindAt: new Date(Date.now() + 86_400_000).toISOString()
      }
    )
    expect(reminder.value.kind).toBe('custom')
    const listed = await call<Array<{ id: string; kind: string }>>(
      'GET',
      `/work-items/${id}/reminders`
    )
    // The due-date reminder and the custom one.
    expect(listed.value.map((entry) => entry.kind).sort()).toEqual(['custom', 'due'])
    expect(
      await call('POST', `/work-items/${id}/reminders`, { remindAt: '2000-01-01T00:00:00Z' })
    ).toMatchObject({ status: 400, error: 'Choose a time in the future' })
    await call('DELETE', `/work-items/${id}/reminders/${reminder.value.id}`)
    expect((await call<unknown[]>('GET', `/work-items/${id}/reminders`)).value).toHaveLength(1)

    const done = await call<{ repeatedAs: string }>('PATCH', `/work-items/${id}`, {
      status: 'done'
    })
    expect(done.value.repeatedAs).toEqual(expect.any(String))
    const next = planning.getWorkItem(done.value.repeatedAs)
    expect(next).toMatchObject({ title: 'Water plants', targetDate: '2099-01-14' })
    expect((await call('GET', `/work-items/${next.id}/recurrence`)).value).not.toBeNull()
    expect((await call('DELETE', `/work-items/${next.id}/recurrence`)).value).toBeNull()
  })

  it('reads and writes take turns on the recurrence routes (N2.3)', async () => {
    const sam = (await call<{ id: string }>('POST', '/people', { name: 'Sam' })).value.id
    const alex = (await call<{ id: string }>('POST', '/people', { name: 'Alex' })).value.id
    const created = await call<{ id: string }>('POST', '/work-items', {
      title: 'Bins out',
      targetDate: '2099-01-06'
    })
    const id = created.value.id
    const set = await call<{ rotation: string[]; nextIndex: number }>(
      'POST',
      `/work-items/${id}/recurrence`,
      { rule: { every: 'week' }, rotation: [sam, alex], nextIndex: 1 }
    )
    expect(set.value).toMatchObject({ rotation: [sam, alex], nextIndex: 1 })
    expect((await call('GET', `/work-items/${id}/recurrence`)).value).toMatchObject({
      rotation: [sam, alex],
      nextIndex: 1
    })
    expect(
      await call('POST', `/work-items/${id}/recurrence`, {
        rule: { every: 'week' },
        rotation: [sam, sam]
      })
    ).toMatchObject({ status: 400 })
    expect(
      await call('POST', `/work-items/${id}/recurrence`, {
        rule: { every: 'week' },
        rotation: [sam],
        nextIndex: 4
      })
    ).toMatchObject({ status: 400 })

    const done = await call<{ repeatedAs: string }>('PATCH', `/work-items/${id}`, {
      status: 'done'
    })
    expect(planning.getWorkItem(done.value.repeatedAs).assigneeId).toBe(alex)
    expect(
      (await call('GET', `/work-items/${done.value.repeatedAs}/recurrence`)).value
    ).toMatchObject({ rotation: [sam, alex], nextIndex: 0 })
  })

  it('ticks a checklist item by its text', async () => {
    const created = await call<{ id: string }>('POST', '/work-items', {
      title: 'Ship',
      status: 'done',
      acceptanceCriteria: ['Docs', 'Tests']
    })
    const id = created.value.id
    const ticked = await call<{ checkedCriteria: string[]; status: string }>(
      'POST',
      `/work-items/${id}/checklist`,
      { text: 'Tests', checked: true }
    )
    expect(ticked.value).toMatchObject({ checkedCriteria: ['Tests'], status: 'done' })
    const unticked = await call<{ checkedCriteria: string[]; status: string }>(
      'POST',
      `/work-items/${id}/checklist`,
      { text: 'Tests', checked: false }
    )
    expect(unticked.value).toMatchObject({ checkedCriteria: [], status: 'done' })
    expect(
      await call('POST', `/work-items/${id}/checklist`, { text: 'Nope', checked: true })
    ).toMatchObject({ status: 400, error: expect.stringContaining('not on this task') })
    expect(
      await call('POST', `/work-items/${id}/checklist`, { text: 'Docs', checked: 'yes' })
    ).toMatchObject({ status: 400, error: 'checked must be true or false' })
  })

  it('dates, assigns and renames a checklist item, keeping its tick (N2.2)', async () => {
    const sam = await call<{ id: string }>('POST', '/people', { name: 'Sam' })
    const created = await call<{ id: string }>('POST', '/work-items', {
      title: 'Party',
      acceptanceCriteria: ['Book caterer', 'Send invitations']
    })
    const id = created.value.id
    type Item = {
      acceptanceCriteria: string[]
      checkedCriteria: string[]
      checklistDetails: { text: string; dueDate: string | null; assigneeId: string | null }[]
    }
    const dated = await call<Item>('POST', `/work-items/${id}/checklist`, {
      text: 'Book caterer',
      dueDate: '2099-01-09',
      assigneeId: sam.value.id,
      checked: true
    })
    expect(dated.value).toMatchObject({
      checkedCriteria: ['Book caterer'],
      checklistDetails: [{ text: 'Book caterer', dueDate: '2099-01-09', assigneeId: sam.value.id }]
    })
    const renamed = await call<Item>('POST', `/work-items/${id}/checklist`, {
      text: 'Book caterer',
      renameTo: 'Confirm caterer'
    })
    expect(renamed.value).toMatchObject({
      acceptanceCriteria: ['Confirm caterer', 'Send invitations'],
      checkedCriteria: ['Confirm caterer'],
      checklistDetails: [
        { text: 'Confirm caterer', dueDate: '2099-01-09', assigneeId: sam.value.id }
      ]
    })
    const listed = await call<Array<{ id: string } & Item>>('GET', '/work-items')
    expect(listed.value.find((item) => item.id === id)!.checklistDetails).toEqual(
      renamed.value.checklistDetails
    )
    const cleared = await call<Item>('POST', `/work-items/${id}/checklist`, {
      text: 'Confirm caterer',
      assigneeId: null
    })
    expect(cleared.value.checklistDetails).toEqual([
      { text: 'Confirm caterer', dueDate: '2099-01-09', assigneeId: null }
    ])
    // Replacing the list drops the state of an item whose text is gone.
    const replaced = await call<Item>('PATCH', `/work-items/${id}`, {
      acceptanceCriteria: ['Confirm the caterer', 'Send invitations']
    })
    expect(replaced.value).toMatchObject({ checkedCriteria: [], checklistDetails: [] })
    expect(
      await call('POST', `/work-items/${id}/checklist`, { text: 'Send invitations' })
    ).toMatchObject({ status: 400, error: 'Send checked, dueDate, assigneeId or renameTo' })
    expect(
      await call('POST', `/work-items/${id}/checklist`, {
        text: 'Send invitations',
        dueDate: 'Friday'
      })
    ).toMatchObject({ status: 400 })
    expect(
      await call('POST', `/work-items/${id}/checklist`, {
        text: 'Send invitations',
        renameTo: 'Confirm the caterer'
      })
    ).toMatchObject({ status: 400 })
    // A refused part leaves the rest undone: one transaction.
    expect(
      await call('POST', `/work-items/${id}/checklist`, {
        text: 'Send invitations',
        renameTo: 'Post invitations',
        assigneeId: 'ghost'
      })
    ).toMatchObject({ status: 400 })
    expect(planning.getWorkItem(id).acceptanceCriteria).toEqual([
      'Confirm the caterer',
      'Send invitations'
    ])
  })

  it('moves a task before or after another, or to the start or end of a status, and lists in that order (D31)', async () => {
    const make = async (title: string, status = 'ready') =>
      (await call<{ id: string }>('POST', '/work-items', { title, status })).value.id
    const a = await make('A')
    const b = await make('B')
    const c = await make('C')
    const backlog = await make('Backlog', 'backlog')
    const order = async () =>
      (await call<Array<{ title: string }>>('GET', '/work-items')).value.map((item) => item.title)
    expect(await order()).toEqual(['A', 'B', 'C', 'Backlog'])

    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    expect(
      help.value.routes.some(
        (route) => route.method === 'POST' && route.path === '/work-items/:workItemId/move'
      )
    ).toBe(true)

    expect(await call('POST', `/work-items/${c}/move`, { beforeId: a })).toMatchObject({
      status: 200
    })
    expect(await order()).toEqual(['C', 'A', 'B', 'Backlog'])
    await call('POST', `/work-items/${c}/move`, { afterId: b })
    expect(await order()).toEqual(['A', 'B', 'C', 'Backlog'])
    await call('POST', `/work-items/${a}/move`, { position: 'end' })
    expect(await order()).toEqual(['B', 'C', 'A', 'Backlog'])
    const moved = await call<{ status: string }>('POST', `/work-items/${backlog}/move`, {
      position: 'start',
      status: 'ready'
    })
    expect(moved.value.status).toBe('ready')
    expect(await order()).toEqual(['Backlog', 'B', 'C', 'A'])
    // The key is internal: nothing sets it, and a move must say where.
    expect(await call('POST', `/work-items/${a}/move`, { orderKey: '0' })).toMatchObject({
      status: 400
    })
    expect(await call('POST', `/work-items/${a}/move`, { beforeId: 7 })).toMatchObject({
      status: 400,
      error: 'beforeId must be a string'
    })
  })

  it('lists, recolours, renames, deletes and restores labels across the project', async () => {
    const a = await call<{ id: string }>('POST', '/work-items', {
      title: 'A',
      labels: ['ux design', 'web']
    })
    await call('POST', '/work-items', { title: 'B', labels: ['ux design'] })

    const labels = await call<Array<{ name: string; taskCount: number }>>('GET', '/labels')
    expect(labels.value.map((label) => [label.name, label.taskCount])).toEqual([
      ['ux design', 2],
      ['web', 1]
    ])

    const recoloured = await call('PATCH', `/labels/${encodeURIComponent('ux design')}`, {
      name: 'design',
      color: '#ec4899'
    })
    expect(recoloured.value).toMatchObject({ name: 'design', color: '#ec4899', taskCount: 2 })
    expect(await call('PATCH', '/labels/design', { color: 'pink' })).toMatchObject({
      status: 400,
      error: 'A colour must look like #3b82f6'
    })

    const deleted = await call<{ name: string; workItemIds: string[] }>('DELETE', '/labels/design')
    expect(deleted.value.workItemIds).toHaveLength(2)
    expect((await call<unknown[]>('GET', '/labels')).value).toHaveLength(1)

    await call('POST', '/labels/restore', deleted.value)
    const items = await call<Array<{ id: string; labels: string[] }>>('GET', '/work-items')
    expect(items.value.find((candidate) => candidate.id === a.value.id)?.labels).toEqual([
      'web',
      'design'
    ])
  })

  it('reads and changes the column settings, with the same refusals as the app (R2.4)', async () => {
    const help = await call<{
      routes: Array<{ method: string; path: string; description: string }>
    }>('GET', '/help')
    for (const method of ['GET', 'PATCH'])
      expect(help.value.routes.some((r) => r.method === method && r.path === '/columns')).toBe(true)
    expect(help.value.routes.find((r) => r.path === '/columns')?.description).toContain(
      'for display only'
    )

    expect((await call('GET', '/columns')).value).toEqual({ names: {}, hidden: [] })
    const renamed = await call('PATCH', '/columns', {
      names: { backlog: 'To do', active: 'Doing' },
      hidden: ['review']
    })
    expect(renamed.status).toBe(200)
    expect(renamed.value).toEqual({
      names: { backlog: 'To do', active: 'Doing' },
      hidden: ['review']
    })

    // Status values stay the ids.
    const task = await call<{ id: string; status: string }>('POST', '/work-items', {
      title: 'Paint',
      status: 'blocked'
    })
    expect(task.value.status).toBe('blocked')

    const busy = await call('PATCH', '/columns', { hidden: ['review', 'blocked'] })
    expect(busy.status).toBe(400)
    expect(busy.error).toContain('1 task is in it')
    const always = await call('PATCH', '/columns', { hidden: ['done'] })
    expect(always.status).toBe(400)

    // A blank name restores the standard word.
    expect((await call('PATCH', '/columns', { names: { backlog: '' } })).value).toEqual({
      names: { active: 'Doing' },
      hidden: ['review']
    })

    // With a folder, agents keep Ready and In review (the API runs only while they are on).
    project.path = root
    const agents = await call('PATCH', '/columns', { hidden: ['review', 'ready'] })
    expect(agents.status).toBe(400)
    expect(agents.error).toContain('agents are on')
  })

  it('manages custom fields, writes values on work items and filters by them (R2.2)', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/fields'],
      ['POST', '/fields'],
      ['PATCH', '/fields/:fieldId'],
      ['POST', '/fields/reorder'],
      ['DELETE', '/fields/:fieldId'],
      ['POST', '/fields/restore']
    ])
      expect(help.value.routes.some((r) => r.method === method && r.path === route)).toBe(true)

    type Field = { id: string; name: string; options: { id: string; name: string }[] }
    const size = await call<Field>('POST', '/fields', {
      name: 'Size',
      type: 'choice',
      options: [{ name: 'Small' }, { name: 'Large' }]
    })
    expect(size.status).toBe(200)
    const cost = await call<Field>('POST', '/fields', { name: 'Cost', type: 'number' })
    const [small, large] = size.value.options

    const a = await call<{ id: string; fieldValues?: Record<string, unknown> }>(
      'POST',
      '/work-items',
      {
        title: 'A',
        fieldValues: { [size.value.id]: small.id, [cost.value.id]: 5 }
      }
    )
    expect(a.value.fieldValues).toEqual({ [size.value.id]: small.id, [cost.value.id]: 5 })
    const b = await call<{ id: string }>('POST', '/work-items', {
      title: 'B',
      fieldValues: { [size.value.id]: large.id }
    })
    expect(
      await call('PATCH', `/work-items/${b.value.id}`, { fieldValues: { [cost.value.id]: 'lots' } })
    ).toMatchObject({ status: 400 })
    const patched = await call<{ fieldValues?: Record<string, unknown> }>(
      'PATCH',
      `/work-items/${a.value.id}`,
      { fieldValues: { [cost.value.id]: null } }
    )
    expect(patched.value.fieldValues).toEqual({ [size.value.id]: small.id })

    const filter = (conditions: unknown[]) =>
      call<Array<{ title: string }>>(
        'GET',
        `/work-items?filter=${encodeURIComponent(JSON.stringify({ conditions }))}`
      )
    const large_ = await filter([
      { field: 'custom', fieldId: size.value.id, op: 'is', value: [large.id] }
    ])
    expect(large_.value.map((item) => item.title)).toEqual(['B'])
    const noCost = await filter([
      { field: 'custom', fieldId: cost.value.id, op: 'isEmpty', value: 'empty' }
    ])
    expect(noCost.value.map((item) => item.title).sort()).toEqual(['A', 'B'])

    const renamed = await call<Field>('PATCH', `/fields/${size.value.id}`, {
      options: [
        { id: small.id, name: 'S' },
        { id: large.id, name: 'L' }
      ]
    })
    expect(renamed.value.options.map((option) => option.name)).toEqual(['S', 'L'])
    const reordered = await call<Field[]>('POST', '/fields/reorder', {
      fieldIds: [cost.value.id, size.value.id]
    })
    expect(reordered.value.map((field) => field.name)).toEqual(['Cost', 'Size'])

    const deleted = await call<{ field: Field; values: unknown[] }>(
      'DELETE',
      `/fields/${size.value.id}`
    )
    expect(deleted.value.values).toHaveLength(2)
    expect((await call<Field[]>('GET', '/fields')).value).toHaveLength(1)
    await call('POST', '/fields/restore', deleted.value)
    const items = await call<Array<{ title: string; fieldValues?: Record<string, unknown> }>>(
      'GET',
      '/work-items'
    )
    expect(items.value.find((item) => item.title === 'B')?.fieldValues).toEqual({
      [size.value.id]: large.id
    })
  })

  it('filters work items by the shared filter, searches, and manages saved views (P5.7)', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/search'],
      ['GET', '/views'],
      ['GET', '/views/:viewId'],
      ['POST', '/views'],
      ['PATCH', '/views/:viewId'],
      ['POST', '/views/:viewId/set-default'],
      ['DELETE', '/views/:viewId']
    ]) {
      expect(help.value.routes).toContainEqual(expect.objectContaining({ method, path: route }))
    }

    const me = await call<{ id: string }>('POST', '/people', { name: 'Ada' })
    await call('PATCH', `/people/${me.value.id}`, { isMe: true })
    const today = todayIsoDate()
    const late = await call<{ id: string }>('POST', '/work-items', {
      title: 'Send the invoice',
      targetDate: shiftIsoDate(today, -2),
      assigneeId: me.value.id,
      priority: 'high'
    })
    const soon = await call<{ id: string }>('POST', '/work-items', {
      title: 'Choose the colour scheme',
      targetDate: shiftIsoDate(today, 3)
    })
    await call('POST', '/work-items', { title: 'Someday' })

    const filtered = async (filter: unknown) => {
      const result = await call<Array<{ id: string }>>(
        'GET',
        `/work-items?filter=${encodeURIComponent(JSON.stringify(filter))}`
      )
      expect(result.status).toBe(200)
      return result.value.map((item) => item.id)
    }
    expect(await filtered({ conditions: [{ field: 'due', op: 'is', value: 'overdue' }] })).toEqual([
      late.value.id
    ])
    expect(
      await filtered({ conditions: [{ field: 'assignee', op: 'is', value: ['me'] }] })
    ).toEqual([late.value.id])
    expect(
      (
        await filtered({
          match: 'any',
          conditions: [
            { field: 'due', op: 'is', value: 'overdue' },
            { field: 'due', op: 'is', value: 'next7Days' }
          ]
        })
      ).sort()
    ).toEqual([late.value.id, soon.value.id].sort())

    expect(await call('GET', '/work-items?filter=not-json')).toMatchObject({
      status: 400,
      error: expect.stringContaining('filter must be URL-encoded JSON')
    })
    expect(
      await call(
        'GET',
        `/work-items?filter=${encodeURIComponent(JSON.stringify({ conditions: [{ field: 'due', op: 'is', value: 'soon' }] }))}`
      )
    ).toMatchObject({
      status: 400,
      error: expect.stringContaining('Filter condition 1: the value for "due is" must be one of')
    })

    // Search, through the API's own writes: a comment made here is found at once.
    await call('POST', `/work-items/${late.value.id}/comments`, {
      body: 'Wait for the colour proofs first'
    })
    const found = await call<Array<{ type: string; workItemId: string; snippet: unknown[] }>>(
      'GET',
      '/search?q=colour'
    )
    expect(found.value.map((hit) => hit.type).sort()).toEqual(['comment', 'task'])
    expect(found.value.every((hit) => hit.snippet !== undefined)).toBe(true)
    expect((await call<unknown[]>('GET', '/search?q=colour&types=comment')).value).toHaveLength(1)
    expect(await call('GET', '/search?q=colour&types=widgets')).toMatchObject({ status: 400 })
    expect(await call('GET', '/search')).toMatchObject({ status: 400 })
    await call('PATCH', `/work-items/${soon.value.id}`, { title: 'Pick fonts' })
    expect((await call<unknown[]>('GET', '/search?q=colour&types=task')).value).toEqual([])
    await call('DELETE', `/work-items/${late.value.id}`)
    expect((await call<unknown[]>('GET', '/search?q=colour')).value).toEqual([])

    // Saved views.
    const created = await call<{ id: string; name: string }>('POST', '/views', {
      name: 'Overdue',
      viewType: 'list',
      config: { filter: { conditions: [{ field: 'due', op: 'is', value: 'overdue' }] } }
    })
    expect(created.status).toBe(200)
    const viewId = created.value.id
    expect((await call<unknown[]>('GET', '/views')).value).toHaveLength(1)
    expect((await call<unknown[]>('GET', '/views?viewType=board')).value).toHaveLength(0)
    expect((await call<{ name: string }>('GET', `/views/${viewId}`)).value.name).toBe('Overdue')
    expect(
      (await call<{ name: string }>('PATCH', `/views/${viewId}`, { name: 'Late' })).value.name
    ).toBe('Late')
    const def = await call<{ isDefault: boolean; config: unknown }>(
      'POST',
      `/views/${viewId}/set-default`
    )
    expect(def.value.isDefault).toBe(true)
    expect(await call('DELETE', `/views/${viewId}`)).toMatchObject({ status: 200 })
    expect((await call<unknown[]>('GET', '/views')).value).toHaveLength(1)
    expect(await call('POST', '/views', { name: 'X', viewType: 'gantt' })).toMatchObject({
      status: 400,
      error: expect.stringContaining('board, list, calendar, timeline')
    })
    expect(await call('GET', '/views/nope')).toMatchObject({
      status: 400,
      error: 'Saved view not found'
    })
  })

  it('lists, creates, updates, deletes and restores time entries (R2.3)', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/time-entries'],
      ['GET', '/time-entries/:entryId'],
      ['POST', '/time-entries'],
      ['PATCH', '/time-entries/:entryId'],
      ['DELETE', '/time-entries/:entryId'],
      ['POST', '/time-entries/restore'],
      ['GET', '/timer'],
      ['POST', '/timer/start'],
      ['POST', '/timer/stop']
    ])
      expect(help.value.routes.some((r) => r.method === method && r.path === route)).toBe(true)

    type Entry = { id: string; durationSeconds: number | null; note: string; startedAt: number }
    const task = await call<{ id: string }>('POST', '/work-items', { title: 'Timed' })
    const created = await call<Entry>('POST', '/time-entries', {
      workItemId: task.value.id,
      startedAt: '2026-10-12T09:30',
      duration: '1h 30m',
      note: 'Call'
    })
    expect(created.status).toBe(200)
    expect(created.value).toMatchObject({ durationSeconds: 5400, note: 'Call', source: 'manual' })
    expect(created.value.startedAt).toBe(new Date(2026, 9, 12, 9, 30).getTime())

    expect(
      await call('POST', '/time-entries', {
        workItemId: task.value.id,
        startedAt: Date.now(),
        duration: 'later'
      })
    ).toMatchObject({ status: 400, error: expect.stringContaining('1h 30m') })

    const patched = await call<Entry>('PATCH', `/time-entries/${created.value.id}`, {
      durationSeconds: 600
    })
    expect(patched.value.durationSeconds).toBe(600)
    expect(
      (await call<Entry[]>('GET', '/time-entries?from=2026-10-12&to=2026-10-12')).value
    ).toHaveLength(1)
    expect((await call<Entry[]>('GET', '/time-entries?from=2026-10-13')).value).toHaveLength(0)
    expect((await call<Entry>('GET', `/time-entries/${created.value.id}`)).value.id).toBe(
      created.value.id
    )

    const csv = await fetch(
      `http://127.0.0.1:${ESSENTIALS_PORT}/automation/${project.id}/time-entries?format=csv`,
      { headers: { Authorization: `Bearer ${project.automationToken}` } }
    )
    expect(csv.headers.get('content-type')).toContain('text/csv')
    expect(await csv.text()).toContain('2026-10-12,Essentials,Timed,')

    const deleted = await call<Entry>('DELETE', `/time-entries/${created.value.id}`)
    expect((await call<Entry[]>('GET', '/time-entries')).value).toHaveLength(0)
    await call('POST', '/time-entries/restore', deleted.value)
    expect((await call<Entry[]>('GET', '/time-entries')).value).toHaveLength(1)
  })

  it('starts and stops the one timer (R2.3)', async () => {
    type Entry = { id: string; workItemId: string; durationSeconds: number | null }
    const a = await call<{ id: string }>('POST', '/work-items', { title: 'A' })
    const b = await call<{ id: string }>('POST', '/work-items', { title: 'B' })
    const first = await call<{ started: Entry; stopped: Entry | null }>('POST', '/timer/start', {
      workItemId: a.value.id
    })
    expect(first.value.stopped).toBeNull()
    expect((await call<{ running: Entry | null }>('GET', '/timer')).value.running?.workItemId).toBe(
      a.value.id
    )
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const second = await call<{ started: Entry; stopped: Entry | null }>('POST', '/timer/start', {
      workItemId: b.value.id
    })
    expect(second.value.stopped?.workItemId).toBe(a.value.id)
    const stopped = await call<Entry | null>('POST', '/timer/stop')
    expect(stopped.value?.workItemId).toBe(b.value.id)
    expect((await call<{ running: Entry | null }>('GET', '/timer')).value.running).toBeNull()
    expect(await call('POST', '/timer/start', { workItemId: 'nope' })).toMatchObject({
      status: 400
    })
  })
})

describe('automation-http-server.ts comment and activity routes (P5.2)', () => {
  let ACTIVITY_PORT = 0
  let root: string
  let project: WatchedProject
  let planning: PlanningService
  let server: AutomationHttpServer

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-activity-'))
    project = {
      id: 'activity-project',
      name: 'Activity',
      path: null,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      automationToken: 'automation-token',
      estimateUnit: 'points'
    }
    const databasePath = await createMigratedDatabase(root)
    planning = new PlanningService(databasePath, () => [project.id, 'other-project'])
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning
    )
    ACTIVITY_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function call<T = unknown>(
    method: string,
    route: string,
    body?: unknown
  ): Promise<{ status: number; ok: boolean; value: T; error?: string }> {
    const response = await fetch(
      `http://127.0.0.1:${ACTIVITY_PORT}/automation/${project.id}${route}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${project.automationToken}`
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      }
    )
    const json = (await response.json()) as { ok: boolean; value: T; error?: string }
    return { status: response.status, ...json }
  }

  it('lists the comment and activity routes in /help', async () => {
    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    for (const [method, route] of [
      ['GET', '/work-items/:workItemId/comments'],
      ['POST', '/work-items/:workItemId/comments'],
      ['PATCH', '/comments/:commentId'],
      ['DELETE', '/comments/:commentId'],
      ['POST', '/comments/:commentId/restore'],
      ['GET', '/work-items/:workItemId/activity'],
      ['GET', '/activity']
    ]) {
      expect(
        help.value.routes.some(
          (candidate) => candidate.method === method && candidate.path === route
        )
      ).toBe(true)
    }
  })

  it('writes, edits, deletes and restores comments as the automation API', async () => {
    const item = await call<{ id: string }>('POST', '/work-items', { title: 'Discuss' })
    const added = await call<{ id: string; authorKind: string; body: string }>(
      'POST',
      `/work-items/${item.value.id}/comments`,
      { body: 'First **note**' }
    )
    expect(added).toMatchObject({
      status: 200,
      value: { authorKind: 'automation', body: 'First **note**' }
    })

    const edited = await call('PATCH', `/comments/${added.value.id}`, { body: 'Edited note' })
    expect(edited.value).toMatchObject({ body: 'Edited note' })
    expect(await call('PATCH', `/comments/${added.value.id}`, { body: '  ' })).toMatchObject({
      status: 400,
      error: 'Write something first'
    })

    expect((await call('DELETE', `/comments/${added.value.id}`)).value).toMatchObject({
      deletedAt: expect.any(Number)
    })
    expect((await call<unknown[]>('GET', `/work-items/${item.value.id}/comments`)).value).toEqual(
      []
    )
    await call('POST', `/comments/${added.value.id}/restore`)
    expect(
      (await call<Array<{ body: string }>>('GET', `/work-items/${item.value.id}/comments`)).value
    ).toMatchObject([{ body: 'Edited note' }])

    expect(await call('PATCH', '/comments/missing', { body: 'x' })).toMatchObject({
      status: 400,
      error: 'Comment not found'
    })
  })

  it('returns task and project activity, with automation as the actor, paged', async () => {
    const item = await call<{ id: string }>('POST', '/work-items', { title: 'Track' })
    await call('PATCH', `/work-items/${item.value.id}`, { priority: 'high' })
    await call('POST', `/work-items/${item.value.id}/comments`, { body: 'Noted' })

    const activity = await call<{
      entries: Array<{ kind: string; actor: { kind: string; name: string }; summary: string }>
      nextBefore: string | null
    }>('GET', `/work-items/${item.value.id}/activity`)
    expect(activity.value.entries.map((entry) => entry.summary)).toEqual([
      'Automation API commented',
      'Automation API changed the priority from Medium to High',
      'Automation API created the task'
    ])
    expect(activity.value.entries.every((entry) => entry.actor.kind === 'automation')).toBe(true)

    const first = await call<{ entries: unknown[]; nextBefore: string }>(
      'GET',
      `/work-items/${item.value.id}/activity?limit=2`
    )
    expect(first.value.entries).toHaveLength(2)
    const rest = await call<{ entries: Array<{ summary: string }>; nextBefore: null }>(
      'GET',
      `/work-items/${item.value.id}/activity?limit=2&before=${encodeURIComponent(first.value.nextBefore)}`
    )
    expect(rest.value.entries.map((entry) => entry.summary)).toEqual([
      'Automation API created the task'
    ])

    const changesOnly = await call<{ entries: Array<{ kind: string }> }>(
      'GET',
      `/work-items/${item.value.id}/activity?filter=changes`
    )
    expect(changesOnly.value.entries.map((entry) => entry.kind)).toEqual(['change', 'change'])

    const projectFeed = await call<{ entries: Array<{ workItemTitle: string }> }>(
      'GET',
      '/activity'
    )
    expect(projectFeed.value.entries).toHaveLength(3)
    expect(projectFeed.value.entries[0].workItemTitle).toBe('Track')

    expect(await call('GET', '/activity?before=nope')).toMatchObject({
      status: 400,
      error: 'before is not a valid cursor'
    })
  })

  it('refuses a task from another project', async () => {
    const other = planning.createWorkItem(
      'other-project',
      { title: 'Not yours' },
      { kind: 'human' }
    )
    expect(await call('GET', `/work-items/${other.id}/activity`)).toMatchObject({
      status: 400,
      error: 'Planning work item belongs to another project'
    })
    expect(await call('POST', `/work-items/${other.id}/comments`, { body: 'x' })).toMatchObject({
      status: 400
    })
  })

  it('GET /briefing returns this project’s part of Since you were last here (N1.6)', async () => {
    const briefing = new BriefingService({
      db: planning.database,
      getProjects: () => [project, { ...project, id: 'other-project', name: 'Other' }],
      agentsOn: () => false,
      agentAttention: () => null
    })
    server.getBriefing = (target, since, until) =>
      briefing.build({ since, until, projectIds: [target.id] }).projects[0] ?? null
    const since = Date.now() - 1000
    const mine = planning.createWorkItem(project.id, { title: 'Mine' }, { kind: 'human' })
    planning.createWorkItem('other-project', { title: 'Not yours' }, { kind: 'agent' })

    const help = await call<{ routes: Array<{ method: string; path: string }> }>('GET', '/help')
    expect(help.value.routes).toContainEqual(
      expect.objectContaining({ method: 'GET', path: '/briefing' })
    )
    const read = await call<{
      since: number
      until: number
      project: {
        projectName: string
        added: Array<{ actor: string; count: number; tasks: unknown[] }>
      }
    }>('GET', `/briefing?since=${since}`)
    expect(read.status).toBe(200)
    expect(read.value.since).toBe(since)
    expect(read.value.project.projectName).toBe('Activity')
    expect(read.value.project.added).toEqual([
      { actor: 'person', name: null, count: 1, tasks: [{ id: mine.id, title: 'Mine' }] }
    ])
    expect((await call('GET', `/briefing?since=${Date.now() + 60_000}`)).value).toMatchObject({
      project: null
    })
    expect(await call('GET', '/briefing')).toMatchObject({ status: 400 })
    expect(await call('GET', '/briefing?since=yesterday')).toMatchObject({ status: 400 })
    expect(await call('POST', '/briefing?since=1')).toMatchObject({ status: 405 })
  })
})

describe('automation-http-server.ts template routes (P5.8)', () => {
  let TEMPLATE_PORT = 0
  let root: string
  let projects: WatchedProject[]
  let planning: PlanningService
  let server: AutomationHttpServer
  let started: string[]

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-templates-'))
    const { ConfigStore } = await import('../../electron/config-store')
    const { ProjectScaffoldService } =
      await import('../../electron/services/project-scaffold-service')
    const { ProjectPackageService } =
      await import('../../electron/services/project-package-service')
    const store = new ConfigStore(path.join(root, 'config.json'))
    const first = store.registerProject({ name: 'Party', folder: null })
    store.updateProject(first.id, { automationToken: 'template-token' })
    projects = store.getProjects()
    planning = new PlanningService(await createMigratedDatabase(root), () =>
      store.getProjects().map((entry) => entry.id)
    )
    const scaffold = new ProjectScaffoldService(store, () => root)
    const templates = new ProjectPackageService({
      planning,
      registerProject: (request, fixed) => scaffold.createProject(request, fixed),
      getProject: (projectId) => store.getProjects().find((entry) => entry.id === projectId)!,
      dataDir: root,
      appVersion: 'test'
    })
    started = []
    server = new AutomationHttpServer(
      () => store.getProjects(),
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { service: templates, projectCreated: (project) => started.push(project.id) }
    )
    TEMPLATE_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  function call(method: string, urlPath: string, body?: unknown) {
    return fetch(`http://127.0.0.1:${TEMPLATE_PORT}/automation/${projects[0].id}${urlPath}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer template-token' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }

  it('lists templates, saves this project as one, and creates a project from it', async () => {
    const listed = (await (await call('GET', '/templates')).json()) as {
      value: Array<{ id: string; source: string }>
    }
    expect(listed.value.map((entry) => entry.id)).toContain('event-planning')

    planning.createWorkItem(projects[0].id, { title: 'Book the hall' }, { kind: 'human' })
    const saved = await call('POST', '/templates', { name: 'Party plan' })
    expect(saved.status).toBe(200)
    const template = ((await saved.json()) as { value: { id: string; taskCount: number } }).value
    expect(template.taskCount).toBe(1)

    const renamed = await call('PATCH', `/templates/${template.id}`, { name: 'Parties' })
    expect(((await renamed.json()) as { value: { name: string } }).value.name).toBe('Parties')

    const created = await call('POST', '/templates/event-planning/create-project', {
      name: 'Summer fair'
    })
    expect(created.status).toBe(200)
    const project = ((await created.json()) as { value: { id: string; name: string } }).value
    expect(project.name).toBe('Summer fair')
    expect(started).toEqual([project.id])
    expect(planning.listMilestones(project.id).map((milestone) => milestone.name)).toContain(
      'Venue booked'
    )

    expect((await call('DELETE', `/templates/${template.id}`)).status).toBe(200)
    expect((await call('PATCH', '/templates/sample', { name: 'Mine' })).status).toBe(400)
  })
})

describe('automation-http-server.ts import and export routes (P6.1)', () => {
  let IMPORT_PORT = 0
  let root: string
  let projects: WatchedProject[]
  let planning: PlanningService
  let server: AutomationHttpServer
  let changed: string[]

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-import-'))
    const { ConfigStore } = await import('../../electron/config-store')
    const { ProjectScaffoldService } =
      await import('../../electron/services/project-scaffold-service')
    const { ProjectPackageService } =
      await import('../../electron/services/project-package-service')
    const { ImportService } = await import('../../electron/services/import-service')
    const store = new ConfigStore(path.join(root, 'config.json'))
    const first = store.registerProject({ name: 'Launch', folder: null })
    store.updateProject(first.id, { automationToken: 'import-token' })
    projects = store.getProjects()
    planning = new PlanningService(await createMigratedDatabase(root), () =>
      store.getProjects().map((entry) => entry.id)
    )
    const scaffold = new ProjectScaffoldService(store, () => root)
    const packages = new ProjectPackageService({
      planning,
      registerProject: (request, fixed) => scaffold.createProject(request, fixed),
      getProject: (projectId) => store.getProjects().find((entry) => entry.id === projectId)!,
      projectNames: () => store.getProjects().map((entry) => entry.name),
      dataDir: root,
      appVersion: 'test'
    })
    const imports = new ImportService({
      planning,
      packages,
      getProjects: () => store.getProjects(),
      locale: () => 'en-GB',
      unpackDir: path.join(root, 'temp', 'imports')
    })
    changed = []
    server = new AutomationHttpServer(
      () => store.getProjects(),
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { service: packages, projectCreated: () => undefined },
      { service: imports, changed: (project) => changed.push(project.id) }
    )
    IMPORT_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  function call(
    method: string,
    urlPath: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ) {
    return fetch(`http://127.0.0.1:${IMPORT_PORT}/automation/${projects[0].id}${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer import-token',
        ...extraHeaders
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }

  const csv = 'Task,State,When\nBook the venue,Doing,20/10/2026\nSend invites,Later,\n,Done,\n'
  const mapping = {
    columns: { title: 'Task', status: 'State', due: 'When' },
    statuses: { Later: 'ready' },
    dateFormat: 'dmy'
  }

  it('dry-runs a CSV import without writing, imports it, exports it, and undoes it', async () => {
    const dry = await call('POST', '/import/csv?dryRun=1', { csv, mapping })
    expect(dry.status).toBe(200)
    const preview = ((await dry.json()) as { value: Record<string, unknown> }).value
    expect(preview).toMatchObject({ importableCount: 2, errorRowCount: 1, dateFormat: 'dmy' })
    expect(planning.listWorkItems(projects[0].id)).toEqual([])
    expect(changed).toEqual([])

    const done = await call('POST', '/import/csv', { csv, mapping, fileName: 'plan.csv' })
    expect(done.status).toBe(200)
    const result = ((await done.json()) as { value: { batch: { id: string; itemCount: number } } })
      .value
    expect(result.batch.itemCount).toBe(2)
    expect(changed).toEqual([projects[0].id])
    const items = planning.listWorkItems(projects[0].id)
    expect(items.map((item) => [item.title, item.status, item.targetDate]).sort()).toEqual([
      ['Book the venue', 'active', '2026-10-20'],
      ['Send invites', 'ready', null]
    ])
    expect(items.every((item) => item.origin === 'imported')).toBe(true)

    const exported = await call('GET', '/export?format=csv&columns=title,status')
    expect(exported.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    const bytes = new Uint8Array(await exported.arrayBuffer())
    // UTF-8 with a BOM, so Excel reads accents (fetch's text() would drop it).
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = new TextDecoder().decode(bytes)
    expect(text.startsWith('Title,Status\r\n')).toBe(true)
    expect(text).toContain('Book the venue,In progress\r\n')

    const pkg = await call('GET', '/export?format=package')
    expect(
      ((await pkg.json()) as { value: { format: string; tasks: unknown[] } }).value
    ).toMatchObject({ format: 'ostler-project-package', tasks: [{}, {}] })

    const undone = await call('DELETE', `/import/${result.batch.id}`)
    expect(undone.status).toBe(200)
    expect(
      ((await undone.json()) as { value: { movedIds: string[] } }).value.movedIds
    ).toHaveLength(2)
    expect(planning.listWorkItems(projects[0].id)).toEqual([])
    expect((await call('DELETE', `/import/${result.batch.id}`)).status).toBe(400)
    expect((await call('DELETE', '/import/not-a-batch')).status).toBe(404)
  })

  it('exports with an ID column and brings changes back by ID, with a dry run (N2.8)', async () => {
    const task = planning.createWorkItem(
      projects[0].id,
      { title: 'Book the venue' },
      planning.humanActor()
    )
    const exported = await call('GET', '/export?format=csv&columns=id,title,status')
    const text = new TextDecoder().decode(new Uint8Array(await exported.arrayBuffer()))
    expect(text).toBe(`ID,Title,Status\r\n${task.id},Book the venue,Backlog\r\n`)

    const edited = `ID,Title,Status\r\n${task.id},Book the hall,In progress\r\n,Send invites,Ready\r\nnot-an-id,Ghost,Done\r\n`
    const dry = await call('POST', '/import/csv?dryRun=1', { csv: edited, updateById: true })
    expect(dry.status).toBe(200)
    const preview = ((await dry.json()) as { value: Record<string, unknown> }).value
    expect(preview).toMatchObject({
      hasIdColumn: true,
      changed: [
        {
          taskId: task.id,
          changes: [
            { column: 'title', from: 'Book the venue', to: 'Book the hall' },
            { column: 'status', from: 'Backlog', to: 'In progress' }
          ]
        }
      ],
      newRows: [{ line: 3, title: 'Send invites' }],
      skipped: [{ line: 4, id: 'not-an-id', reason: 'unknown' }]
    })
    expect(planning.getWorkItem(task.id).title).toBe('Book the venue')
    expect(changed).toEqual([])

    const done = await call('POST', '/import/csv', { csv: edited, updateById: true })
    expect(done.status).toBe(200)
    const result = (
      (await done.json()) as {
        value: { changed: { taskId: string }[]; batch: { itemCount: number }; undo: unknown[] }
      }
    ).value
    expect(result.changed.map((entry) => entry.taskId)).toEqual([task.id])
    expect(result.batch.itemCount).toBe(1)
    expect(result.undo).toEqual([
      { id: task.id, values: { title: 'Book the venue', status: 'backlog' } }
    ])
    expect(planning.getWorkItem(task.id)).toMatchObject({
      title: 'Book the hall',
      status: 'active'
    })
    expect(planning.listWorkItems(projects[0].id)).toHaveLength(2)
    expect(changed).toEqual([projects[0].id])
  })

  it('exports the project file and imports it back as a new project, refusing a hostile one', async () => {
    planning.createWorkItem(projects[0].id, { title: 'Book the venue' }, planning.humanActor())
    const exported = await call('GET', '/export?format=file')
    expect(exported.status).toBe(200)
    expect(exported.headers.get('content-type')).toBe('application/zip')
    const file = new Uint8Array(await exported.arrayBuffer())
    expect([...file.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
    // The copy written under the data folder to send is gone once it is sent.
    await vi.waitFor(() => expect(fs.readdirSync(path.join(root, 'temp', 'exports'))).toEqual([]))

    const send = (bytes: Uint8Array, query = '') =>
      fetch(`http://127.0.0.1:${IMPORT_PORT}/automation/${projects[0].id}/import/project${query}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip', Authorization: 'Bearer import-token' },
        body: bytes
      })
    const imported = await send(file, '?fileName=Launch.ostler-project')
    expect(imported.status).toBe(200)
    const result = (
      (await imported.json()) as {
        value: { projectId: string; projectName: string; batch: { fileName: string } }
      }
    ).value
    // "Launch" is taken: the new project is proposed free.
    expect(result).toMatchObject({
      projectName: 'Launch (2)',
      batch: { fileName: 'Launch.ostler-project' }
    })
    expect(planning.listWorkItems(result.projectId).map((item) => item.title)).toEqual([
      'Book the venue'
    ])

    const { zipSync } = await import('fflate')
    const hostile = zipSync({
      'project.json': new TextEncoder().encode('{}'),
      'library/../../evil.txt': new Uint8Array(1)
    })
    const refused = await send(hostile)
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { error: string }).error).toMatch(/outside the project/)
    expect(fs.readdirSync(path.join(root, 'temp', 'imports'))).toEqual([])
  })

  it('exports and imports a password-protected project file with the password in a header (N45)', async () => {
    planning.createWorkItem(projects[0].id, { title: 'Book the venue' }, planning.humanActor())
    const exported = await call('GET', '/export?format=file', undefined, {
      'Ostler-File-Password': 'correct horse'
    })
    expect(exported.status).toBe(200)
    const file = new Uint8Array(await exported.arrayBuffer())
    expect(new TextDecoder().decode(file.slice(0, 8))).toBe('OSTLRENC')
    await vi.waitFor(() => expect(fs.readdirSync(path.join(root, 'temp', 'exports'))).toEqual([]))

    const short = await call('GET', '/export?format=file', undefined, {
      'Ostler-File-Password': 'short'
    })
    expect(short.status).toBe(400)

    const send = (password?: string) =>
      fetch(`http://127.0.0.1:${IMPORT_PORT}/automation/${projects[0].id}/import/project`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/zip',
          Authorization: 'Bearer import-token',
          ...(password ? { 'Ostler-File-Password': password } : {})
        },
        body: file
      })
    const before = planning.listWorkItems(projects[0].id).length
    const missing = await send()
    expect(missing.status).toBe(400)
    expect(((await missing.json()) as { error: string }).error).toMatch(/protected with a password/)
    const wrong = await send('wrong horse')
    expect(wrong.status).toBe(400)
    expect(((await wrong.json()) as { error: string }).error).toBe(
      'This password does not open the file, or the file is damaged.'
    )
    expect(fs.readdirSync(path.join(root, 'temp', 'imports'))).toEqual([])
    expect(planning.listWorkItems(projects[0].id)).toHaveLength(before)

    const imported = await send('correct horse')
    expect(imported.status).toBe(200)
    const result = ((await imported.json()) as { value: { projectId: string } }).value
    expect(planning.listWorkItems(result.projectId).map((item) => item.title)).toEqual([
      'Book the venue'
    ])
    expect(fs.readdirSync(path.join(root, 'temp', 'imports'))).toEqual([])
  })

  it('refuses a mapping that names a column the file does not have', async () => {
    const response = await call('POST', '/import/csv', {
      csv,
      mapping: { columns: { title: 'Summary' } }
    })
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error: string }).error).toMatch(/no column "Summary"/)
  })

  // R4.2: another tool's export, by preset id or detected from the header.
  const linear = [
    'ID,Team,Title,Description,Status,Estimate,Priority,Project ID,Project,Creator,Assignee,Labels,Cycle Number,Cycle Name,Cycle Start,Cycle End,Created,Updated,Started,Triaged,Completed,Canceled,Archived,Due Date,Parent issue,Initiatives,Project Milestone ID,Project Milestone,SLA Status',
    'ENG-1,Engineering,Ship the onboarding,,In Progress,,High,,,,,,,,,,,,,,,,,,,,,,',
    'ENG-2,Engineering,Add the welcome screen,,Todo,,Urgent,,,,,,,,,,,,,,,,,,ENG-1,,,,',
    'ENG-3,Engineering,Fix the login,,Todo,,Low,,,,,,,,,,,,,,,,,,ENG-9,,,,'
  ].join('\n')

  it('detects a preset when none is given, and imports its subtasks', async () => {
    const dry = await call('POST', '/import/csv?dryRun=1', { csv: linear })
    const preview = ((await dry.json()) as { value: Record<string, unknown> }).value
    expect(preview).toMatchObject({
      preset: 'linear',
      detectedPreset: 'linear',
      importableCount: 3,
      subtaskCount: 1,
      warningRowCount: 1
    })
    const done = await call('POST', '/import/csv', { csv: linear })
    expect(done.status).toBe(200)
    const items = planning.listWorkItems(projects[0].id)
    const parent = items.find((item) => item.title === 'Ship the onboarding')!
    expect(items.find((item) => item.title === 'Add the welcome screen')).toMatchObject({
      parentWorkItemId: parent.id,
      status: 'ready',
      priority: 'critical'
    })
  })

  it('takes a preset id, or none, and refuses an unknown one', async () => {
    const none = await call('POST', '/import/csv?dryRun=1', { csv: linear, preset: 'none' })
    expect(((await none.json()) as { value: Record<string, unknown> }).value).toMatchObject({
      preset: null,
      detectedPreset: 'linear',
      subtaskCount: 0
    })
    const named = await call('POST', '/import/csv?dryRun=1', { csv, preset: 'jira', mapping })
    expect(((await named.json()) as { value: Record<string, unknown> }).value).toMatchObject({
      preset: 'jira',
      detectedPreset: null,
      importableCount: 2
    })
    const refused = await call('POST', '/import/csv?dryRun=1', { csv, preset: 'trello' })
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { error: string }).error).toMatch(/preset must be one of/)
  })
})

describe('automation-http-server.ts GitHub link and import routes (R4.4)', () => {
  let GITHUB_PORT = 0
  let root: string
  let projects: WatchedProject[]
  let planning: PlanningService
  let server: AutomationHttpServer
  let requests: { url: string; headers: Record<string, string> }[]
  let changed: string[]

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-github-'))
    const { ConfigStore } = await import('../../electron/config-store')
    const { ImportService } = await import('../../electron/services/import-service')
    const { GithubClient } = await import('../../electron/services/github/github-client')
    const { GithubLinkService } = await import('../../electron/services/github/github-link-service')
    const { RECORDED, recordedGithub } = await import('../helpers/github')
    const store = new ConfigStore(path.join(root, 'config.json'))
    const first = store.registerProject({ name: 'Site', folder: null })
    store.updateProject(first.id, {
      automationToken: 'github-token',
      githubRepository: 'acme/site'
    })
    projects = store.getProjects()
    planning = new PlanningService(await createMigratedDatabase(root), () =>
      store.getProjects().map((entry) => entry.id)
    )
    // GitHub, stubbed with recorded answers; the saved token is a secret the API never returns.
    const recorded = recordedGithub({
      '/repos/acme/site/issues/12': { status: 200, body: RECORDED.openIssue },
      '/repos/acme/site/issues/20': { status: 200, body: RECORDED.mergedPull },
      '/repos/acme/site/issues/30': {
        status: 403,
        body: RECORDED.rateLimited,
        headers: { 'x-ratelimit-remaining': '0' }
      },
      '/repos/acme/site/issues': { status: 200, body: [RECORDED.openIssue, RECORDED.mergedPull] }
    })
    requests = recorded.requests
    const client = new GithubClient({
      fetch: recorded.fetch,
      token: () => 'saved-github-secret',
      userAgent: 'Test'
    })
    const getProject = (id: string) => store.getProjects().find((entry) => entry.id === id)!
    const imports = new ImportService({
      planning,
      packages: {} as never,
      getProjects: () => store.getProjects(),
      locale: () => 'en-GB',
      github: client
    })
    changed = []
    server = new AutomationHttpServer(
      () => store.getProjects(),
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { service: imports, changed: (project) => changed.push(project.id) }
    )
    server.github = new GithubLinkService({ planning, client, getProject })
    GITHUB_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function call(method: string, urlPath: string, body?: unknown) {
    const response = await fetch(
      `http://127.0.0.1:${GITHUB_PORT}/automation/${projects[0].id}${urlPath}`,
      {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer github-token' },
        body: body === undefined ? undefined : JSON.stringify(body)
      }
    )
    const text = await response.text()
    expect(text).not.toContain('saved-github-secret')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, json: JSON.parse(text) as { ok: boolean; value: any } }
  }

  it('adds, reads, refreshes and removes links on a task', async () => {
    const task = planning.createWorkItem(projects[0].id, { title: 'Footer' }, planning.humanActor())
    const base = `/work-items/${task.id}/github-links`

    const added = await call('POST', base, { reference: '#12' })
    expect(added.status).toBe(200)
    expect(added.json.value).toMatchObject({
      problem: null,
      link: { number: 12, kind: 'issue', state: 'open', title: 'Footer links are broken' }
    })
    expect(requests.at(-1)?.headers.Authorization).toBe('Bearer saved-github-secret')
    const pull = await call('POST', base, { reference: 'https://github.com/acme/site/pull/20' })
    expect(pull.json.value.link).toMatchObject({ kind: 'pull', state: 'merged' })
    const limited = await call('POST', base, { reference: 'acme/site#30' })
    expect(limited.json.value.problem).toMatch(/limit/)

    expect(
      (await call('POST', base, { reference: 'https://gitlab.com/a/b/issues/1' })).status
    ).toBe(400)
    expect((await call('POST', base, { reference: '#12' })).status).toBe(400)

    // Reading asks nothing of GitHub.
    const before = requests.length
    const listed = await call('GET', base)
    expect(listed.json.value.map((link: { number: number }) => link.number)).toEqual([12, 20, 30])
    expect(requests.length).toBe(before)
    const items = await call('GET', '/work-items')
    expect(items.json.value[0].githubLinks).toHaveLength(3)

    const refreshed = await call('POST', `${base}/refresh`)
    expect(Object.keys(refreshed.json.value.problems)).toEqual([limited.json.value.link.id])

    const removed = await call('DELETE', `${base}/${added.json.value.link.id}`)
    expect(removed.json.value.number).toBe(12)
    expect((await call('DELETE', `${base}/${added.json.value.link.id}`)).status).toBe(404)
    expect((await call('GET', base)).json.value).toHaveLength(2)
  })

  it('imports issues as linked tasks, skipping linked ones, and undoes', async () => {
    const dry = await call('POST', '/import/github?dryRun=1', {})
    expect(dry.json.value).toMatchObject({
      repository: 'acme/site',
      issueCount: 1,
      importableCount: 1,
      alreadyLinkedCount: 0
    })
    expect(planning.listWorkItems(projects[0].id)).toEqual([])

    const done = await call('POST', '/import/github', { labels: ['bug'] })
    expect(done.status).toBe(200)
    expect(done.json.value.batch).toMatchObject({ source: 'github', itemCount: 1 })
    expect(changed).toEqual([projects[0].id])
    const listed = new URL(requests.at(-1)!.url)
    expect(listed.searchParams.get('labels')).toBe('bug')
    expect(planning.listWorkItems(projects[0].id)[0].githubLinks?.[0]).toMatchObject({
      number: 12,
      state: 'open'
    })

    const again = await call('POST', '/import/github?dryRun=1', {})
    expect(again.json.value).toMatchObject({ importableCount: 0, alreadyLinkedCount: 1 })

    const undone = await call('DELETE', `/import/${done.json.value.batch.id}`)
    expect(undone.json.value.movedIds).toHaveLength(1)
    expect(planning.listWorkItems(projects[0].id)).toEqual([])
  })

  it('lists the routes in its help', async () => {
    const help = await call('GET', '/help')
    const paths = help.json.value.routes.map(
      (route: { method: string; path: string }) => `${route.method} ${route.path}`
    )
    expect(paths).toEqual(
      expect.arrayContaining([
        'GET /work-items/:workItemId/github-links',
        'POST /work-items/:workItemId/github-links',
        'POST /work-items/:workItemId/github-links/refresh',
        'DELETE /work-items/:workItemId/github-links/:linkId',
        'POST /import/github'
      ])
    )
  })
})

describe('automation-http-server.ts Library routes with whiteboards (whiteboards plan, 18b)', () => {
  let WHITEBOARD_PORT = 0
  let root: string
  let planning: PlanningService
  let library: LibraryService
  let server: AutomationHttpServer
  const project: WatchedProject = {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    name: 'Garden',
    path: null,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: 0,
    lastActivity: null,
    automationToken: 'whiteboard-token',
    estimateUnit: 'hours'
  }

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ostler-automation-whiteboards-'))
    const dbPath = await createMigratedDatabase(root)
    planning = new PlanningService(dbPath, () => [project.id])
    library = new LibraryService(dbPath, root)
    server = new AutomationHttpServer(
      () => [project],
      path.join(root, 'runtime'),
      undefined,
      planning,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { service: library, notify: () => {} }
    )
    WHITEBOARD_PORT = await startOnFreePort((port) => server.start(port))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    library?.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function call<T = unknown>(
    method: string,
    route: string,
    body?: unknown
  ): Promise<{ status: number; ok: boolean; value: T; error?: string }> {
    const response = await fetch(
      `http://127.0.0.1:${WHITEBOARD_PORT}/automation/${project.id}${route}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${project.automationToken}`
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      }
    )
    const json = (await response.json()) as { ok: boolean; value: T; error?: string }
    return { status: response.status, ...json }
  }

  function board() {
    return library.whiteboards.create(project.id, {
      title: 'Garden plan',
      objects: [
        { id: 'n1', kind: 'note', x: 0, y: 0, width: 200, height: 200, z: 0, text: 'Dig the beds' }
      ] as never
    }).item
  }

  it('lists a whiteboard and gives its outline as text', async () => {
    const item = board()
    library.createItem(project.id, { kind: 'note', title: 'Not a board' })

    const listed = await call<Array<{ id: string; kind: string; body: string }>>(
      'GET',
      '/library?kind=whiteboard'
    )
    expect(listed.ok).toBe(true)
    expect(listed.value.map((entry) => entry.id)).toEqual([item.id])
    expect(listed.value[0].kind).toBe('whiteboard')
    expect(listed.value[0].body).toBe(item.body)

    const one = await call<{ kind: string; text: string }>('GET', `/library/${item.id}`)
    expect(one.ok).toBe(true)
    expect(one.value.kind).toBe('whiteboard')
    expect(one.value.text).toBe(item.body)
    expect(one.value.text).toContain('Dig the beds')

    const file = await call('GET', `/library/${item.id}/file`)
    expect(file.status).toBe(404)
  })

  it("refuses a whiteboard's body and edits its other fields", async () => {
    const item = board()

    const body = await call('PATCH', `/library/${item.id}`, { body: 'Hand-written' })
    expect(body.ok).toBe(false)
    expect(body.status).toBeGreaterThanOrEqual(400)
    expect(library.getItem(project.id, item.id).body).toBe(item.body)

    const title = await call<{ title: string; body: string }>('PATCH', `/library/${item.id}`, {
      title: 'Vegetable garden'
    })
    expect(title.ok).toBe(true)
    expect(title.value.title).toBe('Vegetable garden')
    expect(title.value.body).toBe(item.body)
  })

  it('refuses to create a whiteboard', async () => {
    const created = await call('POST', '/library', { kind: 'whiteboard', title: 'New board' })
    expect(created.ok).toBe(false)
    expect(created.status).toBeGreaterThanOrEqual(400)
    expect(library.listItems(project.id, {})).toEqual([])
  })
})
