import type Database from 'better-sqlite3'
import type { WorkItemWorkingOn } from '@shared/ostler-api'
import { Refusal } from '@shared/refusal'

/** How long a "working on it" claim lasts without being sent again. */
export const WORKING_ON_TTL_MS = 8 * 60 * 60 * 1000

/** Where a task's work happens: what `PlanningWorkItem` carries from this table. */
export interface WorkItemContext {
  branch: string
  docPath: string
  workingOn: WorkItemWorkingOn | null
}

interface ContextRow {
  work_item_id: string
  project_id: string
  branch: string
  doc_path: string
  agent: string | null
  checkout: string
  uses: string
  claimed_at: number | null
  updated_at: number
}

/** A claim as it is sent, before it is checked. */
export interface WorkingOnInput {
  agent?: unknown
  checkout?: unknown
  uses?: unknown
}

/** A claim of another task that shares a checkout or a resource with a new one. */
export interface WorkingOnOverlap {
  workItemId: string
  agent: string
  checkout: string
  uses: string
  /** What is shared: "checkout", "uses" or both. */
  shares: Array<'checkout' | 'uses'>
}

const EMPTY: WorkItemContext = { branch: '', docPath: '', workingOn: null }

/** A one-line text field: trimmed, no line breaks, up to `max` characters; empty when left out. */
function lineText(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new Refusal(`${label} must be text`)
  const text = value.trim()
  if (/[\r\n]/.test(text)) throw new Refusal(`${label} must be one line`)
  if (text.length > max) throw new Refusal(`${label} must be at most ${max} characters`)
  return text
}

