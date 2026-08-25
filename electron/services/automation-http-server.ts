import { createServer, IncomingMessage, Server, ServerResponse } from 'http'
import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { WatchedProject } from '@shared/nexus-api'
import type { PlanningService } from './planning-service'
import type { HarnessService } from './harness-service'
import type { PlanningPriority } from '@shared/nexus-api'

export interface AutomationAuditEntry {
  route: string
  summary: string
  projectId: string
}

const HELP_ROUTES = [
  {
    method: 'GET',
    path: '/help',
    description: 'Describe this API, response envelopes, and the typical flow.'
  },
  { method: 'GET', path: '/tasks', description: 'List the project harness task queue.' },
  { method: 'POST', path: '/tasks', description: 'Add a standalone or planning-linked task.' },
  { method: 'POST', path: '/tasks/reorder', description: 'Reorder all unreserved pending tasks.' },
  { method: 'PATCH', path: '/tasks/:taskId/priority', description: 'Change a task priority.' },
  ...['goals', 'milestones', 'work-items'].flatMap((resource) => [
    { method: 'GET', path: `/${resource}`, description: `List ${resource} for the project.` },
    { method: 'POST', path: `/${resource}`, description: `Create a ${resource.slice(0, -1)}.` },
    { method: 'PATCH', path: `/${resource}/:id`, description: `Update a ${resource.slice(0, -1)}.` }
  ]),
  {
    method: 'POST',
    path: '/goals/:goalId/split',
    description: 'Create milestones and work items linked to a goal; returns per-item results.'
  }
]

export class AutomationHttpServer {
  private server: Server | null = null
  constructor(
    private readonly getProjects: () => WatchedProject[],
    private readonly dataDir: string,
    private readonly auditMutation: (entry: AutomationAuditEntry) => void = (entry) =>
      this.audit(entry),
    private readonly planning?: PlanningService,
    private readonly harness?: HarnessService,
    private readonly onHarnessStateChange?: (project: WatchedProject) => void
  ) {}

