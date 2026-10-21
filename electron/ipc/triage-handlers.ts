import {
  IPC_CHANNELS,
  type LibraryItem,
  type TriageList,
  type WatchedProject
} from '@shared/ostler-api'
import { Refusal } from '@shared/refusal'
import type { AIPlanningService } from '../services/ai-planning-service'
import type { LibraryService } from '../services/library-service'
import type { PlanningService } from '../services/planning-service'
import {
  acceptAllFromTriage,
  acceptFromTriage,
  moveFromTriage,
  readAcceptFields,
  undoTriageMove
} from '../services/triage-service'
import { handleIpc, projectIpcHandlers } from './handle-ipc'
import { triageSuggestionInput } from './triage-suggest-input'

export interface TriageHandlerDependencies {
  planningService: PlanningService
  libraryService: LibraryService | null
  aiPlanningService: AIPlanningService
  getProject(projectId: string): WatchedProject
  notifyHarnessState(project: WatchedProject): void
}

/**
 * Triage (N4.3a): Accept, Accept all and Move to project. Someday, Won't do
 * and Duplicate of use their own channels, which clear the mark too. Suggest
 * (N4.3b) asks Ostler AI and saves nothing; it is not in the automation API.
 */
export function registerTriageHandlers({
  planningService,
  libraryService,
  aiPlanningService,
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
  handleIpc(IPC_CHANNELS.GET_TRIAGE_WAITING, () => planningService.listProjectsWithTriage())
  // Suggest (N4.3b): the gate comes first; the task, its labels and the
  // search candidates are read after it. Nothing is saved.
  projectIpc(IPC_CHANNELS.SUGGEST_AI_TRIAGE, (project, workItemId: unknown) => {
    const taskId = id(workItemId, 'task id')
    return aiPlanningService.suggestForTriage(project.id, () =>
      triageSuggestionInput(planningService, project, taskId)
    )
  })
}
