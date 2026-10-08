import { Suspense, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ImportResult } from '@shared/nexus-api'
import { plural } from '@shared/plural'
import { useNexus } from '../../context/NexusContext'
import { projectPath } from '../../navigation/paths'
import { useToast } from '../../ui'
import { lazyNamed } from '../../lib/lazy-named'
import type { ImportDialogTarget } from './ImportDialog'

// The importer (and its CSV parser) loads the first time it opens (P9.1).
const ImportDialog = lazyNamed(() => import('./ImportDialog'), 'ImportDialog')

/**
 * The import dialog and what follows every import, wherever it starts (the
 * New project wizard, a project's More menu, Settings › Data): refresh the
 * projects, open the project's List, and say what came in.
 */
export function ImportFlow({
  target,
  onClose,
  onImported
}: {
  target: ImportDialogTarget
  onClose: () => void
  /** After a successful import, before the project opens. */
  onImported?: (result: ImportResult) => void
}) {
  const navigate = useNavigate()
  const { refreshProjects } = useNexus()
  const { toast } = useToast()

  const imported = async (result: ImportResult) => {
    onImported?.(result)
    await refreshProjects()
    navigate(projectPath(result.projectId, 'list'))
    const notes = [
      result.skipped > 0 ? `${plural(result.skipped, 'row')} with errors skipped.` : '',
      ...result.warnings
    ].filter(Boolean)
    toast({
      title: `Imported ${plural(result.batch.itemCount, 'task')} into ${result.projectName}`,
      body: notes.length > 0 ? notes.join(' ') : 'Undo it from the Inbox or Settings › Data.',
      tone: notes.length > 0 ? 'warning' : 'success'
    })
  }

  return (
    <Suspense fallback={null}>
      <ImportDialog
        target={target}
        onClose={onClose}
        onImported={(result) => void imported(result)}
      />
    </Suspense>
  )
}

/** Opens the import flow from a menu or a button; `dialog` goes in the caller's tree. */
export function useImportDialog(options: { onImported?: () => void } = {}): {
  open: (target: ImportDialogTarget) => void
  dialog: ReactNode
} {
  const [target, setTarget] = useState<ImportDialogTarget | null>(null)
  return {
    open: setTarget,
    dialog: target ? (
      <ImportFlow
        target={target}
        onClose={() => setTarget(null)}
        onImported={() => {
          setTarget(null)
          options.onImported?.()
        }}
      />
    ) : null
  }
}
