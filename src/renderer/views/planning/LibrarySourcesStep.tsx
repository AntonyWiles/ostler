import { useEffect, useMemo, useState } from 'react'
import type { LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { visionEnabled } from '@shared/nexus-api'
import { useConfig } from '../../hooks/useConfig'
import { LibraryAttachPicker } from '../../components/LibraryAttachPicker'
import { KIND_LABEL } from '../project-detail/library/libraryUi'

interface LibrarySourcesStepProps {
  projectId: string
  /** Selected (removable) items; Always items are added by the AI context itself. */
  selectedIds: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}

/**
 * The Agent Plan wizard's Sources step: what Nexus AI will read while it
 * plans. Always items are fixed, selected items can be removed, and more can
 * be added from the Library. The main process re-checks every id.
 */
export function LibrarySourcesStep({
  projectId,
  selectedIds,
  onChange,
  disabled
}: LibrarySourcesStepProps) {
  const { config } = useConfig()
  const [items, setItems] = useState<LibraryItem[]>([])
  const [summary, setSummary] = useState<LibraryAiContextSummary | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  useEffect(() => {
    let active = true
    void window.nexusAPI.listLibraryItems(projectId, {}).then((result) => {
      if (active && result.ok) setItems(result.value)
    })
    return () => {
      active = false
    }
  }, [projectId])

  const selectedKey = selectedIds.join(',')
  useEffect(() => {
    let active = true
    void window.nexusAPI.getLibraryAiContextSummary(projectId, selectedIds).then((result) => {
      if (active && result.ok) setSummary(result.value)
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, selectedKey])

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const always = items.filter((item) => item.aiAccess === 'always' && !item.archivedAt)
  const selected = selectedIds
    .map((id) => byId.get(id))
    .filter(
      (item): item is LibraryItem =>
        Boolean(item) && item!.aiAccess !== 'always' && item!.aiAccess !== 'human-only'
    )
  const vision = config ? visionEnabled(config.ai.vision, config.ai.model) : null

  const remove = (id: string) => onChange(selectedIds.filter((candidate) => candidate !== id))
  const toggle = (item: LibraryItem) =>
    onChange(
      selectedIds.includes(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id]
    )

  return (
    <div className="nexus-agent-plan-sources">
      <p>
        Nexus AI reads these while it plans. The coding agents will not see the Library, so each
        task it writes says in words what it needs from them.
      </p>

      <div className="nexus-agent-plan-list">
        <span>Always included</span>
        {always.length === 0 ? (
          <p className="nexus-agent-plan-sources-empty">
            No Always items. Briefs and guides are Always by default.
          </p>
        ) : (
          <ul className="nexus-agent-plan-sources-list">
            {always.map((item) => (
              <li key={item.id}>
                <span className="nexus-library-attach-kind">{KIND_LABEL[item.kind]}</span>
                <span className="nexus-agent-plan-sources-title">{item.title}</span>
                <span className="nexus-agent-plan-sources-fixed">r{item.revision} · fixed</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="nexus-agent-plan-list">
        <span>Selected for this plan</span>
        {selected.length === 0 ? (
          <p className="nexus-agent-plan-sources-empty">Nothing selected.</p>
        ) : (
          <ul className="nexus-agent-plan-sources-list">
            {selected.map((item) => (
              <li key={item.id}>
                <span className="nexus-library-attach-kind">{KIND_LABEL[item.kind]}</span>
                <span className="nexus-agent-plan-sources-title">{item.title}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Remove ${item.title}`}
                  onClick={() => remove(item.id)}
                  disabled={disabled}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="nexus-agent-plan-sources-add">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setPickerOpen((open) => !open)}
            disabled={disabled}
          >
            + Add from Library
          </button>
          {pickerOpen && (
            <LibraryAttachPicker
              items={items.filter((item) => item.aiAccess !== 'always')}
              selectedIds={selectedIds}
              onToggle={toggle}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
      </div>

      {summary && (
        <p className="nexus-agent-plan-sources-meter">
          {summary.imageCount} image{summary.imageCount === 1 ? '' : 's'} will be sent to the AI
          provider
          {summary.imagesDropped > 0 ? ` (${summary.imagesDropped} over the limit left out)` : ''}
          {' · '}
          {vision === null
            ? 'Checking whether the model reads images…'
            : vision
              ? 'The model reads images'
              : 'The model does not read images, so they are sent as descriptions'}
          {' · '}
          {summary.totalChars.toLocaleString()} of {summary.budgetChars.toLocaleString()}{' '}
          characters
          {summary.overBudget ? ' (over budget, trimmed)' : ''}
        </p>
      )}
    </div>
  )
}
