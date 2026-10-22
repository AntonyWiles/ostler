import {
  cloneElement,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type Ref
} from 'react'
import { MenuList, useMenuEntries, type MenuItems } from './Menu'
import { assignRef } from './assign-ref'
import './ContextMenu.css'

type TargetProps = {
  ref?: Ref<HTMLElement>
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
}

export interface ContextMenuProps {
  /** Names the menu ("Task actions"). */
  label: string
  /** The entries, or a function that builds them when the menu opens. */
  items: MenuItems
  /** The element the menu belongs to. It should be focusable for keyboard use. */
  children: ReactElement<TargetProps>
}

/**
 * A menu on right-click, Shift+F10 or the Menu key, at the pointer or (from
 * the keyboard) at the element. Same keyboard model as Menu.
 */
export function ContextMenu({ label, items, children }: ContextMenuProps) {
  const targetRef = useRef<HTMLElement | null>(null)
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null)
  const entries = useMenuEntries(items, point !== null)
  const props = children.props

  return (
    <>
      {cloneElement(children, {
        ref: (node: HTMLElement | null) => {
          targetRef.current = node
          assignRef(props.ref, node)
        },
        onContextMenu: (event: MouseEvent<HTMLElement>) => {
          props.onContextMenu?.(event)
          if (event.defaultPrevented) return
          event.preventDefault()
          setPoint({ x: event.clientX, y: event.clientY })
        },
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
          props.onKeyDown?.(event)
          if (event.defaultPrevented) return
          if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            setPoint({ x: rect.left, y: rect.bottom })
          }
        }
      })}
      <MenuList
        label={label}
        entries={entries}
        open={point !== null}
        point={point}
        onClose={() => setPoint(null)}
        anchorRef={targetRef}
        className="ui-context-menu"
      />
    </>
  )
}
