import { plural } from '@shared/plural'
import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type { LibraryItem, LibraryRevision } from '@shared/nexus-api'
import { LIBRARY_BRIEF_TEMPLATE, LIBRARY_GUIDE_TEMPLATE } from '@shared/library-templates'
import { useDismissable } from '../../../hooks/useDismissable'
import { KIND_LABEL, relativeTime } from './libraryUi'
import { Button, InlineAlert, SegmentedControl, TextField, useConfirm } from '../../../ui'
import { RotateCcw } from '../../../ui/icons'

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
  const confirm = useConfirm()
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

  // With nothing unsaved a replacement goes straight through; otherwise it
  // asks before throwing the edits away.
  useEffect(() => {
    if (!replaceWithNew || saving) return
    if (!dirty) {
      onReplace?.()
      return
    }
    let cancelled = false
    void confirm({
      title: `Discard your unsaved changes and start a new ${KIND_LABEL[replaceWithNew].toLowerCase()}?`,
      body: 'Your edits to this one are lost.',
      confirmLabel: 'Discard and start new',
      cancelLabel: 'Keep editing',
      tone: 'danger'
    }).then((ok) => {
      if (cancelled) return
      if (ok) onReplace?.()
      else onKeepEditing?.()
    })
    return () => {
      cancelled = true
    }
  }, [replaceWithNew])

  const requestClose = async () => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: 'Discard changes?',
        body: 'Your unsaved edits are lost.',
        confirmLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
        tone: 'danger'
      })
      if (!ok) return
    }
    onClose()
  }

  const dismissProps = useDismissable(() => void requestClose(), {
    canDismiss: !saving,
    closeOnBackdrop: false
  })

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
      onSaved(result.value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="nexus-library-editor"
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
        <div className="nexus-library-kicker">
          {item
            ? `Edit ${KIND_LABEL[kind].toLowerCase()}`
            : `New ${KIND_LABEL[kind].toLowerCase()}`}
        </div>
        <TextField
          ref={titleRef}
          label="Title"
          hideLabel
          inputClassName="nexus-library-editor-title"
          value={title}
          maxLength={200}
          placeholder="Title"
          onChange={(event) => setTitle(event.target.value)}
        />
        <SegmentedControl
          label="Editor mode"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'write', label: 'Write' },
            { value: 'preview', label: 'Preview' }
          ]}
        />
      </header>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="nexus-library-editor-body">
        {mode === 'write' ? (
          <textarea
            className="nexus-library-editor-text"
            aria-label="Text, in Markdown"
            value={body}
            spellCheck
            placeholder="Write here. Markdown works."
            onChange={(event) => setBody(event.target.value)}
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
            <div className="nexus-library-kicker">Revisions</div>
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
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={RotateCcw}
                    disabled={saving || dirty}
                    disabledReason={dirty ? 'Save or discard your edits first' : undefined}
                    onClick={() => void restore(revision.revision)}
                  >
                    Restore
                  </Button>
                )}
              </div>
            ))}
          </aside>
        )}
      </div>

      <footer className="nexus-library-editor-footer">
        <span className="nexus-library-muted">
          {sourceCount > 0
            ? `Saving marks ${plural(sourceCount, 'task')} as changed.`
            : dirty
              ? 'Unsaved changes'
              : ''}
        </span>
        <Button variant="ghost" onClick={() => void requestClose()}>
          Close
        </Button>
        <Button
          variant="primary"
          loading={saving}
          disabled={saving || (!dirty && Boolean(item))}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </footer>
    </div>
  )
}
