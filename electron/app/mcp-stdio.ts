import { app } from 'electron'
import { createReadStream } from 'fs'
import { readBridgeTarget, runStdioBridge } from '../services/mcp/stdio-bridge'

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
