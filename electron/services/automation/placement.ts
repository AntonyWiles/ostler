import type { PlanningWorkItem } from '@shared/ostler-api'
import type { PlanningService } from '../planning-service'

/** Where a new task was put, and why, for the created task's answer. */
export interface TaskPlacement {
  /** The input with the workstream (and milestone) it takes from a related task. */
  input: Record<string, unknown>
  /** The task it took its place from (its ID, or its id when it has none). */
  placedFrom: string | null
  /** Said when the project has workstreams and the task is in none. */
  warning: string | null
}

/** The existing tasks a new one names: its parent first, then what it waits on. */
function relatedIds(input: Record<string, unknown>): string[] {
  const ids: string[] = []
  if (typeof input.parentWorkItemId === 'string') ids.push(input.parentWorkItemId)
  if (Array.isArray(input.dependencyLinks)) {
    for (const link of input.dependencyLinks) {
      const id = link && typeof link === 'object' ? (link as { id?: unknown }).id : undefined
      if (typeof id === 'string') ids.push(id)
    }
  }
  if (Array.isArray(input.dependencyIds)) {
    for (const id of input.dependencyIds) if (typeof id === 'string') ids.push(id)
  }
  return ids
}

/**
 * A task created over the API in a project that has workstreams belongs in
 * one. Sent without a workstream, it takes the workstream of the task it is a
 * subtask of or waits on, and that task's milestone too when it names none;
 * with nothing to take it from, it is created where it was asked for and the
 * answer says so, so the caller can place it. A workstream sent explicitly,
 * null included, is always kept.
 */
export function placeNewTask(
  planning: PlanningService,
  projectId: string,
  input: Record<string, unknown>
): TaskPlacement {
  if (Object.hasOwn(input, 'subprojectId')) return { input, placedFrom: null, warning: null }
  const streams = planning.subprojects.list(projectId).filter((stream) => !stream.archivedAt)
  if (streams.length === 0) return { input, placedFrom: null, warning: null }
  for (const id of relatedIds(input)) {
    let related: PlanningWorkItem
    try {
      related = planning.getWorkItem(id)
    } catch {
      continue
    }
    if (related.projectId !== projectId || !related.subprojectId) continue
    const placed: Record<string, unknown> = { ...input, subprojectId: related.subprojectId }
    if (input.milestoneId === undefined && related.milestoneId) {
      placed.milestoneId = related.milestoneId
    }
    return { input: placed, placedFrom: related.key ?? related.id, warning: null }
  }
  const names = streams.map((stream) => stream.name).join(', ')
  return {
    input,
    placedFrom: null,
    warning: `This project has workstreams (${names}) and this task is in none of them. If it belongs in one, set subprojectId (also accepted as workstreamId) with PATCH /work-items/:workItemId; GET /subprojects lists their ids.`
  }
}
