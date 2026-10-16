import type Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import type {
  CreatePinInput,
  LibraryItemKind,
  ListPinsQuery,
  MovePinInput,
  Pin,
  PinKind,
  PinPlace,
  PinView,
  PlanningWorkItemStatus,
  SavedViewType
} from '@shared/nexus-api'
import { PIN_KINDS, PIN_PLACES, PIN_SIDEBAR_MAX } from '@shared/nexus-api'
import { orderKeyBetween } from '@shared/planning/order-key'
import { Refusal } from '@shared/refusal'

interface PinRow {
  id: string
  place: PinPlace
  project_id: string
  kind: PinKind
  target_id: string
  order_key: string
  created_at: number
}

/** A project view's id: the app names it; main checks only its shape (the registry is the list). */
const PROJECT_VIEW_ID = /^[a-z][a-z-]{1,39}$/

interface TargetRow {
  id: string
  project_id: string
  title: string
  archived?: number
  status?: PlanningWorkItemStatus
  library_kind?: LibraryItemKind
  url?: string | null
  view_type?: SavedViewType
}

/** One query per kind, for every pin of that kind: titles are read, never stored (N37). */
const TARGETS: Record<Exclude<PinKind, 'project-view'>, (marks: string) => string> = {
  task: (marks) =>
    `SELECT id, project_id, title, status, (archived_at IS NOT NULL) AS archived
     FROM planning_work_items WHERE id IN (${marks}) AND deleted_at IS NULL`,
  milestone: (marks) =>
    `SELECT id, project_id, name AS title FROM planning_milestones WHERE id IN (${marks})`,
  decision: (marks) =>
    `SELECT id, project_id, title FROM planning_decisions WHERE id IN (${marks})`,
  library: (marks) =>
    `SELECT id, project_id, title, kind AS library_kind, url, (archived_at IS NOT NULL) AS archived
     FROM library_items WHERE id IN (${marks})`,
  'saved-view': (marks) =>
    `SELECT id, project_id, name AS title, view_type FROM saved_views
     WHERE id IN (${marks}) AND is_default = 0`
}

export function isPinPlace(value: unknown): value is PinPlace {
  return typeof value === 'string' && (PIN_PLACES as readonly string[]).includes(value)
}

export function isPinKind(value: unknown): value is PinKind {
  return typeof value === 'string' && (PIN_KINDS as readonly string[]).includes(value)
}

/**
 * Pins (N5.2a, N37): pointers to tasks, milestones, decisions, Library items,
 * saved views and project views, in the sidebar or on a project's Overview.
 * The desktop app and the automation API both write through here. A pin never
 * touches its target: unpinning leaves the item as it is, and deleting the
 * item leaves the pin, which then shows as gone.
 */
export class PinService {
  constructor(
    private readonly db: Database.Database,
    private readonly getProjectIds: () => string[],
    private readonly changed: (projectId: string) => void = () => {}
  ) {}

  /** The sidebar's pins, or one project's Overview's, in order, with their targets' current titles. */
  list(query: ListPinsQuery): PinView[] {
    const place = this.parsePlace(query?.place)
    const known = this.getProjectIds()
    if (known.length === 0) return []
    let rows: PinRow[]
    if (place === 'overview') {
      const projectId = this.requireProject(query.projectId)
      rows = this.db
        .prepare(
          "SELECT * FROM pins WHERE place = 'overview' AND project_id = ? ORDER BY order_key"
        )
        .all(projectId) as PinRow[]
    } else {
      rows = this.db
        .prepare(
          `SELECT * FROM pins WHERE place = 'sidebar'
           AND project_id IN (${known.map(() => '?').join(', ')}) ORDER BY order_key`
        )
        .all(...known) as PinRow[]
      if (query.projectId !== undefined) {
        const projectId = this.requireProject(query.projectId)
        rows = rows.filter((row) => row.project_id === projectId)
      }
    }
    return this.resolve(rows.map(toPin))
  }

  get(pinId: string): Pin {
    if (typeof pinId !== 'string') throw new Refusal('Pin not found')
    const row = this.db.prepare('SELECT * FROM pins WHERE id = ?').get(pinId) as PinRow | undefined
    if (!row || !this.getProjectIds().includes(row.project_id)) throw new Refusal('Pin not found')
    return toPin(row)
  }

  /**
   * Pins a target. Pinning what is already pinned in that place returns the
   * pin that is there. The target must exist, in a project Nexus knows; an
   * overview pin goes on its target's own project.
   */
  create(input: CreatePinInput): PinView {
    if (!input || typeof input !== 'object') throw new Refusal('Send { place, kind, targetId }')
    const place = this.parsePlace(input.place)
    if (!isPinKind(input.kind))
      throw new Refusal(`A pin's kind must be one of: ${PIN_KINDS.join(', ')}`)
    if (typeof input.targetId !== 'string' || !input.targetId)
      throw new Refusal('Send the targetId of the item to pin')
    const projectId = this.targetProject(input.kind, input.targetId, input.projectId)
    const existing = this.db
      .prepare(
        'SELECT * FROM pins WHERE place = ? AND project_id = ? AND kind = ? AND target_id = ?'
      )
      .get(place, projectId, input.kind, input.targetId) as PinRow | undefined
    if (existing) return this.resolve([toPin(existing)])[0]
    this.checkRoom(place)
    const pin: Pin = {
      id: uuidv4(),
      place,
      projectId,
      kind: input.kind,
      targetId: input.targetId,
      orderKey: orderKeyBetween(this.lastKey(place, projectId), null),
      createdAt: Date.now()
    }
    this.insert(pin)
    this.changed(projectId)
    return this.resolve([pin])[0]
  }

