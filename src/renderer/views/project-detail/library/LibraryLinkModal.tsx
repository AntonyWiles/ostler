import { useId, useState } from 'react'
import type { LibraryAiAccess, LibraryItem } from '@shared/nexus-api'
import { DEFAULT_AI_ACCESS } from '@shared/nexus-api'
import { Button, Dialog, InlineAlert, SegmentedControl, TextArea, TextField } from '../../../ui'
import '../../planning/planning-dialogs.css'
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

  const formId = useId()

  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      canDismiss={!saving}
      title={item ? 'Edit link' : 'Add link'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving} disabled={saving}>
            {saving ? 'Saving…' : item ? 'Save' : 'Add link'}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextField
          label="URL"
          type="url"
          value={url}
          autoFocus
          placeholder="https://"
          onChange={(event) => setUrl(event.target.value)}
        />
        <TextField
          label="Title"
          value={title}
          maxLength={200}
          placeholder="Defaults to the site name"
          onChange={(event) => setTitle(event.target.value)}
        />
        <TextArea
          label="Note"
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="nexus-library-field">
          <span className="nexus-library-field-label" aria-hidden="true">
            Nexus AI access
          </span>
          <SegmentedControl
            label="Nexus AI access"
            size="sm"
            value={access}
            onChange={setAccess}
            options={ACCESS_OPTIONS.map((option) => ({ value: option.id, label: option.label }))}
          />
        </div>
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      </form>
    </Dialog>
  )
}
