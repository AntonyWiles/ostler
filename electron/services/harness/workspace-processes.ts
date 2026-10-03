import { execFile } from 'child_process'

/**
 * Stops processes an agent left running out of its session workspace.
 *
 * Killing the agent's own process tree is not enough: agents routinely start
 * dev servers detached (`Start-Process`, `start /b`, `nohup ... &`), which puts
 * them outside that tree. A server left like that keeps its port, and on
 * Windows it holds files open, so the worktree folder cannot be removed and
 * the session gets stuck in review. These processes are found by where they
 * run from (a command line or executable inside the workspace), not by who
 * started them.
 */

export interface ProcessInfo {
  pid: number
  commandLine: string | null
  executablePath: string | null
}

function normalize(value: string): string {
  return value.replace(/\\+/g, '/').toLowerCase()
}

/**
 * Pure: the processes whose command line or executable refers to a path inside
 * `dir`. A match must end at a path boundary, so `slot-1` never matches `slot-10`.
 */
export function processesInsideDirectory(
  processes: readonly ProcessInfo[],
  dir: string,
  selfPid: number = process.pid
): number[] {
  const root = normalize(dir).replace(/\/+$/, '')
  if (!root) return []
  const boundary = new RegExp(`${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[/"'\\s])`)
  return processes
    .filter((proc) => proc.pid !== selfPid && proc.pid > 0)
    .filter((proc) =>
      [proc.commandLine, proc.executablePath].some(
        (text) => !!text && boundary.test(normalize(text))
      )
    )
    .map((proc) => proc.pid)
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (_error, stdout) =>
      resolve(stdout ?? '')
    )
  })
}

async function listProcesses(): Promise<ProcessInfo[]> {
  if (process.platform === 'win32') {
    const out = await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | Select-Object @{n="pid";e={$_.ProcessId}},@{n="commandLine";e={$_.CommandLine}},@{n="executablePath";e={$_.ExecutablePath}} | ConvertTo-Json -Compress'
    ])
    try {
      const parsed = JSON.parse(out) as ProcessInfo | ProcessInfo[]
      return Array.isArray(parsed) ? parsed : [parsed]
    } catch {
      return []
    }
  }
  const out = await run('ps', ['-eo', 'pid=,args='])
  return out
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
    .filter((match): match is RegExpMatchArray => !!match)
    .map((match) => ({ pid: Number(match[1]), commandLine: match[2], executablePath: null }))
}

/** Best-effort: never throws, because cleanup must not block ending a session. */
export async function stopWorkspaceProcesses(dir: string): Promise<number[]> {
  try {
    const pids = processesInsideDirectory(await listProcesses(), dir)
    for (const pid of pids) {
      if (process.platform === 'win32') {
        await run('taskkill', ['/pid', String(pid), '/t', '/f'])
      } else {
        try {
          process.kill(pid, 'SIGTERM')
        } catch {
          // Already gone.
        }
      }
    }
    return pids
  } catch {
    return []
  }
}
