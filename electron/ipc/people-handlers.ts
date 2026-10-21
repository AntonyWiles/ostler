import { IPC_CHANNELS } from '@shared/ostler-api'
import type { CreatePersonInput, Person, UpdatePersonInput } from '@shared/ostler-api'
import type { PeopleService } from '../services/people-service'
import { handleIpc } from './handle-ipc'

export interface PeopleHandlerDependencies {
  peopleService: PeopleService
  /** Pushes ON_PROJECT_STATE_CHANGE with field 'people'. */
  notifyPeopleChanged(): void
}

/**
 * People (P5.1). Global, so no project is resolved; the service validates
 * every id and field, the same as for the automation API.
 */
export function registerPeopleHandlers({
  peopleService,
  notifyPeopleChanged
}: PeopleHandlerDependencies): void {
  const mutating = <TArgs extends unknown[]>(
    channel: string,
    handler: (...args: TArgs) => Person
  ) =>
    handleIpc(channel, async (_event, ...args: TArgs) => {
      const person = handler(...args)
      notifyPeopleChanged()
      return person
    })

  handleIpc(IPC_CHANNELS.GET_PEOPLE, async (_event, options?: { includeArchived?: boolean }) =>
    peopleService.list({ includeArchived: options?.includeArchived === true })
  )
  mutating(IPC_CHANNELS.CREATE_PERSON, (input: CreatePersonInput) => peopleService.create(input))
  mutating(IPC_CHANNELS.UPDATE_PERSON, (personId: string, updates: UpdatePersonInput) =>
    peopleService.update(personId, updates)
  )
  mutating(IPC_CHANNELS.ARCHIVE_PERSON, (personId: string) => peopleService.archive(personId))
  mutating(IPC_CHANNELS.UNARCHIVE_PERSON, (personId: string) => peopleService.unarchive(personId))
  mutating(IPC_CHANNELS.SET_ME, (personId: string) => peopleService.setMe(personId))
}
