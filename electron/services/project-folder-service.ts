import type { HarnessProjectState, WatchedProject } from '@shared/nexus-api'
import { projectFolder } from '@shared/project-folder'
import { pathsEqual } from '../paths'

export interface ProjectFolderDependencies {
  getProject(projectId: string): WatchedProject
  validateProjectFolder(folderPath: string, forProjectId: string): string
  setProjectFolder(projectId: string, folder: string | null): WatchedProject
  harness: {
    getState(project: WatchedProject): HarnessProjectState
    agentHistory(projectId: string): { exists: boolean; folder: string | null }
    rememberAgentHistoryFolder(project: WatchedProject): void
  }
  runtime: {
    start(project: WatchedProject): void
    stop(projectId: string): void
  }
}

/**
 * Links and unlinks a project's folder (D4), the one place the rules that
 * protect agent work are enforced, for the desktop UI and the automation API
 * alike. Linking writes nothing into the folder.
 */
export class ProjectFolderService {
  constructor(private readonly dependencies: ProjectFolderDependencies) {}

  link(projectId: string, folderPath: string): WatchedProject {
    const { getProject, validateProjectFolder, setProjectFolder, harness, runtime } =
      this.dependencies
    const project = getProject(projectId)
    if (projectFolder(project) !== null) {
      throw new Error(
        `"${project.name}" already has a folder linked. Unlink it first, then link the new one.`
      )
    }
    const folder = validateProjectFolder(folderPath, projectId)

    // Agent history (the control repository, branches and sessions under the
    // data folder) was cloned from one folder. Pointing it at another would
    // mix two repositories' work, so only that same folder may come back.
    const history = harness.agentHistory(projectId)
    if (history.exists && (history.folder === null || !pathsEqual(history.folder, folder))) {
      throw new Error(
        `"${project.name}" has agent history from ${history.folder ?? 'another folder'}, ` +
          'so it can only be linked to that folder again. To use a different folder, remove ' +
          'the project (Settings › Projects › Remove, which can archive its records first) and ' +
          'create a new one.'
      )
    }

    const linked = setProjectFolder(projectId, folder)
    runtime.stop(projectId)
    runtime.start(linked)
    return linked
  }

  unlink(projectId: string): WatchedProject {
    const { getProject, setProjectFolder, harness, runtime } = this.dependencies
    const project = getProject(projectId)
    if (projectFolder(project) === null) return project

    const openWork = describeOpenAgentWork(harness.getState(project))
    if (openWork) {
      throw new Error(
        `Finish the agent work first: ${openWork}. Cancel the queued runs, and stop, accept ` +
          'or discard the others, then unlink the folder.'
      )
    }

    harness.rememberAgentHistoryFolder(project)
    runtime.stop(projectId)
    return setProjectFolder(projectId, null)
  }
}

/** "2 agent runs queued, 1 agent run in progress", or null when no agent work is open. */
export function describeOpenAgentWork(state: HarnessProjectState): string | null {
  const queued = state.taskQueue.filter(
    (task) => task.status === 'pending' || task.status === 'claimed'
  ).length
  const open = state.activeSessions.length
  const review = state.reviewSessions.length
  const parts = [
    count(queued, 'agent run queued', 'agent runs queued'),
    count(open, 'agent run in progress', 'agent runs in progress'),
    count(review, 'agent run waiting for review', 'agent runs waiting for review')
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(', ') : null
}

function count(value: number, singular: string, plural = `${singular}s`): string | null {
  if (value === 0) return null
  return `${value} ${value === 1 ? singular : plural}`
}
