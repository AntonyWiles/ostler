import { app } from 'electron'
import { createReadStream } from 'fs'
import type { McpStdioLaunch } from '@shared/agent-prompts'
import { MCP_STDIO_FLAG, readBridgeTarget, runStdioBridge } from '../services/mcp/stdio-bridge'
import { USER_DATA_ARGUMENT } from './data-dir'

/**
 * How an MCP client starts this executable as a project's launcher. It must
 * find the same data folder: a development build passes it as an argument
 * (with the app's folder Electron needs), and a data folder chosen with
 * NEXUS_USER_DATA goes into the client's environment for it.
 */
export function mcpStdioLaunch(projectId: string, dataDir: string): McpStdioLaunch {
  const args = [MCP_STDIO_FLAG, '--project', projectId]
  if (!app.isPackaged) {
    return {
      command: process.execPath,
      args: [app.getAppPath(), ...args, `${USER_DATA_ARGUMENT}${dataDir}`]
    }
  }
  return {
    command: process.execPath,
    args,
    ...(process.env.NEXUS_USER_DATA ? { env: { NEXUS_USER_DATA: dataDir } } : {})
  }
}

/**
 * The stdio launcher's process (D39): main.ts calls this instead of starting
 * Nexus when the arguments carry `--mcp-stdio`. It takes no single-instance
 * lock, opens no window, starts no service and never touches the database;
 * it bridges stdin and stdout to the running Nexus and exits when stdin ends.
 */
export function runMcpStdioLauncher(
  request: { projectId: string } | { error: string },
  dataDir: string
): void {
  // stdout carries MCP messages only: anything logged goes to stderr.
  for (const level of ['log', 'info', 'warn', 'debug'] as const) {
    console[level] = (...args: unknown[]) => console.error(...args)
  }
  if ('error' in request) {
    process.stderr.write(`${request.error}\n`)
    app.exit(2)
    return
  }
  const exit = (code: number) => process.stdout.write('', () => app.exit(code))
  runStdioBridge({
    // Electron's process.stdin ends at once in the main process; the pipe a
    // client starts it with is still descriptor 0, so read that.
    input: createReadStream('', { fd: 0 }),
    output: process.stdout,
    target: () => readBridgeTarget(dataDir, request.projectId)
  }).then(
    () => exit(0),
    (error: unknown) => {
      console.error('MCP launcher failed:', error)
      exit(1)
    }
  )
}
