import {
  MAX_COLUMN_NAME_LENGTH,
  type PlanningColumnSettings,
  type PlanningWorkItemStatus,
  type UpdatePlanningColumnSettingsInput
} from './ostler-api'
import { Refusal } from './refusal'
import { TASK_STATUSES, TASK_STATUS_LABELS } from './task-labels'

/*
 * A project's Board columns (R2.4, D34). The six statuses stay fixed; a
 * project renames columns (display only) and hides Ready, Blocked or In
 * review. Main applies the refusals (planning-columns.ts); these are the
 * pure rules every surface shares. Labels come from `taskStatusLabel`.
 */

/** The columns a project may hide. Backlog, In progress and Done always show. */
export const HIDEABLE_STATUSES: readonly PlanningWorkItemStatus[] = ['ready', 'blocked', 'review']

/** The columns agents use: shown while agents are on and the project has a folder. */
export const AGENT_STATUSES: readonly PlanningWorkItemStatus[] = ['ready', 'review']

/** The standard columns: no names, nothing hidden. */
export const STANDARD_COLUMNS: PlanningColumnSettings = Object.freeze({
  names: Object.freeze({}),
  hidden: Object.freeze([]) as unknown as PlanningWorkItemStatus[]
})

export function isStatusHidden(
  status: PlanningWorkItemStatus,
  columns?: Pick<PlanningColumnSettings, 'hidden'> | null
): boolean {
  return columns?.hidden.includes(status) ?? false
}

/**
 * The statuses a project shows, in Board order, for pickers, filters, quick
 * add and the plan grid. `keep` stays even when hidden (a task's own status),
 * so a picker never loses the value it shows.
 */
export function visibleStatuses(
  columns?: Pick<PlanningColumnSettings, 'hidden'> | null,
  keep?: PlanningWorkItemStatus | null
): PlanningWorkItemStatus[] {
  return TASK_STATUSES.filter((status) => status === keep || !isStatusHidden(status, columns))
}

/**
 * Settings checked and tidied: names trimmed (blank goes), hidden kept to
 * the hideable statuses in Board order. Refuses a name that is too long or
 * a status that cannot hide.
 */
export function applyColumnChange(
  current: PlanningColumnSettings,
  change: UpdatePlanningColumnSettingsInput
): PlanningColumnSettings {
  if (!change || typeof change !== 'object') throw new Refusal('Column settings must be an object')
  const names: Partial<Record<PlanningWorkItemStatus, string>> = { ...current.names }
  if (change.names !== undefined) {
    if (!change.names || typeof change.names !== 'object' || Array.isArray(change.names))
      throw new Refusal('names must be an object of status: name')
    for (const [key, value] of Object.entries(change.names)) {
      const status = key as PlanningWorkItemStatus
      if (!TASK_STATUSES.includes(status)) throw new Refusal(`Unknown status: ${key}`)
      if (value !== null && typeof value !== 'string')
        throw new Refusal(`The name for ${key} must be text, or null for the standard word`)
      const name = (value ?? '').replace(/\s+/g, ' ').trim()
      if (name.length > MAX_COLUMN_NAME_LENGTH)
        throw new Refusal(`A column name can be up to ${MAX_COLUMN_NAME_LENGTH} characters`)
      if (name && name !== TASK_STATUS_LABELS[status]) names[status] = name
      else delete names[status]
    }
  }
  let hidden = current.hidden
  if (change.hidden !== undefined) {
    if (!Array.isArray(change.hidden)) throw new Refusal('hidden must be a list of statuses')
    for (const status of change.hidden) {
      if (!HIDEABLE_STATUSES.includes(status))
        throw new Refusal(
          `Only ready, blocked and review can be hidden; ${String(status)} always shows`
        )
    }
    hidden = TASK_STATUSES.filter((status) => change.hidden!.includes(status))
  }
  return { names, hidden }
}

/**
 * The status a word names, for import: the project's own column name, the
 * standard word or the status id, ignoring case. Null when none matches.
 */
export function statusFromColumnWord(
  word: string,
  columns?: Pick<PlanningColumnSettings, 'names'> | null
): PlanningWorkItemStatus | null {
  const text = word.trim().toLowerCase()
  if (!text) return null
  for (const status of TASK_STATUSES)
    if (columns?.names[status]?.trim().toLowerCase() === text) return status
  for (const status of TASK_STATUSES)
    if (status === text || TASK_STATUS_LABELS[status].toLowerCase() === text) return status
  return null
}

/** Ready and In review stay while agents are on and the project has a folder (D34). */
export function agentColumnsLocked(agentsOn: boolean, hasFolder: boolean): boolean {
  return agentsOn && hasFolder
}
