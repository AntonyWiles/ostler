import { useCallback, useId, useState } from 'react'
import type { LibraryItem } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { WhiteboardEditor } from '../../../components/whiteboard/WhiteboardEditor'
import {
  useWhiteboardDocument,
  type WhiteboardSaveState
} from '../../../components/whiteboard/useWhiteboardDocument'
import { Button, Dialog, EmptyState, ErrorText, InlineAlert, Spinner, TextField } from '../../../ui'
import { ArrowLeft, Pencil, Presentation } from '../../../ui/icons'
import { libraryItemFileUrl } from '../../project-detail/library/libraryUi'

const SAVE_STATE_KEY: Record<WhiteboardSaveState, string> = {
  saved: 'views:planView.whiteboards.saveState.saved',
  saving: 'views:planView.whiteboards.saveState.saving',
  unsaved: 'views:planView.whiteboards.saveState.unsaved',
  failed: 'views:planView.whiteboards.saveState.failed'
}

export interface PlanWhiteboardProps {
  projectId: string
  whiteboardId: string
  /** Closes the board; its changes are already being saved. */
  onBack(): void
}

/**
 * One whiteboard open on the Plan, filling the page (plan `docs/plans/whiteboards/`, D4):
 * Back to the plan, the title, Rename, the save state and the editor. Loaded with
 * `React.lazy` (D28), so the editor is not part of the Plan's first load.
 */
export function PlanWhiteboard({ projectId, whiteboardId, onBack }: PlanWhiteboardProps) {
  const doc = useWhiteboardDocument(projectId, whiteboardId)
  const headingId = useId()
  const [renaming, setRenaming] = useState(false)
  const { flush } = doc

  const back = useCallback(() => {
    void flush()
    onBack()
  }, [flush, onBack])
  const imageUrl = useCallback(
    (imageItemId: string) => libraryItemFileUrl(projectId, imageItemId, 'file'),
    [projectId]
  )

  const backButton = (
    <Button variant="ghost" icon={ArrowLeft} onClick={back}>
      {t('views:planView.whiteboards.back')}
    </Button>
  )

  if (doc.status === 'loading') {
    return (
      <div className="plan-board plan-board--message">
        <Spinner label={t('views:planView.whiteboards.opening')} />
      </div>
    )
  }
  if (doc.status === 'missing') {
    return (
      <div className="plan-board plan-board--message">
        <EmptyState
          icon={Presentation}
          title={t('views:planView.whiteboards.missingTitle')}
          description={t('views:planView.whiteboards.missingDescription')}
          action={backButton}
        />
      </div>
    )
  }
  if (doc.status === 'error' || doc.item === null) {
    return (
      <div className="plan-board plan-board--message">
        <EmptyState
          icon={Presentation}
          title={t('views:planView.whiteboards.loadFailed')}
          description={doc.error ? <ErrorText>{doc.error}</ErrorText> : undefined}
          action={backButton}
        />
      </div>
    )
  }

  const item = doc.item
  return (
    <section className="plan-board" aria-labelledby={headingId}>
      <div className="plan-board__head">
        {backButton}
        <h2 id={headingId} className="plan-board__title">
          {item.title}
        </h2>
        {!doc.readOnly && (
          <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setRenaming(true)}>
            {t('views:planView.whiteboards.rename')}
          </Button>
        )}
        <p className="plan-board__save" aria-live="polite" data-state={doc.saveState}>
          {doc.readOnly ? null : t(SAVE_STATE_KEY[doc.saveState])}
        </p>
      </div>
      {doc.saveState === 'failed' && doc.error && (
        <InlineAlert tone="danger">{doc.error}</InlineAlert>
      )}
      <div className="plan-board__editor">
        <WhiteboardEditor
          title={item.title}
          objects={doc.objects}
          version={doc.version}
          onChange={doc.onChange}
          readOnly={doc.readOnly}
          imageUrl={imageUrl}
          links={doc.links}
          projectId={projectId}
        />
      </div>
      {renaming && (
        <RenameDialog projectId={projectId} item={item} onClose={() => setRenaming(false)} />
      )}
    </section>
  )
}

export default PlanWhiteboard

function RenameDialog({
  projectId,
  item,
  onClose
}: {
  projectId: string
  item: LibraryItem
  onClose(): void
}) {
  const [title, setTitle] = useState(item.title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const next = title.trim()
    if (!next) return
    if (next === item.title) {
      onClose()
      return
    }
    setBusy(true)
    const result = await window.ostlerAPI.updateLibraryItem(projectId, item.id, { title: next })
    setBusy(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  return (
    <Dialog
      open
      size="sm"
      title={t('views:planView.whiteboards.renameTitle')}
      onClose={onClose}
      canDismiss={!busy}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('views:planView.whiteboards.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!title.trim()}
            onClick={() => void submit()}
          >
            {t('views:planView.whiteboards.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <TextField
          label={t('views:planView.whiteboards.titleLabel')}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            setError(null)
          }}
          data-autofocus
        />
      </form>
    </Dialog>
  )
}
