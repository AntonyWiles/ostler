import { dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { openExternalUrl } from '../app/security'
import { readClipboard } from '../app/clipboard'
import { importFromClipboard, type ClipboardImportOptions } from '../services/library-clipboard'
import { handleIpc, projectIpcHandlers } from './handle-ipc'
import { broadcastToWindows } from '../services/send-to-window'
import { IPC_CHANNELS } from '@shared/ostler-api'
import type {
  CreateLibraryItemInput,
  ImportLibraryFileInput,
  LibraryAttachedBy,
  LibraryQuery,
  LibraryTextProgress,
  UpdateLibraryItemInput,
  WatchedProject
} from '@shared/ostler-api'
import { cleanUrl, type LibraryService } from '../services/library-service'
import { t } from '@shared/i18n'

/** The picture files `pickLibraryFiles` offers with `only: 'image'` (a whiteboard's Picture tool). */
const PICTURE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp']

export interface LibraryHandlerDependencies {
  libraryService: LibraryService
  getMainWindow(): BrowserWindow | null
  getProject(projectId: string): WatchedProject
  /** The background pass reading files for search (N4.5). */
  getTextProgress(): LibraryTextProgress | null
}

/**
 * Project Library IPC. Every channel resolves the project first (the access
 * check), and every mutation pushes `ON_PROJECT_STATE_CHANGE` with field
 * 'library'. No library content reaches the harness from here.
 */
export function registerLibraryHandlers({
  libraryService,
  getMainWindow,
  getProject,
  getTextProgress
}: LibraryHandlerDependencies): void {
  const notifyLibrary = (project: WatchedProject): void => {
    broadcastToWindows(IPC_CHANNELS.ON_PROJECT_STATE_CHANGE, {
      projectId: project.id,
      field: 'library',
      data: null
    })
  }
  const { projectIpc, mutatingIpc } = projectIpcHandlers(getProject, notifyLibrary)

  handleIpc(IPC_CHANNELS.LIBRARY_TEXT_PROGRESS, () => getTextProgress())
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_ITEMS, (project, query?: LibraryQuery) =>
    libraryService.listItems(project.id, query ?? {})
  )
  projectIpc(IPC_CHANNELS.LIBRARY_GET_ITEM, (project, itemId: string) =>
    libraryService.getItem(project.id, itemId)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_GET_ITEM_TEXT, (project, itemId: string) =>
    libraryService.getItemText(project.id, itemId)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_CREATE_ITEM, (project, input: CreateLibraryItemInput) =>
    libraryService.createItem(project.id, input)
  )
  mutatingIpc(
    IPC_CHANNELS.LIBRARY_UPDATE_ITEM,
    (project, itemId: string, updates: UpdateLibraryItemInput) =>
      libraryService.updateItem(project.id, itemId, updates ?? {})
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_SET_PRIMARY_BRIEF, (project, itemId: string | null) =>
    libraryService.setPrimaryBrief(project.id, itemId)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_ARCHIVE_ITEM, (project, itemId: string) =>
    libraryService.archiveItem(project.id, itemId)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_UNARCHIVE_ITEM, (project, itemId: string) =>
    libraryService.unarchiveItem(project.id, itemId)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_DELETE_ITEM, (project, itemId: string) => {
    libraryService.deleteItem(project.id, itemId)
    return undefined
  })
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_REVISIONS, (project, itemId: string) =>
    libraryService.listRevisions(project.id, itemId)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_RESTORE_REVISION, (project, itemId: string, revision: number) =>
    libraryService.restoreRevision(project.id, itemId, revision)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_IMPORT_FILES, (project, files: ImportLibraryFileInput[]) =>
    libraryService.importFiles(project.id, files)
  )
  mutatingIpc(IPC_CHANNELS.LIBRARY_PICK_FILES, async (project, pick?: { only?: 'image' }) => {
    // The picker runs here so no path ever crosses IPC.
    const window = getMainWindow()
    const pictures = pick?.only === 'image'
    const options: OpenDialogOptions = {
      title: pictures
        ? t('errors:libraryHandlers.insertPictures')
        : t('errors:libraryHandlers.importIntoLibrary'),
      properties: ['openFile', 'multiSelections'],
      ...(pictures
        ? {
            filters: [
              { name: t('errors:libraryHandlers.pictureFiles'), extensions: PICTURE_EXTENSIONS }
            ]
          }
        : {})
    }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return []
    return libraryService.importPaths(project.id, result.filePaths)
  })
  // The clipboard is read here, when the person asks, and never sent whole to the page.
  mutatingIpc(IPC_CHANNELS.LIBRARY_IMPORT_CLIPBOARD, (project, options?: ClipboardImportOptions) =>
    importFromClipboard(libraryService, project.id, readClipboard(), {
      only: options?.only === 'image' ? 'image' : undefined
    })
  )
  projectIpc(IPC_CHANNELS.LIBRARY_OPEN_EXTERNALLY, async (project, itemId: string) => {
    const item = libraryService.getItem(project.id, itemId)
    if (item.kind === 'link') {
      // cleanUrl re-checks the stored value: http and https only.
      await openExternalUrl(cleanUrl(item.url))
      return undefined
    }
    if (!item.file) throw new Error(t('errors:libraryHandlers.libraryItemHasNothing'))
    const error = await shell.openPath(libraryService.originalFilePath(project.id, itemId))
    if (error) throw new Error(error)
    return undefined
  })

  mutatingIpc(
    IPC_CHANNELS.LIBRARY_ADD_WORK_ITEM_SOURCE,
    (project, workItemId: string, itemId: string) =>
      libraryService.addWorkItemSource(project.id, workItemId, itemId)
  )
  mutatingIpc(
    IPC_CHANNELS.LIBRARY_REMOVE_WORK_ITEM_SOURCE,
    (project, workItemId: string, itemId: string) =>
      libraryService.removeWorkItemSource(project.id, workItemId, itemId)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_WORK_ITEM_SOURCES, (project, workItemId: string) =>
    libraryService.listWorkItemSources(project.id, workItemId)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_CHANGED_SOURCE_WORK_ITEMS, (project) =>
    libraryService.listWorkItemsWithChangedSources(project.id)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_COUNT_WORK_ITEM_ATTACHMENTS, (project) =>
    libraryService.countWorkItemAttachments(project.id)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_ITEM_WORK_ITEMS, (project, itemId: string) =>
    libraryService.listItemWorkItems(project.id, itemId)
  )
  mutatingIpc(
    IPC_CHANNELS.LIBRARY_ATTACH_TO_WORK_ITEM,
    (project, workItemId: string, itemId: string, attachedBy: LibraryAttachedBy) =>
      libraryService.attachToWorkItem(project.id, workItemId, itemId, attachedBy)
  )
  mutatingIpc(
    IPC_CHANNELS.LIBRARY_DETACH_FROM_WORK_ITEM,
    (project, workItemId: string, itemId: string) =>
      libraryService.detachFromWorkItem(project.id, workItemId, itemId)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_WORK_ITEM_ATTACHMENTS, (project, workItemId: string) =>
    libraryService.listWorkItemAttachments(project.id, workItemId)
  )
  projectIpc(IPC_CHANNELS.LIBRARY_LIST_ITEM_ATTACHMENTS, (project, itemId: string) =>
    libraryService.listItemAttachments(project.id, itemId)
  )
  // Mark up a copy (N4.2b): the editor opens the stored bytes and saves a new item.
  projectIpc(IPC_CHANNELS.LIBRARY_GET_IMAGE, (project, itemId: string) =>
    libraryService.readImage(project.id, itemId)
  )
  mutatingIpc(
    IPC_CHANNELS.LIBRARY_SAVE_MARKED_UP_COPY,
    (project, itemId: string, workItemId: unknown, png: unknown) => {
      if (workItemId !== null && typeof workItemId !== 'string') throw new Error('Name the task')
      if (!(png instanceof Uint8Array)) throw new Error('Invalid file data')
      return libraryService.saveMarkedUpCopy(project.id, itemId, workItemId, png)
    }
  )
  projectIpc(
    IPC_CHANNELS.LIBRARY_GET_AI_CONTEXT_SUMMARY,
    (project, selectedItemIds?: string[], use?: unknown) =>
      libraryService.buildLibraryAiContextSummary(
        project.id,
        selectedItemIds ?? [],
        use === 'planning' ? 'planning' : 'chat'
      )
  )
}
