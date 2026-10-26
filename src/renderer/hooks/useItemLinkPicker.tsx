import {
  useCallback,
  useEffect,
  useId,
  useState,
  type RefObject,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent
} from 'react'
import type { LinkTargetKind, SearchResult } from '@shared/ostler-api'
import { BRAND } from '@shared/brand'
import { itemLinkUrl } from '@shared/item-links'
import { t } from '@shared/i18n'
import { ITEM_LINK_ICONS, itemKindLabel } from '../ui/Markdown'
import { Icon } from '../ui/icons'
import { cx } from '../ui/cx'
import { useDismissable } from './useDismissable'
import '../ui/Markdown.css'

const KINDS: readonly LinkTargetKind[] = ['task', 'milestone', 'decision', 'library']
const LIMIT = 8
const SEARCH_DELAY_MS = 120

/** Where `[[` was typed and what follows it up to the caret, or null. */
export function findLinkTrigger(
  text: string,
  caret: number
): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const start = before.lastIndexOf('[[')
  if (start < 0) return null
  const query = before.slice(start + 2)
  // A trigger ends at a line break or a closing bracket, and is short.
  if (/[\n\]]/.test(query) || query.length > 80) return null
  return { start, query }
}

/** The words of a link: a title with its brackets escaped, so the Markdown stays a link. */
function linkWords(title: string): string {
  return title.replace(/([[\]\\])/g, '\\$1')
}

/** One item a link can point at: a search hit of a kind links take. */
export interface LinkTargetOption {
  kind: LinkTargetKind
  id: string
  projectId: string
  title: string
}

/** How long after typing stops a link-target search runs. */
export const LINK_SEARCH_DELAY_MS = SEARCH_DELAY_MS

/**
 * The project's tasks, milestones, decisions and Library items matching
 * `query`, best first (at most eight): the one search behind every link
 * picker, the `[[` picker and the whiteboard's Link dialog alike. Rejects
 * with the search's error when it fails.
 */
export async function searchLinkTargets(
  projectId: string,
  query: string
): Promise<LinkTargetOption[]> {
  const result = await window.ostlerAPI.search(query, {
    projectId,
    types: [...KINDS],
    limit: LIMIT
  })
  if (!result.ok) throw new Error(result.error)
  return result.value
    .filter((hit): hit is SearchResult & { type: LinkTargetKind } =>
      (KINDS as readonly string[]).includes(hit.type)
    )
    .map((hit) => ({ kind: hit.type, id: hit.id, projectId: hit.projectId, title: hit.title }))
}

type Option = LinkTargetOption

export interface ItemLinkPicker {
  /** Spread on the textarea: its keys, caret moves and accessible relations. */
  inputProps: {
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
    onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) => void
    'aria-autocomplete': 'list'
    'aria-controls'?: string
    'aria-activedescendant'?: string
  }
  /** The picker, shown while `[[` is being typed; render it after the textarea. */
  picker: ReactNode
  open: boolean
}

/**
 * Typing `[[` in a text (N4.4a): a picker of the project's tasks,
 * milestones, decisions and Library items, searched as the person types
 * (through search, best first). Enter or a click inserts
 * `[Title](<scheme>://<kind>/<project>/<id>)`; Esc leaves the typed text.
 * One hook for every editor that takes links: a task's description, a
 * comment, a decision's fields and the Library editor.
 */
export function useItemLinkPicker({
  projectId,
  value,
  onChange,
  textRef
}: {
  /** The project whose items are offered; null turns the picker off. */
  projectId: string | null
  value: string
  onChange: (next: string) => void
  /** The textarea the text is typed in. */
  textRef: RefObject<HTMLTextAreaElement | null>
}): ItemLinkPicker {
  const listId = useId()
  const element = textRef
  const [caret, setCaret] = useState<number | null>(null)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [options, setOptions] = useState<Option[]>([])
  const [active, setActive] = useState(0)

  const trigger = caret === null ? null : findLinkTrigger(value, caret)
  const open = projectId !== null && trigger !== null && trigger.start !== dismissed
  const query = open ? trigger.query.trim() : ''

  const readCaret = useCallback(() => {
    const node = element.current
    setCaret(node ? node.selectionStart : null)
  }, [])

  // The caret moves with every keystroke; read it after React has the new value.
  useEffect(() => {
    readCaret()
  }, [value, readCaret])

  // Leaving the text closes the picker; coming back reads the caret again.
  useEffect(() => {
    const node = element.current
    if (!node) return
    const leave = () => setCaret(null)
    node.addEventListener('blur', leave)
    node.addEventListener('focus', readCaret)
    return () => {
      node.removeEventListener('blur', leave)
      node.removeEventListener('focus', readCaret)
    }
  }, [element, readCaret])

  useEffect(() => {
    if (!open || query === '' || projectId === null) {
      setOptions([])
      return
    }
    let live = true
    const timer = window.setTimeout(() => {
      searchLinkTargets(projectId, query).then(
        (found) => {
          if (!live) return
          setOptions(found)
          setActive(0)
        },
        // A failed search leaves the list as it was.
        () => {}
      )
    }, SEARCH_DELAY_MS)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [open, query, projectId])

  const insert = (option: Option) => {
    if (!trigger || caret === null) return
    const link = `[${linkWords(option.title)}](${itemLinkUrl(option, BRAND.urlScheme)})`
    const next = value.slice(0, trigger.start) + link + value.slice(caret)
    const at = trigger.start + link.length
    onChange(next)
    setOptions([])
    requestAnimationFrame(() => {
      const node = element.current
      if (!node) return
      node.focus()
      node.setSelectionRange(at, at)
      setCaret(at)
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || options.length === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) => (current + step + options.length) % options.length)
    } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      event.stopPropagation()
      insert(options[Math.min(active, options.length - 1)])
    }
  }

  // Esc closes the picker, not the drawer or dialog around it, and leaves the typed text.
  const escape = useDismissable(() => setDismissed(trigger?.start ?? null), {
    enabled: open,
    closeOnBackdrop: false
  })

  const optionId = (index: number) => `${listId}-option-${index}`
  const picker = open ? (
    <div className="ui-item-link-picker" ref={escape.ref}>
      <div className="ui-item-link-picker__label" id={`${listId}-label`}>
        {query === '' ? t('common:itemLinks.pickerHint') : t('common:itemLinks.picker')}
      </div>
      <ul role="listbox" id={listId} aria-labelledby={`${listId}-label`}>
        {options.map((option, index) => (
          <li
            key={`${option.kind}:${option.id}`}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            className={cx('ui-item-link-picker__option', index === active && 'is-active')}
            // Keep the caret in the textarea while choosing with the mouse.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(option)}
          >
            <Icon icon={ITEM_LINK_ICONS[option.kind]} />
            <span className="ui-item-link-picker__title">{option.title}</span>
            <span className="ui-item-link-picker__kind">{itemKindLabel(option.kind)}</span>
          </li>
        ))}
      </ul>
      {query !== '' && options.length === 0 && (
        <div className="ui-item-link-picker__empty">{t('common:itemLinks.noMatches')}</div>
      )}
    </div>
  ) : null

  return {
    inputProps: {
      onKeyDown,
      onSelect: readCaret,
      'aria-autocomplete': 'list',
      ...(open ? { 'aria-controls': listId } : {}),
      ...(open && options.length > 0 ? { 'aria-activedescendant': optionId(active) } : {})
    },
    picker,
    open
  }
}
