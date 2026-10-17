import {
  IPC_CHANNELS,
  type LibraryItem,
  type TriageList,
  type WatchedProject
} from '@shared/nexus-api'
import { Refusal } from '@shared/refusal'
import type { LibraryService } from '../services/library-service'
import type { PlanningService } from '../services/planning-service'
import {
  acceptAllFromTriage,
  acceptFromTriage,
  moveFromTriage,
  readAcceptFields,
  undoTriageMove
} from '../services/triage-service'
import { projectIpcHandlers } from './handle-ipc'

export interface TriageHandlerDependencies {
  planningService: PlanningService
  libraryService: LibraryService | null
  getProject(projectId: string): WatchedProject
  notifyHarnessState(project: WatchedProject): void
}

/**
 * Triage (N4.3a): Accept, Accept all and Move to project. Someday, Won't do
 * and Duplicate of use their own channels, which clear the mark too.
 */
export function registerTriageHandlers({
  planningService,
  libraryService,
  getProject,
  notifyHarnessState
}: TriageHandlerDependencies): void {
  const { projectIpc } = projectIpcHandlers(getProject, notifyHarnessState)
  const human = () => planningService.humanActor()
  const id = (value: unknown, label: string): string => {
    if (typeof value !== 'string' || !value) throw new Refusal(`Send a ${label}`)
    return value
  }

  projectIpc(
    IPC_CHANNELS.ACCEPT_TRIAGED_WORK_ITEM,
    (project, workItemId: unknown, fields: unknown) =>
      acceptFromTriage(
        planningService,
        project,
        id(workItemId, 'task id'),
        readAcceptFields(fields),
        human()
      )
  )
  projectIpc(IPC_CHANNELS.ACCEPT_ALL_TRIAGED_WORK_ITEMS, (project) =>
    acceptAllFromTriage(planningService, project, human())
  )
  projectIpc(
    IPC_CHANNELS.MOVE_TRIAGED_WORK_ITEM,
    (project, workItemId: unknown, toProjectId: unknown) =>
      moveFromTriage(
        { planning: planningService, library: libraryService },
        project,
        id(workItemId, 'task id'),
        getProject(id(toProjectId, 'project id')),
        human()
      )
  )
  projectIpc(IPC_CHANNELS.UNDO_TRIAGE_MOVE, (project, move: unknown) => {
    if (!move || typeof move !== 'object') throw new Refusal('Send the move to undo')
    const { workItem, movedFromId, copiedItemIds } = move as Record<string, unknown>
    const made = workItem && typeof workItem === 'object' ? (workItem as { id?: unknown }).id : null
    return undoTriageMove(
      { planning: planningService, library: libraryService },
      project,
      {
        workItemId: id(made, 'moved task id'),
        movedFromId: id(movedFromId, 'original task id'),
        copiedItemIds: Array.isArray(copiedItemIds)
          ? copiedItemIds.filter((entry): entry is string => typeof entry === 'string')
          : []
      },
      human()
    )
  })
  projectIpc(IPC_CHANNELS.GET_TRIAGE, (project): TriageList => {
    const items = planningService.listWorkItems(project.id, 'triage')
    const pictures: Record<string, LibraryItem> = {}
    // Read in main, in this one call: a capture's picture is its thumbnail.
    for (const item of items) {
      const picture = libraryService
        ?.listWorkItemAttachments(project.id, item.id)
        .find((attachment) => attachment.item.kind === 'image' && attachment.item.file)
      if (picture) pictures[item.id] = picture.item
    }
    return { items, pictures }
  })
}
