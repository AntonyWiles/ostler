import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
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
import { remapWhiteboardIds } from '@shared/whiteboard/file-format'
import {
  align,
  bringForward,
  bringToFront,
  clampZoom,
  distribute,
  expandToGroups,
  fitRect,
  hitTest,
  moveObjects,
  nextZ,
  nextZoomStep,
  normaliseRect,
  objectRect,
  objectsInRect,
  rectCentre,
  rectsIntersect,
  resizeBy,
  resizeObject,
  resizeRect,
  sendBackward,
  sendToBack,
  snap,
  snapPoint,
  unionRect,
  type AlignEdge,
  type DistributeAxis,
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
import {
  WHITEBOARD_DEFAULT_SIZES,
  WHITEBOARD_LIMITS,
  defaultObject,
  type WhiteboardObjectInput
} from '@shared/whiteboard/model'
import { readingOrder } from '@shared/whiteboard/outline'
import { classifyPastedText, copiedObjectsText } from '@shared/whiteboard/paste-rules'
import {
  Button,
  IconButton,
  Menu,
  VisuallyHidden,
  useAnnounce,
  type MenuEntry,
  type MenuItem
} from '../../ui'
import {
  ChevronDown,
  Hand,
  MousePointer2,
  Redo2,
  Scan,
  StickyNote,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon
} from '../../ui/icons'
import { isTypingTarget } from '../../utils/dom'
import { canvasMeasure } from './measure'
import { objectName } from './object-names'
import { SelectionOverlay } from './SelectionOverlay'
import { fitTextHeight, type StyleControl } from './style-controls'
import { StyleBar } from './StyleBar'
import { TextEditor, isTextEditable } from './TextEditor'
import { useViewport } from './useViewport'
import { useWhiteboardHistory } from './useWhiteboardHistory'
import {
  copiedWhiteboardObjects,
  countWhiteboardPaste,
  rememberCopiedObjects
} from './whiteboard-clipboard'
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
  /**
   * The whiteboard's project: objects copied in another project paste
   * without their pictures, which belong to that project's Library (D16).
   */
  projectId?: string | null
}

export type WhiteboardToolId = 'select' | 'hand' | 'note' | 'text'

interface ToolDefinition {
  id: WhiteboardToolId & WhiteboardShortcutId
  icon: LucideIcon
  /** A tool that changes the board; left out when the editor is read-only. */
  edits: boolean
}

/** The tool bar, in order. Later prompts add their tools here. */
const TOOLS: readonly ToolDefinition[] = [
  { id: 'select', icon: MousePointer2, edits: false },
  { id: 'hand', icon: Hand, edits: false },
  { id: 'note', icon: StickyNote, edits: true },
  { id: 'text', icon: Type, edits: true }
]

/** The tools that place an object with a click or Enter, and the kind each places. */
type PlacingTool = 'note' | 'text'
const isPlacingTool = (tool: WhiteboardToolId): tool is PlacingTool =>
  tool === 'note' || tool === 'text'

/** Duplicates and pasted copies land this far right and down of what they copy. */
const COPY_OFFSET = 20

type RestackAction = 'bring-to-front' | 'bring-forward' | 'send-backward' | 'send-to-back'
const RESTACK: Record<RestackAction, { reorder: typeof bringForward; announce: string }> = {
  'bring-to-front': { reorder: bringToFront, announce: 'library:whiteboard.announce.toFront' },
  'bring-forward': { reorder: bringForward, announce: 'library:whiteboard.announce.forward' },
  'send-backward': { reorder: sendBackward, announce: 'library:whiteboard.announce.backward' },
  'send-to-back': { reorder: sendToBack, announce: 'library:whiteboard.announce.toBack' }
}
const ALIGN_ITEMS: readonly { edge: AlignEdge; label: string }[] = [
  { edge: 'left', label: 'library:whiteboard.arrange.alignLeft' },
  { edge: 'hcentre', label: 'library:whiteboard.arrange.alignCentre' },
  { edge: 'right', label: 'library:whiteboard.arrange.alignRight' },
  { edge: 'top', label: 'library:whiteboard.arrange.alignTop' },
  { edge: 'vcentre', label: 'library:whiteboard.arrange.alignMiddle' },
  { edge: 'bottom', label: 'library:whiteboard.arrange.alignBottom' }
]
const DISTRIBUTE_ITEMS: readonly { axis: DistributeAxis; label: string }[] = [
  { axis: 'horizontal', label: 'library:whiteboard.arrange.distributeHorizontally' },
  { axis: 'vertical', label: 'library:whiteboard.arrange.distributeVertically' }
]

