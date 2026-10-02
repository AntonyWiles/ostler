import React from 'react'
import type { LibraryItem } from '@shared/nexus-api'
import type { LibrarySelection } from './useLibrarySelection'
import { ACCESS_BADGE, ACCESS_LABEL, KIND_LABEL, libraryFileUrl, relativeTime } from './libraryUi'

interface LibraryItemListProps {
  /** In display order: references first, then the rows. */
  references: LibraryItem[]
  rows: LibraryItem[]
  activeId: string | null
  focusedId: string | null
  selection: LibrarySelection
  onActivate(item: LibraryItem, event: React.MouseEvent): void
  onOpen(item: LibraryItem): void
}

export function Tick({ item, selection }: { item: LibraryItem; selection: LibrarySelection }) {
  return (
    <input
      type="checkbox"
      className="nexus-library-tick"
      aria-label={`Select ${item.title}`}
      checked={selection.has(item.id)}
      tabIndex={-1}
      onClick={(event) => event.stopPropagation()}
      onChange={() => selection.toggle(item.id)}
    />
  )
}

export function LibraryItemList({
  references,
  rows,
  activeId,
  focusedId,
  selection,
  onActivate,
  onOpen
}: LibraryItemListProps) {
  const classFor = (item: LibraryItem, base: string) =>
    [
      base,
      item.id === activeId ? 'active' : '',
      item.id === focusedId ? 'focused' : '',
      selection.has(item.id) ? 'selected' : '',
      item.archivedAt ? 'archived' : ''
    ]
      .filter(Boolean)
      .join(' ')

  return (
    <>
      {references.length > 0 && (
        <div className="nexus-library-grid" role="listbox" aria-multiselectable="true">
          {references.map((item) => (
            <div
              key={item.id}
              role="option"
              aria-selected={selection.has(item.id)}
              data-library-item={item.id}
              className={classFor(item, 'nexus-library-tile')}
              onClick={(event) => onActivate(item, event)}
              onDoubleClick={() => onOpen(item)}
            >
              <div className="nexus-library-tile-image">
                {item.file ? (
                  <img src={libraryFileUrl(item, 'thumb')} alt={item.title} loading="lazy" />
                ) : (
                  <span className="nexus-library-muted">No preview</span>
                )}
              </div>
              <div className="nexus-library-tile-meta">
                <Tick item={item} selection={selection} />
                <span className="nexus-library-tile-title" title={item.title}>
                  {item.title}
                </span>
                <span className={ACCESS_BADGE[item.aiAccess]}>{ACCESS_LABEL[item.aiAccess]}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {rows.length > 0 && (
        <div className="nexus-library-rows" role="listbox" aria-multiselectable="true">
          {rows.map((item) => (
            <div
              key={item.id}
              role="option"
              aria-selected={selection.has(item.id)}
              data-library-item={item.id}
              className={classFor(item, 'nexus-library-row')}
              onClick={(event) => onActivate(item, event)}
              onDoubleClick={() => onOpen(item)}
            >
              <Tick item={item} selection={selection} />
              <span className="nexus-library-row-kind">{KIND_LABEL[item.kind]}</span>
              <span className="nexus-library-row-main">
                <span className="nexus-library-row-title">
                  {item.isPrimaryBrief && <span className="badge badge-success">Primary</span>}
                  {item.title}
                </span>
                <span className="nexus-library-row-summary">
                  {item.summary || (item.kind === 'link' ? item.url : '')}
                </span>
              </span>
              <span className={ACCESS_BADGE[item.aiAccess]}>{ACCESS_LABEL[item.aiAccess]}</span>
              <span className="nexus-library-row-tags">
                {item.tags.map((tag) => (
                  <span key={tag} className="nexus-library-tag">
                    #{tag}
                  </span>
                ))}
              </span>
              <span className="nexus-library-row-updated" title={item.updatedAt}>
                {relativeTime(item.updatedAt)}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
