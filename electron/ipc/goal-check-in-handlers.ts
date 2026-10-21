import { IPC_CHANNELS } from '@shared/ostler-api'
import type { GoalCheckIn, GoalCheckInInput, WatchedProject } from '@shared/ostler-api'
import type { PlanningService } from '../services/planning-service'
import { handleIpc } from './handle-ipc'

/**
 * Goals' check-ins (N5.6a): the desktop app records, removes and puts back
 * as Me through the one service the automation API uses. Each goal id is
 * checked there; its project must be one Ostler knows and has on.
 */
export function registerGoalCheckInHandlers({
  planningService,
  getProject,
  getProjectIds
}: {
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  /** The projects Home shows: every one that is on. */
  getProjectIds(): string[]
}): void {
  const checkIns = planningService.goalCheckIns
  const own = (goalId: unknown) => {
    const goal = planningService.getGoal(String(goalId))
    getProject(goal.projectId)
    return goal.id
  }
  handleIpc(IPC_CHANNELS.LIST_GOAL_CHECK_INS, async (_event, projectId: string) =>
    checkIns.listForProject(getProject(projectId).id)
  )
  handleIpc(IPC_CHANNELS.GOAL_GLANCES, async () => planningService.goalGlances(getProjectIds()))
  handleIpc(
    IPC_CHANNELS.RECORD_GOAL_CHECK_IN,
    async (_event, goalId: string, input: GoalCheckInInput) =>
      checkIns.record(own(goalId), input, planningService.humanActor())
  )
  handleIpc(IPC_CHANNELS.DELETE_GOAL_CHECK_IN, async (_event, goalId: string, date: string) =>
    checkIns.delete(own(goalId), date)
  )
  handleIpc(
    IPC_CHANNELS.RESTORE_GOAL_CHECK_IN,
    async (_event, goalId: string, checkIn: GoalCheckIn) =>
      checkIns.restore(own(goalId), checkIn, planningService.humanActor())
  )
}
