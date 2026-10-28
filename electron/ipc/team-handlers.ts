import { IPC_CHANNELS } from '@shared/ostler-api'
import type { CreateTeamInput, UpdateTeamInput } from '@shared/ostler-api'
import type { TeamService } from '../services/team-service'
import { handleIpc } from './handle-ipc'

export interface TeamHandlerDependencies {
  teamService: TeamService
  /** Pushes ON_PROJECT_STATE_CHANGE with field 'teams'. */
  notifyTeamsChanged(): void
}

/**
 * Teams (team-leaders plan, D1): the person's own groups of people. They grant nothing, so
 * nothing here checks a role; the service validates every id and field.
 */
export function registerTeamHandlers({ teamService, notifyTeamsChanged }: TeamHandlerDependencies) {
  const mutating = <TArgs extends unknown[], TResult>(
    channel: string,
    handler: (...args: TArgs) => TResult
  ) =>
    handleIpc(channel, async (_event, ...args: TArgs) => {
      const result = handler(...args)
      notifyTeamsChanged()
      return result
    })

  handleIpc(IPC_CHANNELS.LIST_TEAMS, async (_event, options?: { includeArchived?: boolean }) =>
    teamService.list({ includeArchived: options?.includeArchived === true })
  )
  mutating(IPC_CHANNELS.CREATE_TEAM, (input: CreateTeamInput) => teamService.create(input))
  mutating(IPC_CHANNELS.UPDATE_TEAM, (teamId: string, updates: UpdateTeamInput) =>
    teamService.update(teamId, updates)
  )
  mutating(IPC_CHANNELS.SET_TEAM_MEMBERS, (teamId: string, personIds: string[]) =>
    teamService.setMembers(teamId, personIds)
  )
  mutating(IPC_CHANNELS.ARCHIVE_TEAM, (teamId: string) => teamService.archive(teamId))
  mutating(IPC_CHANNELS.RESTORE_TEAM, (teamId: string) => teamService.restore(teamId))
  mutating(IPC_CHANNELS.DELETE_TEAM, (teamId: string) => teamService.delete(teamId))
}
