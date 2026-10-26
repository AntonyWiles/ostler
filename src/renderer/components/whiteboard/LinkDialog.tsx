import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'
import { itemLinkUrl } from '@shared/item-links'
import { cleanWhiteboardLink } from '@shared/whiteboard/model'
import {
  LINK_SEARCH_DELAY_MS,
  searchLinkTargets,
  type LinkTargetOption
} from '../../hooks/useItemLinkPicker'
import { Button, Dialog, ErrorText, TextField } from '../../ui'
import { ITEM_LINK_ICONS, itemKindLabel } from '../../ui/ItemLinkChip'
import { Icon } from '../../ui/icons'
import { cx } from '../../ui/cx'
import '../../ui/Markdown.css'

export interface LinkDialogProps {
  /**
   * `link` links the selected object; `card` places a new card. A card takes
   * item links only, so the Web address field is hidden for both `card` and
   * `itemsOnly`.
   */
  mode: 'link' | 'card'
  /** The object being linked is a card: only item links are offered. */
  itemsOnly?: boolean
  /** The project searched; null leaves only the Web address field. */
  projectId: string | null
  /** The spoken name of the object being linked (mode `link`). */
  objectName?: string
  /** The object has a link that Remove link would clear. */
  canRemove?: boolean
  /** The chosen link (an item link or a web address), or null to remove the link. */
  onChoose(url: string | null): void
  onClose(): void
}

/**
 * The whiteboard's Link dialog (plan `docs/plans/whiteboards/`, prompt 12,
 * D10): find a task, milestone, decision or Library item with the same search
 * as the `[[` picker (`searchLinkTargets`), or type a web address. Arrow keys
 * move through the results and Enter chooses one. Mount it only while open.
 */
export function LinkDialog({
  mode,
  itemsOnly = false,
  projectId,
  objectName,
  canRemove = false,
  onChoose,
  onClose
}: LinkDialogProps) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<LinkTargetOption[]>([])
  const [active, setActive] = useState(0)
  const [searched, setSearched] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [web, setWeb] = useState('')
  const [webError, setWebError] = useState<string | null>(null)
  const webShown = mode === 'link' && !itemsOnly
  const trimmed = query.trim()

  useEffect(() => {
    if (trimmed === '' || projectId === null) {
      setOptions([])
      setSearched(false)
      return
    }
    let live = true
    const timer = window.setTimeout(() => {
      searchLinkTargets(projectId, trimmed).then(
        (found) => {
          if (!live) return
          setOptions(found)
          setActive(0)
          setSearched(true)
          setSearchError(null)
        },
        (error: unknown) => {
          if (live) setSearchError(error instanceof Error ? error.message : String(error))
        }
      )
    }, LINK_SEARCH_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [trimmed, projectId])

  const chooseOption = (option: LinkTargetOption) => onChoose(itemLinkUrl(option, BRAND.urlScheme))

  /** Link (or Add card): the typed web address when there is one, otherwise the highlighted result. */
  const submit = () => {
    if (webShown && web.trim() !== '') {
      try {
        onChoose(cleanWhiteboardLink(web))
      } catch {
        setWebError(t('library:whiteboard.link.webInvalid'))
      }
      return
    }
    const option = options[Math.min(active, options.length - 1)]
    if (option) chooseOption(option)
  }

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) => (current + step + options.length) % options.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = options[Math.min(active, options.length - 1)]
      if (option) chooseOption(option)
    }
  }

  const optionId = (index: number) => `${listId}-option-${index}`
  const canSubmit = (webShown && web.trim() !== '') || options.length > 0
  const card = mode === 'card'

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(card ? 'library:whiteboard.link.cardTitle' : 'library:whiteboard.link.title')}
      description={
        card
          ? t('library:whiteboard.link.cardDescription')
          : t(
              itemsOnly
                ? 'library:whiteboard.link.cardLinkDescription'
                : 'library:whiteboard.link.description',
              { name: objectName ?? '' }
            )
      }
      footer={
        <>
          {canRemove && !card && !itemsOnly && (
            <Button variant="ghost" onClick={() => onChoose(null)}>
              {t('library:whiteboard.link.remove')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('library:whiteboard.link.cancel')}
          </Button>
          <Button variant="primary" disabled={!canSubmit} onClick={submit}>
            {t(card ? 'library:whiteboard.link.addCard' : 'library:whiteboard.link.link')}
          </Button>
        </>
      }
    >
      {projectId !== null && (
        <div className="wb-link-dialog__search">
          <TextField
            label={t('library:whiteboard.link.search')}
            hint={t('library:whiteboard.link.searchHint')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKeyDown}
            role="combobox"
            aria-expanded={options.length > 0}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={options.length > 0 ? optionId(active) : undefined}
            data-autofocus=""
          />
          <ul
            role="listbox"
            id={listId}
            aria-label={t('library:whiteboard.link.results')}
            className="wb-link-dialog__results"
          >
            {options.map((option, index) => (
              <li
                key={`${option.kind}:${option.id}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                className={cx('ui-item-link-picker__option', index === active && 'is-active')}
                // Keep focus in the search field while choosing with the mouse.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseOption(option)}
              >
                <Icon icon={ITEM_LINK_ICONS[option.kind]} />
                <span className="ui-item-link-picker__title">{option.title}</span>
                <span className="ui-item-link-picker__kind">{itemKindLabel(option.kind)}</span>
              </li>
            ))}
          </ul>
          {searched && options.length === 0 && !searchError && (
            <p className="wb-link-dialog__empty">{t('library:whiteboard.link.noMatches')}</p>
          )}
          {searchError && (
            <ErrorText>
              {t('library:whiteboard.link.searchFailed', { error: searchError })}
            </ErrorText>
          )}
        </div>
      )}
      {webShown && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <TextField
            label={t('library:whiteboard.link.web')}
            hint={t('library:whiteboard.link.webHint')}
            error={webError ?? undefined}
            type="url"
            inputMode="url"
            value={web}
            onChange={(event) => {
              setWeb(event.target.value)
              setWebError(null)
            }}
            {...(projectId === null ? { 'data-autofocus': '' } : {})}
          />
        </form>
      )}
    </Dialog>
  )
}
