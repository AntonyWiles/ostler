import { IPC_CHANNELS } from '@shared/ostler-api'
import type { FollowService } from '../services/follow-service'
import { handleIpc } from './handle-ipc'

export interface FollowHandlerDependencies {
  followService: FollowService
}

/** Following (prompt 15): personal, so nothing here checks a role. */
export function registerFollowHandlers({ followService }: FollowHandlerDependencies) {
  handleIpc(IPC_CHANNELS.GET_TASK_FOLLOW, async (_event, taskId: string) =>
    followService.isFollowing(taskId)
  )
  handleIpc(
    IPC_CHANNELS.SET_TASK_FOLLOW,
    async (_event, projectId: string, taskId: string, following: boolean) => {
      if (following) followService.follow(projectId, taskId)
      else followService.unfollow(projectId, taskId)
      return following
    }
  )
}
