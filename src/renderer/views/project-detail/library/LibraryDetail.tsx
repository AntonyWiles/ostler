import { useEffect, useState, type RefObject } from 'react'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import type {
  LibraryAiAccess,
  LibraryItem,
  LibraryItemAttachmentLink,
  LibraryItemSourceLink,
  UpdateLibraryItemInput
} from '@shared/nexus-api'
import { formatBytes } from '../../../utils/format'
import { useConfirm } from '../../../ui'
import { ATTACHED_BY_LABEL } from '../../planning/useWorkItemAttachments'
import { ACCESS_OPTIONS, KIND_LABEL, libraryFileUrl, parseTags, relativeTime } from './libraryUi'

const PREVIEW_CHARS = 4000

interface LibraryDetailProps {
  item: LibraryItem
  summaryRef: RefObject<HTMLTextAreaElement | null>
  onUpdate(updates: UpdateLibraryItemInput): Promise<void>
  onSetPrimary(primary: boolean): Promise<void>
  onEdit(): void
  onOpen(): void
  onArchive(): Promise<void>
  onDelete(): Promise<void>
  /** Opens a work item this item is a source of, in the Planning drawer. */
  onOpenWorkItem(workItemId: string): void
}

export function LibraryDetail({
  item,
  summaryRef,
  onUpdate,
  onSetPrimary,
  onEdit,
  onOpen,
  onArchive,
  onDelete,
  onOpenWorkItem
}: LibraryDetailProps) {
  const [summary, setSummary] = useState(item.summary)
  const [tags, setTags] = useState(item.tags.join(', '))
  const [documentText, setDocumentText] = useState<string | null>(null)
  const [sourceOf, setSourceOf] = useState<LibraryItemSourceLink[]>([])
  const [attachedTo, setAttachedTo] = useState<LibraryItemAttachmentLink[]>([])
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setSummary(item.summary)
    setTags(item.tags.join(', '))
  }, [item.id, item.summary, item.tags])

  // "Source of" and "Attached to" follow the links, not just this item: a work
  // item linked, attached, renamed or deleted elsewhere pushes 'library' or
  // 'planning' for the project, and each push reloads both lists.
  useEffect(() => {
    let cancelled = false
    let request = 0
    const load = () => {
      const current = ++request
      void Promise.all([
        window.nexusAPI.listItemWorkItems(item.projectId, item.id),
        window.nexusAPI.listItemAttachments(item.projectId, item.id)
      ]).then(([sources, attachments]) => {
        if (cancelled || current !== request) return
        setSourceOf(sources.ok ? sources.value : [])
        setAttachedTo(attachments.ok ? attachments.value : [])
      })
    }
    load()
    const unsubscribe = window.nexusAPI.onProjectStateChange((state) => {
      if (state.projectId !== item.projectId) return
      if (state.field === 'library' || state.field === 'planning') load()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [item.projectId, item.id, item.revision])

  useEffect(() => {
    setDocumentText(null)
    if (item.kind !== 'document') return
    let cancelled = false
    void window.nexusAPI.getLibraryItemText(item.projectId, item.id).then((result) => {
      if (!cancelled) setDocumentText(result.ok ? result.value : '')
    })
    return () => {
      cancelled = true
    }
  }, [item.projectId, item.id, item.kind, item.revision])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  const saveSummary = () => {
    if (summary.trim() !== item.summary) void run(() => onUpdate({ summary: summary.trim() }))
  }
  const saveTags = () => {
    const next = parseTags(tags)
    if (next.join('\u0000') !== item.tags.join('\u0000')) void run(() => onUpdate({ tags: next }))
  }
  const setAccess = (aiAccess: LibraryAiAccess) => {
    if (aiAccess !== item.aiAccess) void run(() => onUpdate({ aiAccess }))
  }

  const canOpen = item.kind === 'link' ? Boolean(item.url) : Boolean(item.file)
  const canEdit = item.kind !== 'image' && item.kind !== 'document'

  return (
    <aside className="nexus-library-detail" aria-label="Library item">
      <div className="nexus-project-task-kicker">{KIND_LABEL[item.kind].toUpperCase()}</div>
      <h2 className="nexus-library-detail-title">{item.title}</h2>
      {item.archivedAt && <span className="badge badge-warning">Archived</span>}

      <div className="nexus-library-preview">
        {item.kind === 'image' && item.file && (
          <img src={libraryFileUrl(item, 'file')} alt={item.title} />
        )}
        {item.kind === 'link' && item.url && (
          <div className="nexus-library-link-url" title={item.url}>
            {item.url}
          </div>
        )}
        {item.kind !== 'document' && item.body.trim() && (
          <div className="nexus-library-markdown">
            <Markdown rehypePlugins={[rehypeSanitize]}>
              {item.body.length > PREVIEW_CHARS
                ? `${item.body.slice(0, PREVIEW_CHARS)}…`
                : item.body}
            </Markdown>
          </div>
        )}
        {item.kind === 'document' && (
          <pre className="nexus-library-document-text">
            {documentText === null
              ? 'Loading…'
              : documentText
                ? documentText.slice(0, PREVIEW_CHARS) +
                  (documentText.length > PREVIEW_CHARS ? '…' : '')
                : 'No readable text. Open the file to view it.'}
          </pre>
        )}
      </div>

      <div className="nexus-library-field">
        <span className="nexus-library-field-label">Nexus AI access</span>
        <div className="nexus-library-segmented" role="radiogroup" aria-label="Nexus AI access">
          {ACCESS_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={item.aiAccess === option.id}
              className={item.aiAccess === option.id ? 'active' : ''}
              disabled={busy}
              onClick={() => setAccess(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {item.kind === 'brief' && (
        <label className="nexus-library-check">
          <input
            type="checkbox"
            checked={item.isPrimaryBrief}
            disabled={busy || Boolean(item.archivedAt)}
            onChange={(event) => void run(() => onSetPrimary(event.target.checked))}
          />
          Primary brief for this project
        </label>
      )}

      <label className="nexus-library-field">
        <span className="nexus-library-field-label">What should Nexus AI take from this?</span>
        <textarea
          ref={summaryRef}
          rows={2}
          value={summary}
          maxLength={500}
          placeholder="One line, e.g. “Match this layout for the settings screen”"
          onChange={(event) => setSummary(event.target.value)}
          onBlur={saveSummary}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
        />
      </label>

      <label className="nexus-library-field">
        <span className="nexus-library-field-label">Tags</span>
        <input
          type="text"
          value={tags}
          placeholder="Comma separated"
          onChange={(event) => setTags(event.target.value)}
          onBlur={saveTags}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
      </label>

      <div className="nexus-library-field">
        <span className="nexus-library-field-label">Source of</span>
        {sourceOf.length === 0 ? (
          <span className="nexus-library-muted">No work items yet</span>
        ) : (
          <ul className="nexus-library-links">
            {sourceOf.map((link) => (
              <li key={link.workItemId}>
                <button
                  type="button"
                  className="nexus-library-link-button"
                  title="Open this work item"
                  onClick={() => onOpenWorkItem(link.workItemId)}
                >
                  {link.workItemTitle || 'Untitled work item'}
                </button>
                {link.changedSince && (
                  <span className="badge badge-warning">
                    r{link.revisionAtLink} → r{link.currentRevision}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="nexus-library-field">
        <span className="nexus-library-field-label">Attached to</span>
        {attachedTo.length === 0 ? (
          <span className="nexus-library-muted">Not attached to any work item</span>
        ) : (
          <ul className="nexus-library-links">
            {attachedTo.map((link) => (
              <li key={link.workItemId}>
                <button
                  type="button"
                  className="nexus-library-link-button"
                  title="Open this work item"
                  onClick={() => onOpenWorkItem(link.workItemId)}
                >
                  {link.workItemCode && (
                    <span className="nexus-library-muted">{link.workItemCode} </span>
                  )}
                  {link.workItemTitle || 'Untitled work item'}
                </button>
                <span className="nexus-library-muted">
                  {ATTACHED_BY_LABEL[link.attachedBy]} · r{link.revisionAtAttach}
                </span>
                {link.changedSince && (
                  <span className="badge badge-warning">
                    changed since · r{link.currentRevision}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="nexus-library-info">
        {item.file && (
          <>
            <dt>File</dt>
            <dd title={item.file.fileName}>{item.file.fileName}</dd>
            <dt>Type</dt>
            <dd>
              {item.file.mimeType} · {formatBytes(item.file.sizeBytes)}
            </dd>
            {item.file.width && item.file.height && (
              <>
                <dt>Size</dt>
                <dd>
                  {item.file.width} × {item.file.height}
                </dd>
              </>
            )}
            {item.file.pageCount !== undefined && (
              <>
                <dt>Pages</dt>
                <dd>{item.file.pageCount}</dd>
              </>
            )}
            {item.file.extractedChars !== undefined && (
              <>
                <dt>Text</dt>
                <dd>{item.file.extractedChars.toLocaleString()} chars</dd>
              </>
            )}
          </>
        )}
        <dt>Revision</dt>
        <dd>r{item.revision}</dd>
        <dt>Updated</dt>
        <dd title={item.updatedAt}>{relativeTime(item.updatedAt)}</dd>
      </dl>

      <div className="nexus-library-actions">
        {canEdit && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>
            Edit
          </button>
        )}
        {canOpen && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpen}>
            {item.kind === 'link' ? 'Open link' : 'Open'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void run(onArchive)}
        >
          {item.archivedAt ? 'Unarchive' : 'Archive'}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={async () => {
            const ok = await confirm({
              title: `Delete "${item.title}"?`,
              body: 'This permanently removes the item, its revisions, its links and its stored files. Archive it instead to keep it.',
              confirmLabel: 'Delete item',
              tone: 'danger'
            })
            if (ok) void run(onDelete)
          }}
        >
          Delete
        </button>
      </div>
    </aside>
  )
}
