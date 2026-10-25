import type { ImportLibraryResult, LibraryItem, Result } from '@shared/ostler-api'
import { useToast } from '../../ui'
import { filesToImportInput } from '../project-detail/library/libraryUi'
import { t } from '@shared/i18n'

/** The pictures among pasted or dropped files. */
export function imagesIn(files: Iterable<File>): File[] {
  return [...files].filter((file) => file.type.startsWith('image/'))
}

/**
 * Files onto a task: chosen with the file picker, dropped,
 * pasted or taken from the clipboard, each kept in the project's Library and
 * attached to the task, which lists them with the picture's thumbnail. Each
 * call returns the items it attached; a failure is said in a toast.
 */
export function useAttachFiles(projectId: string, workItemId: string) {
  const { toast } = useToast()

  const fail = (error: string) =>
    toast({ title: t('tasks:attachFiles.couldNotAttach'), body: error, tone: 'danger' })

  const attachImported = async (
    imported: Result<ImportLibraryResult[] | ImportLibraryResult | null>
  ): Promise<LibraryItem[]> => {
    if (!imported.ok) {
      fail(imported.error)
      return []
    }
    const results = imported.value === null ? [] : [imported.value].flat()
    const attached: LibraryItem[] = []
    for (const { item } of results) {
      const result = await window.ostlerAPI.attachToWorkItem(
        projectId,
        workItemId,
        item.id,
        'human'
      )
      if (result.ok) attached.push(item)
      else fail(result.error)
    }
    return attached
  }

  /** Files from a drop or a paste: their bytes, never a path. */
  const attachFiles = async (files: File[]) => {
    if (files.length === 0) return []
    const input = await filesToImportInput(files)
    return attachImported(await window.ostlerAPI.importLibraryFiles(projectId, input))
  }

  /** Attach files…: the file picker, in main. */
  const pickFiles = async () => attachImported(await window.ostlerAPI.pickLibraryFiles(projectId))

  /** Paste picture: the picture on the clipboard, or a note that there is none. */
  const pastePicture = async () => {
    const result = await window.ostlerAPI.importLibraryFromClipboard(projectId, { only: 'image' })
    if (result.ok && result.value === null) {
      toast({ title: t('tasks:attachFiles.noPicture') })
      return []
    }
    return attachImported(result)
  }

  return { attachFiles, pickFiles, pastePicture }
}
