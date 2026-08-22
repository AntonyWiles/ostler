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
    const auth = this.harnessService.resolveToken(project, token)
    if (!auth.valid) {
      if (auth.expiredSessionId) {
        respond(res, 410, {
          ok: false,
          error:
            'This harness session is already complete and its token has been revoked. Stop retrying this request; start a new session only for new work.'
        })
        return
      }
      respond(res, 401, { ok: false, error: 'Invalid or missing harness token' })
      return
    }
    // A session-scoped token (as opposed to the project's shared bootstrap
    // token) tells us exactly which session just made a live call, so Nexus
    // can show when it last connected without the agent reporting that
    // itself.
    if (auth.sessionId) this.harnessService.touchSessionConnection(project, auth.sessionId)

    const body = req.method === 'POST' ? await readJsonBody(req) : {}
    const context: RouteContext = { project, segments: parts.slice(2), body }

    try {
      const value = await this.route(req.method ?? 'GET', context)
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

  private async route(method: string, ctx: RouteContext): Promise<unknown> {
    const { project, segments, body } = ctx
    const service = this.harnessService

    // GET /harness/:projectId/help
    if (method === 'GET' && segments.length === 1 && segments[0] === 'help') {
      return buildHelp(project.id)
    }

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
      const result = await service.startSession(project, str(body.title), str(body.overview))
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

interface HelpRoute {
  method: string
  path: string
  body?: Record<string, string>
  description: string
}

const HELP_ROUTES: HelpRoute[] = [
  {
    method: 'GET',
    path: '/status',
    description:
      'Full project state (sessions, tasks, file locks, pending questions) plus the latest automated health report. Call this first, and again whenever you need to see what else is in flight before acting.'
  },
  {
    method: 'POST',
    path: '/session/start',
    body: { title: 'string', overview: 'string' },
    description:
      'Register a new agent session. Do this once at the start of your work. Returns { id, workspace, ... } — save the session id, every other call needs it. If the project is a Git repo, workspace is { branchName, worktreePath, baseBranch, baseCommit, slotId } — a dedicated branch and worktree forked from the project\'s current HEAD. cd into workspace.worktreePath and do all your work there instead of wherever you started; it is a real, separate checkout, so your commits land on your own branch without touching anyone else\'s work. workspace is null for non-Git projects. Only a few sessions can run against a project at once — if this call fails with a "slots ... in use" error, an existing session needs to be merged or discarded first; that is not something you can do yourself, it is a human action from Nexus.'
  },
  {
    method: 'GET',
    path: '/session/:sessionId',
    description: 'Fetch one session plus any questions asked on it.'
  },
  {
    method: 'POST',
    path: '/session/:sessionId/update',
    body: { note: 'string', done: 'boolean' },
    description:
      'Report progress on your session. Set done: true when your work is finished — this is how you end a session.'
  },
  {
    method: 'POST',
    path: '/session/:sessionId/ask',
    body: { question: 'string' },
    description:
      'Block your session on a question for the human to answer. Use this when you\'re stuck or need a decision only they can make — don\'t guess. Poll GET /session/:sessionId until questions[].status is "answered".'
  },
  {
    method: 'GET',
    path: '/tasks',
    description: 'List the shared task queue.'
  },
  {
    method: 'POST',
    path: '/tasks',
    body: { title: 'string', details: 'string' },
    description: 'Add a task to the shared queue.'
  },
  {
    method: 'POST',
    path: '/tasks/:taskId/claim',
    body: { sessionId: 'string' },
    description: 'Claim a pending task. Fails (400) if another session already owns it.'
  },
  {
    method: 'POST',
    path: '/tasks/:taskId/complete',
    body: { sessionId: 'string' },
    description: 'Mark a task you own as complete.'
  },
  {
    method: 'POST',
    path: '/tasks/:taskId/release',
    body: { sessionId: 'string' },
    description: 'Give up a task you claimed without completing it.'
  },
  {
    method: 'POST',
    path: '/files/checkout',
    body: { path: 'string (relative to the project root)', sessionId: 'string' },
    description:
      "Mark a file as in-progress by your session. Advisory — doesn't block other sessions."
  },
  {
    method: 'POST',
    path: '/files/lock',
    body: { path: 'string (relative to the project root)', sessionId: 'string' },
    description: 'Exclusively lock a file. Fails (400) if another session already holds it.'
  },
  {
    method: 'POST',
    path: '/files/clear',
    body: { path: 'string (relative to the project root)', sessionId: 'string' },
    description: 'Release a checkout or lock your session holds on a file.'
  },
  {
    method: 'POST',
    path: '/snapshot',
    body: { path: 'string (relative to the project root)' },
    description:
      'Ask Nexus to snapshot a file into its own recovery store before you make a risky change.'
  }
]

function buildHelp(projectId: string): unknown {
  const lines = [
    `Nexus harness API for project ${projectId}. Every request below is relative to this base URL and needs "Authorization: Bearer <token>".`,
    '',
    ...HELP_ROUTES.map(
      (route) =>
        `${route.method} ${route.path}${route.body ? ` — body: ${JSON.stringify(route.body)}` : ''}\n  ${route.description}`
    ),
    '',
    'Typical flow: if Nexus did not give you a session ID, POST /session/start; otherwise use the session it gave you. Work the assigned task, POST /session/:id/ask if you need a decision, then POST /session/:id/update with done: true when finished.'
  ]
  return { instructions: lines.join('\n'), routes: HELP_ROUTES }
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
