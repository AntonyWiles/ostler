// ─── Result Type ────────────────────────────────────────────────────────────

/** Structured result — no raw exceptions cross the IPC bridge. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

// ─── System Types ───────────────────────────────────────────────────────────

export interface DatabaseStats {
  sizeBytes: number
  watchEventCount: number
  gitEventCount: number
  harnessEventCount: number
  conversationCount: number
  oldestEvent: number | null
}

export interface ProjectStateUpdate {
  projectId: string
  field:
    | 'git'
    | 'harness'
    | 'watcher'
    | 'activity'
    | 'improvementReview'
    | 'planning'
    | 'taskReview'
    | 'library'
  data: unknown
}

// ─── Code Workspace Types ───────────────────────────────────────────────────

export interface CodeDirEntry {
  name: string
  relativePath: string
  isDirectory: boolean
}

export interface CodeCommandOutputEvent {
  runId: string
  stream: 'stdout' | 'stderr' | 'exit'
  data: string
  exitCode?: number
}

/** A renderer `error` or `unhandledrejection`, forwarded to main.log. */
export interface RendererErrorReport {
  kind: 'error' | 'unhandledrejection' | 'boundary'
  message: string
  stack?: string
  /** The route the renderer was on. */
  location?: string
}
