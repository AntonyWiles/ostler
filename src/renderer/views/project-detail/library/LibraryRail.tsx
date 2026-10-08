import type { LibraryAiAccess, LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { LIBRARY_MAX_ALWAYS_IMAGES } from '@shared/nexus-api'
import { ACCESS_OPTIONS, LIBRARY_SECTIONS, type LibrarySection } from './libraryUi'

interface LibraryRailProps {
  /** Every item, archived included: the rail counts from these. */
  items: LibraryItem[]
  section: LibrarySection
  onSection(section: LibrarySection): void
  access: LibraryAiAccess | null
  onAccess(access: LibraryAiAccess | null): void
  tag: string | null
  onTag(tag: string | null): void
  archived: boolean
  onArchived(archived: boolean): void
  context: LibraryAiContextSummary | null
}

export function LibraryRail({
  items,
  section,
  onSection,
  access,
  onAccess,
  tag,
  onTag,
  archived,
  onArchived,
  context
}: LibraryRailProps) {
  const live = items.filter((item) => !item.archivedAt)
  const archivedCount = items.length - live.length
  const countFor = (id: LibrarySection) =>
    id === 'all' ? live.length : live.filter((item) => item.kind === id).length
  const accessCount = (id: LibraryAiAccess) => live.filter((item) => item.aiAccess === id).length
  const tags = [...new Set(live.flatMap((item) => item.tags))].sort((a, b) => a.localeCompare(b))

  return (
    <aside className="nexus-library-rail" aria-label="Library filters">
      <nav className="nexus-library-rail-group">
        {LIBRARY_SECTIONS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`nexus-library-rail-item${section === entry.id && !archived ? ' active' : ''}`}
            onClick={() => {
              onArchived(false)
              onSection(entry.id)
            }}
          >
            <span>{entry.label}</span>
            <span className="nexus-library-rail-count">{countFor(entry.id)}</span>
          </button>
        ))}
      </nav>

      <section className="nexus-library-rail-group nexus-library-context">
        <div className="nexus-project-task-kicker">{BRAND.aiName} context</div>
        {context ? (
          <>
            <div
              className={`nexus-library-meter${context.overBudget ? ' over' : ''}`}
              title={`Text from Always items sent with every ${BRAND.aiName} request`}
            >
              <div className="nexus-library-meter-label">
                <span>Text</span>
                <span>
                  {context.totalChars.toLocaleString()} / {context.budgetChars.toLocaleString()}
                </span>
              </div>
              <div className="nexus-library-meter-track">
                <div
                  className="nexus-library-meter-fill"
                  style={{
                    width: `${Math.min(100, (context.totalChars / Math.max(1, context.budgetChars)) * 100)}%`
                  }}
                />
              </div>
              {context.overBudget && (
                <div className="nexus-library-meter-note">Over budget: some text is cut.</div>
              )}
            </div>
            <div
              className={`nexus-library-meter-label${context.imagesDropped > 0 ? ' over' : ''}`}
              title={
                context.imagesDropped > 0
                  ? `${plural(context.imagesDropped, 'Always image')} over the limit ${context.imagesDropped === 1 ? 'is' : 'are'} not sent`
                  : `Images from Always items sent with every ${BRAND.aiName} request`
              }
            >
              <span>Images</span>
              <span>
                {context.imageCount} of {LIBRARY_MAX_ALWAYS_IMAGES}
              </span>
            </div>
          </>
        ) : (
          <div className="nexus-library-muted">Loading…</div>
        )}
        {ACCESS_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`nexus-library-rail-item${access === option.id ? ' active' : ''}`}
            aria-pressed={access === option.id}
            onClick={() => onAccess(access === option.id ? null : option.id)}
          >
            <span>{option.label}</span>
            <span className="nexus-library-rail-count">{accessCount(option.id)}</span>
          </button>
        ))}
      </section>

      {tags.length > 0 && (
        <section className="nexus-library-rail-group">
          <div className="nexus-project-task-kicker">Tags</div>
          {tags.map((name) => (
            <button
              key={name}
              type="button"
              className={`nexus-library-rail-item${tag === name ? ' active' : ''}`}
              aria-pressed={tag === name}
              onClick={() => onTag(tag === name ? null : name)}
            >
              <span>#{name}</span>
            </button>
          ))}
        </section>
      )}

      <section className="nexus-library-rail-group">
        <button
          type="button"
          className={`nexus-library-rail-item${archived ? ' active' : ''}`}
          aria-pressed={archived}
          onClick={() => onArchived(!archived)}
        >
          <span>Archived</span>
          <span className="nexus-library-rail-count">{archivedCount}</span>
        </button>
      </section>
    </aside>
  )
}
