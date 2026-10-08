import { useCallback } from 'react'
import { plural } from '@shared/plural'
import { useConfirm, useToast } from '../ui'

/** At most this many changed tasks are named in the question. */
const NAMED = 5

/**
 * "Undo import" (P6.1), for the Inbox and Settings › Data alike: the
 * import's tasks go to the recycle bin at once, with Undo. Tasks changed
 * since the import are kept, unless the person says to move them too. Returns
 * whether anything was undone.
 */
export function useUndoImport(): (batchId: string, onChange?: () => void) => Promise<boolean> {
  const confirm = useConfirm()
  const { toast, toastUndo } = useToast()
  return useCallback(
    async (batchId, onChange) => {
      const check = await window.nexusAPI.checkUndoImport(batchId)
      if (!check.ok) {
        toast({ title: "Couldn't undo the import", body: check.error, tone: 'danger' })
        return false
      }
      const { changed } = check.value
      let includeChanged = false
      if (changed.length > 0) {
        const names = changed.slice(0, NAMED).map((task) => `• ${task.title}`)
        if (changed.length > NAMED) names.push(`and ${plural(changed.length - NAMED, 'other')}`)
        includeChanged = await confirm({
          title: `${plural(changed.length, 'task')} changed since the import`,
          body: `${names.join('\n')}\n\nThe other imported tasks go to the recycle bin. Move these too, or keep them?`,
          confirmLabel: 'Move them too',
          cancelLabel: 'Keep them',
          tone: 'danger'
        })
      }
      const result = await window.nexusAPI.undoImport(batchId, includeChanged)
      if (!result.ok) {
        toast({ title: "Couldn't undo the import", body: result.error, tone: 'danger' })
        return false
      }
      onChange?.()
      const { movedIds, kept } = result.value
      toastUndo(
        `Moved ${plural(movedIds.length, 'imported task')} to the recycle bin`,
        async () => {
          const restored = await window.nexusAPI.restoreImport(batchId, movedIds)
          if (!restored.ok)
            toast({ title: "Couldn't bring them back", body: restored.error, tone: 'danger' })
          onChange?.()
        },
        kept.length > 0 ? `Kept ${plural(kept.length, 'changed task')}.` : undefined
      )
      return true
    },
    [confirm, toast, toastUndo]
  )
}
