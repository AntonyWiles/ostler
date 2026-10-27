/**
 * Nested projects (MOP-32): a project can sit inside another, one level deep.
 * A sub-project names its parent with `WatchedProject.parentProjectId`; it is
 * still a project of its own, with its own tasks and settings. A project that
 * holds others cannot itself go inside one, so the tree never gets deeper
 * than a parent and its sub-projects.
 *
 * A sub-project is shown in its parent's area, right after its parent
 * (`groupProjectsByArea` uses `nestProjects`), so the sidebar, Home and every
 * project picker agree. Its own `areaId` is kept but not used while it is
 * nested, and comes back if it is moved out.
 */

type Nestable = { id: string; parentProjectId?: string | null }

/** The project's parent among `projects`, or null when it has none there. */
export function parentOf<T extends Nestable>(project: T, projects: readonly T[]): T | null {
  if (!project.parentProjectId || project.parentProjectId === project.id) return null
  const parent = projects.find((candidate) => candidate.id === project.parentProjectId)
  // A parent that is itself nested breaks the one-level rule: read as none.
  return parent && !parent.parentProjectId ? parent : null
}

/** The projects inside `project`, in the order they came in. */
export function childrenOf<T extends Nestable>(project: T, projects: readonly T[]): T[] {
  return projects.filter((candidate) => parentOf(candidate, projects)?.id === project.id)
}

/**
 * The parent `projectId` may be given: null (or '') to take it out, else a
 * project that exists, is not this one, is not inside another, and only if
 * this project holds none of its own. Throws with the reason otherwise.
 */
export function checkParentProject<T extends Nestable>(
  projects: readonly T[],
  projectId: string,
  parentId: unknown
): string | null {
  if (parentId === null || parentId === '') return null
  if (typeof parentId !== 'string') throw new Error('A parent project is a project id')
  if (parentId === projectId) throw new Error('A project cannot go inside itself')
  const parent = projects.find((project) => project.id === parentId)
  if (!parent) throw new Error(`Project with ID ${parentId} not found`)
  if (parent.parentProjectId) {
    throw new Error('That project is already inside another; projects nest one level deep')
  }
  if (projects.some((project) => project.parentProjectId === projectId)) {
    throw new Error('A project that holds others cannot go inside another')
  }
  return parentId
}

/** The projects `projectId` may be moved into, in the order they came in. */
export function possibleParents<T extends Nestable>(
  projects: readonly T[],
  projectId: string
): T[] {
  if (projects.some((project) => project.parentProjectId === projectId)) return []
  return projects.filter((project) => project.id !== projectId && !project.parentProjectId)
}

/**
 * The projects in order with each sub-project moved to just after its
 * parent (sub-projects keep their order among themselves), and its depth:
 * 0 for a top-level project, 1 for one inside another. A project whose parent
 * is not in the list is shown at the top level, where it is.
 */
export function nestProjects<T extends Nestable>(
  projects: readonly T[]
): Array<{ project: T; depth: 0 | 1 }> {
  const nested = new Map<string, T[]>()
  const top: T[] = []
  for (const project of projects) {
    const parent = parentOf(project, projects)
    if (parent) nested.set(parent.id, [...(nested.get(parent.id) ?? []), project])
    else top.push(project)
  }
  return top.flatMap((project) => [
    { project, depth: 0 as const },
    ...(nested.get(project.id) ?? []).map((child) => ({ project: child, depth: 1 as const }))
  ])
}
