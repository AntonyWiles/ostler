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
import type { Person } from '@shared/ostler-api'
import { BRAND } from '@shared/brand'
import { mentionLink } from '@shared/mentions'
import { t } from '@shared/i18n'
import { usePeople } from '../context/PeopleContext'
import { Avatar } from '../ui/Avatar'
import { cx } from '../ui/cx'
import { useDismissable } from './useDismissable'
import '../ui/Markdown.css'

const LIMIT = 8

/** Where an `@` was typed (at the start or after a space) and what follows it up to the caret, or null. */
export function findMentionTrigger(
  text: string,
  caret: number
): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const start = before.lastIndexOf('@')
  if (start < 0) return null
  if (start > 0 && !/\s/.test(before[start - 1])) return null
  const query = before.slice(start + 1)
  // A trigger ends at a line break or a bracket, and is short.
  if (/[\n[\]()]/.test(query) || query.length > 40) return null
  return { start, query }
}

/** The people whose names contain `query`, names that start with it first; at most eight. */
export function matchPeople(people: readonly Person[], query: string): Person[] {
  const needle = query.trim().toLowerCase()
  const starts: Person[] = []
  const contains: Person[] = []
  for (const person of people) {
    const name = person.name.toLowerCase()
    if (needle === '' || name.startsWith(needle)) starts.push(person)
    else if (name.includes(needle)) contains.push(person)
  }
  return [...starts, ...contains].slice(0, LIMIT)
}

export interface MentionPicker {
  /** Spread on the textarea (after the item-link picker's): its keys, caret moves and accessible relations. */
  inputProps: {
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
    onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) => void
    'aria-controls'?: string
    'aria-activedescendant'?: string
  }
  /** The picker, shown while `@` is being typed; render it after the textarea. */
  picker: ReactNode
  open: boolean
}

/**
 * Typing `@` in a comment (prompt 14): a picker of the project's people (the
 * ones the assignee picker offers), filtered as the person types. Enter or a
 * click inserts `[@Name](<scheme>://person/<id>)`; Esc leaves the typed text.
 * Mentioning someone grants nothing.
 */
export function useMentionPicker({
  projectId,
  value,
  onChange,
  textRef
}: {
  /** The project whose people are offered; null turns the picker off. */
  projectId: string | null
  value: string
  onChange: (next: string) => void
  textRef: RefObject<HTMLTextAreaElement | null>
}): MentionPicker {
  const listId = useId()
  const people = usePeople()
  const [caret, setCaret] = useState<number | null>(null)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [active, setActive] = useState(0)

  const trigger = caret === null ? null : findMentionTrigger(value, caret)
  const query = trigger?.query ?? ''
  const options =
    projectId !== null && trigger !== null ? matchPeople(people.offered(projectId), query) : []
  const open = trigger !== null && trigger.start !== dismissed && options.length > 0

  useEffect(() => setActive(0), [query])

  const readCaret = useCallback(() => {
    const node = textRef.current
    setCaret(node ? node.selectionStart : null)
  }, [textRef])

  // The caret moves with every keystroke; read it after React has the new value.
  useEffect(() => {
    readCaret()
  }, [value, readCaret])

  useEffect(() => {
    const node = textRef.current
    if (!node) return
    const leave = () => setCaret(null)
    node.addEventListener('blur', leave)
    node.addEventListener('focus', readCaret)
    return () => {
      node.removeEventListener('blur', leave)
      node.removeEventListener('focus', readCaret)
    }
  }, [textRef, readCaret])

  const insert = (person: Person) => {
    if (!trigger || caret === null) return
    const link = `${mentionLink(person, BRAND.urlScheme)} `
    const next = value.slice(0, trigger.start) + link + value.slice(caret)
    const at = trigger.start + link.length
    onChange(next)
    requestAnimationFrame(() => {
      const node = textRef.current
      if (!node) return
      node.focus()
      node.setSelectionRange(at, at)
      setCaret(at)
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return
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
        {t('common:mentions.picker')}
      </div>
      <ul role="listbox" id={listId} aria-labelledby={`${listId}-label`}>
        {options.map((person, index) => (
          <li
            key={person.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            className={cx('ui-item-link-picker__option', index === active && 'is-active')}
            // Keep the caret in the textarea while choosing with the mouse.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(person)}
          >
            <Avatar name={person.name} color={person.color} initials={person.initials} size="sm" />
            <span className="ui-item-link-picker__title">{person.name}</span>
          </li>
        ))}
      </ul>
    </div>
  ) : null

  return {
    inputProps: {
      onKeyDown,
      onSelect: readCaret,
      ...(open ? { 'aria-controls': listId, 'aria-activedescendant': optionId(active) } : {})
    },
    picker,
    open
  }
}
