import { useEffect, useMemo, useRef, useState } from 'react'
import type { LibraryItem } from '@shared/nexus-api'
import { KIND_LABEL } from '../views/project-detail/library/libraryUi'
import { Badge, Button } from '../ui'
import './LibraryAttachPicker.css'

interface LibraryAttachPickerProps {
  /** Every library item of the project; the picker offers only the AI-visible ones. */
  items: LibraryItem[]
  selectedIds: string[]
  onToggle: (item: LibraryItem) => void
  onClose: () => void
  /** Work item sources may be human-only; they are marked rather than hidden. */
  includeHumanOnly?: boolean
  label?: string
}

/**
 * Searchable picker for "Attach from Library". It only narrows what is
 * offered; the main process re-checks every id through `aiVisibleItem`.
 */
export function LibraryAttachPicker({
  items,
  selectedIds,
  onToggle,
  onClose,
  includeHumanOnly = false,
  label = 'Attach from Library'
}: LibraryAttachPickerProps) {
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  const offered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items
      .filter((item) => !item.archivedAt && (includeHumanOnly || item.aiAccess !== 'human-only'))
      .filter(
        (item) =>
          !needle ||
          item.title.toLowerCase().includes(needle) ||
          item.summary.toLowerCase().includes(needle) ||
          item.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
  }, [items, query, includeHumanOnly])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [onClose])

  return (
    <div
      ref={rootRef}
      className="nexus-library-attach-picker"
      role="dialog"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <input
        type="search"
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // The picker can sit inside a form (the work item drawer); Enter must not submit it.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
        placeholder="Search the library…"
        aria-label="Search the library"
      />
      <ul>
        {offered.length === 0 && (
          <li className="nexus-library-attach-empty">
            {items.length === 0
              ? 'The library is empty.'
              : includeHumanOnly
                ? 'No library items match.'
                : 'No items Nexus AI can read match. Human-only items cannot be attached.'}
          </li>
        )}
        {offered.map((item) => {
          const checked = selectedIds.includes(item.id)
          return (
            <li key={item.id}>
              <label>
                <input type="checkbox" checked={checked} onChange={() => onToggle(item)} />
                <span className="nexus-library-attach-kind">{KIND_LABEL[item.kind]}</span>
                <span className="nexus-library-attach-title">{item.title}</span>
                {item.aiAccess === 'human-only' && (
                  <Badge tone="warning">Not read by AI</Badge>
                )}
                {item.summary && (
                  <span className="nexus-library-attach-summary">{item.summary}</span>
                )}
              </label>
            </li>
          )
        })}
      </ul>
      <div className="nexus-library-attach-footer">
        <Button size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  )
}
