import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SVGProps
} from 'react'
import { t } from '@shared/i18n'
import type { ItemLinkInfo } from '@shared/ostler-api'
import {
  WHITEBOARD_SHORTCUTS,
  whiteboardShortcutLabelKey,
  type WhiteboardShortcutId
} from '@shared/shortcuts'
import {
  detachMissing,
  refreshConnectors,
  whiteboardPreciseHit
} from '@shared/whiteboard/connectors'
import {
  clampZoom,
  expandToGroups,
  fitRect,
  hitTest,
  moveObjects,
  nextZoomStep,
  normaliseRect,
  objectRect,
  objectsInRect,
  resizeBy,
  resizeObject,
  resizeRect,
  snap,
  snapPoint,
  unionRect,
  type Point,
  type Rect,
  type ResizeHandle
} from '@shared/whiteboard/geometry'
import type { ObjectMap } from '@shared/whiteboard/history'
import {
  isMindmap,
  mindMapRoot,
  moveMindMap,
  removeMindMapBranch
} from '@shared/whiteboard/mind-map'
import type { WhiteboardObjectInput } from '@shared/whiteboard/model'
import { readingOrder } from '@shared/whiteboard/outline'
import { Button, IconButton, VisuallyHidden, useAnnounce } from '../../ui'
import {
  Hand,
  MousePointer2,
  Redo2,
  Scan,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon
} from '../../ui/icons'
import { isTypingTarget } from '../../utils/dom'
import { canvasMeasure } from './measure'
import { objectName } from './object-names'
import { SelectionOverlay } from './SelectionOverlay'
import { useViewport } from './useViewport'
import { useWhiteboardHistory } from './useWhiteboardHistory'
import { WhiteboardScene } from './WhiteboardScene'
import './WhiteboardEditor.css'

export interface WhiteboardEditorProps {
  /** The whiteboard's title: names the board for screen readers. */
  title: string
  /** The objects to start from. A new `version` replaces them and clears undo (D13). */
  objects: readonly WhiteboardObjectInput[]
  version: number
  /** Every new state: after a commit, an undo or a redo. Prompt 07 saves from it. */
  onChange(present: ObjectMap): void
  readOnly?: boolean
  imageUrl(imageItemId: string): string | null
  links?: ReadonlyMap<string, ItemLinkInfo>
  /** The host's own controls at the end of the top bar (save status, Back to the plan). */
  barEnd?: ReactNode
}

export type WhiteboardToolId = 'select' | 'hand'

interface ToolDefinition {
  id: WhiteboardToolId & WhiteboardShortcutId
  icon: LucideIcon
  /** A tool that changes the board; left out when the editor is read-only. */
  edits: boolean
}

/** The tool bar, in order. Later prompts add their tools here. */
const TOOLS: readonly ToolDefinition[] = [
  { id: 'select', icon: MousePointer2, edits: false },
  { id: 'hand', icon: Hand, edits: false }
]

/** Hit testing reaches this many screen pixels around an object. */
const HIT_TOLERANCE = 6
/** The grid's dots are drawn from this zoom up. */
const GRID_MIN_ZOOM = 0.75
/** Ctrl+wheel (and a touchpad pinch) zooms by this factor per wheel pixel. */
const WHEEL_ZOOM = 0.01
/** A wheel "line" (deltaMode 1) in pixels. */
const WHEEL_LINE = 16

const keysOf = (id: WhiteboardShortcutId) =>
  WHITEBOARD_SHORTCUTS.find((entry) => entry.id === id)?.keys ?? ''
const label = (id: WhiteboardShortcutId) => t(whiteboardShortcutLabelKey(id))

/** The tool a bare key picks, from the shortcut table. */
function toolForKey(key: string, tools: readonly ToolDefinition[]): WhiteboardToolId | null {
  const lower = key.toLowerCase()
  return tools.find((tool) => keysOf(tool.id).toLowerCase() === lower)?.id ?? null
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
}

