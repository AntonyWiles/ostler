import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { WatchedProject } from '../../src/shared/nexus-api'
import { AutomationHttpServer } from '../../electron/services/automation-http-server'
import { PlanningService } from '../../electron/services/planning-service'
import { createMigratedDatabase } from '../helpers/database'

const PORT = 18971
const human = { kind: 'human' as const }

function makeProject(id: string, token: string): WatchedProject {
  return {
    id,
    name: id,
    path: null,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: Date.now(),
    lastActivity: null,
    harnessToken: `${id}-harness`,
    automationToken: token
  }
}

/** One raw request, so a test can set Host and Origin as a browser or attacker would. */
function rawPost(
  urlPath: string,
  headers: Record<string, string>,
  body: unknown
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body)
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: urlPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Content-Length': Buffer.byteLength(payload),
          ...headers
        }
      },
      (res) => {
        let text = ''
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
      }
    )
    req.on('error', reject)
    req.end(payload)
  })
}

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' }
  }
}

describe('MCP over the automation API (D39)', () => {
  let root: string
  let project: WatchedProject
  let other: WatchedProject
  let planning: PlanningService
  let server: AutomationHttpServer
  let client: Client | null

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-mcp-'))
    project = makeProject('mcp-project', 'mcp-token')
    other = makeProject('other-project', 'other-token')
    planning = new PlanningService(await createMigratedDatabase(root), () => [project.id, other.id])
    server = new AutomationHttpServer(
      () => [project, other],
      path.join(root, 'runtime'),
      () => {},
      planning
    )
    server.start(PORT)
    await new Promise((resolve) => setTimeout(resolve, 50))
    client = null
  })

  afterEach(async () => {
    await client?.close()
    server?.stop()
    planning?.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  const connect = async (token: string, projectId = project.id) => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${PORT}/automation/${projectId}/mcp`),
      { requestInit: { headers: { Authorization: `Bearer ${token}` } } }
    )
    client = new Client({ name: 'nexus-test', version: '1.0.0' })
    await client.connect(transport)
    return client
  }

  const text = (result: Awaited<ReturnType<Client['callTool']>>) =>
    (result.content as Array<{ type: string; text: string }>)[0].text

  it('lists the route table’s tools and none of the agent routes', async () => {
    const mcp = await connect(project.automationToken!)
    const { tools } = await mcp.listTools()
    const names = tools.map((tool) => tool.name)
    expect(names).toContain('get_work_items')
    expect(names).toContain('post_work_items')
    expect(names).toContain('get_library_by_item_id')
    expect(names).not.toContain('post_tasks')
    expect(names).not.toContain('post_sessions_by_session_id_merge')
    expect(names).not.toContain('get_projects')
    const create = tools.find((tool) => tool.name === 'patch_work_items_by_work_item_id')!
    expect(create.inputSchema.required).toEqual(['workItemId'])
  })

  it('reads tasks and creates one that the planning service then has', async () => {
    planning.createWorkItem(project.id, { title: 'Pack the kitchen' }, human)
    const mcp = await connect(project.automationToken!)

    const listed = await mcp.callTool({ name: 'get_work_items', arguments: {} })
    expect(listed.isError).toBeFalsy()
    expect(JSON.parse(text(listed))).toEqual([
      expect.objectContaining({ title: 'Pack the kitchen' })
    ])

    const created = await mcp.callTool({
      name: 'post_work_items',
      arguments: { body: { title: 'Book the van', priority: 'high' } }
    })
    expect(created.isError).toBeFalsy()
    expect(JSON.parse(text(created))).toMatchObject({ title: 'Book the van', priority: 'high' })
    expect(planning.listWorkItems(project.id).map((item) => item.title)).toContain('Book the van')
    expect(planning.listWorkItems(other.id)).toEqual([])
  })

  it('returns the API’s refusals as tool errors', async () => {
    const mcp = await connect(project.automationToken!)

    const missing = await mcp.callTool({ name: 'post_work_items', arguments: { body: {} } })
    expect(missing.isError).toBe(true)
    expect(text(missing)).toMatch(/title/i)

    const unknown = await mcp.callTool({
      name: 'patch_work_items_by_work_item_id',
      arguments: { workItemId: 'no-such-item', body: { title: 'x' } }
    })
    expect(unknown.isError).toBe(true)

    const queued = await mcp.callTool({
      name: 'post_work_items',
      arguments: { body: { title: 'Run it', autoQueue: true } }
    })
    expect(queued.isError).toBe(true)
    expect(text(queued)).toMatch(/autoQueue/)
    expect(planning.listWorkItems(project.id)).toEqual([])
  })

  it('refuses writes to a disabled project, as the API does', async () => {
    project.enabled = false
    const mcp = await connect(project.automationToken!)
    const result = await mcp.callTool({
      name: 'post_work_items',
      arguments: { body: { title: 'Nope' } }
    })
    expect(result.isError).toBe(true)
    expect(text(result)).toMatch(/disabled/)
  })

  it('refuses a missing token, a wrong one and another project’s', async () => {
    const at = `/automation/${project.id}/mcp`
    const host = { Host: `127.0.0.1:${PORT}` }
    expect((await rawPost(at, host, INITIALIZE)).status).toBe(401)
    expect((await rawPost(at, { ...host, Authorization: 'Bearer wrong' }, INITIALIZE)).status).toBe(
      401
    )
    expect(
      (await rawPost(at, { ...host, Authorization: `Bearer ${other.automationToken}` }, INITIALIZE))
        .status
    ).toBe(401)
    await expect(connect(other.automationToken!)).rejects.toThrow()
  })

  it('refuses a Host that is not loopback with the port, and a foreign Origin', async () => {
    const at = `/automation/${project.id}/mcp`
    const auth = { Authorization: `Bearer ${project.automationToken}` }
    expect((await rawPost(at, { ...auth, Host: 'evil.example' }, INITIALIZE)).status).toBe(403)
    expect((await rawPost(at, { ...auth, Host: `evil.example:${PORT}` }, INITIALIZE)).status).toBe(
      403
    )
    expect((await rawPost(at, { ...auth, Host: '127.0.0.1:1' }, INITIALIZE)).status).toBe(403)
    expect(
      (
        await rawPost(
          at,
          { ...auth, Host: `localhost:${PORT}`, Origin: 'https://evil.example' },
          INITIALIZE
        )
      ).status
    ).toBe(403)
    const fromLoopback = await rawPost(
      at,
      { ...auth, Host: `localhost:${PORT}`, Origin: `http://localhost:${PORT}` },
      INITIALIZE
    )
    expect(fromLoopback.status).toBe(200)
    expect(JSON.parse(fromLoopback.text)).toMatchObject({ id: 1, result: expect.any(Object) })
  })
})
