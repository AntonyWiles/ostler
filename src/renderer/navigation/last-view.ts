import { isProjectViewId, type ProjectViewId } from './registry'

/**
 * The view each project was last opened on, so a project reopens where it
 * was left. A per-viewer convenience in localStorage, not data: when storage
 * is unavailable a project simply opens on Overview.
 */
const key = (projectId: string) => `nexus.lastView.${projectId}`

export function readLastView(projectId: string): ProjectViewId | null {
  try {
    const stored = localStorage.getItem(key(projectId))
    return isProjectViewId(stored) ? stored : null
  } catch {
    return null
  }
}

export function writeLastView(projectId: string, view: ProjectViewId): void {
  try {
    localStorage.setItem(key(projectId), view)
  } catch {
    // ignore -- see readLastView
  }
}

const LAST_PROJECT_KEY = 'nexus.lastProject'

/** The project open most recently, for "When Nexus starts: the last project". */
export function readLastProject(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY)
  } catch {
    return null
  }
}

export function writeLastProject(projectId: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, projectId)
  } catch {
    // ignore -- see readLastView
  }
}
