import { useEffect, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import type { ItemLinkInfo, ItemLinkRef, LinkTargetKind } from '@shared/nexus-api'
import { BRAND } from '@shared/brand'
import { extractItemLinks, itemLinkTarget } from '@shared/item-links'
import { t } from '@shared/i18n'
import { itemPath } from '../navigation/paths'
import { StatusBadge } from './StatusBadge'
import { VisuallyHidden } from './VisuallyHidden'
import { FileText, Icon, ListChecks, Milestone, Scale, type LucideIcon } from './icons'
import { cx } from './cx'
import './Markdown.css'

/** Each kind of linked item's icon: the same ones search shows. */
export const ITEM_LINK_ICONS: Record<LinkTargetKind, LucideIcon> = {
  task: ListChecks,
  milestone: Milestone,
  decision: Scale,
  library: FileText
}

export function itemKindLabel(kind: LinkTargetKind): string {
  return t(`common:itemLinks.kinds.${kind}`)
}

/**
 * The sanitiser's schema (N4.4a): the default, which strips scripts, event
 * handlers and every scheme but the web's, plus Nexus's own scheme for
 * `href`. The URL transform below lets that scheme through only in the
 * item-link shapes, so the two together allow exactly those links.
 */
const SCHEMA = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), BRAND.urlScheme]
  }
}

const OWN_SCHEME = `${BRAND.urlScheme}:`

/** react-markdown's own transform, except that an item link survives it; any other link of ours does not. */
export function markdownUrlTransform(url: string): string {
  if (url.slice(0, OWN_SCHEME.length).toLowerCase() === OWN_SCHEME) {
    return itemLinkTarget(url, BRAND.urlScheme) ? url : ''
  }
  return defaultUrlTransform(url)
}

const refKey = (ref: { kind: string; id: string }) => `${ref.kind}:${ref.id}`

/**
 * The current titles of the items a text links to: one call per text, again
 * only when its links or `refreshKey` change. Texts with no links call nothing.
 */
function useItemLinkInfo(refs: ItemLinkRef[], refreshKey: unknown): Map<string, ItemLinkInfo> {
  const [info, setInfo] = useState<Map<string, ItemLinkInfo>>(() => new Map())
  const key = refs.map(refKey).join(',')
  useEffect(() => {
    if (refs.length === 0) return
    let live = true
    void window.nexusAPI.resolveItemLinks(refs).then((result) => {
      if (!live || !result.ok) return
      setInfo(new Map(result.value.map((entry) => [refKey(entry), entry])))
    })
    return () => {
      live = false
    }
    // `key` stands for `refs`, which is a new array each render.
  }, [key, refreshKey])
  return info
}

export interface MarkdownProps {
  /** The Markdown text. */
  children: string
  /** Read linked items' titles again when this changes (a view's records, for instance). */
  refreshKey?: unknown
  /** A class for a wrapping `div`; without one the Markdown has no wrapper. */
  className?: string
  /**
   * A control after a list item's words (N4.4b's Make a task), given the
   * item's first line in the text, counted from 0; null for none.
   */
  listItemAction?: (line: number) => ReactNode
}

/**
 * The one way Nexus shows Markdown (N4.4a): sanitised, so scripts,
 * `javascript:` and other unknown schemes stay inert, with links to Nexus's
 * own items drawn as chips that show the item's current title (and a task's
 * status), whatever words the Markdown holds. A chip opens its item in Nexus;
 * an item that is gone reads "Deleted item".
 */
export function Markdown({ children, refreshKey, className, listItemAction }: MarkdownProps) {
  const refs = useMemo(() => extractItemLinks(children, BRAND.urlScheme), [children])
  const info = useItemLinkInfo(refs, refreshKey)
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children: words, node: _node, ...rest }) => {
        const ref = href ? itemLinkTarget(href, BRAND.urlScheme) : null
        if (!ref) {
          return (
            <a href={href} {...rest}>
              {words}
            </a>
          )
        }
        return <ItemLinkChip target={ref} info={info.get(refKey(ref))} words={words} />
      },
      ...(listItemAction
        ? {
            li: ({ node, children: content, ...rest }) => {
              const line = node?.position?.start.line
              const action = line ? listItemAction(line - 1) : null
              return (
                <li {...rest}>
                  {content}
                  {action && <span className="ui-markdown-li-action">{action}</span>}
                </li>
              )
            }
          }
        : {})
    }),
    [info, listItemAction]
  )
  const body = (
    <ReactMarkdown
      rehypePlugins={[[rehypeSanitize, SCHEMA]]}
      urlTransform={markdownUrlTransform}
      components={components}
    >
      {children}
    </ReactMarkdown>
  )
  return className ? <div className={className}>{body}</div> : body
}

/** A link to an item: its current title, or "Deleted item"; opens the item. */
function ItemLinkChip({
  target,
  info,
  words
}: {
  target: ItemLinkRef
  info: ItemLinkInfo | undefined
  words: ReactNode
}) {
  const routed = useInRouterContext()
  if (info && !info.exists) {
    return (
      <span className="ui-item-link is-deleted">
        <Icon icon={ITEM_LINK_ICONS[target.kind]} />
        <span className="ui-item-link__title">{t('common:itemLinks.deletedItem')}</span>
      </span>
    )
  }
  return routed ? (
    <RoutedItemLink target={target} info={info} words={words} />
  ) : (
    <ItemLinkButton target={target} info={info} words={words} />
  )
}

function RoutedItemLink(props: { target: ItemLinkRef; info?: ItemLinkInfo; words: ReactNode }) {
  const navigate = useNavigate()
  const { target } = props
  return (
    <ItemLinkButton
      {...props}
      onOpen={() => navigate(itemPath(target.kind, target.projectId, target.id))}
    />
  )
}

function ItemLinkButton({
  target,
  info,
  words,
  onOpen
}: {
  target: ItemLinkRef
  info?: ItemLinkInfo
  words: ReactNode
  onOpen?: () => void
}) {
  const title = info?.title ?? null
  return (
    <button
      type="button"
      className={cx('ui-item-link', !title && 'is-loading')}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onOpen?.()
      }}
    >
      {info?.status ? (
        <StatusBadge status={info.status} iconOnly projectId={target.projectId} />
      ) : (
        <Icon icon={ITEM_LINK_ICONS[target.kind]} />
      )}
      <VisuallyHidden>{itemKindLabel(target.kind)}: </VisuallyHidden>
      <span className="ui-item-link__title">{title ?? words}</span>
    </button>
  )
}
