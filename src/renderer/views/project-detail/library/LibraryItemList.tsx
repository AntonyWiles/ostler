import type React from 'react'
import type { LibraryItem } from '@shared/nexus-api'
import { Badge, Card, Checkbox, Chip } from '../../../ui'
import { Icon, Image } from '../../../ui/icons'
import type { LibrarySelection } from './useLibrarySelection'
import { ACCESS_LABEL, ACCESS_TONE, KIND_LABEL, libraryFileUrl, relativeTime } from './libraryUi'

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
    <span className="nexus-library-tick" onClick={(event) => event.stopPropagation()}>
      <Checkbox
        label={null}
        aria-label={`Select ${item.title}`}
        checked={selection.has(item.id)}
        tabIndex={-1}
        onChange={() => selection.toggle(item.id)}
      />
    </span>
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
            <Card
              key={item.id}
              role="option"
              aria-selected={selection.has(item.id)}
              data-library-item={item.id}
              interactive
              selected={item.id === activeId}
              padding="none"
              tabIndex={-1}
              className={classFor(item, 'nexus-library-tile')}
              onClick={(event) => onActivate(item, event)}
              onDoubleClick={() => onOpen(item)}
            >
              <div className="nexus-library-tile-image">
                {item.file ? (
                  <img src={libraryFileUrl(item, 'thumb')} alt={item.title} loading="lazy" />
                ) : (
                  <span className="nexus-library-muted">
                    <Icon icon={Image} size="lg" />
                    No preview
                  </span>
                )}
              </div>
              <div className="nexus-library-tile-meta">
                <Tick item={item} selection={selection} />
                <span className="nexus-library-tile-title" title={item.title}>
                  {item.title}
                </span>
                <Badge tone={ACCESS_TONE[item.aiAccess]}>{ACCESS_LABEL[item.aiAccess]}</Badge>
              </div>
            </Card>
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
                  {item.isPrimaryBrief && <Badge tone="success">Primary</Badge>}
                  {item.title}
                </span>
                <span className="nexus-library-row-summary">
                  {item.summary || (item.kind === 'link' ? item.url : '')}
                </span>
              </span>
              <Badge tone={ACCESS_TONE[item.aiAccess]}>{ACCESS_LABEL[item.aiAccess]}</Badge>
              <span className="nexus-library-row-tags">
                {item.tags.map((tag) => (
                  <Chip key={tag}>#{tag}</Chip>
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
