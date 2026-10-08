import { useEffect, useMemo, useState } from 'react'
import { plural } from '@shared/plural'
import { BRAND } from '@shared/brand'
import type { LibraryAiContextSummary, LibraryItem } from '@shared/nexus-api'
import { visionEnabled } from '@shared/nexus-api'
import { useConfig } from '../../hooks/useConfig'
import { LibraryAttachPicker } from '../../components/LibraryAttachPicker'
import { KIND_LABEL } from '../project-detail/library/libraryUi'
import { Badge, Button, IconButton, InlineAlert } from '../../ui'
import { Plus, X } from '../../ui/icons'

interface LibrarySourcesStepProps {
  projectId: string
  /** Selected (removable) items; Always items are added by the AI context itself. */
  selectedIds: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}

/**
 * The plan wizard's Sources step: what Nexus AI will read while it plans.
 * Always items are fixed, selected items can be removed, and more can be
 * added from the Library. The main process re-checks every id.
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
    // selectedKey stands in for selectedIds: re-ask only when the choice changes.
  }, [projectId, selectedKey])

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const always = items.filter((item) => item.aiAccess === 'always' && !item.archivedAt)
  const selected = selectedIds
    .map((id) => byId.get(id))
    .filter(
      (item): item is LibraryItem =>
        Boolean(item) && item!.aiAccess !== 'always' && item!.aiAccess !== 'human-only'
    )
  const vision = config ? visionEnabled(config.ai.vision) : null

  const remove = (id: string) => onChange(selectedIds.filter((candidate) => candidate !== id))
  const toggle = (item: LibraryItem) =>
    onChange(
      selectedIds.includes(item.id)
        ? selectedIds.filter((id) => id !== item.id)
        : [...selectedIds, item.id]
    )

  return (
    <>
      <p>
        {BRAND.aiName} reads these while it plans. Coding agents can&apos;t see the Library, so each
        task it writes says in words what it needs from them.
      </p>

      <section className="dialog-section">
        <h3 className="dialog-section__title">Always included</h3>
        {always.length === 0 ? (
          <p className="dialog-muted">
            Nothing is set to Always. Briefs and guides are by default.
          </p>
        ) : (
          <ul className="plan-sources">
            {always.map((item) => (
              <li key={item.id}>
                <Badge>{KIND_LABEL[item.kind]}</Badge>
                <span className="plan-sources__title" title={item.title}>
                  {item.title}
                </span>
                <span className="dialog-muted">Revision {item.revision}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="dialog-section">
        <h3 className="dialog-section__title">Chosen for this plan</h3>
        {selected.length === 0 ? (
          <p className="dialog-muted">Nothing chosen yet.</p>
        ) : (
          <ul className="plan-sources">
            {selected.map((item) => (
              <li key={item.id}>
                <Badge>{KIND_LABEL[item.kind]}</Badge>
                <span className="plan-sources__title" title={item.title}>
                  {item.title}
                </span>
                <IconButton
                  label={`Remove ${item.title}`}
                  icon={X}
                  size="sm"
                  onClick={() => remove(item.id)}
                  disabled={disabled}
                />
              </li>
            ))}
          </ul>
        )}
        <div className="plan-sources__add">
          <Button
            size="sm"
            icon={Plus}
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((open) => !open)}
            disabled={disabled}
          >
            Add from Library
          </Button>
          {pickerOpen && (
            <LibraryAttachPicker
              items={items.filter((item) => item.aiAccess !== 'always')}
              selectedIds={selectedIds}
              onToggle={toggle}
              onClose={() => setPickerOpen(false)}
            />
          )}
        </div>
      </section>

      {summary && (
        <>
          <p className="dialog-muted">
            {plural(summary.imageCount, 'image')} will be sent to the AI provider
            {summary.imagesDropped > 0 ? ` (${summary.imagesDropped} over the limit left out)` : ''}
            {' · '}
            {summary.totalChars.toLocaleString()} of {summary.budgetChars.toLocaleString()}{' '}
            characters
            {summary.overBudget ? ' (over budget, trimmed)' : ''}
            {vision === null && ' · Checking whether the model reads images…'}
            {vision === true && ' · Images are sent as images'}
          </p>
          {vision === false && summary.imageCount > 0 && (
            <InlineAlert tone="warning">
              Images will be sent as descriptions: this model can&apos;t read images.
            </InlineAlert>
          )}
        </>
      )}
    </>
  )
}
