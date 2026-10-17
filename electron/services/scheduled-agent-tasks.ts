import type {
  HarnessTask,
  PlanningActor,
  PlanningScheduledQueueOutcome,
  PlanningWorkItem,
  WatchedProject
} from '@shared/nexus-api'
import { todayIsoDate } from '@shared/dates'
import { projectFolder } from '@shared/project-folder'
import type { PlanningService } from './planning-service'

/** How the hourly check is named in an occurrence's activity when it moves it to Ready. */
const SCHEDULE_ACTOR: PlanningActor = { kind: 'system' }

export interface ScheduledQueueDeps {
  planning: PlanningService
  getProjects(): WatchedProject[]
  /** `features.agents`: Settings › Agents is on. */
  agentsOn(): boolean
  /** The tasks in a project's agent queue, to see whether one is already queued or running. */
  queuedTasks(project: WatchedProject): HarnessTask[]
  /**
   * Queues the work item on the one queue path, as the Board does, marked
   * as queued by its schedule. Throws with the reason when it cannot.
   */
  queue(project: WatchedProject, workItemId: string): void
  now?(): number
}

export interface ScheduledQueueResult {
  workItemId: string
  projectId: string
  outcome: PlanningScheduledQueueOutcome
}

/**
 * Scheduled agent tasks (N9.7, N65): on start and with every hourly check,
 * each open occurrence of a repeat that goes to agents, whose start date (or
 * due date) is today or earlier, is queued for agents once, through the same
 * path as queuing from the Board. The outcome is recorded on the occurrence
 * in the database, so a restart or days missed while Nexus was closed catch
 * it up once and never queue it twice. When it cannot be queued (agents off,
 * no linked folder, already queued or running, or refused) the occurrence
 * stays an ordinary task the person can queue, and the Inbox says why.
 * Whether queued work starts by itself is the project's auto-dispatch.
 */
export function queueDueScheduledTasks(
  deps: ScheduledQueueDeps,
  today: string = todayIsoDate()
): ScheduledQueueResult[] {
  const projects = deps.getProjects().filter((project) => project.enabled)
  if (projects.length === 0) return []
  const byId = new Map(projects.map((project) => [project.id, project]))
  const now = deps.now ?? Date.now
  const results: ScheduledQueueResult[] = []
  for (const item of deps.planning.dueScheduledOccurrences([...byId.keys()], today)) {
    const project = byId.get(item.projectId)
    if (!project) continue
    try {
      const { outcome, note } = queueOne(deps, project, item)
      if (deps.planning.recordScheduledQueue(item.id, outcome, now(), note))
        results.push({ workItemId: item.id, projectId: project.id, outcome })
    } catch (error) {
      console.error(`Queuing scheduled task ${item.id} failed:`, error)
    }
  }
  return results
}

function queueOne(
  deps: ScheduledQueueDeps,
  project: WatchedProject,
  item: PlanningWorkItem
): { outcome: PlanningScheduledQueueOutcome; note: string | null } {
  if (!deps.agentsOn()) return { outcome: 'agentsOff', note: null }
  if (projectFolder(project) === null) return { outcome: 'noFolder', note: null }
  if (item.linkedHarnessTaskId) {
    const task = deps
      .queuedTasks(project)
      .find((candidate) => candidate.id === item.linkedHarnessTaskId)
    if (task && (task.status === 'pending' || task.status === 'claimed'))
      return { outcome: 'alreadyQueued', note: null }
  }
  try {
    // A new occurrence waits in Backlog; only Ready work can be queued.
    if (item.status === 'backlog')
      deps.planning.updateWorkItem(item.id, { status: 'ready' }, SCHEDULE_ACTOR)
    deps.queue(project, item.id)
    return { outcome: 'queued', note: null }
  } catch (error) {
    return { outcome: 'refused', note: error instanceof Error ? error.message : String(error) }
  }
}
