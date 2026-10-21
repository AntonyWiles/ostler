import type Database from 'better-sqlite3'
import type {
  PlanningColumnSettings,
  PlanningWorkItemStatus,
  UpdatePlanningColumnSettingsInput
} from '@shared/ostler-api'
import { AGENT_STATUSES, applyColumnChange, HIDEABLE_STATUSES } from '@shared/board-columns'
import { TASK_STATUSES, taskStatusLabel } from '@shared/task-labels'
import { Refusal } from '@shared/refusal'
import { t } from '@shared/i18n'

interface ColumnRow {
  project_id: string
  status: PlanningWorkItemStatus
  name: string
  hidden: number
}

/** Whether Ready and In review must stay: agents are on and the project has a folder (D34). */
export interface ColumnRules {
  agentsLocked: boolean
}

/**
 * A project's Board columns (R2.4, D34): its own names and hidden columns,
 * one row per project and status beside the WIP limits. Every surface (the
 * app, the automation API, project files) changes them here, so the
 * refusals are the same everywhere: a column holding live tasks cannot
 * hide, and Ready and In review cannot hide while agents need them.
 */
export class PlanningColumns {
  constructor(
    private readonly db: Database.Database,
    private readonly projectIds: () => string[],
    private readonly changedAny: (projectId: string) => void
  ) {}

  private listener: ((projectId: string) => void) | null = null

  /** Called after a project's columns change, from any surface. */
  setChangedListener(listener: ((projectId: string) => void) | null): void {
    this.listener = listener
  }

  private changed(projectId: string): void {
    this.changedAny(projectId)
    try {
      this.listener?.(projectId)
    } catch (error) {
      console.error('Column settings change listener failed:', error)
    }
  }

  get(projectId: string): PlanningColumnSettings {
    if (!this.projectIds().includes(projectId)) throw new Refusal('Project not found')
    return this.read(projectId)
  }

  /** Every project's settings that differ from the standard ones, in one query. */
  all(): Record<string, PlanningColumnSettings> {
    const known = new Set(this.projectIds())
    const rows = this.db
      .prepare('SELECT project_id, status, name, hidden FROM planning_column_settings')
      .all() as ColumnRow[]
    const result: Record<string, PlanningColumnSettings> = {}
    for (const row of rows) {
      if (!known.has(row.project_id)) continue
      result[row.project_id] ??= { names: {}, hidden: [] }
      addRow(result[row.project_id], row)
    }
    for (const settings of Object.values(result)) sortHidden(settings)
    return result
  }

  /** A person's or the API's change, with D34's refusals. */
  update(
    projectId: string,
    change: UpdatePlanningColumnSettingsInput,
    rules: ColumnRules
  ): PlanningColumnSettings {
    const current = this.get(projectId)
    const next = applyColumnChange(current, change)
    for (const status of next.hidden) {
      if (current.hidden.includes(status)) continue
      if (rules.agentsLocked && AGENT_STATUSES.includes(status))
        throw new Refusal(
          t('errors:planningService.columnNeededByAgents', {
            column: taskStatusLabel(status, current)
          })
        )
      const count = this.liveTaskCount(projectId, status)
      if (count > 0)
        throw new Refusal(
          t('errors:planningService.columnHasTasks', {
            column: taskStatusLabel(status, current),
            count
          })
        )
    }
    this.write(projectId, next)
    return next
  }

  /**
   * Settings from a project file or template: names as given, and each
   * hidden column only where it could be hidden now (no live tasks in it,
   * not needed by agents). Never refuses, so a file always imports.
   */
  adopt(
    projectId: string,
    settings: UpdatePlanningColumnSettingsInput,
    rules: ColumnRules
  ): PlanningColumnSettings {
    const wanted = applyColumnChange({ names: {}, hidden: [] }, settings)
    const hidden = wanted.hidden.filter(
      (status) =>
        !(rules.agentsLocked && AGENT_STATUSES.includes(status)) &&
        this.liveTaskCount(projectId, status) === 0
    )
    const next = { names: wanted.names, hidden }
    this.write(projectId, next)
    return next
  }

  /**
   * Shows Ready and In review again where they are hidden: agents were
   * turned on, or a folder was linked while they are on. Returns the
   * statuses it showed.
   */
  showAgentColumns(projectId: string): PlanningWorkItemStatus[] {
    const current = this.read(projectId)
    const shown = current.hidden.filter((status) => AGENT_STATUSES.includes(status))
    if (shown.length === 0) return []
    this.write(projectId, {
      names: current.names,
      hidden: current.hidden.filter((status) => !shown.includes(status))
    })
    return shown
  }

  /** A project's settings, unchecked: for readers inside the planning service. */
  read(projectId: string): PlanningColumnSettings {
    const rows = this.db
      .prepare(
        'SELECT project_id, status, name, hidden FROM planning_column_settings WHERE project_id = ?'
      )
      .all(projectId) as ColumnRow[]
    const settings: PlanningColumnSettings = { names: {}, hidden: [] }
    for (const row of rows) addRow(settings, row)
    return sortHidden(settings)
  }

  private write(projectId: string, settings: PlanningColumnSettings): void {
    const now = Date.now()
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM planning_column_settings WHERE project_id = ?').run(projectId)
      const insert = this.db.prepare(
        'INSERT INTO planning_column_settings (project_id, status, name, hidden, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
      for (const status of TASK_STATUSES) {
        const name = settings.names[status] ?? ''
        const hidden = settings.hidden.includes(status)
        if (name || hidden) insert.run(projectId, status, name, hidden ? 1 : 0, now)
      }
    })()
    this.changed(projectId)
  }

  /** Live tasks: neither archived nor in the recycle bin. */
  private liveTaskCount(projectId: string, status: PlanningWorkItemStatus): number {
    return (
      this.db
        .prepare(
          'SELECT COUNT(*) AS count FROM planning_work_items WHERE project_id = ? AND status = ? AND archived_at IS NULL AND deleted_at IS NULL'
        )
        .get(projectId, status) as { count: number }
    ).count
  }
}

function addRow(settings: PlanningColumnSettings, row: ColumnRow): void {
  if (!TASK_STATUSES.includes(row.status)) return
  if (row.name) settings.names[row.status] = row.name
  if (row.hidden && HIDEABLE_STATUSES.includes(row.status)) settings.hidden.push(row.status)
}

function sortHidden(settings: PlanningColumnSettings): PlanningColumnSettings {
  settings.hidden = TASK_STATUSES.filter((status) => settings.hidden.includes(status))
  return settings
}
