import { useState } from 'react'
import type { LibraryAiAccess, LibraryItem } from '@shared/nexus-api'
import { DEFAULT_AI_ACCESS } from '@shared/nexus-api'
import { ModalBackdrop } from '../../../components/ModalBackdrop'
import { ACCESS_OPTIONS, bareHttpUrl } from './libraryUi'

interface LibraryLinkModalProps {
  projectId: string
  /** Null when adding. */
  item: LibraryItem | null
  initialUrl?: string
  onClose(): void
  onSaved(item: LibraryItem): void
}

/** Add or edit a link. Nexus stores the URL and note; it never fetches the page. */
export function LibraryLinkModal({
  projectId,
  item,
  initialUrl,
  onClose,
  onSaved
}: LibraryLinkModalProps) {
  const [url, setUrl] = useState(item?.url ?? initialUrl ?? '')
  const [title, setTitle] = useState(item?.title ?? '')
  const [note, setNote] = useState(item?.body ?? '')
  const [access, setAccess] = useState<LibraryAiAccess>(item?.aiAccess ?? DEFAULT_AI_ACCESS.link)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const clean = bareHttpUrl(url)
    if (!clean) {
      setError('Enter an http or https URL.')
      return
    }
    const fallbackTitle = (() => {
      try {
        return new URL(clean).hostname
      } catch {
        return clean
      }
    })()
    setSaving(true)
    setError(null)
    try {
      const fields = {
        url: clean,
        title: title.trim() || fallbackTitle,
        body: note,
        aiAccess: access
      }
      const result = item
        ? await window.nexusAPI.updateLibraryItem(projectId, item.id, fields)
        : await window.nexusAPI.createLibraryItem(projectId, { kind: 'link', ...fields })
      if (!result.ok) {
        setError(result.error)
        return
      }
      onSaved(result.value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ModalBackdrop className="nexus-library-modal-backdrop" onClose={onClose} canDismiss={!saving}>
      <form
        className="nexus-library-modal nexus-project-detail-card"
        role="dialog"
        aria-label={item ? 'Edit link' : 'Add link'}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="nexus-project-task-kicker">{item ? 'Edit link' : 'Add link'}</div>
        <label className="nexus-library-field">
          <span className="nexus-library-field-label">URL</span>
          <input
            type="url"
            value={url}
            autoFocus
            placeholder="https://"
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="nexus-library-field">
          <span className="nexus-library-field-label">Title</span>
          <input
            type="text"
            value={title}
            maxLength={200}
            placeholder="Defaults to the site name"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="nexus-library-field">
          <span className="nexus-library-field-label">Note</span>
          <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <div className="nexus-library-field">
          <span className="nexus-library-field-label">Nexus AI access</span>
          <div className="nexus-library-segmented" role="radiogroup" aria-label="Nexus AI access">
            {ACCESS_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={access === option.id}
                className={access === option.id ? 'active' : ''}
                onClick={() => setAccess(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {error && <div className="nexus-library-error">{error}</div>}
        <div className="nexus-library-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Saving…' : item ? 'Save' : 'Add link'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  )
}