  /** Unpins. Returns the pin, so the app can offer undo (`restore`). The target is not touched. */
  delete(pinId: string): Pin {
    const pin = this.get(pinId)
    this.db.prepare('DELETE FROM pins WHERE id = ?').run(pin.id)
    this.changed(pin.projectId)
    return pin
  }

  /** Puts an unpinned pin back where it was, with its id. */
  restore(pin: Pin): PinView {
    if (!pin || typeof pin !== 'object' || typeof pin.id !== 'string')
      throw new Refusal('Nothing to restore')
    const exists = this.db.prepare('SELECT * FROM pins WHERE id = ?').get(pin.id) as
      PinRow | undefined
    if (exists) return this.resolve([toPin(exists)])[0]
    const place = this.parsePlace(pin.place)
    if (!isPinKind(pin.kind) || typeof pin.targetId !== 'string')
      throw new Refusal('Nothing to restore')
    this.requireProject(pin.projectId)
    const duplicate = this.db
      .prepare(
        'SELECT * FROM pins WHERE place = ? AND project_id = ? AND kind = ? AND target_id = ?'
      )
      .get(place, pin.projectId, pin.kind, pin.targetId) as PinRow | undefined
    if (duplicate) return this.resolve([toPin(duplicate)])[0]
    this.checkRoom(place)
    const taken =
      typeof pin.orderKey === 'string' &&
      this.db
        .prepare('SELECT 1 FROM pins WHERE place = ? AND order_key = ?')
        .get(place, pin.orderKey)
    const restored: Pin = {
      id: pin.id,
      place,
      projectId: pin.projectId,
      kind: pin.kind,
      targetId: pin.targetId,
      orderKey:
        typeof pin.orderKey === 'string' && /^[0-9A-Za-z]*[1-9A-Za-z]$/.test(pin.orderKey) && !taken
          ? pin.orderKey
          : orderKeyBetween(this.lastKey(place, pin.projectId), null),
      createdAt: Number.isFinite(pin.createdAt) ? pin.createdAt : Date.now()
    }
    this.insert(restored)
    this.changed(restored.projectId)
    return this.resolve([restored])[0]
  }

  /** Moves a pin before or after another in the same place; with neither, to the end. */
  move(pinId: string, input: MovePinInput = {}): PinView {
    const pin = this.get(pinId)
    const { beforeId, afterId } = input ?? {}
    if (beforeId !== undefined && afterId !== undefined)
      throw new Refusal('Send beforeId or afterId, not both')
    const siblings = this.siblings(pin).filter((row) => row.id !== pin.id)
    let index = siblings.length
    const anchorId = beforeId ?? afterId
    if (anchorId !== undefined) {
      const at = siblings.findIndex((row) => row.id === anchorId)
      if (at === -1) throw new Refusal('The pin to move next to is not in the same place')
      index = beforeId !== undefined ? at : at + 1
    }
    const before = siblings[index - 1]?.order_key ?? null
    const after = siblings[index]?.order_key ?? null
    const orderKey = orderKeyBetween(before, after)
    this.db.prepare('UPDATE pins SET order_key = ? WHERE id = ?').run(orderKey, pin.id)
    this.changed(pin.projectId)
    return this.resolve([{ ...pin, orderKey }])[0]
  }

