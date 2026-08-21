import { createServer, IncomingMessage, ServerResponse, Server } from 'http'
import type { WatchedProject } from '@shared/nexus-api'
import type {
  HarnessFilePresenceAction,
  HarnessTaskAction,
  HarnessService
} from './harness-service'

const MAX_BODY_BYTES = 1024 * 1024

interface RouteContext {
  project: WatchedProject
  segments: string[]
  body: Record<string, unknown>
}

/**
 * Agent-facing control plane for the harness. Loopback-only HTTP so fresh AI
 * agent sessions — any provider, any tooling, running entirely outside Nexus —
 * can drive HarnessService directly instead of a human relaying their actions
 * through the Nexus UI. Every request is scoped to one project and authenticated
 * with that project's bearer token (WatchedProject.harnessToken).
 */
export class HarnessHttpServer {
  private server: Server | null = null

  constructor(
    private readonly getProjects: () => WatchedProject[],
    private readonly harnessService: HarnessService,
    private readonly onMutation: (project: WatchedProject) => void
  ) {}

  start(port: number): void {
    this.stop()
    this.server = createServer((req, res) => {
      this.handle(req, res).catch((error) => {
        respond(res, 500, {
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })
      })
    })
    this.server.listen(port, '127.0.0.1')
  }

  stop(): void {
    this.server?.close()
    this.server = null
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'harness' || !parts[1]) {
      respond(res, 404, { ok: false, error: 'Unknown route' })
      return
    }

    const project = this.getProjects().find((p) => p.id === parts[1])
    if (!project) {
      respond(res, 404, { ok: false, error: 'Unknown project' })
      return
    }

    const authHeader = req.headers.authorization ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : ''
    if (!token || token !== project.harnessToken) {
      respond(res, 401, { ok: false, error: 'Invalid or missing harness token' })
      return
    }

    const body = req.method === 'POST' ? await readJsonBody(req) : {}
    const context: RouteContext = { project, segments: parts.slice(2), body }

    try {
      const value = this.route(req.method ?? 'GET', context)
      if (value === undefined) {
        respond(res, 404, { ok: false, error: 'Unknown route' })
        return
      }
      respond(res, 200, { ok: true, value })
    } catch (error) {
      respond(res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  private route(method: string, ctx: RouteContext): unknown {
    const { project, segments, body } = ctx
    const service = this.harnessService

    // GET /harness/:projectId/status
    if (method === 'GET' && segments.length === 1 && segments[0] === 'status') {
      return { state: service.getState(project), report: service.getReport(project) }
    }

    // GET /harness/:projectId/tasks
    if (method === 'GET' && segments.length === 1 && segments[0] === 'tasks') {
      return service.getState(project).taskQueue
    }

    // POST /harness/:projectId/tasks
    if (method === 'POST' && segments.length === 1 && segments[0] === 'tasks') {
      const result = service.addTask(project, str(body.title), str(body.details))
      this.onMutation(project)
      return result
    }

    // POST /harness/:projectId/tasks/:taskId/:action
    if (method === 'POST' && segments.length === 3 && segments[0] === 'tasks') {
      const [, taskId, action] = segments
      const result = service.updateTask(
        project,
        taskId,
        requireTaskAction(action),
        str(body.sessionId)
      )
      this.onMutation(project)
      return result
    }

    // POST /harness/:projectId/session/start
    if (
      method === 'POST' &&
      segments.length === 2 &&
      segments[0] === 'session' &&
      segments[1] === 'start'
    ) {
      const result = service.startSession(project, str(body.title), str(body.overview))
      this.onMutation(project)
      return result
    }

    // GET /harness/:projectId/session/:sessionId
    if (method === 'GET' && segments.length === 2 && segments[0] === 'session') {
      const sessionId = segments[1]
      const state = service.getState(project)
      const session = state.activeSessions.find((s) => s.id === sessionId)
      const questions = state.questions.filter((q) => q.sessionId === sessionId)
      if (!session) throw new Error(`Session ${sessionId} not found or already ended`)
      return { session, questions }
    }

    // POST /harness/:projectId/session/:sessionId/update
    if (
      method === 'POST' &&
      segments.length === 3 &&
      segments[0] === 'session' &&
      segments[2] === 'update'
    ) {
      const result = service.updateSession(project, segments[1], str(body.note), Boolean(body.done))
      this.onMutation(project)
      return result
    }

    // POST /harness/:projectId/session/:sessionId/ask
    if (
      method === 'POST' &&
      segments.length === 3 &&
      segments[0] === 'session' &&
      segments[2] === 'ask'
    ) {
      const result = service.askQuestion(project, segments[1], str(body.question))
      this.onMutation(project)
      return result
    }

    // POST /harness/:projectId/files/:action
    if (method === 'POST' && segments.length === 2 && segments[0] === 'files') {
      service.setFilePresence(
        project,
        str(body.path),
        str(body.sessionId),
        requireFileAction(segments[1])
      )
      this.onMutation(project)
      return { cleared: true }
    }

    // POST /harness/:projectId/snapshot
    if (method === 'POST' && segments.length === 1 && segments[0] === 'snapshot') {
      const result = service.createSnapshot(project, str(body.path))
      this.onMutation(project)
      return result
    }

    return undefined
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function requireTaskAction(value: string): HarnessTaskAction {
  if (value === 'claim' || value === 'release' || value === 'complete') return value
  throw new Error(`Unknown task action: ${value}`)
}

function requireFileAction(value: string): HarnessFilePresenceAction {
  if (value === 'checkout' || value === 'lock' || value === 'clear') return value
  throw new Error(`Unknown file action: ${value}`)
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('Request body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    throw new Error('Request body must be valid JSON')
  }
}

function respond(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body)
  })
  res.end(body)
}
