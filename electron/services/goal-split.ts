import type {
  CreatePlanningMilestoneInput,
  CreatePlanningWorkItemInput,
  PlanningActor
} from '@shared/nexus-api'
import {
  isRef,
  packageCreationOrder,
  validateTaskRefs,
  type RefTask
} from '@shared/project-package'
import type { PlanningService } from './planning-service'

/** One answer per split item, in the order they were sent. */
export type SplitResult =
  { index: number; ok: true; value: unknown } | { index: number; ok: false; error: string }

const REF_FIELDS = ['ref', 'milestoneRef', 'parentRef', 'dependencyRefs'] as const

/** A split item as the planning service takes it: its refs dropped. */
function withoutRefs(item: Record<string, unknown>): Record<string, unknown> {
  const definition = { ...item }
  for (const field of REF_FIELDS) delete definition[field]
  return definition
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

/**
 * A work item reaches its goal only through a milestone, so splitting a goal
 * straight into work items used to produce items with no link back to the
 * goal that created them -- invisible in that goal's rollup. Default to the
 * goal's sole milestone when the caller named none and exactly one exists;
 * otherwise say what is needed rather than silently orphaning the item.
 */
function linkToGoalMilestone(
  service: PlanningService,
  projectId: string,
  goalId: string,
  definition: Record<string, unknown>
): void {
  if (definition.milestoneId !== undefined) return
  const goalMilestones = service
    .listMilestones(projectId)
    .filter((milestone) => milestone.goalId === goalId)
  if (goalMilestones.length === 1) definition.milestoneId = goalMilestones[0].id
  else if (goalMilestones.length > 1) {
    throw new Error(
      `This goal has ${goalMilestones.length} milestones; set milestoneId so the work item is linked to one of them`
    )
  }
}

function createMilestone(
  service: PlanningService,
  projectId: string,
  goalId: string,
  definition: Record<string, unknown>
) {
  return service.createMilestone(projectId, {
    ...definition,
    goalId
  } as unknown as CreatePlanningMilestoneInput)
}

function createWorkItem(
  service: PlanningService,
  projectId: string,
  goalId: string,
  definition: Record<string, unknown>,
  actor: PlanningActor
) {
  linkToGoalMilestone(service, projectId, goalId, definition)
  return service.createWorkItem(
    projectId,
    definition as unknown as CreatePlanningWorkItemInput,
    actor,
    'human'
  )
}

/**
 * `POST /goals/:goalId/split`. A batch whose items carry refs is one
 * transaction (`splitWithRefs`); one without keeps its per-item results, so
 * the valid items are kept when another fails.
 */
export function splitGoal(
  service: PlanningService,
  projectId: string,
  goalId: string,
  body: Record<string, unknown>,
  actor: PlanningActor
): SplitResult[] {
  const goal = service.getGoal(goalId)
  if (goal.projectId !== projectId) throw new Error('Planning goal belongs to another project')
  if (!Array.isArray(body.items)) throw new Error('Split items must be an array')
  const items = body.items.map(asRecord)
  if (items.some((item) => REF_FIELDS.some((field) => item[field] !== undefined))) {
    return splitWithRefs(service, projectId, goalId, items, actor)
  }
  return items.map((definition, index): SplitResult => {
    try {
      if (definition.type === 'milestone') {
        return { index, ok: true, value: createMilestone(service, projectId, goalId, definition) }
      }
      if (definition.type === 'work-item') {
        const value = createWorkItem(service, projectId, goalId, { ...definition }, actor)
        return { index, ok: true, value }
      }
      throw new Error('Split item type must be "milestone" or "work-item"')
    } catch (error) {
      return { index, ok: false, error: error instanceof Error ? error.message : 'Invalid item' }
    }
  })
}

interface RefItem extends RefTask {
  index: number
}

/**
 * A split batch described by refs: a milestone or work item may carry `ref`,
 * and a work item may name a milestone by `milestoneRef`, its parent by
 * `parentRef` and the work items it depends on by `dependencyRefs`. The refs
 * are checked by the project package's resolver, so there is one
 * implementation of refs, and everything is created in one transaction:
 * any error refuses the whole batch and creates nothing.
 */
function splitWithRefs(
  service: PlanningService,
  projectId: string,
  goalId: string,
  items: Record<string, unknown>[],
  actor: PlanningActor
): SplitResult[] {
  const seen = new Set<string>()
  const milestoneRefs = new Set<string>()
  const workItems: RefItem[] = []
  items.forEach((item, index) => {
    const path = `items[${index}]`
    if (item.type !== 'milestone' && item.type !== 'work-item') {
      throw new Error(`${path}.type must be "milestone" or "work-item"`)
    }
    if (item.ref !== undefined) {
      if (!isRef(item.ref)) {
        throw new Error(`${path}.ref must be a short reference of letters, digits, - or _`)
      }
      if (seen.has(item.ref)) throw new Error(`${path}.ref '${item.ref}' is used twice`)
      seen.add(item.ref)
    }
    if (item.type === 'milestone') {
      for (const field of ['milestoneRef', 'parentRef', 'dependencyRefs'] as const) {
        if (item[field] !== undefined) throw new Error(`${path}.${field} is only for work items`)
      }
      if (typeof item.ref === 'string') milestoneRefs.add(item.ref)
      return
    }
    const optional = (field: 'milestoneRef' | 'parentRef'): string | null => {
      const value = item[field]
      if (value === undefined || value === null) return null
      if (typeof value !== 'string') throw new Error(`${path}.${field} must be a ref`)
      return value
    }
    if (item.milestoneRef !== undefined && item.milestoneId !== undefined) {
      throw new Error(`${path} names its milestone twice: use milestoneRef or milestoneId`)
    }
    if (item.parentRef !== undefined && item.parentWorkItemId !== undefined) {
      throw new Error(`${path} names its parent twice: use parentRef or parentWorkItemId`)
    }
    const dependencies = item.dependencyRefs ?? []
    if (!Array.isArray(dependencies) || dependencies.some((ref) => typeof ref !== 'string')) {
      throw new Error(`${path}.dependencyRefs must be a list of refs`)
    }
    workItems.push({
      index,
      // A work item without its own ref can name others but cannot be named;
      // `#` keeps its stand-in ref apart from every real one.
      ref: typeof item.ref === 'string' ? item.ref : `#${index}`,
      milestoneRef: optional('milestoneRef'),
      parentRef: optional('parentRef'),
      dependsOnRefs: dependencies as string[]
    })
  })
  // A milestone ref named where a work item is expected (or the reverse)
  // reads as unknown, as it does in a package.
  const checked = validateTaskRefs(workItems, milestoneRefs, {
    pathOf: (position) => `items[${workItems[position].index}]`,
    dependencyField: 'dependencyRefs'
  })
  if (!checked.ok) throw new Error(checked.error)

  return service.runInTransaction(() => {
    const results: SplitResult[] = new Array(items.length)
    const ids = new Map<string, string>()
    const milestoneOf = new Map<string, string | null>()
    const attempt = <T extends { id: string }>(index: number, create: () => T): T => {
      try {
        return create()
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Invalid item'
        throw new Error(`items[${index}]: ${message}. Nothing was created.`)
      }
    }
    items.forEach((item, index) => {
      if (item.type !== 'milestone') return
      const definition = withoutRefs(item)
      const value = attempt(index, () => createMilestone(service, projectId, goalId, definition))
      if (typeof item.ref === 'string') ids.set(item.ref, value.id)
      results[index] = { index, ok: true, value }
    })
    for (const entry of packageCreationOrder(workItems)) {
      const definition = withoutRefs(items[entry.index])
      if (entry.milestoneRef) definition.milestoneId = ids.get(entry.milestoneRef)
      if (entry.parentRef) {
        definition.parentWorkItemId = ids.get(entry.parentRef)
        // A subtask belongs where its parent does, unless it says otherwise.
        if (definition.milestoneId === undefined) {
          definition.milestoneId = milestoneOf.get(entry.parentRef) ?? null
        }
      }
      if (entry.dependsOnRefs.length > 0) {
        const given = Array.isArray(definition.dependencyIds) ? definition.dependencyIds : []
        definition.dependencyIds = [...given, ...entry.dependsOnRefs.map((ref) => ids.get(ref))]
      }
      const value = attempt(entry.index, () =>
        createWorkItem(service, projectId, goalId, definition, actor)
      )
      ids.set(entry.ref, value.id)
      milestoneOf.set(entry.ref, value.milestoneId)
      results[entry.index] = { index: entry.index, ok: true, value }
    }
    return results
  })
}
