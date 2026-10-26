import { useEffect, useRef, useState } from 'react'
import type { LibraryItem } from '@shared/ostler-api'
import { t } from '@shared/i18n'
import { Button, EmptyState, InlineAlert, Spinner } from '../../../ui'
import { Plus, Presentation } from '../../../ui/icons'
import { relativeTime } from '../../project-detail/library/libraryUi'

export interface PlanWhiteboardList {
  /** The project's whiteboards that are not archived, newest first. */
  items: LibraryItem[]
  loaded: boolean
  error: string | null
}

/** The project's whiteboards for the Plan, read again when the Library changes. */
export function usePlanWhiteboards(projectId: string): PlanWhiteboardList {
  const [list, setList] = useState<PlanWhiteboardList>({ items: [], loaded: false, error: null })

  useEffect(() => {
    let current = true
    const load = () =>
      void window.ostlerAPI.listLibraryItems(projectId, { kind: 'whiteboard' }).then((result) => {
        if (!current) return
        if (!result.ok) {
          setList((before) => ({ ...before, loaded: true, error: result.error }))
          return
        }
        const items = result.value
          .filter((item) => item.kind === 'whiteboard' && !item.archivedAt)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        setList({ items, loaded: true, error: null })
      })
    load()
    const stop = window.ostlerAPI.onProjectStateChange((update) => {
      if (update.projectId === projectId && update.field === 'library') load()
    })
    return () => {
      current = false
      stop()
    }
  }, [projectId])

  return list
}

const NUMBER_MARK = '\u0001'

/**
 * A new whiteboard's title: "Whiteboard N", N the smallest number no title of
 * that form uses, so a project's first board is "Whiteboard 1".
 */
export function nextWhiteboardTitle(titles: readonly string[]): string {
  const [before, after = ''] = t('views:planView.whiteboards.defaultTitle', {
    number: NUMBER_MARK
  }).split(NUMBER_MARK)
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^${escape(before)}(\\d+)${escape(after)}$`)
  const used = new Set<number>()
  for (const title of titles) {
    const match = pattern.exec(title.trim())
    if (match) used.add(Number(match[1]))
  }
  let number = 1
  while (used.has(number)) number++
  return t('views:planView.whiteboards.defaultTitle', { number })
}

export interface PlanWhiteboardsProps {
  projectId: string
  list: PlanWhiteboardList
  onOpen(whiteboardId: string): void
  /** Run New whiteboard once, as soon as the list is loaded (`?newWhiteboard=1`). */
  createNow?: boolean
  /** After `createNow`'s board is made (its id), or making it failed (null). */
  onCreatedNow?(whiteboardId: string | null): void
}

/** The Plan's Whiteboards pane: the project's whiteboards, and New whiteboard. */
export function PlanWhiteboards({
  projectId,
  list,
  onOpen,
  createNow = false,
  onCreatedNow
}: PlanWhiteboardsProps) {
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  /** The one New whiteboard action; the new board's id, or null when it failed. */
  const create = async (): Promise<string | null> => {
    setCreating(true)
    setCreateError(null)
    const title = nextWhiteboardTitle(list.items.map((item) => item.title))
    const result = await window.ostlerAPI.createWhiteboard(projectId, { title })
    setCreating(false)
    if (result.ok) return result.value.item.id
    setCreateError(result.error)
    return null
  }

  const createdNow = useRef(false)
  useEffect(() => {
    if (!createNow) createdNow.current = false
    if (!createNow || !list.loaded || createdNow.current) return
    createdNow.current = true
    void create().then((id) => onCreatedNow?.(id))
  }, [createNow, list.loaded])

  const error = createError ?? list.error
  return (
    <div className="plan-step">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {!list.loaded ? (
        <Spinner label={t('views:planView.whiteboards.loading')} />
      ) : list.items.length === 0 ? (
        <EmptyState
          headingLevel={3}
          icon={Presentation}
          title={t('views:planView.whiteboards.emptyTitle')}
          description={t('views:planView.whiteboards.emptyDescription')}
        />
      ) : (
        <ul className="plan-step__list">
          {list.items.map((item) => (
            <li key={item.id} className="plan-step__item">
              <div className="plan-step__item-head">
                <span className="plan-step__item-name">{item.title}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('views:planView.whiteboards.openNamed', { title: item.title })}
                  onClick={() => onOpen(item.id)}
                >
                  {t('views:planView.whiteboards.open')}
                </Button>
              </div>
              <p className="plan-step__item-meta">
                {t('views:planView.whiteboards.updated', { time: relativeTime(item.updatedAt) })}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="plan-step__actions">
        <Button
          variant={list.loaded && list.items.length === 0 ? 'primary' : 'secondary'}
          icon={Plus}
          loading={creating}
          onClick={() =>
            void create().then((id) => {
              if (id) onOpen(id)
            })
          }
        >
          {t('views:planView.whiteboards.new')}
        </Button>
      </div>
    </div>
  )
}