/** A new object id (letters, digits and `-`: a valid whiteboard id). */
const newId = () => crypto.randomUUID()

/** The translated word for an object copied with no text of its own. */
const kindWord = (object: WhiteboardObjectInput) => t(`library:whiteboard.kinds.${object.kind}`)

/** An editing session: one object's words in the text box, one undo step. */
interface EditSession {
  id: string
  /** Placed by this session: an empty new text is removed when editing ends. */
  isNew: boolean
  /** The session's undo step exists; every later change amends it. */
  committed: boolean
}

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
 * Fresh copies of `objects` (new ids, connectors between them still
 * attached, their own groups), moved by dx, dy and stacked above everything
 * on the board in their order.
 */
function copiesOf(
  board: readonly WhiteboardObjectInput[],
  objects: readonly WhiteboardObjectInput[],
  dx: number,
  dy: number
): WhiteboardObjectInput[] {
  const fresh = remapWhiteboardIds(objects, newId)
  const base = nextZ(board)
  const moved = moveObjects(
    fresh,
    fresh.map((object) => object.id),
    dx,
    dy
  ).map((object, index) => ({ ...object, z: base + index }))
  const ids = new Set(moved.map((object) => object.id))
  const refreshed = new Map(
    refreshConnectors([...board, ...moved], ids).map((connector) => [connector.id, connector])
  )
  return moved.map((object) => refreshed.get(object.id) ?? object)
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
  barEnd,
  projectId = null
}: WhiteboardEditorProps) {
  const announce = useAnnounce()
  const history = useWhiteboardHistory(objects, version, onChange)
  const { present, list } = history
  const rootRef = useRef<HTMLDivElement | null>(null)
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
  /** The object whose words are in the text box, if any; the ref is read by handlers. */
  const [editingId, setEditingId] = useState<string | null>(null)
  const editRef = useRef<EditSession | null>(null)

  // A new version is a new board: nothing selected, no drag, no text box.
  useEffect(() => {
    selectionRef.current = new Set()
    setSelection(selectionRef.current)
    setPreview(null)
    setBox(null)
    dragRef.current = null
    editRef.current = null
    setEditingId(null)
  }, [version])

  // An object that went (an undo, a reload) takes its text box with it.
  useEffect(() => {
    if (editingId !== null && !present.has(editingId)) {
      editRef.current = null
      setEditingId(null)
    }
  }, [editingId, present])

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
  /** The selected objects, in draw order (back to front). */
  const selectedObjects = useMemo(
    () => list.filter((object) => selected.has(object.id)),
    [list, selected]
  )
  const hiddenIds = useMemo(
    () => (editingId === null ? undefined : new Set([editingId])),
    [editingId]
  )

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

  /** What deleting the selection takes away: the selection and every mind-map branch under it. */
  const removalOfSelection = (): Set<string> => {
    const gone = new Set<string>()
    for (const id of selected) {
      const object = present.get(id)
      if (!object) continue
      gone.add(id)
      if (isMindmap(object)) for (const branch of removeMindMapBranch(list, id)) gone.add(branch)
    }
    return gone
  }

  const deleteSelected = (announcement = 'library:whiteboard.announce.deleted') => {
    if (selected.size === 0) return
    const gone = removalOfSelection()
    const freed = detachMissing(list, gone)
    // Focus goes to the next object left in reading order, else the last one before.
    const firstGone = order.findIndex((object) => gone.has(object.id))
    const left = order.filter((object) => !gone.has(object.id))
    const next = order.slice(firstGone).find((object) => !gone.has(object.id))
    const fallback = left[left.length - 1]
    history.commit(freed, [...gone])
    select(new Set(), { announce: false })
    announce(t(announcement, { count: gone.size }))
    setFocusId((next ?? fallback)?.id ?? '#board')
  }

  const step = (direction: 'undo' | 'redo') => {
    if (direction === 'undo' ? !history.canUndo : !history.canRedo) return
    if (direction === 'undo') history.undo()
    else history.redo()
    announce(t(`library:whiteboard.announce.${direction === 'undo' ? 'undone' : 'redone'}`))
  }

  // --- Notes, text and editing words --------------------------------------

  const startEditing = (id: string, isNew: boolean) => {
    editRef.current = { id, isNew, committed: isNew }
    setEditingId(id)
  }

  /** D29: a new note or text with its top-left at `at`, selected, its words open for editing. */
  const place = (kind: PlacingTool, at: Point) => {
    const object = defaultObject(kind, { id: newId(), x: at.x, y: at.y, z: nextZ(list) })
    history.commit([object])
    select(new Set([object.id]), { announce: false })
    setTool('select')
    announce(t(`library:whiteboard.announce.placed.${kind}`))
    startEditing(object.id, true)
  }

  /** The keyboard path (D14): the object in the middle of the view, snapped. */
  const placeInView = (kind: PlacingTool) => {
    const centre = rectCentre(view.viewBox)
    const size = WHITEBOARD_DEFAULT_SIZES[kind]
    place(kind, snapPoint({ x: centre.x - size.width / 2, y: centre.y - size.height / 2 }))
  }

  /** One editing session is one undo step: its first change commits, the rest amend. */
  const editText = (text: string) => {
    const session = editRef.current
    const object = session ? present.get(session.id) : undefined
    if (!session || !object) return
    const next = fitTextHeight(
      { ...object, text: text.slice(0, WHITEBOARD_LIMITS.textChars) },
      measure
    )
    history.commit(withConnectors(present, [next]), [], { amend: session.committed })
    session.committed = true
  }

  /** Ends editing; focus goes back to the object unless it left for somewhere else. */
  const finishEditing = (how: 'key' | 'blur' | 'pointer') => {
    const session = editRef.current
    if (!session) return
    editRef.current = null
    setEditingId(null)
    const object = present.get(session.id)
    if (session.isNew && object?.kind === 'text' && object.text.trim() === '') {
      // A text placed and left empty was never there: its whole step goes.
      history.revert()
      select(new Set(), { announce: false })
      if (how !== 'blur') setFocusId('#board')
      return
    }
    if (how !== 'blur') setFocusId(session.id)
  }

  // --- The style bar, Arrange, Duplicate --------------------------------

  /** Commits `changed` (and the connectors they move) and announces it; nothing when nothing changed. */
  const commitAndSay = (changed: readonly WhiteboardObjectInput[], announcement: string) => {
    const all = withConnectors(present, changed)
    if (all.length === 0) return
    history.commit(all)
    announce(announcement)
  }

  const pickStyle = (control: StyleControl, value: string) => {
    const changed = selectedObjects
      .filter((object) => control.applies(object))
      .map((object) => control.write(object, value, measure))
    history.commit(withConnectors(present, changed))
    announce(
      t('library:whiteboard.announce.styled', {
        control: t(control.labelKey),
        value: t(control.optionLabelKey(value))
      })
    )
  }

  const restack = (action: RestackAction) => {
    if (selected.size === 0) return
    commitAndSay(RESTACK[action].reorder(list, selected), t(RESTACK[action].announce))
  }

  const alignSelection = (edge: AlignEdge) =>
    commitAndSay(align(list, selected, edge), t('library:whiteboard.announce.aligned'))

  const distributeSelection = (axis: DistributeAxis) =>
    commitAndSay(distribute(list, selected, axis), t('library:whiteboard.announce.distributed'))

  const group = () => {
    if (selectedObjects.length < 2) return
    const groupId = newId()
    commitAndSay(
      selectedObjects.map((object) => ({ ...object, groupId })),
      t('library:whiteboard.announce.grouped', { count: selectedObjects.length })
    )
  }

  const ungroup = () =>
    commitAndSay(
      selectedObjects
        .filter((object) => object.groupId !== null)
        .map((object) => ({ ...object, groupId: null })),
      t('library:whiteboard.announce.ungrouped')
    )

  /** Puts copies on the board, selected, in one commit. */
  const addCopies = (copies: readonly WhiteboardObjectInput[], announcement: string) => {
    if (copies.length === 0) return
    history.commit(copies)
    select(new Set(copies.map((object) => object.id)), { announce: false })
    announce(announcement)
  }

  const duplicate = () => {
    if (selectedObjects.length === 0) return
    addCopies(
      copiesOf(list, selectedObjects, COPY_OFFSET, COPY_OFFSET),
      t('library:whiteboard.announce.duplicated', { count: selectedObjects.length })
    )
  }

  // --- Copy, cut and paste (D16) ------------------------------------------

  /**
   * Copy and Cut: the objects' text goes on the clipboard through the page's
   * own event (off screen, Ostler's own clipboard takes it from there); the
   * objects stay in this session's whiteboard clipboard.
   */
  const copyObjects = (event: ClipboardEvent, cut: boolean) => {
    if (selected.size === 0 || !event.clipboardData || (cut && readOnly)) return
    const ids = cut ? removalOfSelection() : selected
    const copied = list.filter((object) => ids.has(object.id))
    const text = copiedObjectsText(copied, kindWord)
    event.clipboardData.setData('text/plain', text)
    event.preventDefault()
    rememberCopiedObjects(copied, projectId, text)
    if (cut) deleteSelected('library:whiteboard.announce.cut')
    else announce(t('library:whiteboard.announce.copied', { count: copied.length }))
  }

  /** Paste: only objects copied from a whiteboard; every other paste is left alone. */
  const pasteObjects = (event: ClipboardEvent) => {
    if (readOnly) return
    const held = copiedWhiteboardObjects()
    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!held || classifyPastedText(text, { copiedText: held.text }).kind !== 'objects') return
    event.preventDefault()
    // Pictures belong to their own project's Library.
    const fromElsewhere = held.projectId !== projectId
    const objects = fromElsewhere
      ? held.objects.filter((object) => object.kind !== 'image')
      : held.objects
    const leftOut = objects.length < held.objects.length
    if (objects.length === 0) {
      if (leftOut) announce(t('library:whiteboard.announce.picturesLeftOut'))
      return
    }
    const bounds = unionRect(objects.map(objectRect)) as Rect
    let dx: number
    let dy: number
    if (rectsIntersect(bounds, view.viewBox)) {
      // Each paste lands a step further on, so pastes do not pile up.
      const times = countWhiteboardPaste()
      dx = COPY_OFFSET * times
      dy = COPY_OFFSET * times
    } else {
      const centre = rectCentre(view.viewBox)
      const middle = rectCentre(bounds)
      dx = snap(centre.x - middle.x)
      dy = snap(centre.y - middle.y)
    }
    const pasted = t('library:whiteboard.announce.pasted', { count: objects.length })
    addCopies(
      copiesOf(list, objects, dx, dy),
      leftOut ? `${pasted} ${t('library:whiteboard.announce.picturesLeftOut')}` : pasted
    )
  }

  /** Read by the window's clipboard listeners, which are added once. */
  const clipboardHandlers = useRef({ copy: copyObjects, paste: pasteObjects })
  useEffect(() => {
    clipboardHandlers.current = { copy: copyObjects, paste: pasteObjects }
  })
  useEffect(() => {
    // Only while focus is inside the editor and not in a text field.
    const ours = () => {
      const active = document.activeElement
      return (
        active !== null && rootRef.current?.contains(active) === true && !isTypingTarget(active)
      )
    }
    const onCopy = (event: ClipboardEvent) => {
      if (ours()) clipboardHandlers.current.copy(event, false)
    }
    const onCut = (event: ClipboardEvent) => {
      if (ours()) clipboardHandlers.current.copy(event, true)
    }
    const onPaste = (event: ClipboardEvent) => {
      if (ours()) clipboardHandlers.current.paste(event)
    }
    window.addEventListener('copy', onCopy)
    window.addEventListener('cut', onCut)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('cut', onCut)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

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
    if (editRef.current) {
      // A click outside the text box ends editing, and does nothing else.
      event.preventDefault()
      finishEditing('pointer')
      return
    }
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
    if (isPlacingTool(tool) && !readOnly) {
      // No focus moves to the board: the new object's text box takes it.
      event.preventDefault()
      place(tool, event.altKey ? point : snapPoint(point))
      return
    }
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

  /** A double-click on an object with words opens them for editing. */
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (readOnly || editRef.current) return
    const point = view.toBoard(clientPoint(event))
    const hit = hitTest(list, point, HIT_TOLERANCE / viewport.zoom, whiteboardPreciseHit(present))
    if (!hit || !isTextEditable(hit)) return
    event.preventDefault()
    select(new Set([hit.id]), { announce: false })
    startEditing(hit.id, false)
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
      } else if (readOnly || selected.size === 0) {
        // Copy, cut and paste come as the page's clipboard events, never as keys here.
        return
      } else if (key === 'd' && !event.shiftKey) {
        handled()
        duplicate()
      } else if (key === 'g') {
        handled()
        if (event.shiftKey) ungroup()
        else group()
      } else if (event.code === 'BracketRight' || key === ']' || key === '}') {
        handled()
        restack(event.shiftKey ? 'bring-to-front' : 'bring-forward')
      } else if (event.code === 'BracketLeft' || key === '[' || key === '{') {
        handled()
        restack(event.shiftKey ? 'send-to-back' : 'send-backward')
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

    if (event.key === 'Enter' && onBoard && !readOnly) {
      // With Note or Text chosen, Enter places one in the middle of the view (D14);
      // otherwise it opens the focused object's words.
      if (isPlacingTool(tool)) {
        handled()
        placeInView(tool)
        return
      }
      const id = target?.closest('[data-object-id]')?.getAttribute('data-object-id')
      const object = id ? present.get(id) : undefined
      if (object && isTextEditable(object)) {
        handled()
        select(new Set([object.id]), { announce: false })
        startEditing(object.id, false)
      }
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
    if (event.key === 'Escape' && onBoard && isPlacingTool(tool)) {
      handled()
      setTool('select')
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
  const editingObject = editingId === null ? null : (present.get(editingId) ?? null)

  /** The Arrange menu, built when it opens. */
  const arrangeEntries = (): MenuEntry[] => {
    const boxes = selectedObjects.filter((object) => object.kind !== 'connector').length
    const keyed = (
      id: RestackAction | 'group' | 'ungroup',
      onSelect: () => void,
      disabled = false
    ): MenuItem => ({ label: label(id), shortcut: keysOf(id), disabled, onSelect })
    return [
      keyed('bring-to-front', () => restack('bring-to-front')),
      keyed('bring-forward', () => restack('bring-forward')),
      keyed('send-backward', () => restack('send-backward')),
      keyed('send-to-back', () => restack('send-to-back')),
      { type: 'separator' },
      ...ALIGN_ITEMS.map((item): MenuItem => ({
        label: t(item.label),
        disabled: boxes < 2,
        onSelect: () => alignSelection(item.edge)
      })),
      { type: 'separator' },
      ...DISTRIBUTE_ITEMS.map((item): MenuItem => ({
        label: t(item.label),
        disabled: boxes < 3,
        onSelect: () => distributeSelection(item.axis)
      })),
      { type: 'separator' },
      keyed('group', group, selectedObjects.length < 2),
      keyed('ungroup', ungroup, !selectedObjects.some((object) => object.groupId !== null))
    ]
  }

  return (
    <div ref={rootRef} className="wb-editor" onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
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
          {!readOnly && (
            <>
              <span className="wb-editor__divider" aria-hidden="true" />
              <Menu
                label={t('library:whiteboard.arrange.menu')}
                items={arrangeEntries}
                renderTrigger={(trigger) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    iconEnd={ChevronDown}
                    disabled={selected.size === 0}
                    {...trigger}
                  >
                    {t('library:whiteboard.arrange.menu')}
                  </Button>
                )}
              />
            </>
          )}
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
          onDoubleClick={onDoubleClick}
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
            hiddenIds={hiddenIds}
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
        {editingObject && (
          <TextEditor
            object={editingObject}
            viewport={viewport}
            onText={editText}
            onDone={finishEditing}
          />
        )}
        {!readOnly && selectedObjects.length > 0 && (
          <StyleBar objects={selectedObjects} onPick={pickStyle} />
        )}
        <span ref={afterRef} tabIndex={-1} className="wb-editor__after" data-skip-target="" />
      </div>
    </div>
  )
}