type Drag =
  | { kind: 'pan'; last: Point }
  | { kind: 'box'; start: Point; additive: boolean }
  | { kind: 'move'; start: Point; anchor: Point; ids: ReadonlySet<string> }
  | { kind: 'resize'; id: string; handle: ResizeHandle; start: Rect }

interface Modifiers {
  altKey: boolean
  shiftKey: boolean
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}

/**
 * Copies of the selection moved by dx, dy. D18: a mind map's central idea
 * moves its whole map; any other mind-map node stays where its map puts it.
 */
function moveSelection(
  objects: readonly WhiteboardObjectInput[],
  ids: ReadonlySet<string>,
  dx: number,
  dy: number
): WhiteboardObjectInput[] {
  const plain = new Set<string>()
  const roots: string[] = []
  for (const object of objects) {
    if (!ids.has(object.id)) continue
    if (!isMindmap(object)) plain.add(object.id)
    else if (mindMapRoot(objects, object.id)?.id === object.id) roots.push(object.id)
  }
  const moved = moveObjects(objects, plain, dx, dy)
  const seen = new Set(moved.map((object) => object.id))
  for (const root of roots) {
    for (const node of moveMindMap(objects, root, dx, dy)) {
      if (!seen.has(node.id)) {
        seen.add(node.id)
        moved.push(node)
      }
    }
  }
  return moved
}

/** `changed` plus every connector they move, as one change (prompt 03a). */
function withConnectors(
  present: ObjectMap,
  changed: readonly WhiteboardObjectInput[]
): WhiteboardObjectInput[] {
  if (changed.length === 0) return []
  const after = new Map(present)
  for (const object of changed) after.set(object.id, object)
  const merged = new Map(changed.map((object) => [object.id, object]))
  const ids = new Set(merged.keys())
  for (const connector of refreshConnectors([...after.values()], ids)) {
    merged.set(connector.id, connector)
  }
  return [...merged.values()]
}

/**
 * The whiteboard editor (plan `docs/plans/whiteboards/`, prompt 05): a board
 * that pans, zooms, selects, moves, resizes, deletes, undoes and redoes, by
 * mouse, pen and keyboard. It holds the board in memory and reports every new
 * state through `onChange`; it never loads or saves (prompt 07). Built like
 * the mark-up editor: every tool has a button and a key from the shortcut
 * table, every object is a focusable element with a spoken name, and changes
 * are announced (D14).
 */
