import { IPC_CHANNELS } from '@shared/nexus-api'
import type { AskNexusProgress, AskTurn, NexusConfig } from '@shared/nexus-api'
import { Refusal } from '@shared/refusal'
import type { PlanningService } from '../services/planning-service'
import type { LibraryAiReader } from '../services/library-ai-parts'
import type { PeopleService } from '../services/people-service'
import { ASK_QUESTION_MAX_CHARS, AskNexusService } from '../services/ask-nexus-service'
import { projectFolderRef } from '../services/project-files'
import { handleIpc } from './handle-ipc'

export interface AskNexusHandlerDependencies {
  getConfig(): NexusConfig
  planningService: PlanningService
  libraryService: Pick<LibraryAiReader, 'aiVisibleItem'>
  peopleService: Pick<PeopleService, 'get'>
  sendToRenderer(channel: string, payload: unknown): void
}

/** The most earlier turns accepted from the renderer; the service sends fewer (`boundAskHistory`). */
const MAX_EARLIER_TURNS = 50

/** A follow-up's earlier turns, checked: strings only, a bounded list. */
function earlierTurns(options: unknown): AskTurn[] {
  if (!options || typeof options !== 'object') return []
  const earlier = (options as { earlier?: unknown }).earlier
  if (earlier === undefined) return []
  if (!Array.isArray(earlier) || earlier.length > MAX_EARLIER_TURNS)
    throw new Refusal('Invalid conversation')
  return earlier.map((turn: unknown) => {
    const { question, answer } = (turn ?? {}) as { question?: unknown; answer?: unknown }
    if (typeof question !== 'string' || typeof answer !== 'string')
      throw new Refusal('Invalid conversation')
    return { question: question.slice(0, ASK_QUESTION_MAX_CHARS), answer }
  })
}

/** An ask's id: the renderer makes it, so it is checked like any id. */
const ASK_ID = /^[\w-]{1,80}$/

/**
 * Ask Nexus (N8.3a). Nexus AI only answers here: it reads through the same
 * gates as the rest of Nexus AI (`requireAi`, `aiReadableProjects`,
 * `aiVisibleItem`, `project-files.ts`) and changes nothing.
 */
export function registerAskNexusHandlers({
  getConfig,
  planningService,
  libraryService,
  peopleService,
  sendToRenderer
}: AskNexusHandlerDependencies): void {
  const service = new AskNexusService({
    getConfig,
    search: (query, options) => planningService.search.search(query, options),
    records: planningService,
    getContact: (contactId) => planningService.contacts.get(contactId),
    aiVisibleItem: (projectId, itemId) => libraryService.aiVisibleItem(projectId, itemId),
    personName: (personId) => {
      try {
        return peopleService.get(personId).name
      } catch {
        return null
      }
    },
    getFolder: (project) => projectFolderRef(project),
    emitProgress: (progress: AskNexusProgress) =>
      sendToRenderer(IPC_CHANNELS.ON_ASK_NEXUS_PROGRESS, progress)
  })

  handleIpc(
    IPC_CHANNELS.ASK_NEXUS,
    async (_event, askId: unknown, question: unknown, options: unknown) => {
      if (typeof askId !== 'string' || !ASK_ID.test(askId)) throw new Refusal('Invalid ask')
      if (typeof question !== 'string') throw new Refusal('Ask a question')
      const searchFiles =
        Boolean(options) &&
        typeof options === 'object' &&
        (options as { searchFiles?: unknown }).searchFiles === true
      return service.ask(askId, question, { searchFiles, earlier: earlierTurns(options) })
    }
  )
  handleIpc(IPC_CHANNELS.CANCEL_ASK_NEXUS, async (_event, askId: unknown) => {
    if (typeof askId !== 'string' || !ASK_ID.test(askId)) throw new Refusal('Invalid ask')
    service.cancel(askId)
    return undefined
  })
}