  /** A project's overview pins, for its project file (sidebar pins are the person's). */
  overviewPins(projectId: string): Pin[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM pins WHERE place = 'overview' AND project_id = ? ORDER BY order_key"
        )
        .all(projectId) as PinRow[]
    ).map(toPin)
  }

  /**
   * Writes overview pins for a project being created from its project file,
   * with targets already mapped to the new ids. Pins whose target did not come
   * across are left out.
   */
  importOverviewPins(projectId: string, entries: { kind: PinKind; targetId: string }[]): number {
    let added = 0
    let last = this.lastKey('overview', projectId)
    for (const entry of entries) {
      if (!isPinKind(entry.kind) || typeof entry.targetId !== 'string') continue
      try {
        if (this.targetProject(entry.kind, entry.targetId, projectId) !== projectId) continue
      } catch {
        continue
      }
      const orderKey = orderKeyBetween(last, null)
      const result = this.db
        .prepare(
          `INSERT OR IGNORE INTO pins (id, place, project_id, kind, target_id, order_key, created_at)
           VALUES (?, 'overview', ?, ?, ?, ?, ?)`
        )
        .run(uuidv4(), projectId, entry.kind, entry.targetId, orderKey, Date.now())
      if (result.changes > 0) {
        last = orderKey
        added++
      }
    }
    return added
  }

  /** The pins with their targets' current titles, in one query per kind. */
  resolve(pins: Pin[]): PinView[] {
    const found = new Map<string, TargetRow>()
    const byKind = new Map<Exclude<PinKind, 'project-view'>, string[]>()
    for (const pin of pins) {
      if (pin.kind === 'project-view') continue
      byKind.set(pin.kind, [...(byKind.get(pin.kind) ?? []), pin.targetId])
    }
    for (const [kind, ids] of byKind) {
      const unique = [...new Set(ids)]
      const rows = this.db
        .prepare(TARGETS[kind](unique.map(() => '?').join(', ')))
        .all(...unique) as TargetRow[]
      for (const row of rows) found.set(`${kind}:${row.id}`, row)
    }
    return pins.map((pin) => {
      if (pin.kind === 'project-view') {
        return { ...pin, exists: PROJECT_VIEW_ID.test(pin.targetId), title: null, archived: false }
      }
      const row = found.get(`${pin.kind}:${pin.targetId}`)
      // A target must still be in the pin's project: a pin cannot borrow another project's item.
      if (!row || row.project_id !== pin.projectId)
        return { ...pin, exists: false, title: null, archived: false }
      return {
        ...pin,
        exists: true,
        title: row.title,
        archived: Boolean(row.archived),
        ...(row.status ? { status: row.status } : {}),
        ...(row.library_kind ? { libraryKind: row.library_kind, url: row.url ?? null } : {}),
        ...(row.view_type ? { viewType: row.view_type } : {})
      }
    })
  }

  /** The project a target belongs to, checked: it exists and Nexus knows its project. */
  private targetProject(kind: PinKind, targetId: string, projectId?: string): string {
    if (kind === 'project-view') {
      if (!PROJECT_VIEW_ID.test(targetId)) throw new Refusal('Unknown project view')
      return this.requireProject(projectId)
    }
    const row = this.db.prepare(TARGETS[kind]('?')).get(targetId) as TargetRow | undefined
    if (!row || !this.getProjectIds().includes(row.project_id))
      throw new Refusal(`${KIND_NAMES[kind]} not found`)
    if (projectId !== undefined && projectId !== row.project_id)
      throw new Refusal(`${KIND_NAMES[kind]} not found`)
    return row.project_id
  }

  private checkRoom(place: PinPlace): void {
    if (place !== 'sidebar') return
    const known = this.getProjectIds()
    if (known.length === 0) return
    const { n } = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM pins WHERE place = 'sidebar'
         AND project_id IN (${known.map(() => '?').join(', ')})`
      )
      .get(...known) as { n: number }
    if (n >= PIN_SIDEBAR_MAX)
      throw new Refusal(
        `The sidebar holds at most ${PIN_SIDEBAR_MAX} pins. Unpin one to make room.`
      )
  }

  /** The pins sharing a pin's order: every sidebar pin, or the project's overview pins. */
  private siblings(pin: Pin): PinRow[] {
    return pin.place === 'sidebar'
      ? (this.db
          .prepare("SELECT * FROM pins WHERE place = 'sidebar' ORDER BY order_key")
          .all() as PinRow[])
      : (this.db
          .prepare(
            "SELECT * FROM pins WHERE place = 'overview' AND project_id = ? ORDER BY order_key"
          )
          .all(pin.projectId) as PinRow[])
  }

  private lastKey(place: PinPlace, projectId: string): string | null {
    const row = (
      place === 'sidebar'
        ? this.db.prepare("SELECT MAX(order_key) AS k FROM pins WHERE place = 'sidebar'").get()
        : this.db
            .prepare(
              "SELECT MAX(order_key) AS k FROM pins WHERE place = 'overview' AND project_id = ?"
            )
            .get(projectId)
    ) as { k: string | null }
    return row.k
  }

  private parsePlace(value: unknown): PinPlace {
    if (!isPinPlace(value))
      throw new Refusal(`A pin's place must be one of: ${PIN_PLACES.join(', ')}`)
    return value
  }

  private requireProject(projectId: unknown): string {
    if (typeof projectId !== 'string' || !this.getProjectIds().includes(projectId))
      throw new Refusal('Project not found')
    return projectId
  }

  private insert(pin: Pin): void {
    this.db
      .prepare(
        `INSERT INTO pins (id, place, project_id, kind, target_id, order_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(pin.id, pin.place, pin.projectId, pin.kind, pin.targetId, pin.orderKey, pin.createdAt)
  }
}

const KIND_NAMES: Record<PinKind, string> = {
  task: 'Task',
  milestone: 'Milestone',
  decision: 'Decision',
  library: 'Library item',
  'saved-view': 'Saved view',
  'project-view': 'Project view'
}

function toPin(row: PinRow): Pin {
  return {
    id: row.id,
    place: row.place,
    projectId: row.project_id,
    kind: row.kind,
    targetId: row.target_id,
    orderKey: row.order_key,
    createdAt: row.created_at
  }
}