export function WhiteboardEditor({
  title,
  objects,
  version,
  onChange,
  readOnly = false,
  imageUrl,
  links,
  barEnd
}: WhiteboardEditorProps) {
  const announce = useAnnounce()
  const history = useWhiteboardHistory(objects, version, onChange)
  const { present, list } = history
  const boardRef = useRef<HTMLDivElement | null>(null)
  const afterRef = useRef<HTMLSpanElement | null>(null)
  const view = useViewport(boardRef)
  const { viewport } = view
  const helpId = useId()
  const measure = useMemo(() => canvasMeasure(), [])

  const tools = useMemo(() => TOOLS.filter((tool) => !readOnly || !tool.edits), [readOnly])
  const [tool, setTool] = useState<WhiteboardToolId>('select')
  const [selection, setSelection] = useState<ReadonlySet<string>>(() => new Set())
  /** Read by handlers between a change and its render. */
  const selectionRef = useRef(selection)
  /** Moved or resized copies shown while a drag is under way; nothing is committed yet. */
  const [preview, setPreview] = useState<readonly WhiteboardObjectInput[] | null>(null)
  const [box, setBox] = useState<Rect | null>(null)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [panning, setPanning] = useState(false)
  const dragRef = useRef<Drag | null>(null)
  const fitted = useRef(false)
  const [focusId, setFocusId] = useState<string | null>(null)

  // A new version is a new board: nothing selected, no drag.
  useEffect(() => {
    selectionRef.current = new Set()
    setSelection(selectionRef.current)
    setPreview(null)
    setBox(null)
    dragRef.current = null
  }, [version])

  /** The selection, without objects an undo took away. */
  const selected = useMemo(
    () => new Set([...selection].filter((id) => present.has(id))),
    [selection, present]
  )
  const shown = useMemo(() => {
    if (!preview) return list
    const changed = new Map(preview.map((object) => [object.id, object]))
    return list.map((object) => changed.get(object.id) ?? object)
  }, [list, preview])
  const shownById = useMemo(() => new Map(shown.map((object) => [object.id, object])), [shown])
  const order = useMemo(() => readingOrder(list), [list])
  const tabStop = order.find((object) => selected.has(object.id))?.id ?? order[0]?.id ?? null
  const single = selected.size === 1 ? (present.get([...selected][0]) ?? null) : null

  const select = (ids: ReadonlySet<string>, options: { announce?: boolean } = {}) => {
    if (sameSet(selectionRef.current, ids)) return
    selectionRef.current = ids
    setSelection(ids)
    if (options.announce === false) return
    announce(
      ids.size === 0
        ? t('library:whiteboard.announce.nothingSelected')
        : t('library:whiteboard.announce.selected', { count: ids.size })
    )
  }

  // After the first layout the view fits the board's objects (100% for an empty board).
  useEffect(() => {
    if (fitted.current || view.size.width === 0 || view.size.height === 0) return
    fitted.current = true
    const bounds = unionRect(list.map(objectRect))
    if (bounds) view.fit(bounds)
  }, [view.size.width, view.size.height])

  useEffect(() => {
    if (!focusId) return
    // Object ids are letters, digits, `_` and `-` (model.ts), safe in a selector.
    if (focusId === '#board') boardRef.current?.focus()
    else boardRef.current?.querySelector<SVGElement>(`[data-object-id="${focusId}"]`)?.focus()
    setFocusId(null)
  }, [focusId])

  // --- Zoom -------------------------------------------------------------

  const sayZoom = (zoom: number) =>
    announce(t('library:whiteboard.announce.zoom', { percent: Math.round(zoom * 100) }))

  const zoomStep = (direction: 1 | -1) => {
    const next = clampZoom(nextZoomStep(viewport.zoom, direction))
    view.zoomTo(next)
    sayZoom(next)
  }
  const zoomReset = () => {
    view.zoomTo(1)
    sayZoom(1)
  }
  const zoomFit = () => {
    const bounds = unionRect(list.map(objectRect))
    if (!bounds) return zoomReset()
    view.fit(bounds)
    sayZoom(fitRect(bounds, view.size).zoom)
  }

  // --- Changes ----------------------------------------------------------

  const moveBy = (dx: number, dy: number) => {
    const changed = withConnectors(present, moveSelection(list, selected, dx, dy))
    if (changed.length === 0) return
    history.commit(changed)
    announce(t('library:whiteboard.announce.moved'))
  }

  const resizeSelectedBy = (dw: number, dh: number) => {
    if (!single || single.kind === 'connector') return
    const rect = resizeBy(objectRect(single), dw, dh)
    history.commit(withConnectors(present, [resizeObject(single, rect)]))
    announce(t('library:whiteboard.announce.resized'))
  }

  const deleteSelected = () => {
    if (selected.size === 0) return
    const gone = new Set<string>()
    for (const id of selected) {
      const object = present.get(id)
      if (!object) continue
      gone.add(id)
      if (isMindmap(object)) for (const branch of removeMindMapBranch(list, id)) gone.add(branch)
    }
    const freed = detachMissing(list, gone)
    // Focus goes to the next object left in reading order, else the last one before.
    const firstGone = order.findIndex((object) => gone.has(object.id))
    const left = order.filter((object) => !gone.has(object.id))
    const next = order.slice(firstGone).find((object) => !gone.has(object.id))
    const fallback = left[left.length - 1]
    history.commit(freed, [...gone])
    select(new Set(), { announce: false })
    announce(t('library:whiteboard.announce.deleted', { count: gone.size }))
    setFocusId((next ?? fallback)?.id ?? '#board')
  }

  const step = (direction: 'undo' | 'redo') => {
    if (direction === 'undo' ? !history.canUndo : !history.canRedo) return
    if (direction === 'undo') history.undo()
    else history.redo()
    announce(t(`library:whiteboard.announce.${direction === 'undo' ? 'undone' : 'redone'}`))
  }

  // --- The pointer ------------------------------------------------------

  const clientPoint = (event: { clientX: number; clientY: number }) => ({
    x: event.clientX,
    y: event.clientY
  })

  /** What a move or resize drag changes at `point`, connectors included. */
  const dragChange = (drag: Drag, point: Point, keys: Modifiers): WhiteboardObjectInput[] => {
    if (drag.kind === 'move') {
      const rawX = point.x - drag.start.x
      const rawY = point.y - drag.start.y
      // D25: the dragged object's top-left lands on the grid, unless Alt is held.
      const dx = keys.altKey ? rawX : snap(drag.anchor.x + rawX) - drag.anchor.x
      const dy = keys.altKey ? rawY : snap(drag.anchor.y + rawY) - drag.anchor.y
      if (dx === 0 && dy === 0) return []
      return withConnectors(present, moveSelection(list, drag.ids, dx, dy))
    }
    if (drag.kind === 'resize') {
      const object = present.get(drag.id)
      if (!object) return []
      const target = keys.altKey ? point : snapPoint(point)
      const rect = resizeRect(drag.start, drag.handle, target, {
        keepRatio: keys.shiftKey || object.kind === 'image'
      })
      return withConnectors(present, [resizeObject(object, rect)])
    }
    return []
  }

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = { kind: 'pan', last: clientPoint(event) }
    setPanning(true)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return
    const capture = () => {
      if (event.pointerId !== undefined) event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    if (event.button === 1 || tool === 'hand' || spaceHeld) {
      event.preventDefault()
      capture()
      startPan(event)
      return
    }
    const point = view.toBoard(clientPoint(event))
    const handle =
      event.target instanceof Element
        ? event.target.closest('[data-handle]')?.getAttribute('data-handle')
        : null
    if (handle && single && !readOnly) {
      event.preventDefault()
      capture()
      dragRef.current = {
        kind: 'resize',
        id: single.id,
        handle: handle as ResizeHandle,
        start: objectRect(single)
      }
      return
    }
    const hit = hitTest(list, point, HIT_TOLERANCE / viewport.zoom, whiteboardPreciseHit(present))
    capture()
    if (hit) {
      const group = expandToGroups(list, [hit.id])
      if (event.shiftKey) {
        const next = new Set(selectionRef.current)
        const adding = !next.has(hit.id)
        for (const id of group) {
          if (adding) next.add(id)
          else next.delete(id)
        }
        select(next)
        return
      }
      const ids = selectionRef.current.has(hit.id) ? selectionRef.current : group
      select(ids)
      if (!readOnly) {
        dragRef.current = { kind: 'move', start: point, anchor: { x: hit.x, y: hit.y }, ids }
      }
      return
    }
    dragRef.current = { kind: 'box', start: point, additive: event.shiftKey }
    setBox({ x: point.x, y: point.y, width: 0, height: 0 })
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'pan') {
      const now = clientPoint(event)
      view.panBy(now.x - drag.last.x, now.y - drag.last.y)
      drag.last = now
      return
    }
    const point = view.toBoard(clientPoint(event))
    if (drag.kind === 'box') {
      setBox(normaliseRect(drag.start, point))
      return
    }
    const changed = dragChange(drag, point, event)
    setPreview(changed.length > 0 ? changed : null)
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    dragRef.current = null
    setPreview(null)
    setBox(null)
    setPanning(false)
    if (!drag || cancelled || drag.kind === 'pan') return
    const point = view.toBoard(clientPoint(event))
    if (drag.kind === 'box') {
      const inside = objectsInRect(list, normaliseRect(drag.start, point)).map(
        (object) => object.id
      )
      const base = drag.additive ? [...selectionRef.current] : []
      select(expandToGroups(list, [...base, ...inside]))
      return
    }
    const changed = dragChange(drag, point, event)
    if (changed.length === 0) return
    history.commit(changed)
    announce(
      t(
        drag.kind === 'move'
          ? 'library:whiteboard.announce.moved'
          : 'library:whiteboard.announce.resized'
      )
    )
  }

  // The wheel pans; Ctrl+wheel, which a touchpad pinch also sends, zooms at the pointer.
  // A native listener, because React's wheel listener is passive and cannot stop the page scrolling.
  useEffect(() => {
    const node = boardRef.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const unit = event.deltaMode === 1 ? WHEEL_LINE : 1
      if (event.ctrlKey) {
        const bounds = node.getBoundingClientRect()
        view.zoomTo(viewport.zoom * Math.exp(-event.deltaY * unit * WHEEL_ZOOM), {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top
        })
        return
      }
      const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX
      const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY
      view.panBy(-dx * unit, -dy * unit)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [view, viewport.zoom])

  // --- The keyboard -----------------------------------------------------

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(event.target)) return
    const target = event.target instanceof Element ? event.target : null
    const onBoard = target !== null && boardRef.current?.contains(target) === true
    const ctrl = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }

    if (ctrl) {
      // Ctrl+=, Ctrl+- and Ctrl+0 zoom the whole app (D26): never handled here.
      if (event.altKey) return
      if (key === 'z' && !readOnly) {
        handled()
        step(event.shiftKey ? 'redo' : 'undo')
      } else if (key === 'y' && !event.shiftKey && !readOnly) {
        handled()
        step('redo')
      } else if (key === 'a' && !event.shiftKey) {
        handled()
        select(new Set(list.map((object) => object.id)))
      }
      return
    }

    const arrow = ARROWS[event.key]
    if (event.altKey) {
      if (arrow && onBoard && selected.size > 0 && !readOnly) {
        handled()
        const distance = event.shiftKey ? 10 : 1
        resizeSelectedBy(arrow[0] * distance, arrow[1] * distance)
      }
      return
    }

    if (event.key === 'Tab') {
      const id = target?.closest('[data-object-id]')?.getAttribute('data-object-id')
      const index = id ? order.findIndex((object) => object.id === id) : -1
      if (index < 0) return
      const next = order[index + (event.shiftKey ? -1 : 1)]
      // From the last (or first) object, focus leaves the board as usual.
      if (!next) return
      handled()
      setFocusId(next.id)
      return
    }

    if (event.key === ' ' && onBoard) {
      handled()
      if (!event.repeat) setSpaceHeld(true)
      return
    }

    if (!event.shiftKey) {
      const picked = toolForKey(event.key, tools)
      if (picked) {
        handled()
        setTool(picked)
        return
      }
    }

    if (arrow && onBoard && selected.size > 0 && !readOnly) {
      handled()
      const distance = event.shiftKey ? 10 : 1
      moveBy(arrow[0] * distance, arrow[1] * distance)
      return
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && onBoard && !readOnly) {
      if (selected.size === 0) return
      handled()
      deleteSelected()
      return
    }
    if (event.key === 'Escape' && onBoard && selected.size > 0) {
      handled()
      select(new Set())
      return
    }
    if (event.key === '+' || event.key === '=') {
      handled()
      zoomStep(1)
      return
    }
    if (event.key === '-' && !event.shiftKey) {
      handled()
      zoomStep(-1)
      return
    }
    if (event.shiftKey && (event.code === 'Digit1' || event.key === '!' || event.key === '1')) {
      handled()
      zoomFit()
      return
    }
    if (event.shiftKey && (event.code === 'Digit0' || event.key === ')' || event.key === '0')) {
      handled()
      zoomReset()
    }
  }

  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === ' ' && spaceHeld) {
      event.stopPropagation()
      setSpaceHeld(false)
    }
  }

  // --- Drawing ----------------------------------------------------------

  const objectProps = (object: WhiteboardObjectInput): SVGProps<SVGGElement> => ({
    role: 'button',
    'aria-label': objectName(object, present, links),
    'aria-pressed': selected.has(object.id),
    tabIndex: object.id === tabStop ? 0 : -1,
    className: 'wb-object',
    onFocus: () => {
      if (!selectionRef.current.has(object.id)) {
        select(expandToGroups(list, [object.id]), { announce: false })
      }
    }
  })

  const selectedRects = [...selected]
    .map((id) => shownById.get(id))
    .filter((object): object is WhiteboardObjectInput => object !== undefined)
    .map(objectRect)
  const handleObject = single ? (shownById.get(single.id) ?? single) : null
  const handlesFor =
    handleObject && handleObject.kind !== 'connector' && !readOnly ? objectRect(handleObject) : null
  const percent = Math.round(viewport.zoom * 100)
  const activeTool = spaceHeld || panning ? 'hand' : tool

  return (
    <div className="wb-editor" onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
      <div className="wb-editor__bar">
        <div
          className="wb-editor__bar-tools"
          role="toolbar"
          aria-label={t('library:whiteboard.viewBar')}
        >
          {!readOnly && (
            <>
              <IconButton
                icon={Undo2}
                label={label('undo')}
                shortcut={keysOf('undo')}
                disabled={!history.canUndo}
                onClick={() => step('undo')}
              />
              <IconButton
                icon={Redo2}
                label={label('redo')}
                shortcut={keysOf('redo')}
                disabled={!history.canRedo}
                onClick={() => step('redo')}
              />
              <span className="wb-editor__divider" aria-hidden="true" />
            </>
          )}
          <IconButton
            icon={ZoomOut}
            label={label('zoom-out')}
            shortcut={keysOf('zoom-out')}
            onClick={() => zoomStep(-1)}
          />
          <Button
            variant="ghost"
            size="sm"
            className="wb-editor__zoom"
            aria-label={t('library:whiteboard.zoomLevelButton', { percent })}
            onClick={zoomReset}
          >
            {t('library:whiteboard.zoomLevel', { percent })}
          </Button>
          <IconButton
            icon={ZoomIn}
            label={label('zoom-in')}
            shortcut={keysOf('zoom-in')}
            onClick={() => zoomStep(1)}
          />
          <IconButton
            icon={Scan}
            label={label('zoom-fit')}
            shortcut={keysOf('zoom-fit')}
            onClick={zoomFit}
          />
        </div>
        {barEnd && <div className="wb-editor__bar-end">{barEnd}</div>}
      </div>

      <div
        className="wb-editor__tools"
        role="toolbar"
        aria-orientation="vertical"
        aria-label={t('library:whiteboard.tools')}
      >
        {tools.map((entry) => (
          <IconButton
            key={entry.id}
            icon={entry.icon}
            label={label(entry.id)}
            shortcut={keysOf(entry.id)}
            pressed={tool === entry.id}
            onClick={() => setTool(entry.id)}
          />
        ))}
      </div>

      <div className="wb-editor__stage">
        <button type="button" className="wb-editor__skip" onClick={() => afterRef.current?.focus()}>
          {t('library:whiteboard.skip')}
        </button>
        <VisuallyHidden id={helpId}>
          {readOnly ? t('library:whiteboard.boardHelpReadOnly') : t('library:whiteboard.boardHelp')}
        </VisuallyHidden>
        <div
          ref={boardRef}
          role="group"
          aria-label={t('library:whiteboard.board', { title })}
          aria-describedby={helpId}
          tabIndex={list.length === 0 ? 0 : -1}
          className={[
            'wb-editor__board',
            `wb-editor__board--${activeTool}`,
            panning ? 'wb-editor__board--panning' : '',
            readOnly ? 'wb-editor__board--read-only' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => endDrag(event, false)}
          onPointerCancel={(event) => endDrag(event, true)}
        >
          <WhiteboardScene
            objects={shown}
            viewBox={view.viewBox}
            width="100%"
            height="100%"
            imageUrl={imageUrl}
            links={links}
            measure={measure}
            objectProps={objectProps}
            grid={viewport.zoom >= GRID_MIN_ZOOM}
            interactive
            overlay={
              <SelectionOverlay
                selected={selectedRects}
                box={box}
                handlesFor={handlesFor}
                zoom={viewport.zoom}
              />
            }
          />
        </div>
        <span ref={afterRef} tabIndex={-1} className="wb-editor__after" data-skip-target="" />
      </div>
    </div>
  )
}
