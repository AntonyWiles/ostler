import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectReport, Result, WatchedProject } from '../../src/shared/nexus-api'
import { IPC_CHANNELS } from '../../src/shared/nexus-api'
import { createMigratedDatabase } from '../helpers/database'

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) =>
      handlers.set(channel, handler)
  }
}))

const { AutomationHttpServer } = await import('../../electron/services/automation-http-server')
const { PlanningService } = await import('../../electron/services/planning-service')
const { ReportService } = await import('../../electron/services/report-service')
const { registerReportHandlers } = await import('../../electron/ipc/report-handlers')

const PORT = 18947
const human = { kind: 'human' as const }

describe('reports: IPC and GET /reports', () => {
  let root: string
  let project: WatchedProject
  let planning: InstanceType<typeof PlanningService>
  let reports: InstanceType<typeof ReportService>
  let server: InstanceType<typeof AutomationHttpServer>

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-reports-'))
    project = {
      id: 'report-project',
      name: 'Report project',
      path: null,
      color: '#3b82f6',
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null,
      harnessToken: 'harness-token',
      automationToken: 'automation-token'
    }
    planning = new PlanningService(await createMigratedDatabase(root), () => [project.id])
    reports = new ReportService({ planning, listPeople: () => [] })
    handlers.clear()
    registerReportHandlers({
      reportService: reports,
      getProject: (id) => {
        if (id !== project.id) throw new Error('Project not found')
        return project
      }
    })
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
      reports
    )
    server.start(PORT)
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  afterEach(() => {
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  const viaIpc = async (range: string) =>
    (await handlers.get(IPC_CHANNELS.GET_PROJECT_REPORT)!(
      {},
      project.id,
      range
    )) as Result<ProjectReport>

  const viaHttp = async (range: string) => {
    const response = await fetch(
      `http://127.0.0.1:${PORT}/automation/${project.id}/reports?range=${encodeURIComponent(range)}`,
      { headers: { Authorization: `Bearer ${project.automationToken}` } }
    )
    return { status: response.status, body: (await response.json()) as Result<ProjectReport> }
  }

  it('returns the same report from IPC and from GET /reports', async () => {
    const milestone = planning.createMilestone(project.id, {
      name: 'Launch',
      targetDate: '2099-01-01'
    })
    const done = planning.createWorkItem(
      project.id,
      { title: 'Ship it', milestoneId: milestone.id },
      human
    )
    planning.updateWorkItem(done.id, { status: 'active' }, human)
    planning.updateWorkItem(done.id, { status: 'done' }, human)
    planning.createWorkItem(project.id, { title: 'Write docs', milestoneId: milestone.id }, human)

    for (const range of ['30d', '90d', `milestone:${milestone.id}`]) {
      const ipc = await viaIpc(range)
      const http = await viaHttp(range)
      expect(ipc.ok).toBe(true)
      expect(http.status).toBe(200)
      expect(http.body).toEqual(ipc)
    }
    const ipc = await viaIpc('30d')
    if (!ipc.ok) throw new Error(ipc.error)
    expect(ipc.value.keyNumbers).toMatchObject({ open: 1, doneInRange: 1 })
    expect(ipc.value.burnUp[0]).toMatchObject({ milestoneId: milestone.id, name: 'Launch' })
  })

  it('leaves deleted tasks out, counts restored ones, and refreshes on every change', async () => {
    const a = planning.createWorkItem(project.id, { title: 'A' }, human)
    planning.createWorkItem(project.id, { title: 'B' }, human)
    const open = async () => {
      const result = await viaIpc('30d')
      if (!result.ok) throw new Error(result.error)
      return result.value.keyNumbers.open
    }
    expect(await open()).toBe(2)
    planning.moveWorkItemToBin(a.id, human)
    expect(await open()).toBe(1)
    planning.restoreWorkItem(a.id, human)
    expect(await open()).toBe(2)
    planning.updateWorkItem(a.id, { status: 'done' }, human)
    expect(await open()).toBe(1)
  })

  it('refuses an unknown range or another project, as both surfaces', async () => {
    expect(await viaIpc('7d')).toEqual({
      ok: false,
      error: 'Range must be 30d, 90d or milestone:<milestoneId>'
    })
    const http = await viaHttp('milestone:missing')
    expect(http.body.ok).toBe(false)
    expect(await handlers.get(IPC_CHANNELS.GET_PROJECT_REPORT)!({}, 'someone-else', '30d')).toEqual(
      { ok: false, error: 'Project not found' }
    )
  })
})
