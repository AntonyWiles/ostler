import { createServer, IncomingMessage, Server, ServerResponse } from 'http'
import { appendFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { WatchedProject } from '@shared/nexus-api'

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
  }
]

export class AutomationHttpServer {
  private server: Server | null = null
  constructor(
    private readonly getProjects: () => WatchedProject[],
    private readonly dataDir: string,
    private readonly auditMutation: (entry: AutomationAuditEntry) => void = (entry) =>
      this.audit(entry)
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
    return respond(res, 404, { ok: false, error: 'Unknown route' })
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

function buildHelp(projectId: string) {
  return {
    instructions: `Nexus automation API for project ${projectId}. Responses use { ok: true, value } or { ok: false, error }. Typical flow: call GET /help, then call documented routes with Authorization: Bearer <automation token>.`,
    routes: HELP_ROUTES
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
