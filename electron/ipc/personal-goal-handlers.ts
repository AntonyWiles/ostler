import { IPC_CHANNELS } from '@shared/ostler-api'
import type {
  CreatePersonalGoalInput,
  DeletedPersonalGoal,
  GoalCheckInInput,
  PersonalGoalCheckIn,
  UpdatePersonalGoalInput,
  WatchedProject
} from '@shared/ostler-api'
import type { PlanningService } from '../services/planning-service'
import { handleIpc } from './handle-ipc'

/**
 * Goals of one's own (N5.6b): the Goals view and a project goal's Counts
 * towards… write as Me through the one service the automation API uses.
 * A project goal's id is checked there; its project must be one Ostler knows
 * and has on to change its link.
 */
export function registerPersonalGoalHandlers({
  planningService,
  getProject,
  getProjectIds
}: {
  planningService: PlanningService
  getProject(projectId: string): WatchedProject
  /** The projects that are on: the Add a project goal picker offers their goals only. */
  getProjectIds(): string[]
}): void {
  const goals = planningService.personalGoals
  handleIpc(IPC_CHANNELS.LIST_PERSONAL_GOALS, async () => goals.list())
  handleIpc(IPC_CHANNELS.CREATE_PERSONAL_GOAL, async (_event, input: CreatePersonalGoalInput) =>
    goals.create(input)
  )
  handleIpc(
    IPC_CHANNELS.UPDATE_PERSONAL_GOAL,
    async (_event, id: string, input: UpdatePersonalGoalInput) => goals.update(id, input)
  )
  handleIpc(IPC_CHANNELS.DELETE_PERSONAL_GOAL, async (_event, id: string) => goals.delete(id))
  handleIpc(IPC_CHANNELS.RESTORE_PERSONAL_GOAL, async (_event, deleted: DeletedPersonalGoal) =>
    goals.restore(deleted)
  )
  handleIpc(
    IPC_CHANNELS.RECORD_PERSONAL_GOAL_CHECK_IN,
    async (_event, id: string, input: GoalCheckInInput) =>
      goals.recordCheckIn(id, input, planningService.humanActor())
  )
  handleIpc(IPC_CHANNELS.DELETE_PERSONAL_GOAL_CHECK_IN, async (_event, id: string, date: string) =>
    goals.deleteCheckIn(id, date)
  )
  handleIpc(
    IPC_CHANNELS.RESTORE_PERSONAL_GOAL_CHECK_IN,
    async (_event, id: string, checkIn: PersonalGoalCheckIn) =>
      goals.restoreCheckIn(id, checkIn, planningService.humanActor())
  )
  handleIpc(
    IPC_CHANNELS.SET_GOAL_COUNTS_TOWARDS,
    async (_event, goalId: string, personalGoalId: string | null) => {
      getProject(planningService.getGoal(String(goalId)).projectId)
      return goals.setCountsTowards(goalId, personalGoalId)
    }
  )
  handleIpc(IPC_CHANNELS.LIST_GOALS_COUNTS_TOWARDS, async (_event, projectId: string) =>
    goals.countsTowardsForProject(getProject(projectId).id)
  )
  handleIpc(IPC_CHANNELS.LIST_LINKABLE_PROJECT_GOALS, async () => {
    const on = new Set(getProjectIds())
    return goals.linkableProjectGoals().filter((goal) => on.has(goal.projectId))
  })
}
