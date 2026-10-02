import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type { LibraryItem, LibraryRevision } from '@shared/nexus-api'
import { LIBRARY_BRIEF_TEMPLATE, LIBRARY_GUIDE_TEMPLATE } from '@shared/library-templates'
import { useDismissable } from '../../../hooks/useDismissable'
import { KIND_LABEL, relativeTime } from './libraryUi'

export type WrittenKind = 'brief' | 'guide' | 'note'

interface LibraryEditorProps {
  projectId: string
  /** Null when creating a new item of `kind`. */
  item: LibraryItem | null
  kind: WrittenKind
  onClose(): void
  onSaved(item: LibraryItem): void
  /**
   * A `?new=` link asking to replace this editor with a new item of this kind.
   * Unsaved changes hold it behind an in-page confirm.
   */
  replaceWithNew?: WrittenKind | null
  onReplace?(): void
  onKeepEditing?(): void
}

const TEMPLATES: Record<WrittenKind, string> = {
  brief: LIBRARY_BRIEF_TEMPLATE,
  guide: LIBRARY_GUIDE_TEMPLATE,
  note: ''
}

/**
 * The wide editor for briefs, guides and notes. It covers the centre and
 * detail panes; Save records a revision (the service keeps the last 20).
 */
export function LibraryEditor({
  projectId,
  item,
  kind,
  onClose,
  onSaved,
  replaceWithNew = null,
  onReplace,
  onKeepEditing
}: LibraryEditorProps) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [body, setBody] = useState(item?.body ?? TEMPLATES[kind])
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  const [revisions, setRevisions] = useState<LibraryRevision[]>([])
  const [sourceCount, setSourceCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const baseline = useRef({ title: item?.title ?? '', body: item?.body ?? TEMPLATES[kind] })
  const titleRef = useRef<HTMLInputElement>(null)

  const dirty = title !== baseline.current.title || body !== baseline.current.body

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!item) return
    let cancelled = false
    void Promise.all([
      window.nexusAPI.listLibraryRevisions(projectId, item.id),
      window.nexusAPI.listItemWorkItems(projectId, item.id)
    ]).then(([revisionResult, sourceResult]) => {
      if (cancelled) return
      setRevisions(revisionResult.ok ? revisionResult.value : [])
      setSourceCount(sourceResult.ok ? sourceResult.value.length : 0)
    })
    return () => {
      cancelled = true
    }
  }, [projectId, item?.id, item?.revision])

  // With nothing unsaved a replacement goes straight through.
  useEffect(() => {
    if (replaceWithNew && !dirty && !saving) onReplace?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replaceWithNew])

  const requestClose = () => {
    if (saving) return
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true)
      return
    }
    onClose()
  }

  const dismissProps = useDismissable(requestClose, { canDismiss: !saving, closeOnBackdrop: false })

  const save = async () => {
    if (!title.trim()) {
      setError('Give it a title.')
      titleRef.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = item
        ? await window.nexusAPI.updateLibraryItem(projectId, item.id, { title: title.trim(), body })
        : await window.nexusAPI.createLibraryItem(projectId, { kind, title: title.trim(), body })
      if (!result.ok) {
        setError(result.error)
        return
      }
      baseline.current = { title: result.value.title, body: result.value.body }
      onSaved(result.value)
    } finally {
      setSaving(false)
    }
  }

  const restore = async (revision: number) => {
    if (!item) return
    setSaving(true)
    setError(null)
    try {
      const result = await window.nexusAPI.restoreLibraryRevision(projectId, item.id, revision)
      if (!result.ok) {
        setError(result.error)
        return
      }
      baseline.current = { title: result.value.title, body: result.value.body }
      setTitle(result.value.title)
      setBody(result.value.body)
      setConfirmDiscard(false)
      onSaved(result.value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="nexus-library-editor nexus-project-detail-card"
      role="dialog"
      aria-label={item ? `Edit ${item.title}` : `New ${KIND_LABEL[kind].toLowerCase()}`}
      {...dismissProps}
      onKeyDown={(event) => {
        if (event.key === 's' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          void save()
        }
      }}
    >
      <header className="nexus-library-editor-header">
        <div className="nexus-project-task-kicker">
          {item
            ? `EDIT ${KIND_LABEL[kind].toUpperCase()}`
            : `NEW ${KIND_LABEL[kind].toUpperCase()}`}
        </div>
        <input
          ref={titleRef}
          className="nexus-library-editor-title"
          type="text"
          value={title}
          maxLength={200}
          placeholder="Title"
          onChange={(event) => {
            setTitle(event.target.value)
            setConfirmDiscard(false)
          }}
        />
        <div className="nexus-library-segmented" role="tablist" aria-label="Editor mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            className={mode === 'write' ? 'active' : ''}
            onClick={() => setMode('write')}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'preview'}
            className={mode === 'preview' ? 'active' : ''}
            onClick={() => setMode('preview')}
          >
            Preview
          </button>
        </div>
      </header>

      <div className="nexus-library-editor-body">
        {mode === 'write' ? (
          <textarea
            className="nexus-library-editor-text"
            value={body}
            spellCheck
            placeholder="Markdown"
            onChange={(event) => {
              setBody(event.target.value)
              setConfirmDiscard(false)
            }}
          />
        ) : (
          <div className="nexus-library-editor-preview nexus-library-markdown">
            {body.trim() ? (
              <Markdown rehypePlugins={[rehypeSanitize]}>{body}</Markdown>
            ) : (
              <span className="nexus-library-muted">Nothing to preview.</span>
            )}
          </div>
        )}

        {item && (
          <aside className="nexus-library-revisions" aria-label="Revisions">
            <div className="nexus-project-task-kicker">REVISIONS</div>
            {revisions.length === 0 && <span className="nexus-library-muted">None yet</span>}
            {revisions.map((revision) => (
              <div key={revision.revision} className="nexus-library-revision">
                <span>
                  r{revision.revision}
                  <span className="nexus-library-muted"> · {relativeTime(revision.createdAt)}</span>
                </span>
                {revision.revision === item.revision ? (
                  <span className="nexus-library-muted">Current</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={saving || dirty}
                    title={dirty ? 'Save or discard your edits first' : undefined}
                    onClick={() => void restore(revision.revision)}
                  >
                    Restore
                  </button>
                )}
              </div>
            ))}
          </aside>
        )}
      </div>

      {replaceWithNew && dirty && (
        <div className="nexus-library-editor-replace" role="alert">
          <span>
            Discard your unsaved changes and start a new {KIND_LABEL[replaceWithNew].toLowerCase()}?
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onKeepEditing?.()}>
            Keep editing
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={saving}
            onClick={() => onReplace?.()}
          >
            Discard and start new
          </button>
        </div>
      )}
      <footer className="nexus-library-editor-footer">
        <span className="nexus-library-muted">
          {error ? (
            <span className="nexus-library-error">{error}</span>
          ) : sourceCount > 0 ? (
            `Saving flags ${sourceCount} work item${sourceCount === 1 ? '' : 's'} as changed.`
          ) : dirty ? (
            'Unsaved changes'
          ) : (
            ''
          )}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={requestClose}>
          {confirmDiscard ? 'Discard changes?' : 'Close'}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={saving || (!dirty && Boolean(item))}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </div>
  )
}