  start(port: number): void {
    this.stop()
    this.server = createServer((req, res) =>
      this.handle(req, res).catch(() =>
        respond(res, 500, { ok: false, error: 'Internal server error' })
      )
    )
    this.server.listen(port, '127.0.0.1')
  }
  stop(): void {
    this.server?.close()
    this.server = null
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parts = new URL(req.url ?? '/', 'http://127.0.0.1').pathname.split('/').filter(Boolean)
    if (parts[0] !== 'automation' || !parts[1])
      return respond(res, 404, { ok: false, error: 'Unknown route' })
    const project = this.getProjects().find((p) => p.id === parts[1])
    if (!project) return respond(res, 404, { ok: false, error: 'Unknown project' })
    const isHelp = req.method === 'GET' && parts.slice(2).join('/') === 'help'
    const token = (req.headers.authorization ?? '').startsWith('Bearer ')
      ? (req.headers.authorization ?? '').slice(7)
      : ''
    if (!isHelp && (!project.automationToken || token !== project.automationToken)) {
      return respond(res, 401, { ok: false, error: 'Invalid or missing automation token' })
    }
    if (isHelp) return respond(res, 200, { ok: true, value: buildHelp(project.id) })
    try {
      const body = await readJson(req)
      const resource = parts[2]
      const id = parts[3]
      const action = parts[4]
      if (req.method === 'GET' && resource === 'tasks') {
        if (!this.harness) throw new Error('Harness API unavailable')
        return respond(res, 200, { ok: true, value: this.harness.getState(project).taskQueue })
      }
      if (this.harness && resource === 'tasks') {
        let value: unknown
        if (req.method === 'POST' && !id && !action) {
          const workItemId = typeof body?.workItemId === 'string' ? body.workItemId : null
          if (workItemId) {
            if (!this.planning) throw new Error('Planning API unavailable')
            const item = this.planning.getWorkItem(workItemId)
            if (item.projectId !== project.id)
              throw new Error('Planning work item belongs to another project')
            const handoff = this.planning.prepareHarnessHandoff(project.id, workItemId)
            const existing = this.harness
              .getState(project)
              .taskQueue.find((task) => task.id === handoff.linkedHarnessTaskId)
            value = existing
              ? this.harness.setTaskPriority(project, existing.id, handoff.priority, handoff.id)
              : this.harness.addTask(
                  project,
                  handoff.title,
                  planningTaskDetails(handoff),
                  handoff.linkedHarnessTaskId!,
                  handoff.priority,
                  handoff.id,
                  handoff.autoQueue
                )
          } else {
            value = this.harness.addTask(
              project,
              body?.title,
              body?.description ?? body?.details ?? '',
              undefined,
              body?.priority ?? 'medium'
            )
          }
        } else if (req.method === 'POST' && id === 'reorder' && !action) {
          value = this.harness.reorderPendingTasks(project, body?.taskIds ?? body?.orderedTaskIds)
        } else if (req.method === 'PATCH' && id && action === 'priority') {
          value = this.harness.setTaskPriority(project, id, body?.priority as PlanningPriority)
        } else {
          value = undefined
        }
        if (value !== undefined) {
          this.recordMutation(
            project,
            `/${parts.slice(2).join('/')}`,
            `automation-api task ${(req.method ?? '').toLowerCase()}`
          )
          this.onHarnessStateChange?.(project)
          return respond(res, 200, { ok: true, value })
        }
      }
      if (!this.planning) return respond(res, 500, { ok: false, error: 'Planning API unavailable' })
      if (req.method === 'GET' && resource === 'goals')
        return respond(res, 200, { ok: true, value: this.planning.listGoals(project.id) })
      if (req.method === 'GET' && resource === 'milestones')
        return respond(res, 200, { ok: true, value: this.planning.listMilestones(project.id) })
      if (req.method === 'GET' && resource === 'work-items')
        return respond(res, 200, { ok: true, value: this.planning.listWorkItems(project.id) })
      let value: unknown
      if (req.method === 'POST' && resource === 'goals' && !id)
        value = this.planning.createGoal(project.id, body)
      else if (req.method === 'PATCH' && resource === 'goals' && id) {
        const current = this.planning.getGoal(id)
        if (current.projectId !== project.id)
          throw new Error('Planning goal belongs to another project')
        value = this.planning.updateGoal(id, body)
      } else if (req.method === 'POST' && resource === 'milestones' && !id)
        value = this.planning.createMilestone(project.id, body)
      else if (req.method === 'PATCH' && resource === 'milestones' && id) {
        const current = this.planning.listMilestones(project.id).find((item) => item.id === id)
        if (!current) throw new Error('Planning milestone not found')
        value = this.planning.updateMilestone(id, body)
      } else if (req.method === 'POST' && resource === 'work-items' && !id)
        value = this.planning.createWorkItem(project.id, body, 'human')
      else if (req.method === 'PATCH' && resource === 'work-items' && id) {
        const current = this.planning.getWorkItem(id)
        if (current.projectId !== project.id)
          throw new Error('Planning work item belongs to another project')
        value = this.planning.updateWorkItem(id, body)
      } else if (req.method === 'POST' && resource === 'goals' && action === 'split' && id)
        value = split(this.planning, project.id, id, body)
      else return respond(res, 404, { ok: false, error: 'Unknown route' })
      if (req.method === 'POST' || req.method === 'PATCH') {
        this.recordMutation(
          project,
          `/${parts.slice(2).join('/')}`,
          `${req.method} planning ${resource}`
        )
      }
      return respond(res, 200, { ok: true, value })
    } catch (error) {
      return respond(res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid request'
      })
    }
  }

  /** Hook for future mutating routes; summaries must never contain credentials or request bodies. */
  recordMutation(project: WatchedProject, route: string, summary: string): void {
    this.auditMutation({ projectId: project.id, route, summary })
  }
  private audit(entry: AutomationAuditEntry): void {
    try {
      const dir = join(this.dataDir, 'logs')
      mkdirSync(dir, { recursive: true })
      appendFileSync(
        join(dir, 'automation-audit.log'),
        `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`
      )
    } catch {
      /* audit failure must not break the API */
    }
  }
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
}
function split(service: PlanningService, projectId: string, goalId: string, body: any) {
  const goal = service.getGoal(goalId)
  if (goal.projectId !== projectId) throw new Error('Planning goal belongs to another project')
  const items = Array.isArray(body?.items) ? body.items : []
  return items.map((item: any, index: number) => {
    try {
      const value =
        item.type === 'milestone'
          ? service.createMilestone(projectId, { ...item, goalId })
          : service.createWorkItem(projectId, item, 'human')
      return { index, ok: true, value }
    } catch (error) {
      return { index, ok: false, error: error instanceof Error ? error.message : 'Invalid item' }
    }
  })
}

function buildHelp(projectId: string) {
  return {
    instructions: `Nexus automation API for project ${projectId}. Responses use { ok: true, value } or { ok: false, error }. Typical flow: call GET /help, then call documented routes with Authorization: Bearer <automation token>.`,
    routes: HELP_ROUTES
  }
}
function planningTaskDetails(item: any): string {
  const sections = [item.description]
  if (item.acceptanceCriteria?.length)
    sections.push(
      `Acceptance criteria:\n${item.acceptanceCriteria.map((c: string) => `- ${c}`).join('\n')}`
    )
  if (item.targetDate) sections.push(`Target date: ${item.targetDate}`)
  sections.push(`Nexus planning work item: ${item.id}`)
  return sections.filter(Boolean).join('\n\n')
}
function respond(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}