/** A git branch name, as git allows it (roughly): no spaces, `..`, `~^:?*[\` or a leading `-`. */
export function branchName(value: unknown): string {
  const text = lineText(value, 'branch', 200)
  if (text && (/[\s~^:?*[\\]/.test(text) || text.includes('..') || text.startsWith('-')))
    throw new Refusal('branch must be a git branch name, such as feature/faster-sim')
  return text
}

/** A file in the project's folder, written relative to it with forward slashes. */
export function projectDocPath(value: unknown): string {
  const text = lineText(value, 'docPath', 300).replace(/\\/g, '/').replace(/^\.\//, '')
  if (!text) return ''
  if (/^[a-zA-Z]:/.test(text) || text.startsWith('/') || text.split('/').includes('..'))
    throw new Refusal(
      "docPath must be a path inside the project's folder, such as docs/plan.md, not an absolute path"
    )
  return text
}

function workingOn(row: ContextRow, now: number): WorkItemWorkingOn | null {
  if (!row.agent || row.claimed_at === null || now - row.claimed_at > WORKING_ON_TTL_MS) return null
  return { agent: row.agent, checkout: row.checkout, uses: row.uses, since: row.claimed_at }
}

function fromRow(row: ContextRow | undefined, now: number): WorkItemContext {
  if (!row) return EMPTY
  return { branch: row.branch, docPath: row.doc_path, workingOn: workingOn(row, now) }
}

/**
 * Where a task's work happens, kept beside the task: the git branch or worktree
 * it belongs to, the project file that owns it, and which agent says it is
 * working on it now, in which checkout and with what (a dev server, a game
 * window). Kept on this device only: branches and checkouts are this
 * computer's. A claim lapses after `WORKING_ON_TTL_MS` unless sent again.
 */
export class PlanningWorkContext {
  constructor(private readonly db: Database.Database) {}

  forWorkItem(workItemId: string, now = Date.now()): WorkItemContext {
    const row = this.db
      .prepare('SELECT * FROM work_item_context WHERE work_item_id = ?')
      .get(workItemId) as ContextRow | undefined
    return fromRow(row, now)
  }

  forProject(projectId: string, now = Date.now()): Map<string, WorkItemContext> {
    const rows = this.db
      .prepare('SELECT * FROM work_item_context WHERE project_id = ?')
      .all(projectId) as ContextRow[]
    return new Map(rows.map((row) => [row.work_item_id, fromRow(row, now)]))
  }

  /** Sets the branch and the owning doc; a field left `undefined` keeps its value. */
  setPlace(
    workItemId: string,
    projectId: string,
    place: { branch?: string; docPath?: string },
    now = Date.now()
  ): void {
    if (place.branch === undefined && place.docPath === undefined) return
    this.ensureRow(workItemId, projectId, now)
    if (place.branch !== undefined)
      this.db
        .prepare('UPDATE work_item_context SET branch = ?, updated_at = ? WHERE work_item_id = ?')
        .run(place.branch, now, workItemId)
    if (place.docPath !== undefined)
      this.db
        .prepare('UPDATE work_item_context SET doc_path = ?, updated_at = ? WHERE work_item_id = ?')
        .run(place.docPath, now, workItemId)
  }

  /**
   * Records that `agent` is working on the task now. Sending it again renews
   * it (and may change the checkout or what it uses). Returns the other live
   * claims in the project that share its checkout or what it uses.
   */
  claim(
    workItemId: string,
    projectId: string,
    input: WorkingOnInput,
    now = Date.now()
  ): { workingOn: WorkItemWorkingOn; overlaps: WorkingOnOverlap[] } {
    const agent = lineText(input.agent, 'agent', 80)
    if (!agent) throw new Refusal('agent is required: a name for who is working on the task')
    const checkout = lineText(input.checkout, 'checkout', 300)
    const uses = lineText(input.uses, 'uses', 200)
    this.ensureRow(workItemId, projectId, now)
    this.db
      .prepare(
        `UPDATE work_item_context
         SET agent = ?, checkout = ?, uses = ?, claimed_at = ?, updated_at = ?
         WHERE work_item_id = ?`
      )
      .run(agent, checkout, uses, now, now, workItemId)
    const overlaps: WorkingOnOverlap[] = []
    for (const [otherId, other] of this.forProject(projectId, now)) {
      if (otherId === workItemId || !other.workingOn) continue
      const shares: Array<'checkout' | 'uses'> = []
      if (checkout && sameText(other.workingOn.checkout, checkout)) shares.push('checkout')
      if (uses && sameText(other.workingOn.uses, uses)) shares.push('uses')
      if (shares.length > 0)
        overlaps.push({ workItemId: otherId, ...pick(other.workingOn), shares })
    }
    return { workingOn: { agent, checkout, uses, since: now }, overlaps }
  }

  /** Ends the task's claim, whoever made it. Nothing happens when there is none. */
  release(workItemId: string, now = Date.now()): void {
    this.db
      .prepare(
        `UPDATE work_item_context SET agent = NULL, checkout = '', uses = '', claimed_at = NULL,
           updated_at = ? WHERE work_item_id = ? AND agent IS NOT NULL`
      )
      .run(now, workItemId)
  }

  /** Every live claim in the project, newest first. */
  claims(projectId: string, now = Date.now()): Array<{ workItemId: string } & WorkItemWorkingOn> {
    return [...this.forProject(projectId, now)]
      .filter(([, context]) => context.workingOn)
      .map(([workItemId, context]) => ({ workItemId, ...context.workingOn! }))
      .sort((a, b) => b.since - a.since)
  }

  private ensureRow(workItemId: string, projectId: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO work_item_context (work_item_id, project_id, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(work_item_id) DO NOTHING`
      )
      .run(workItemId, projectId, now)
  }
}

function sameText(a: string, b: string): boolean {
  const norm = (text: string) => text.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  return norm(a) === norm(b)
}

function pick(claim: WorkItemWorkingOn): { agent: string; checkout: string; uses: string } {
  return { agent: claim.agent, checkout: claim.checkout, uses: claim.uses }
}

/** The context fields a work item carries: only those that say something. */
export function withWorkContext(context: WorkItemContext): {
  branch?: string
  docPath?: string
  workingOn?: WorkItemWorkingOn
} {
  return {
    ...(context.branch ? { branch: context.branch } : {}),
    ...(context.docPath ? { docPath: context.docPath } : {}),
    ...(context.workingOn ? { workingOn: context.workingOn } : {})
  }
}
