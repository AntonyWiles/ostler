import type { LibraryAiAccess, LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { plural } from '@shared/plural'
import { LIBRARY_MAX_ALWAYS_IMAGES } from '@shared/nexus-api'
import { ProgressBar } from '../../../ui'
import { ACCESS_OPTIONS } from './libraryUi'

interface LibraryRailProps {
  /** Every item, archived included: the rail counts from these. */
  items: LibraryItem[]
  access: LibraryAiAccess | null
  onAccess(access: LibraryAiAccess | null): void
  tag: string | null
  onTag(tag: string | null): void
  context: LibraryAiContextSummary | null
}

export function LibraryRail({ items, access, onAccess, tag, onTag, context }: LibraryRailProps) {
  const live = items.filter((item) => !item.archivedAt)
  const accessCount = (id: LibraryAiAccess) => live.filter((item) => item.aiAccess === id).length
  const tags = [...new Set(live.flatMap((item) => item.tags))].sort((a, b) => a.localeCompare(b))

  return (
    <aside className="nexus-library-rail" aria-label="Library filters">
      <section className="nexus-library-rail-group nexus-library-context">
        <div className="nexus-library-kicker">{BRAND.aiName} context</div>
        {context ? (
          <>
            <div title={`Text from Always items sent with every ${BRAND.aiName} request`}>
              <ProgressBar
                label="Text"
                showLabel
                value={Math.min(context.totalChars, context.budgetChars)}
                max={Math.max(1, context.budgetChars)}
                valueText={`${context.totalChars.toLocaleString()} / ${context.budgetChars.toLocaleString()}`}
                tone={context.overBudget ? 'danger' : 'accent'}
              />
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
          <div className="nexus-library-kicker">Tags</div>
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
    </aside>
  )
}
