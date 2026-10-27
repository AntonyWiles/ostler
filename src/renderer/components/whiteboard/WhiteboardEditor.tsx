import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SVGProps
} from 'react'
import { BRAND } from '@shared/brand'
import { t } from '@shared/i18n'
import { itemLinkUrl } from '@shared/item-links'
import type { ItemLinkInfo, PlanningMilestone } from '@shared/ostler-api'
import {
  WHITEBOARD_SHORTCUTS,
  whiteboardShortcutLabelKey,
  type WhiteboardShortcutId
} from '@shared/shortcuts'
import {
  ATTACH_TOLERANCE,
  connectorBox,
  connectorControlPoints,
  connectorGeometry,
  connectorLabelPoint,
  detachMissing,
  nearestStretch,
  withBendPoints,
  hasNodes,
  nearestAttachTarget,
  nearestNode,
  nodePoint,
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
  linkBadgeRect,
  MIN_OBJECT_SIZE,
  moveObjects,
  nextZ,
  nextZoomStep,
  normaliseRect,
  objectRect,
  objectsInRect,
  borderHit,
  pointInRect,
  rectCentre,
  rectContains,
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
  MIND_MAP_ROOT_SIZE,
  addMindMapChild,
  addMindMapSibling,
  isMindmap,
  mindMapNeighbour,
  mindMapRoot,
  moveMindMapBranch,
  newMindMapRoot,
  recolourMindMap,
  relayoutMindMaps,
  removeMindMapBranch,
  unfreeMindMapNode,
  type MindMapDirection
} from '@shared/whiteboard/mind-map'
import {
  WHITEBOARD_DEFAULT_SIZES,
  WHITEBOARD_LIMITS,
  WHITEBOARD_NODES,
  WHITEBOARD_SHAPES,
  defaultColour,
  defaultObject,
  isLinkable,
  type CardObject,
  type ConnectorEnd,
  type ConnectorHead,
  type ConnectorObject,
  type ConnectorRoute,
  type ImageObject,
  type MindmapObject,
  type NoteObject,
  type PenObject,
  type ShapeObject,
  type WhiteboardColour,
  type WhiteboardNode,
  type WhiteboardObjectInput,
  type WhiteboardShape,
  type WhiteboardStroke
} from '@shared/whiteboard/model'
import { readingOrder } from '@shared/whiteboard/outline'
import {
  classifyPastedText,
  copiedObjectsText,
  isPictureMime,
  type PastedText
} from '@shared/whiteboard/paste-rules'
import { ERASER_RADIUS, eraseHits, penFromPoints } from '@shared/whiteboard/strokes'
import { isTaskableObject, type MakeWhiteboardTasksResult } from '@shared/whiteboard/tasks'
import {
  Button,
  IconButton,
  Menu,
  MenuList,
  VisuallyHidden,
  useAnnounce,
  useToast,
  type MenuEntry,
  type MenuItem
} from '../../ui'
import { useMenuEntries } from '../../ui/Menu'
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  Eraser,
  ExternalLink,
  Frame,
  GitBranch,
  Group,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Link2,
  ListChecks,
  MousePointer2,
  MoveUpRight,
  Network,
  Pen,
  Pencil,
  Plus,
  RectangleHorizontal,
  Redo2,
  Scan,
  Scissors,
  Spline,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Waypoints,
  ZoomIn,
  ZoomOut,
  type LucideIcon
} from '../../ui/icons'
import { isTypingTarget } from '../../utils/dom'
import { canvasMeasure } from './measure'
import { ConnectToDialog } from './ConnectToDialog'
import { LinkDialog } from './LinkDialog'
import { MakeWhiteboardTasksDialog } from './MakeWhiteboardTasksDialog'
import { objectName } from './object-names'
import { PictureLibraryDialog } from './PictureLibraryDialog'
import {
  lineGrid,
  pictureBoxes,
  type PictureRef,
  type WhiteboardPictureSource
} from './picture-source'
import { ConnectorPart, FramePart, PenPart, ShapePart } from './scene-parts'
import { SelectionOverlay, hasRoomForHandles } from './SelectionOverlay'
import { PropertyAction, PropertyBar } from './PropertyBar'
import { SHAPE_ICONS, fitTextHeight, type StyleControl } from './style-controls'
import { TextEditor, isTextEditable } from './TextEditor'
import { useViewport } from './useViewport'
import { useWhiteboardHistory } from './useWhiteboardHistory'
import {
  copiedWhiteboardObjects,
  countWhiteboardPaste,
  rememberCopiedObjects,
  type CopiedWhiteboardObjects
} from './whiteboard-clipboard'
import { WhiteboardScene } from './WhiteboardScene'
import './WhiteboardEditor.css'

/** Where focus goes back to when a dialog closes. */
interface FocusBack {
  objectId: string | null
  control: HTMLElement | null
}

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
  /**
   * Where pictures come from (prompt 11): the host's Library. Without it the
   * Picture tool is not shown and pictures dropped or pasted are ignored.
   */
  pictures?: WhiteboardPictureSource
  /** The Library titles of the board's pictures, by image item id: a picture's spoken name. */
  pictureTitles?: ReadonlyMap<string, string>
  /**
   * Opens an object's link (prompt 12): `O`, a click on a link badge, a
   * double-click or Enter on a card. The host navigates to the item or opens
   * the web address. Without it links show but do not open.
   */
  onOpenLink?(url: string): void
  /**
   * Make tasks (prompt 13, D17): the board's id, the project's milestones and
   * the host's save, which runs before the tasks are made and after the
   * objects are linked to them. Without `whiteboardId`, `projectId` and
   * `flush`, Make tasks is not offered.
   */
  whiteboardId?: string
  milestones?: readonly PlanningMilestone[]
  flush?(): Promise<void>
}

export type WhiteboardToolId =
  | 'select'
  | 'hand'
  | 'note'
  | 'text'
  | 'shape'
  | 'frame'
  | 'pen'
  | 'marker'
  | 'eraser'
  | 'connector'
  | 'node'
  | 'mindmap'

interface ToolDefinition {
  id: WhiteboardToolId & WhiteboardShortcutId
  icon: LucideIcon
  /** A tool that changes the board; left out when the editor is read-only. */
  edits: boolean
  /**
   * The tool bar's groups, divided by a line: moving round the board; words
   * (notes, text, mind maps); boxes and lines; ink.
   */
  group: number
}

/** The tool bar, in order and in its groups. */
const TOOLS: readonly ToolDefinition[] = [
  { id: 'select', icon: MousePointer2, edits: false, group: 0 },
  { id: 'hand', icon: Hand, edits: false, group: 0 },
  { id: 'note', icon: StickyNote, edits: true, group: 1 },
  { id: 'text', icon: Type, edits: true, group: 1 },
  { id: 'mindmap', icon: Network, edits: true, group: 1 },
  { id: 'shape', icon: RectangleHorizontal, edits: true, group: 2 },
  { id: 'frame', icon: Frame, edits: true, group: 2 },
  { id: 'connector', icon: MoveUpRight, edits: true, group: 2 },
  { id: 'node', icon: Waypoints, edits: true, group: 2 },
  { id: 'pen', icon: Pen, edits: true, group: 3 },
  { id: 'marker', icon: Highlighter, edits: true, group: 3 },
  { id: 'eraser', icon: Eraser, edits: true, group: 3 }
]

/** The tools that place one object of their own kind, each in the colour it last used. */
type ColourTool = 'note' | 'text' | 'mindmap' | 'shape' | 'frame'
const COLOUR_TOOLS: readonly ColourTool[] = ['note', 'text', 'mindmap', 'shape', 'frame']
const isColourTool = (tool: WhiteboardToolId): tool is ColourTool =>
  (COLOUR_TOOLS as readonly string[]).includes(tool)
const DEFAULT_TOOL_COLOURS: Record<ColourTool, WhiteboardColour> = {
  note: defaultColour('note'),
  text: defaultColour('text'),
  mindmap: defaultColour('mindmap'),
  shape: defaultColour('shape'),
  frame: defaultColour('frame')
}

/** The tools that place an object with a click or Enter, and the kind each places. */
type PlacingTool = 'note' | 'text'
const isPlacingTool = (tool: WhiteboardToolId): tool is PlacingTool =>
  tool === 'note' || tool === 'text'

/** The tools that place with a click or Enter, or draw the object's box with a drag (prompt 09). */
type BoxTool = 'shape' | 'frame'
const isBoxTool = (tool: WhiteboardToolId): tool is BoxTool => tool === 'shape' || tool === 'frame'

/**
 * The tools whose press on an object's border moves the object instead
 * (MOP-34). Not the connector, which joins what it is pressed on, nor the
 * eraser, which rubs it out.
 */
const movesByBorder = (tool: WhiteboardToolId): boolean =>
  isPlacingTool(tool) || isBoxTool(tool) || isInkTool(tool) || tool === 'mindmap'

/**
 * The tools that draw lines and arrows: the connector, and the node tool
 * (MOP-27), which shows every object's node points and pins a line's ends to
 * them.
 */
type LineTool = 'connector' | 'node'
const isLineTool = (tool: WhiteboardToolId): tool is LineTool =>
  tool === 'connector' || tool === 'node'

/** The tools that draw freehand strokes. */
type InkTool = 'pen' | 'marker'
const isInkTool = (tool: WhiteboardToolId): tool is InkTool => tool === 'pen' || tool === 'marker'

/** The colour and stroke the next pen or marker stroke draws with. */
interface Ink {
  colour: WhiteboardColour
  stroke: WhiteboardStroke
}
const DEFAULT_INKS: Record<InkTool, Ink> = {
  pen: { colour: 'black', stroke: 'medium' },
  marker: { colour: 'yellow', stroke: 'thick' }
}

/** What the Connector tool draws next (prompt 10); kept for the session. */
interface ConnectorStyle {
  colour: WhiteboardColour
  route: ConnectorRoute
  startHead: ConnectorHead
  endHead: ConnectorHead
  stroke: WhiteboardStroke
  dashed: boolean
}
const DEFAULT_CONNECTOR_STYLE: ConnectorStyle = {
  colour: 'black',
  route: 'straight',
  startHead: 'none',
  endHead: 'arrow',
  stroke: 'medium',
  dashed: false
}
/** The style bar's controls for the Connector tool. */
const CONNECTOR_TOOL_CONTROLS = ['colour', 'route', 'heads', 'dashed', 'stroke'] as const

/**
 * A connector in `style` from one end to the other, its box and drawn ends
 * worked out from the board (`refreshConnectors`). Never mutates `board`.
 */
function makeConnector(
  board: readonly WhiteboardObjectInput[],
  fields: { id: string; z: number; from: ConnectorEnd; to: ConnectorEnd; text?: string },
  style: ConnectorStyle
): ConnectorObject {
  const { colour, ...data } = style
  const connector: ConnectorObject = {
    id: fields.id,
    kind: 'connector',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    z: fields.z,
    colour,
    text: fields.text ?? '',
    link: null,
    groupId: null,
    data: { ...data, from: { ...fields.from }, to: { ...fields.to } }
  }
  const [fresh] = refreshConnectors([...board, connector], new Set([connector.id]))
  return fresh ?? connector
}

/** The Connector tool's settings, as a connector the style bar can read. */
function toolConnector(style: ConnectorStyle): ConnectorObject {
  const end = { objectId: null, x: 0, y: 0 }
  return makeConnector([], { id: 'connector-tool', z: 0, from: end, to: end }, style)
}

/** The style a connector (or the tool's stand-in) carries. */
function connectorStyleOf(connector: ConnectorObject): ConnectorStyle {
  const { route, startHead, endHead, stroke, dashed } = connector.data
  return { colour: connector.colour, route, startHead, endHead, stroke, dashed }
}

/** True for a connector with an end stuck to an object on the board: it follows, never moves itself. */
function isStuckConnector(
  object: WhiteboardObjectInput,
  byId: ReadonlyMap<string, WhiteboardObjectInput>
): boolean {
  if (object.kind !== 'connector') return false
  const { from, to } = object.data
  return (
    (from.objectId !== null && byId.has(from.objectId)) ||
    (to.objectId !== null && byId.has(to.objectId))
  )
}

/** Objects a connector can stick to: not connectors or pen strokes (prompt 03a). */
const isConnectable = (object: WhiteboardObjectInput) =>
  object.kind !== 'connector' && object.kind !== 'pen'

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4

/** Duplicates and pasted copies land this far right and down of what they copy. */
const COPY_OFFSET = 20

/** D16: a paste this soon after Ctrl+Shift+V makes one note per line. */
const PASTE_LINES_WINDOW_MS = 1000

/** True while a drag carries files (not text or a link). */
const carriesFiles = (data: DataTransfer | null) =>
  data !== null && Array.from(data.types ?? []).includes('Files')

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

const NO_MILESTONES: readonly PlanningMilestone[] = []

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

/** A line end comes to a node point this many screen pixels away (MOP-27). */
const NODE_REACH = 12
/** Hit testing reaches this many screen pixels around an object. */
const HIT_TOLERANCE = 6
/** How many screen pixels either side of an object's edge a drawing tool takes hold of it (MOP-34). */
const BORDER_GRAB = 5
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

/** D18: with a mind-map node selected the arrows move along its tree, saying so at an end. */
const MIND_MAP_ARROWS: Record<string, { direction: MindMapDirection; end: string }> = {
  ArrowLeft: { direction: 'parent', end: 'library:whiteboard.announce.mapEndParent' },
  ArrowRight: { direction: 'firstChild', end: 'library:whiteboard.announce.mapEndChild' },
  ArrowUp: { direction: 'previous', end: 'library:whiteboard.announce.mapEndPrevious' },
  ArrowDown: { direction: 'next', end: 'library:whiteboard.announce.mapEndNext' }
}

/** Shift+arrows move a whole mind map this far, from its central idea. */
const MIND_MAP_STEP = 10

type Drag =
  | { kind: 'pan'; last: Point }
  | { kind: 'box'; start: Point; additive: boolean }
  | { kind: 'move'; start: Point; anchor: Point; ids: ReadonlySet<string> }
  | { kind: 'resize'; id: string; handle: ResizeHandle; start: Rect }
  | { kind: 'ink'; tool: InkTool; points: Point[] }
  | { kind: 'erase'; last: Point; hits: Set<string> }
  | { kind: 'draw-box'; tool: BoxTool; start: Point; startClient: Point }
  | {
      kind: 'connect'
      from: ConnectorEnd
      startClient: Point
      id: string
      /** Drawn with the node tool: its ends pin to node points (MOP-27). */
      nodes: boolean
    }
  | { kind: 'end'; id: string; end: 'from' | 'to'; startClient: Point }
  /** A connector's bend point dragged (`insert` false), or a new one pulled out of a stretch. */
  | { kind: 'bend'; id: string; index: number; insert: boolean; startClient: Point }

interface Modifiers {
  altKey: boolean
  shiftKey: boolean
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}

const area = (rect: Rect) => rect.width * rect.height
const centreBox = (object: WhiteboardObjectInput): Rect => ({
  ...rectCentre(objectRect(object)),
  width: 0,
  height: 0
})

/**
 * `ids` plus what every moving frame holds (prompt 09): each object whose
 * centre lies inside a moving frame and not inside a smaller frame that stays
 * put. A frame inside a moving frame moves too, and so does what it holds. A
 * mind map moves only when its central idea is inside.
 */
function withFrameContents(
  objects: readonly WhiteboardObjectInput[],
  ids: ReadonlySet<string>
): Set<string> {
  const moving = new Set(ids)
  const frames = objects.filter((object) => object.kind === 'frame')
  let grew = frames.some((frame) => moving.has(frame.id))
  while (grew) {
    grew = false
    for (const frame of frames) {
      if (!moving.has(frame.id)) continue
      const rect = objectRect(frame)
      for (const object of objects) {
        if (moving.has(object.id)) continue
        const centre = centreBox(object)
        if (!rectContains(rect, centre)) continue
        if (isMindmap(object) && mindMapRoot(objects, object.id)?.id !== object.id) continue
        const held = frames.some(
          (other) =>
            other.id !== object.id &&
            other.id !== frame.id &&
            !moving.has(other.id) &&
            area(objectRect(other)) < area(rect) &&
            rectContains(objectRect(other), centre)
        )
        if (held) continue
        moving.add(object.id)
        grew = true
      }
    }
  }
  return moving
}

/**
 * Copies of the selection moved by dx, dy. A mind map's central idea moves its
 * whole map; any other idea moves with its own branch and stays where it is
 * put (`moveMindMapBranch`), so the layout no longer moves it. A frame takes
 * what it holds with it (`withFrameContents`). A selected connector with a
 * stuck end does not move: it follows its objects, and its bend points move
 * too when every object it is stuck to moves.
 */
function moveSelection(
  objects: readonly WhiteboardObjectInput[],
  selection: ReadonlySet<string>,
  dx: number,
  dy: number
): WhiteboardObjectInput[] {
  const byId = new Map(objects.map((object) => [object.id, object]))
  // A connector with a stuck end follows its objects; it never moves on its own (prompt 10).
  const own = new Set(
    [...selection].filter((id) => {
      const object = byId.get(id)
      return object !== undefined && !isStuckConnector(object, byId)
    })
  )
  const ids = withFrameContents(objects, own)
  /** True when an idea higher up the same map moves too: its branch carries this one. */
  const carried = (node: MindmapObject) => {
    const visited = new Set<string>([node.id])
    let parentId = node.data.parentId
    while (parentId !== null && !visited.has(parentId)) {
      if (ids.has(parentId)) return true
      visited.add(parentId)
      const parent = byId.get(parentId)
      parentId = parent && isMindmap(parent) ? parent.data.parentId : null
    }
    return false
  }
  const plain = new Set<string>()
  const branches: string[] = []
  for (const object of objects) {
    if (!ids.has(object.id)) continue
    if (!isMindmap(object)) plain.add(object.id)
    else if (!carried(object)) branches.push(object.id)
  }
  const moved = moveObjects(objects, plain, dx, dy)
  const seen = new Set(moved.map((object) => object.id))
  for (const branch of branches) {
    for (const node of moveMindMapBranch(objects, branch, dx, dy)) {
      if (!seen.has(node.id)) {
        seen.add(node.id)
        moved.push(node)
      }
    }
  }
  // A stuck line's bend points travel with it when both its objects move.
  for (const object of objects) {
    if (object.kind !== 'connector' || seen.has(object.id) || !object.data.via) continue
    const { from, to } = object.data
    const ends = [from.objectId, to.objectId]
    if (ends.every((id) => id !== null && seen.has(id))) {
      moved.push(
        withBendPoints(
          object,
          object.data.via.map((point) => ({ x: point.x + dx, y: point.y + dy }))
        )
      )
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

/** A pen object for a stroke under way (or the pen tool's settings): never on the board. */
function inkPreview(points: readonly Point[], ink: Ink, marker: boolean): PenObject {
  return {
    id: 'drawing',
    kind: 'pen',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    z: 0,
    colour: ink.colour,
    text: '',
    link: null,
    groupId: null,
    data: { points: points.flatMap((point) => [point.x, point.y]), stroke: ink.stroke, marker }
  }
}

/** The Shape tool's settings, as a shape the style bar can read. */
function toolShape(shape: WhiteboardShape): ShapeObject {
  const object = defaultObject('shape', { id: 'shape-tool', x: 0, y: 0, z: 0 }) as ShapeObject
  return { ...object, data: { ...object.data, shape } }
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
  projectId = null,
  pictures,
  pictureTitles,
  onOpenLink,
  whiteboardId,
  milestones = NO_MILESTONES,
  flush
}: WhiteboardEditorProps) {
  const announce = useAnnounce()
  const { toastUndo } = useToast()
  const history = useWhiteboardHistory(objects, version, onChange)
  const { present, list } = history
  /** The board now, for work that finishes after an await (a picture import). */
  const listRef = useRef(list)
  listRef.current = list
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
  /** The pointer is on an object's border with a drawing tool: a press moves it (MOP-34). */
  const [onBorder, setOnBorder] = useState(false)
  const dragRef = useRef<Drag | null>(null)
  const fitted = useRef(false)
  const [focusId, setFocusId] = useState<string | null>(null)
  /** The object whose words are in the text box, if any; the ref is read by handlers. */
  const [editingId, setEditingId] = useState<string | null>(null)
  const editRef = useRef<EditSession | null>(null)
  /** What the pen and the marker draw with next; kept for the session. */
  const [inks, setInks] = useState<Record<InkTool, Ink>>(DEFAULT_INKS)
  /** The shape the Shape tool places next. */
  const [shapeKind, setShapeKind] = useState<WhiteboardShape>('rectangle')
  /** The colour each placing tool makes its next object in; kept for the session. */
  const [toolColours, setToolColours] =
    useState<Record<ColourTool, WhiteboardColour>>(DEFAULT_TOOL_COLOURS)
  /** The stroke being drawn, in board units; nothing is committed until release. */
  const [inkPoints, setInkPoints] = useState<readonly Point[] | null>(null)
  /** Strokes the eraser has touched in this drag: faded until release deletes them. */
  const [erasing, setErasing] = useState<ReadonlySet<string>>(() => new Set())
  /** The shape or frame whose box is being dragged out. */
  const [draft, setDraft] = useState<WhiteboardObjectInput | null>(null)
  /** What the Connector tool draws next (prompt 10). */
  const [connectorStyle, setConnectorStyle] = useState<ConnectorStyle>(DEFAULT_CONNECTOR_STYLE)
  /** The object a connector end being dragged would stick to, outlined. */
  const [attachRect, setAttachRect] = useState<Rect | null>(null)
  /** The node point a line end being drawn or dragged would pin to (MOP-27). */
  const [hotNode, setHotNode] = useState<{ objectId: string; node: WhiteboardNode } | null>(null)
  /** A line end with node points is being drawn or dragged: they show on every object. */
  const [nodesShown, setNodesShown] = useState(false)
  /** The right-click menu: where it opens, in screen pixels, while it is open. */
  const [menuAt, setMenuAt] = useState<{
    x: number
    y: number
    board: Point
    via: number | null
  } | null>(null)
  /** The object Connect to… joins from, while its dialog is open. */
  const [connectFrom, setConnectFrom] = useState<string | null>(null)
  /** The Picture tool's menu and its From the Library… dialog (prompt 11). */
  const [pictureMenuOpen, setPictureMenuOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const pictureButtonRef = useRef<HTMLButtonElement | null>(null)
  /** The Link dialog (prompt 12): for one object, or to place a new card. */
  const [linking, setLinking] = useState<{ id: string } | { card: true } | null>(null)
  /** The Make tasks dialog (prompt 13) is open. */
  const [makingTasks, setMakingTasks] = useState(false)
  /** Where focus goes back to when Make tasks closes: the control that opened it, or the object. */
  const makeTasksFrom = useRef<FocusBack | null>(null)
  const [focusBack, setFocusBack] = useState<FocusBack | null>(null)
  /** Files are being dragged over the board: the drop hint shows. */
  const [dropHint, setDropHint] = useState(false)
  /** Until when a paste makes one note per line: set by Ctrl+Shift+V (D16). */
  const linesUntil = useRef(0)
  /** The animation frame that draws the stroke under way next, if one is due. */
  const inkFrame = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (inkFrame.current !== null) cancelAnimationFrame(inkFrame.current)
    },
    []
  )

  // A new version is a new board: nothing selected, no drag, no text box.
  useEffect(() => {
    selectionRef.current = new Set()
    setSelection(selectionRef.current)
    setPreview(null)
    setBox(null)
    setInkPoints(null)
    setErasing(new Set())
    setDraft(null)
    setAttachRect(null)
    setConnectFrom(null)
    setLinking(null)
    setMakingTasks(false)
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
    const changed = new Map((preview ?? []).map((object) => [object.id, object]))
    // A connector whose label is in the text box keeps its line; only the label is hidden.
    const editing = editingId === null ? undefined : present.get(editingId)
    if (editing?.kind === 'connector') changed.set(editing.id, { ...editing, text: '' })
    if (changed.size === 0) return list
    return list.map((object) => changed.get(object.id) ?? object)
  }, [list, preview, editingId, present])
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
    () =>
      editingId === null || present.get(editingId)?.kind === 'connector'
        ? undefined
        : new Set([editingId]),
    [editingId, present]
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

  /**
   * `changed` (with `deleted` gone) plus what follows from them: every mind
   * map they touch laid out again, each node sized to its words (D18, prompt
   * 14), and every connector that moves with them (prompt 03a).
   */
  const settle = (
    changed: readonly WhiteboardObjectInput[],
    deleted: readonly string[] = []
  ): WhiteboardObjectInput[] => {
    const after = new Map(present)
    for (const id of deleted) after.delete(id)
    for (const object of changed) after.set(object.id, object)
    const touched = changed.filter(isMindmap).map((node) => node.id)
    for (const id of deleted) {
      const gone = present.get(id)
      if (gone && isMindmap(gone) && gone.data.parentId !== null) touched.push(gone.data.parentId)
    }
    const merged = new Map(changed.map((object) => [object.id, object]))
    if (touched.length > 0) {
      for (const node of relayoutMindMaps([...after.values()], touched, measure)) {
        merged.set(node.id, node)
      }
    }
    return withConnectors(after, [...merged.values()])
  }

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
    history.commit(settle(freed, [...gone]), [...gone])
    select(new Set(), { announce: false })
    announce(t(announcement, { count: gone.size }))
    // Deleting is the one step that takes work away, so the app's usual Undo toast follows it
    // (not a cut, which the paste after it undoes). It undoes the delete alone: once anything
    // else has changed the board since (another step, an undo, a reload), it does nothing.
    if (announcement === 'library:whiteboard.announce.deleted') {
      const afterDelete = history.now()
      toastUndo(t(announcement, { count: gone.size }), () => {
        if (history.now() === afterDelete) history.undo()
      })
    }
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
    const object = {
      ...defaultObject(kind, { id: newId(), x: at.x, y: at.y, z: nextZ(list) }),
      colour: toolColours[kind]
    } as WhiteboardObjectInput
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

  // --- Mind maps (prompt 14, D18, D27) -------------------------------------

  /** A new central idea with its top-left at `at`, selected, its words open for editing. */
  const placeMindMap = (at: Point) => {
    const root = {
      ...newMindMapRoot({ id: newId(), x: at.x, y: at.y, z: nextZ(list) }),
      colour: toolColours.mindmap
    }
    history.commit([root])
    select(new Set([root.id]), { announce: false })
    setTool('select')
    announce(t('library:whiteboard.announce.placed.mindmap'))
    startEditing(root.id, true)
  }

  /**
   * A new idea straight after `fromId` (`sibling`, or a child when `fromId` is
   * a central idea) or as its last child (`child`), with the map laid out
   * again: one undo step, which the words typed into it amend. Its text box
   * opens.
   */
  const addIdea = (fromId: string, how: 'child' | 'sibling') => {
    const at = { id: newId(), z: nextZ(list) }
    const sibling = how === 'sibling' ? addMindMapSibling(list, fromId, at) : null
    const node = sibling?.node ?? addMindMapChild(list, fromId, at)
    history.commit(settle([...(sibling?.renumbered ?? []), node]))
    select(new Set([node.id]), { announce: false })
    announce(t('library:whiteboard.announce.ideaAdded'))
    startEditing(node.id, true)
  }

  /** Enter or Tab while typing in a node: its editing ends and the next idea opens. */
  const branchFromEditing = (how: 'child' | 'sibling') => {
    const session = editRef.current
    const node = session ? present.get(session.id) : undefined
    if (!session || !node || !isMindmap(node)) return
    editRef.current = null
    addIdea(node.id, how)
  }

  /** An arrow key on a node: selection and focus move along the tree, or the end is said. */
  const goAlongMap = (id: string, arrowKey: string) => {
    const { direction, end } = MIND_MAP_ARROWS[arrowKey]
    const next = mindMapNeighbour(list, id, direction)
    const target = next === null ? undefined : present.get(next)
    if (!target) {
      announce(t(end))
      return
    }
    select(new Set([target.id]), { announce: false })
    setFocusId(target.id)
    announce(objectName(target, present, links, pictureTitles))
  }

  /** The one selected central idea, when its map has nodes in other colours. */
  const recolourRoot =
    !readOnly &&
    single !== null &&
    isMindmap(single) &&
    mindMapRoot(list, single.id)?.id === single.id &&
    recolourMindMap(list, single.id, single.colour).length > 0
      ? single
      : null

  /** Apply to the whole map: every node takes the central idea's colour, in one commit. */
  const applyColourToMap = () => {
    if (!recolourRoot) return
    commitAndSay(
      recolourMindMap(list, recolourRoot.id, recolourRoot.colour),
      t('library:whiteboard.announce.mapRecoloured')
    )
    // The button goes once the map is one colour: focus goes back to the central idea.
    setFocusId(recolourRoot.id)
  }

  // --- Shapes, frames, pen, marker and eraser (prompt 09) ------------------

  /** A new shape (the current one) or frame of the D29 size, its top-left at `at`. */
  const newBoxObject = (kind: BoxTool, at: Point): WhiteboardObjectInput => {
    const object = {
      ...defaultObject(kind, { id: newId(), x: at.x, y: at.y, z: nextZ(list) }),
      colour: toolColours[kind]
    } as WhiteboardObjectInput
    return object.kind === 'shape'
      ? { ...object, data: { ...object.data, shape: shapeKind } }
      : object
  }

  /** Puts a new shape or frame on the board; the tool goes back to Select with it selected. */
  const placeBox = (object: WhiteboardObjectInput) => {
    history.commit([object])
    select(new Set([object.id]), { announce: false })
    setTool('select')
    announce(
      object.kind === 'shape'
        ? t('library:whiteboard.announce.placed.shape', {
            shape: t(`library:whiteboard.shapes.${object.data.shape}`)
          })
        : t('library:whiteboard.announce.placed.frame')
    )
    setFocusId(object.id)
  }

  /** The keyboard path (D14): a shape or frame in the middle of the view, snapped. */
  const placeBoxInView = (kind: BoxTool) => {
    const centre = rectCentre(view.viewBox)
    const size = WHITEBOARD_DEFAULT_SIZES[kind]
    placeBox(
      newBoxObject(kind, snapPoint({ x: centre.x - size.width / 2, y: centre.y - size.height / 2 }))
    )
  }

  /**
   * The box a shape or frame drag draws: corners on the grid unless Alt is
   * held, a square (or circle) with Shift, never smaller than MIN_OBJECT_SIZE.
   */
  const draggedBox = (start: Point, point: Point, keys: Modifiers): Rect => {
    const from = keys.altKey ? start : snapPoint(start)
    let to = keys.altKey ? point : snapPoint(point)
    if (keys.shiftKey) {
      const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))
      to = {
        x: from.x + (to.x < from.x ? -side : side),
        y: from.y + (to.y < from.y ? -side : side)
      }
    }
    const rect = normaliseRect(from, to)
    return {
      ...rect,
      width: Math.max(rect.width, MIN_OBJECT_SIZE),
      height: Math.max(rect.height, MIN_OBJECT_SIZE)
    }
  }

  /** The shape or frame a box drag makes at `point`, or null while it is still a click. */
  const draftAt = (
    drag: Extract<Drag, { kind: 'draw-box' }>,
    client: Point,
    point: Point,
    keys: Modifiers
  ): WhiteboardObjectInput | null => {
    const moved = Math.hypot(client.x - drag.startClient.x, client.y - drag.startClient.y)
    if (moved < CLICK_SLOP) return null
    const rect = draggedBox(drag.start, point, keys)
    return { ...newBoxObject(drag.tool, rect), ...rect }
  }

  /** The Shape tool's next shape (S again, or the tool's button again). */
  const nextShape = () => {
    const next =
      WHITEBOARD_SHAPES[(WHITEBOARD_SHAPES.indexOf(shapeKind) + 1) % WHITEBOARD_SHAPES.length]
    setShapeKind(next)
    announce(
      t('library:whiteboard.announce.shapeChosen', {
        shape: t(`library:whiteboard.shapes.${next}`)
      })
    )
  }

  /**
   * Picks a tool; picking the Shape tool while it is chosen moves on to the
   * next shape. A drawing tool clears the selection, so the style controls
   * show what that tool makes next.
   */
  const chooseTool = (id: WhiteboardToolId) => {
    if (id === 'shape' && tool === 'shape') nextShape()
    else setTool(id)
    if (id !== 'select' && id !== 'hand') select(new Set(), { announce: false })
  }

  /** The eraser reaches this far round its path: the same on screen at any zoom. */
  const eraserRadius = () => ERASER_RADIUS / viewport.zoom

  /** Release of a pen or marker stroke: the one commit that makes it. */
  const finishInk = (drag: Extract<Drag, { kind: 'ink' }>) => {
    const ink = inks[drag.tool]
    const pen = penFromPoints(drag.points, {
      id: newId(),
      z: nextZ(list),
      colour: ink.colour,
      stroke: ink.stroke,
      marker: drag.tool === 'marker'
    })
    history.commit([pen])
    // The stroke just drawn stays selected, so the style controls change it.
    select(new Set([pen.id]), { announce: false })
    announce(t('library:whiteboard.announce.drawn'))
  }

  /** Release of the eraser: every touched stroke goes in one commit. */
  const finishErase = (hits: ReadonlySet<string>) => {
    if (hits.size === 0) return
    history.commit(detachMissing(list, hits), [...hits])
    const left = new Set([...selectionRef.current].filter((id) => !hits.has(id)))
    select(left, { announce: false })
    announce(t('library:whiteboard.announce.erased', { count: hits.size }))
  }

  /** Keeps a style for what the chosen drawing tool makes next; nothing for Select or Hand. */
  const rememberToolStyle = (control: StyleControl, value: string) => {
    if (isLineTool(tool)) {
      const next = control.write(toolConnector(connectorStyle), value, measure)
      if (next.kind === 'connector') setConnectorStyle(connectorStyleOf(next))
    } else if (isInkTool(tool)) {
      if (control.id !== 'colour' && control.id !== 'stroke') return
      const key = control.id
      setInks((current) => ({ ...current, [tool]: { ...current[tool], [key]: value } }))
    } else if (control.id === 'shape') {
      setShapeKind(value as WhiteboardShape)
    } else if (control.id === 'colour' && isColourTool(tool)) {
      const kind = tool
      setToolColours((current) => ({ ...current, [kind]: value as WhiteboardColour }))
    }
  }

  /** The style controls' settings for what a drawing tool makes next. */
  const pickToolStyle = (control: StyleControl, value: string) => {
    rememberToolStyle(control, value)
    announce(
      t('library:whiteboard.announce.styled', {
        control: t(control.labelKey),
        value: t(control.optionLabelKey(value))
      })
    )
  }

  // --- Lines and arrows (prompt 10) -----------------------------------------

  /** A dropped end sticks to objects this near: the same on screen at any zoom. */
  const attachTolerance = () => ATTACH_TOLERANCE / viewport.zoom

  /**
   * Where a connector end dropped at `point` goes: pinned to a node point
   * near it when `nodes` (MOP-27), stuck to the object there (not one in
   * `exclude`), or free at the point, snapped unless Alt is held.
   */
  const endAt = (
    point: Point,
    keys: Modifiers,
    exclude: ReadonlySet<string>,
    nodes = false
  ): { end: ConnectorEnd; target: WhiteboardObjectInput | null } => {
    const pinned = nodes ? nearestNode(list, point, NODE_REACH / viewport.zoom, exclude) : null
    if (pinned) {
      const at = nodePoint(pinned.object, pinned.node, 0)
      return {
        end: { objectId: pinned.object.id, x: at.x, y: at.y, node: pinned.node },
        target: pinned.object
      }
    }
    const target = nearestAttachTarget(list, point, attachTolerance(), exclude)
    const at = target || keys.altKey ? point : snapPoint(point)
    return { end: { objectId: target?.id ?? null, x: at.x, y: at.y }, target }
  }

  const movedFar = (startClient: Point, client: Point) =>
    Math.hypot(client.x - startClient.x, client.y - startClient.y) >= CLICK_SLOP

  /** The connector a Connector tool drag makes at `point`, or null while it is still a click. */
  const connectDraft = (
    drag: Extract<Drag, { kind: 'connect' }>,
    client: Point,
    point: Point,
    keys: Modifiers
  ): { connector: ConnectorObject; target: WhiteboardObjectInput | null } | null => {
    if (!movedFar(drag.startClient, client)) return null
    const exclude = new Set(drag.from.objectId === null ? [] : [drag.from.objectId])
    const { end, target } = endAt(point, keys, exclude, drag.nodes)
    const connector = makeConnector(
      list,
      { id: drag.id, z: nextZ(list), from: drag.from, to: end },
      connectorStyle
    )
    return { connector, target }
  }

  /** The selected connector with one end moved to `point`, or null while it is still a click. */
  const endDraft = (
    drag: Extract<Drag, { kind: 'end' }>,
    client: Point,
    point: Point,
    keys: Modifiers
  ): { connector: ConnectorObject; target: WhiteboardObjectInput | null } | null => {
    const connector = present.get(drag.id)
    if (connector?.kind !== 'connector' || !movedFar(drag.startClient, client)) return null
    const other = connector.data[drag.end === 'from' ? 'to' : 'from']
    const exclude = new Set(other.objectId === null ? [] : [other.objectId])
    // A dragged end pins to the node points, which show while it moves (MOP-27).
    const { end, target } = endAt(point, keys, exclude, true)
    const moved: ConnectorObject = { ...connector, data: { ...connector.data, [drag.end]: end } }
    const [fresh] = refreshConnectors([...list, moved], new Set([moved.id]))
    return { connector: fresh ?? moved, target }
  }

  /** A connector with `via` as its bend points, its box and drawn ends worked out again. */
  const bentConnector = (connector: ConnectorObject, via: readonly Point[]): ConnectorObject => {
    const bent = withBendPoints(connector, via)
    const [fresh] = refreshConnectors([...list, bent], new Set([bent.id]))
    return fresh ?? bent
  }

  /** The selected connector with a bend point moved or added at `point`, or null while it is still a click. */
  const bendDraft = (
    drag: Extract<Drag, { kind: 'bend' }>,
    client: Point,
    point: Point,
    keys: Modifiers
  ): ConnectorObject | null => {
    const connector = present.get(drag.id)
    if (connector?.kind !== 'connector' || !movedFar(drag.startClient, client)) return null
    const at = keys.altKey ? point : snapPoint(point)
    const via = [...(connector.data.via ?? [])]
    if (drag.insert) via.splice(drag.index, 0, at)
    else via[drag.index] = at
    return bentConnector(connector, via)
  }

  /** Adds a bend point to a connector at `point`, on the stretch nearest it: one undo step. */
  const addBendPoint = (connector: ConnectorObject, point: Point) => {
    const index = nearestStretch(connectorControlPoints(connector, present), point)
    const via = [...(connector.data.via ?? [])]
    via.splice(index, 0, snapPoint(point))
    history.commit([bentConnector(connector, via)])
    announce(t('library:whiteboard.announce.pointAdded'))
  }

  /** Takes one bend point off a connector, or every one with `index` null: one undo step. */
  const removeBendPoint = (connector: ConnectorObject, index: number | null) => {
    const via = connector.data.via ?? []
    if (via.length === 0) return
    history.commit([
      bentConnector(connector, index === null ? [] : via.filter((_, at) => at !== index))
    ])
    announce(
      t(
        index === null
          ? 'library:whiteboard.announce.straightened'
          : 'library:whiteboard.announce.pointRemoved'
      )
    )
  }

  /** Puts a new connector on the board in one commit and says what it joins. */
  const addConnector = (connector: ConnectorObject) => {
    history.commit([connector])
    // The line just drawn stays selected, so Elbow, the arrows and the rest change it.
    select(new Set([connector.id]), { announce: false })
    const after = new Map(present)
    after.set(connector.id, connector)
    announce(
      t('library:whiteboard.announce.connected', {
        name: objectName(connector, after, links, pictureTitles)
      })
    )
  }

  /** Connect to… (D14): a line from the selected object to `targetId`, in the tool's style. */
  const connectTo = (targetId: string) => {
    const fromId = connectFrom
    setConnectFrom(null)
    const from = fromId === null ? undefined : present.get(fromId)
    const target = present.get(targetId)
    if (!from || !target) return
    const centre = (object: WhiteboardObjectInput) => rectCentre(objectRect(object))
    addConnector(
      makeConnector(
        list,
        {
          id: newId(),
          z: nextZ(list),
          from: { objectId: from.id, ...centre(from) },
          to: { objectId: target.id, ...centre(target) }
        },
        connectorStyle
      )
    )
    setFocusId(from.id)
  }

  const closeConnectTo = () => {
    const fromId = connectFrom
    setConnectFrom(null)
    if (fromId !== null && present.has(fromId)) setFocusId(fromId)
  }

  /** The one selected object Connect to… would join from, or null. */
  const connectSource = single && isConnectable(single) && !readOnly ? single : null

  /** One editing session is one undo step: its first change commits, the rest amend. */
  const editText = (text: string) => {
    const session = editRef.current
    const object = session ? present.get(session.id) : undefined
    if (!session || !object) return
    const next = fitTextHeight(
      { ...object, text: text.slice(0, WHITEBOARD_LIMITS.textChars) },
      measure
    )
    history.commit(settle([next]), [], { amend: session.committed })
    session.committed = true
  }

  /** Ends editing; focus goes back to the object unless it left for somewhere else. */
  const finishEditing = (how: 'key' | 'blur' | 'pointer') => {
    const session = editRef.current
    if (!session) return
    editRef.current = null
    setEditingId(null)
    const object = present.get(session.id)
    if (
      session.isNew &&
      (object?.kind === 'text' || object?.kind === 'mindmap') &&
      object.text.trim() === ''
    ) {
      // A text or idea placed and left empty was never there: its whole step goes.
      history.revert()
      if (object.kind === 'mindmap') {
        announce(t('library:whiteboard.announce.ideaRemoved'))
        // Back to the idea it grew from, if there is one.
        const parentId = object.data.parentId
        if (parentId !== null && present.has(parentId)) {
          select(new Set([parentId]), { announce: false })
          if (how !== 'blur') setFocusId(parentId)
          return
        }
      }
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
    history.commit(settle(changed))
    // With a drawing tool still chosen, what it draws next matches what was just changed.
    rememberToolStyle(control, value)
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

  /** Copy and Cut from the right-click menu: the same as the keys, through Ostler's clipboard. */
  const copyFromMenu = (cut: boolean) => {
    if (selected.size === 0 || (cut && readOnly)) return
    const ids = cut ? removalOfSelection() : selected
    const copied = list.filter((object) => ids.has(object.id))
    const text = copiedObjectsText(copied, kindWord)
    void window.ostlerAPI.copyText(text)
    rememberCopiedObjects(copied, projectId, text)
    if (cut) deleteSelected('library:whiteboard.announce.cut')
    else announce(t('library:whiteboard.announce.copied', { count: copied.length }))
  }

  /** Prompt 06: a paste of objects copied from a whiteboard adds copies of them. */
  const pasteCopies = (held: CopiedWhiteboardObjects) => {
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

  /** A new note with `text`, its top-left at `at`, linked to `link` (a web address) if given. */
  const pastedNote = (
    text: string,
    at: Point,
    z: number,
    link: string | null = null
  ): NoteObject => {
    const note = defaultObject('note', { id: newId(), x: at.x, y: at.y, z }) as NoteObject
    return { ...note, text, link }
  }

  /** The top-left that puts an object of `size` in the middle of the view, snapped. */
  const inViewMiddle = (size: { width: number; height: number }): Point => {
    const centre = rectCentre(view.viewBox)
    return snapPoint({ x: centre.x - size.width / 2, y: centre.y - size.height / 2 })
  }

  /** A new card (D29: 280 × 72) showing the item `url` links to, in the middle of the view. */
  const cardInView = (url: string): CardObject => {
    const size = WHITEBOARD_DEFAULT_SIZES.card
    return {
      id: newId(),
      kind: 'card',
      ...inViewMiddle(size),
      ...size,
      z: nextZ(list),
      colour: defaultColour('card'),
      text: '',
      link: url,
      groupId: null,
      data: {}
    }
  }

  /** D16: pasted text as objects (a card, a linked note, notes per line or one note). */
  const pasteText = (pasted: Exclude<PastedText, { kind: 'objects' | 'nothing' }>) => {
    const z = nextZ(list)
    switch (pasted.kind) {
      case 'item-link':
        addCopies([cardInView(pasted.url)], t('library:whiteboard.announce.pastedCard'))
        return
      case 'web-link': {
        // An address too long to keep as a link is still kept as words.
        const link = pasted.url.length <= WHITEBOARD_LIMITS.linkChars ? pasted.url : null
        const at = inViewMiddle(WHITEBOARD_DEFAULT_SIZES.note)
        addCopies(
          [pastedNote(pasted.url.slice(0, WHITEBOARD_LIMITS.textChars), at, z, link)],
          t(
            link
              ? 'library:whiteboard.announce.pastedLink'
              : 'library:whiteboard.announce.placed.note'
          )
        )
        return
      }
      case 'lines': {
        if (pasted.lines.length === 0) return
        const corners = lineGrid(pasted.lines.length, rectCentre(view.viewBox))
        const notes = pasted.lines.map((line, index) => pastedNote(line, corners[index], z + index))
        const said = t('library:whiteboard.announce.pastedLines', { count: notes.length })
        addCopies(
          notes,
          pasted.dropped > 0
            ? `${said} ${t('library:whiteboard.announce.linesLeftOut', { count: pasted.dropped })}`
            : said
        )
        return
      }
      case 'text':
        addCopies(
          [pastedNote(pasted.text, inViewMiddle(WHITEBOARD_DEFAULT_SIZES.note), z)],
          t('library:whiteboard.announce.placed.note')
        )
    }
  }

  /**
   * Paste (D16): pictures become image objects through the Library; copied
   * objects paste as objects; other text becomes a card, a linked note, one
   * note, or after Ctrl+Shift+V one note per line. Every paste that adds
   * objects is one commit, selected and announced.
   */
  const paste = (event: ClipboardEvent) => {
    const asLines = Date.now() <= linesUntil.current
    linesUntil.current = 0
    const data = event.clipboardData
    if (readOnly || !data) return
    const files = Array.from(data.files ?? [])
    const pictureFiles = files.filter((file) => isPictureMime(file.type))
    if (pictures && pictureFiles.length > 0) {
      event.preventDefault()
      void addPictures(pictures.importFiles(pictureFiles), rectCentre(view.viewBox))
      return
    }
    const held = copiedWhiteboardObjects()
    const pasted = classifyPastedText(data.getData('text/plain') ?? '', {
      asLines,
      copiedText: held?.text ?? null
    })
    if (pasted.kind === 'nothing') return
    event.preventDefault()
    if (pasted.kind === 'objects') {
      if (held) pasteCopies(held)
      return
    }
    pasteText(pasted)
  }

  // --- Pictures (prompt 11, D11) --------------------------------------------

  /**
   * Puts Library pictures on the board once `found` arrives: fitted inside
   * 480 × 480, side by side round `centre`, in one commit, selected and
   * announced (with `extra` after it, such as files left out).
   */
  const addPictures = async (
    found: Promise<readonly PictureRef[]>,
    centre: Point,
    options: { extra?: string; focus?: boolean } = {}
  ) => {
    const refs = await found
    const extra = options.extra
    if (refs.length === 0) {
      if (extra) announce(extra)
      return
    }
    const base = nextZ(listRef.current)
    const boxes = pictureBoxes(refs, centre)
    const added: ImageObject[] = refs.map((ref, index) => ({
      id: newId(),
      kind: 'image',
      ...boxes[index],
      z: base + index,
      colour: defaultColour('image'),
      text: '',
      link: null,
      groupId: null,
      data: { imageItemId: ref.itemId }
    }))
    const said = t('library:whiteboard.announce.picturesAdded', { count: added.length })
    addCopies(added, extra ? `${said} ${extra}` : said)
    if (options.focus) setFocusId(added[0].id)
  }

  const fromFile = () => {
    if (pictures) void addPictures(pictures.pickFiles(), rectCentre(view.viewBox), { focus: true })
  }

  const fromLibrary = (chosen: PictureRef[]) => {
    setLibraryOpen(false)
    void addPictures(Promise.resolve(chosen), rectCentre(view.viewBox), { focus: true })
  }

  const pictureEntries: MenuEntry[] = [
    { label: t('library:whiteboard.picture.fromFile'), onSelect: fromFile },
    { label: t('library:whiteboard.picture.fromLibrary'), onSelect: () => setLibraryOpen(true) }
  ]

  // --- Links and cards (prompt 12, D10, D27) --------------------------------

  /** Why the Link tool cannot work on the selection now, or null when it can. */
  const linkRefusal: string | null =
    selected.size > 1
      ? 'library:whiteboard.announce.linkOne'
      : single !== null && !isLinkable(single)
        ? 'library:whiteboard.announce.linkKind'
        : null

  /** The Link tool: links the one selected object, or with nothing selected places a card. */
  const openLinkTool = () => {
    if (readOnly) return
    if (linkRefusal !== null) {
      announce(t(linkRefusal))
      return
    }
    setLinking(single ? { id: single.id } : { card: true })
  }

  /** The Link dialog's answer: the object's new link (one undo step), or a new card. */
  const chooseLink = (url: string | null) => {
    const asked = linking
    setLinking(null)
    if (asked === null) return
    if ('card' in asked) {
      if (url === null) return
      const card = cardInView(url)
      addCopies([card], t('library:whiteboard.announce.pastedCard'))
      setFocusId(card.id)
      return
    }
    const object = present.get(asked.id)
    if (!object) return
    setFocusId(object.id)
    if (object.link === url) return
    history.commit([{ ...object, link: url }])
    announce(
      t(
        url === null ? 'library:whiteboard.announce.unlinked' : 'library:whiteboard.announce.linked'
      )
    )
  }

  /** Opens an object's link through the host; false when there is nothing to open. */
  const openLink = (object: WhiteboardObjectInput | null | undefined): boolean => {
    if (!onOpenLink || !object || object.link === null || !isLinkable(object)) return false
    onOpenLink(object.link)
    return true
  }

  /** True when `point` (board units) is on the link badge of `object`. */
  const onBadge = (object: WhiteboardObjectInput | null, point: Point) => {
    const badge = object ? linkBadgeRect(object) : null
    return badge !== null && pointInRect(point, badge)
  }

  const linkingObject = linking !== null && 'id' in linking ? present.get(linking.id) : undefined

  // --- Make tasks (prompt 13, D17, D27) -------------------------------------

  /** Make tasks is offered: the board can change and the host can make tasks. */
  const tasksHost =
    !readOnly && projectId !== null && whiteboardId !== undefined && flush !== undefined
      ? { projectId, whiteboardId, flush }
      : null
  const canMakeTasks = tasksHost !== null && selectedObjects.some(isTaskableObject)

  /** `K` and the style bar's button: the dialog, or why there is nothing to make. */
  const openMakeTasks = () => {
    if (tasksHost === null) return
    if (canMakeTasks) {
      // The object that had focus, or else the first one tasks are made from.
      const active = document.activeElement
      const id = active?.closest('[data-object-id]')?.getAttribute('data-object-id')
      makeTasksFrom.current = {
        objectId:
          id && selected.has(id) ? id : (selectedObjects.find(isTaskableObject)?.id ?? null),
        control: active instanceof HTMLElement && !id ? active : null
      }
      setMakingTasks(true)
      return
    }
    announce(
      t(
        selected.size === 0
          ? 'library:whiteboard.announce.tasksNothingSelected'
          : 'library:whiteboard.announce.tasksNone'
      )
    )
  }

  const closeMakeTasks = () => {
    setMakingTasks(false)
    setFocusBack(makeTasksFrom.current)
    makeTasksFrom.current = null
  }

  // Once the dialog has gone: the control, while it can still be used, or else the object.
  useEffect(() => {
    if (!focusBack) return
    setFocusBack(null)
    const { control, objectId } = focusBack
    const usable =
      control?.isConnected &&
      !control.matches(':disabled') &&
      control.getAttribute('aria-disabled') !== 'true'
    if (usable) control.focus()
    else if (objectId !== null) setFocusId(objectId)
  }, [focusBack])

  /** The tasks are made: each object links to its task, as one undo step, saved at once. */
  const linkToTasks = (made: MakeWhiteboardTasksResult['made']) => {
    if (tasksHost === null) return
    const now = new Map(listRef.current.map((object) => [object.id, object]))
    const linked: WhiteboardObjectInput[] = []
    for (const { objectId, taskId } of made) {
      const object = now.get(objectId)
      if (!object) continue
      const url = itemLinkUrl(
        { kind: 'task', projectId: tasksHost.projectId, id: taskId },
        BRAND.urlScheme
      )
      linked.push({ ...object, link: url })
    }
    if (linked.length === 0) return
    history.commit(linked)
    announce(t('library:whiteboard.announce.tasksLinked', { count: linked.length }))
    void tasksHost.flush()
  }

  /** Files dragged over the board: only pictures can go on it, and only while it can change. */
  const canDrop = (event: DragEvent<HTMLDivElement>) =>
    pictures !== undefined && !readOnly && carriesFiles(event.dataTransfer)

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrop(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (!dropHint) setDropHint(true)
  }

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (next instanceof Node && boardRef.current?.contains(next)) return
    setDropHint(false)
  }

  /** A drop: the pictures go on the board where they were dropped; other files are named. */
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    setDropHint(false)
    if (!pictures || !canDrop(event)) return
    event.preventDefault()
    const files = Array.from(event.dataTransfer.files ?? [])
    const pictureFiles = files.filter((file) => isPictureMime(file.type))
    const others = files.length - pictureFiles.length
    const extra =
      others > 0 ? t('library:whiteboard.announce.notPictures', { count: others }) : undefined
    if (pictureFiles.length === 0) {
      if (extra) announce(extra)
      return
    }
    const at = view.toBoard(clientPoint(event))
    void addPictures(pictures.importFiles(pictureFiles), at, { extra })
  }

  /** Read by the window's clipboard listeners, which are added once. */
  const clipboardHandlers = useRef({ copy: copyObjects, paste })
  useEffect(() => {
    clipboardHandlers.current = { copy: copyObjects, paste }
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
    // A drawing tool pressed on an object's border moves the object (MOP-34).
    const border =
      movesByBorder(tool) && !readOnly ? borderHit(list, point, BORDER_GRAB / viewport.zoom) : null
    if (border) {
      event.preventDefault()
      capture()
      const ids = expandToGroups(list, [border.id])
      select(ids)
      dragRef.current = { kind: 'move', start: point, anchor: { x: border.x, y: border.y }, ids }
      return
    }
    if (isPlacingTool(tool) && !readOnly) {
      // No focus moves to the board: the new object's text box takes it.
      event.preventDefault()
      place(tool, event.altKey ? point : snapPoint(point))
      return
    }
    if (tool === 'mindmap' && !readOnly) {
      event.preventDefault()
      placeMindMap(event.altKey ? point : snapPoint(point))
      return
    }
    if (isInkTool(tool) && !readOnly) {
      event.preventDefault()
      capture()
      dragRef.current = { kind: 'ink', tool, points: [point] }
      setInkPoints([point])
      return
    }
    if (tool === 'eraser' && !readOnly) {
      event.preventDefault()
      capture()
      // A click rubs out what is under it; a drag, everything its path crosses.
      const hits = new Set(eraseHits(list, [point], eraserRadius()))
      dragRef.current = { kind: 'erase', last: point, hits }
      setErasing(hits)
      return
    }
    if (isBoxTool(tool) && !readOnly) {
      event.preventDefault()
      capture()
      dragRef.current = { kind: 'draw-box', tool, start: point, startClient: clientPoint(event) }
      return
    }
    if (isLineTool(tool) && !readOnly) {
      event.preventDefault()
      capture()
      // The start pins to a node point (the node tool), sticks to the object pressed on (or
      // near), or is free there.
      const nodes = tool === 'node'
      const { end } = endAt(point, event, new Set(), nodes)
      dragRef.current = {
        kind: 'connect',
        from: end,
        startClient: clientPoint(event),
        id: newId(),
        nodes
      }
      return
    }
    const bendHandle =
      event.target instanceof Element ? event.target.closest('[data-via], [data-split]') : null
    if (bendHandle && single?.kind === 'connector' && !readOnly) {
      event.preventDefault()
      capture()
      const via = bendHandle.getAttribute('data-via')
      dragRef.current = {
        kind: 'bend',
        id: single.id,
        index: Number(via ?? bendHandle.getAttribute('data-split')),
        insert: via === null,
        startClient: clientPoint(event)
      }
      return
    }
    const endHandle =
      event.target instanceof Element
        ? event.target.closest('[data-end]')?.getAttribute('data-end')
        : null
    if ((endHandle === 'from' || endHandle === 'to') && single?.kind === 'connector' && !readOnly) {
      event.preventDefault()
      capture()
      setNodesShown(true)
      dragRef.current = {
        kind: 'end',
        id: single.id,
        end: endHandle,
        startClient: clientPoint(event)
      }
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
    // A click on a link badge opens the link and leaves the selection as it is.
    if (!event.shiftKey && onBadge(hit, point) && openLink(hit)) {
      event.preventDefault()
      return
    }
    capture()
    if (hit) {
      // A click picks a whole group; Ctrl+click picks the one object inside it.
      const pickOne = event.ctrlKey || event.metaKey
      const group = pickOne ? new Set([hit.id]) : expandToGroups(list, [hit.id])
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
      // Pressing on the selection drags all of it, unless Ctrl picks one out.
      const ids = selectionRef.current.has(hit.id) && !pickOne ? selectionRef.current : group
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
    if (!drag) {
      // Over an object's border, a drawing tool shows that a press moves it (MOP-34).
      const over =
        movesByBorder(tool) && !readOnly && event.pointerType !== 'touch'
          ? borderHit(list, view.toBoard(clientPoint(event)), BORDER_GRAB / viewport.zoom) !== null
          : false
      if (over !== onBorder) setOnBorder(over)
      return
    }
    if (drag.kind === 'pan') {
      const now = clientPoint(event)
      view.panBy(now.x - drag.last.x, now.y - drag.last.y)
      drag.last = now
      return
    }
    if (drag.kind === 'ink') {
      // Every point the pointer passed through since the last event, for a smooth line.
      const native = event.nativeEvent as PointerEvent
      const coalesced =
        typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
      for (const passed of coalesced.length > 0 ? coalesced : [native]) {
        drag.points.push(view.toBoard(clientPoint(passed)))
      }
      // The live line is drawn at most once a frame, however fast the events come.
      if (inkFrame.current === null) {
        inkFrame.current = requestAnimationFrame(() => {
          inkFrame.current = null
          if (dragRef.current === drag) setInkPoints([...drag.points])
        })
      }
      return
    }
    const point = view.toBoard(clientPoint(event))
    if (drag.kind === 'erase') {
      const fresh = eraseHits(
        list.filter((object) => !drag.hits.has(object.id)),
        [drag.last, point],
        eraserRadius()
      )
      drag.last = point
      if (fresh.length === 0) return
      for (const id of fresh) drag.hits.add(id)
      setErasing(new Set(drag.hits))
      return
    }
    if (drag.kind === 'draw-box') {
      setDraft(draftAt(drag, clientPoint(event), point, event))
      return
    }
    if (drag.kind === 'connect' || drag.kind === 'end') {
      const drawn =
        drag.kind === 'connect'
          ? connectDraft(drag, clientPoint(event), point, event)
          : endDraft(drag, clientPoint(event), point, event)
      if (drag.kind === 'connect') setDraft(drawn?.connector ?? null)
      else setPreview(drawn ? [drawn.connector] : null)
      setAttachRect(drawn?.target ? objectRect(drawn.target) : null)
      // The node point the end would pin to is lit up (MOP-27).
      const end = drawn?.connector.data[drag.kind === 'connect' ? 'to' : drag.end]
      setHotNode(end?.node && end.objectId ? { objectId: end.objectId, node: end.node } : null)
      return
    }
    if (drag.kind === 'bend') {
      const bent = bendDraft(drag, clientPoint(event), point, event)
      setPreview(bent ? [bent] : null)
      return
    }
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
    setInkPoints(null)
    setErasing(new Set())
    setDraft(null)
    setAttachRect(null)
    setHotNode(null)
    setNodesShown(false)
    if (!drag || cancelled || drag.kind === 'pan') return
    const point = view.toBoard(clientPoint(event))
    if (drag.kind === 'ink') {
      const last = drag.points[drag.points.length - 1]
      if (last.x !== point.x || last.y !== point.y) drag.points.push(point)
      finishInk(drag)
      return
    }
    if (drag.kind === 'erase') {
      for (const id of eraseHits(list, [drag.last, point], eraserRadius())) drag.hits.add(id)
      finishErase(drag.hits)
      return
    }
    if (drag.kind === 'draw-box') {
      const drawn = draftAt(drag, clientPoint(event), point, event)
      placeBox(drawn ?? newBoxObject(drag.tool, event.altKey ? point : snapPoint(point)))
      return
    }
    if (drag.kind === 'connect') {
      // A press and release without moving makes nothing; the tool stays chosen.
      const drawn = connectDraft(drag, clientPoint(event), point, event)
      if (drawn) addConnector(drawn.connector)
      return
    }
    if (drag.kind === 'end') {
      const drawn = endDraft(drag, clientPoint(event), point, event)
      if (!drawn) return
      history.commit([drawn.connector])
      const after = new Map(present)
      after.set(drawn.connector.id, drawn.connector)
      announce(
        t('library:whiteboard.announce.endMoved', {
          name: objectName(drawn.connector, after, links, pictureTitles)
        })
      )
      return
    }
    if (drag.kind === 'bend') {
      const bent = bendDraft(drag, clientPoint(event), point, event)
      if (!bent) return
      history.commit([bent])
      announce(
        t(
          drag.insert
            ? 'library:whiteboard.announce.pointAdded'
            : 'library:whiteboard.announce.pointMoved'
        )
      )
      return
    }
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

  /** A double-click on an object with words opens them for editing; on a card, its link. */
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const bend =
      event.target instanceof Element
        ? event.target.closest('[data-via]')?.getAttribute('data-via')
        : null
    if (bend !== null && bend !== undefined && single?.kind === 'connector' && !readOnly) {
      event.preventDefault()
      removeBendPoint(single, Number(bend))
      return
    }
    if (
      editRef.current ||
      isInkTool(tool) ||
      tool === 'eraser' ||
      isBoxTool(tool) ||
      isLineTool(tool)
    ) {
      return
    }
    const point = view.toBoard(clientPoint(event))
    const hit = hitTest(list, point, HIT_TOLERANCE / viewport.zoom, whiteboardPreciseHit(present))
    // A card has no words to edit: it opens. A badge's two clicks have opened its link already.
    if (hit?.kind === 'card') {
      if (openLink(hit)) event.preventDefault()
      return
    }
    if (onOpenLink && onBadge(hit, point)) {
      event.preventDefault()
      return
    }
    if (readOnly || !hit || !isTextEditable(hit)) return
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
    // Keys from the Connect to dialog arrive through its portal: they are not the board's.
    if (!(event.target instanceof Node) || rootRef.current?.contains(event.target) !== true) return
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
      if (key === 'v' && event.shiftKey) {
        // D16: the paste this key brings makes one note per line. Its default may
        // already be prevented (off screen the preload pastes itself, after a
        // round trip to main), so it is remembered whatever happens to it.
        linesUntil.current = Date.now() + PASTE_LINES_WINDOW_MS
        return
      }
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

    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      handled()
      openMenuFromKeys(target)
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

    if (event.key === 'Enter' && onBoard) {
      // With Note or Text chosen, Enter places one in the middle of the view (D14);
      // otherwise it opens the focused object's words, or a card's link.
      if (isPlacingTool(tool) && !readOnly) {
        handled()
        placeInView(tool)
        return
      }
      if (isBoxTool(tool) && !readOnly) {
        handled()
        placeBoxInView(tool)
        return
      }
      if (tool === 'mindmap' && !readOnly) {
        handled()
        placeMindMap(inViewMiddle(MIND_MAP_ROOT_SIZE))
        return
      }
      const id = target?.closest('[data-object-id]')?.getAttribute('data-object-id')
      const object = id ? present.get(id) : (single ?? undefined)
      if (object?.kind === 'card') {
        if (openLink(object)) handled()
        return
      }
      if (object && isTextEditable(object) && !readOnly) {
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

    if (!event.shiftKey && key === keysOf('picture').toLowerCase() && pictures && !readOnly) {
      handled()
      setPictureMenuOpen(true)
      return
    }

    if (!event.shiftKey && key === keysOf('link').toLowerCase() && !readOnly) {
      handled()
      openLinkTool()
      return
    }

    if (!event.shiftKey && key === keysOf('open-link').toLowerCase() && onOpenLink) {
      handled()
      if (!openLink(single)) announce(t('library:whiteboard.announce.noLink'))
      return
    }

    if (!event.shiftKey && key === keysOf('make-tasks').toLowerCase() && tasksHost) {
      handled()
      openMakeTasks()
      return
    }

    if (!event.shiftKey && key === keysOf('connect-to').toLowerCase() && connectSource) {
      handled()
      setConnectFrom(connectSource.id)
      return
    }

    if (!event.shiftKey) {
      const picked = toolForKey(event.key, tools)
      if (picked) {
        handled()
        chooseTool(picked)
        return
      }
    }

    // D18: one selected mind-map node takes Insert and the arrows for its tree.
    const node = single !== null && isMindmap(single) ? single : null
    if (event.key === 'Insert' && onBoard && node && !readOnly) {
      handled()
      addIdea(node.id, 'child')
      return
    }
    if (arrow && onBoard && node) {
      if (!event.shiftKey) {
        handled()
        goAlongMap(node.id, event.key)
        return
      }
      if (readOnly) return
      handled()
      // The central idea moves its map; any other idea moves its own branch.
      moveBy(arrow[0] * MIND_MAP_STEP, arrow[1] * MIND_MAP_STEP)
      return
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
    if (event.key === 'Escape' && onBoard && tool !== 'select' && tool !== 'hand') {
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
    'aria-label': objectName(object, present, links, pictureTitles),
    'aria-pressed': selected.has(object.id),
    tabIndex: object.id === tabStop ? 0 : -1,
    className: erasing.has(object.id) ? 'wb-object wb-object--erasing' : 'wb-object',
    onFocus: () => {
      if (!selectionRef.current.has(object.id)) {
        select(expandToGroups(list, [object.id]), { announce: false })
      }
    }
  })

  // A line is outlined where it is drawn, whatever box an older or imported board stored for it.
  const selectedRects = [...selected]
    .map((id) => shownById.get(id))
    .filter((object): object is WhiteboardObjectInput => object !== undefined)
    .map((object) =>
      object.kind === 'connector'
        ? connectorBox(connectorGeometry(object, shownById).points)
        : objectRect(object)
    )
  /** Each group the selection holds whole: outlined with its tag, so grouping shows. */
  const groupOutlines = [...new Set(selectedObjects.map((object) => object.groupId))]
    .filter((groupId): groupId is string => groupId !== null)
    .flatMap((groupId) => {
      const members = shown.filter((object) => object.groupId === groupId)
      if (members.length < 2 || !members.every((object) => selected.has(object.id))) return []
      const rect = unionRect(members.map(objectRect))
      return rect ? [{ rect, count: members.length }] : []
    })
  const handleObject = single ? (shownById.get(single.id) ?? single) : null
  const handlesFor =
    handleObject &&
    handleObject.kind !== 'connector' &&
    !readOnly &&
    hasRoomForHandles(handleObject, viewport.zoom)
      ? objectRect(handleObject)
      : null
  /** A single selected connector shows a handle at each end instead (prompt 10). */
  const endsFor: [Point, Point] | null =
    handleObject?.kind === 'connector' && !readOnly
      ? (() => {
          const { start, end } = connectorGeometry(handleObject, shownById)
          return [start, end]
        })()
      : null
  /** A single selected connector's bend points, and halfway along each stretch to add one. */
  const lineControls =
    handleObject?.kind === 'connector' && !readOnly
      ? connectorControlPoints(handleObject, shownById)
      : null
  const bendsFor = lineControls ? lineControls.slice(1, -1) : []
  const splitsFor = lineControls
    ? lineControls.slice(0, -1).map((point, index) => ({
        x: (point.x + lineControls[index + 1].x) / 2,
        y: (point.y + lineControls[index + 1].y) / 2
      }))
    : []
  const percent = Math.round(viewport.zoom * 100)
  const activeTool = spaceHeld || panning ? 'hand' : tool

  // Every object's node points, while the node tool is out or a line end is dragged (MOP-27).
  const nodeMarks = useMemo(() => {
    if (readOnly || (tool !== 'node' && !nodesShown)) return []
    return list.filter(hasNodes).flatMap((object) =>
      WHITEBOARD_NODES.map((node) => ({
        ...nodePoint(object, node, 0),
        hot: hotNode?.objectId === object.id && hotNode.node === node
      }))
    )
  }, [readOnly, tool, nodesShown, list, hotNode])
  const editingObject = editingId === null ? null : (present.get(editingId) ?? null)

  /** The stroke, shape or frame being drawn, not yet on the board; hidden from assistive technology. */
  const inkTool: InkTool = isInkTool(tool) ? tool : 'pen'
  const drawingPreview =
    inkPoints || draft ? (
      <g className="wb-editor__drawing" aria-hidden="true">
        {inkPoints && (
          <PenPart object={inkPreview(inkPoints, inks[inkTool], inkTool === 'marker')} />
        )}
        {draft?.kind === 'shape' && <ShapePart object={draft} measure={measure} />}
        {draft?.kind === 'frame' && <FramePart object={draft} measure={measure} />}
        {draft?.kind === 'connector' && (
          <ConnectorPart object={draft} context={{ measure, imageUrl, links, byId: shownById }} />
        )}
      </g>
    ) : null

  /** The colour a placing tool's next object takes, as a stand-in the style controls can read. */
  const colourToolObject = (kind: ColourTool): WhiteboardObjectInput => {
    const at = { id: `${kind}-tool`, x: 0, y: 0, z: 0 }
    const object =
      kind === 'mindmap'
        ? newMindMapRoot(at)
        : kind === 'shape'
          ? toolShape(shapeKind)
          : defaultObject(kind, at)
    return { ...object, colour: toolColours[kind] } as WhiteboardObjectInput
  }

  /** While a drawing tool is chosen and nothing is selected, the style controls set what it makes next. */
  const toolStyle: { object: WhiteboardObjectInput; only: readonly string[] } | null = readOnly
    ? null
    : isInkTool(tool)
      ? { object: inkPreview([], inks[tool], tool === 'marker'), only: ['colour', 'stroke'] }
      : tool === 'shape'
        ? { object: colourToolObject('shape'), only: ['colour', 'shape'] }
        : isLineTool(tool)
          ? { object: toolConnector(connectorStyle), only: CONNECTOR_TOOL_CONTROLS }
          : isColourTool(tool)
            ? { object: colourToolObject(tool), only: ['colour'] }
            : null

  /** What the style controls read and set: the selection first, else the chosen tool's next object. */
  const barTarget: { objects: readonly WhiteboardObjectInput[]; only?: readonly string[] } =
    readOnly
      ? { objects: [] }
      : selectedObjects.length > 0
        ? { objects: selectedObjects }
        : toolStyle
          ? { objects: [toolStyle.object], only: toolStyle.only }
          : { objects: [] }
  const onBarPick = selectedObjects.length > 0 ? pickStyle : pickToolStyle

  /** The colour dot on a drawing tool's button: what it makes next. */
  const toolDot = (id: WhiteboardToolId): { colour: WhiteboardColour; light: boolean } | null =>
    isInkTool(id)
      ? { colour: inks[id].colour, light: false }
      : isLineTool(id)
        ? { colour: connectorStyle.colour, light: false }
        : isColourTool(id)
          ? { colour: toolColours[id], light: id === 'note' }
          : null

  /** Why an action after the style controls cannot run now, or undefined when it can. */
  const groupReason = selectedObjects.length < 2 ? t('library:whiteboard.group.needTwo') : undefined
  const ungroupReason = selectedObjects.some((object) => object.groupId !== null)
    ? undefined
    : t('library:whiteboard.group.noneGrouped')
  const ideaNode = single !== null && isMindmap(single) ? single : null

  /** An idea dragged by hand goes back into its map's automatic layout. */
  const backIntoLayout = (node: MindmapObject) => {
    commitAndSay(settle([unfreeMindMapNode(node)]), t('library:whiteboard.announce.backInLayout'))
  }

  /**
   * The right-click menu (and Shift+F10 or the Menu key), built when it
   * opens: what can be done with the selection, or on empty board what can be
   * added there. `at` is where it opened, in board units; `via` the bend point
   * it opened on, if any.
   */
  const contextEntries = (at: Point, via: number | null): MenuEntry[] => {
    const zoomEntry: MenuItem = {
      label: label('zoom-fit'),
      icon: Scan,
      shortcut: keysOf('zoom-fit'),
      onSelect: zoomFit
    }
    const held = copiedWhiteboardObjects()
    const pasteEntry: MenuItem = {
      label: label('paste'),
      icon: ClipboardPaste,
      shortcut: keysOf('paste'),
      disabled: held === null,
      onSelect: () => {
        if (held) pasteCopies(held)
      }
    }
    if (readOnly) return [zoomEntry]
    const spot = snapPoint(at)
    if (selectedObjects.length === 0) {
      return [
        {
          label: t('library:whiteboard.menu.addNote'),
          icon: StickyNote,
          onSelect: () => place('note', spot)
        },
        {
          label: t('library:whiteboard.menu.addText'),
          icon: Type,
          onSelect: () => place('text', spot)
        },
        {
          label: t('library:whiteboard.menu.addMindMap'),
          icon: Network,
          onSelect: () => placeMindMap(spot)
        },
        { type: 'separator' },
        pasteEntry,
        {
          label: label('select-all'),
          shortcut: keysOf('select-all'),
          disabled: list.length === 0,
          onSelect: () => select(new Set(list.map((object) => object.id)))
        },
        { type: 'separator' },
        zoomEntry
      ]
    }
    const entries: MenuEntry[] = []
    const item = (entry: MenuItem) => entries.push(entry)
    if (single && isTextEditable(single)) {
      const id = single.id
      item({
        label: label('edit-text'),
        icon: Pencil,
        shortcut: keysOf('edit-text'),
        onSelect: () => startEditing(id, false)
      })
    }
    if (single && isMindmap(single)) {
      const node = single
      item({
        label: t('library:whiteboard.mindMap.addIdea'),
        icon: GitBranch,
        onSelect: () => addIdea(node.id, 'child')
      })
      if (node.data.parentId !== null) {
        item({
          label: t('library:whiteboard.mindMap.addSibling'),
          icon: Plus,
          onSelect: () => addIdea(node.id, 'sibling')
        })
      }
      if (node.data.free) {
        item({
          label: t('library:whiteboard.mindMap.backInLayout'),
          onSelect: () => backIntoLayout(node)
        })
      }
    }
    if (single?.kind === 'connector') {
      const line = single
      item({
        label: t('library:whiteboard.points.add'),
        icon: Spline,
        onSelect: () => addBendPoint(line, at)
      })
      if (via !== null) {
        item({
          label: t('library:whiteboard.points.remove'),
          onSelect: () => removeBendPoint(line, via)
        })
      }
      if ((line.data.via ?? []).length > 0) {
        item({
          label: t('library:whiteboard.points.straighten'),
          onSelect: () => removeBendPoint(line, null)
        })
      }
    }
    if (linkRefusal === null && single) {
      item({ label: label('link'), icon: Link2, shortcut: keysOf('link'), onSelect: openLinkTool })
    }
    if (onOpenLink && single?.link) {
      const linked = single
      item({
        label: label('open-link'),
        icon: ExternalLink,
        shortcut: keysOf('open-link'),
        onSelect: () => {
          openLink(linked)
        }
      })
    }
    if (connectSource) {
      const from = connectSource.id
      item({
        label: t('library:whiteboard.connectTo.button'),
        icon: Waypoints,
        shortcut: keysOf('connect-to'),
        onSelect: () => setConnectFrom(from)
      })
    }
    if (canMakeTasks) {
      item({
        label: t('library:whiteboard.tasks.button'),
        icon: ListChecks,
        shortcut: keysOf('make-tasks'),
        onSelect: openMakeTasks
      })
    }
    if (entries.length > 0) entries.push({ type: 'separator' })
    item({
      label: label('cut'),
      icon: Scissors,
      shortcut: keysOf('cut'),
      onSelect: () => copyFromMenu(true)
    })
    item({
      label: label('copy'),
      icon: Copy,
      shortcut: keysOf('copy'),
      onSelect: () => copyFromMenu(false)
    })
    item(pasteEntry)
    item({ label: label('duplicate'), shortcut: keysOf('duplicate'), onSelect: duplicate })
    entries.push({ type: 'separator' })
    for (const action of [
      'bring-to-front',
      'bring-forward',
      'send-backward',
      'send-to-back'
    ] as const) {
      item({ label: label(action), shortcut: keysOf(action), onSelect: () => restack(action) })
    }
    entries.push({ type: 'separator' })
    item({
      label: label('group'),
      icon: Group,
      shortcut: keysOf('group'),
      disabled: selectedObjects.length < 2,
      onSelect: group
    })
    item({
      label: label('ungroup'),
      icon: Ungroup,
      shortcut: keysOf('ungroup'),
      disabled: !selectedObjects.some((object) => object.groupId !== null),
      onSelect: ungroup
    })
    entries.push({ type: 'separator' })
    item({
      label: label('delete'),
      icon: Trash2,
      tone: 'danger',
      shortcut: keysOf('delete'),
      onSelect: () => deleteSelected()
    })
    return entries
  }

  const menuEntries = useMenuEntries(
    () => (menuAt ? contextEntries(menuAt.board, menuAt.via) : []),
    menuAt !== null
  )

  /** A right-click: the object under the pointer is selected (unless it already is), then the menu opens. */
  const onContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (editRef.current || dragRef.current) return
    const point = view.toBoard(clientPoint(event))
    const viaAttr =
      event.target instanceof Element
        ? event.target.closest('[data-via]')?.getAttribute('data-via')
        : null
    const onBend = viaAttr !== null && viaAttr !== undefined
    if (!onBend) {
      const hit = hitTest(list, point, HIT_TOLERANCE / viewport.zoom, whiteboardPreciseHit(present))
      if (hit && !selectionRef.current.has(hit.id)) {
        select(expandToGroups(list, [hit.id]), { announce: false })
      } else if (!hit) {
        select(new Set(), { announce: false })
      }
    }
    setMenuAt({
      x: event.clientX,
      y: event.clientY,
      board: point,
      via: onBend ? Number(viaAttr) : null
    })
  }

  /** The keyboard's right-click: at the focused object, or the middle of the view. */
  const openMenuFromKeys = (target: Element | null) => {
    const node = target?.closest('[data-object-id]')
    const rect = (node ?? boardRef.current)?.getBoundingClientRect()
    if (!rect) return
    const id = node?.getAttribute('data-object-id')
    const object = id ? present.get(id) : undefined
    setMenuAt({
      x: rect.left + Math.min(rect.width, 24),
      y: rect.top + Math.min(rect.height, 24),
      board: object ? rectCentre(objectRect(object)) : rectCentre(view.viewBox),
      via: null
    })
  }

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
    <div
      ref={rootRef}
      className="wb-editor"
      // Tips wait while a board is open, so none covers its controls.
      data-tips-wait=""
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <div className="wb-editor__bar">
        <div
          className="wb-editor__bar-tools"
          role="toolbar"
          aria-label={t('library:whiteboard.viewBar')}
        >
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
              <span className="wb-editor__divider" aria-hidden="true" />
            </>
          )}
        </div>
        {!readOnly && (
          <PropertyBar
            objects={barTarget.objects}
            only={barTarget.only}
            onPick={onBarPick}
            colourExtra={
              recolourRoot ? (
                <Button variant="ghost" size="sm" onClick={applyColourToMap}>
                  {t('library:whiteboard.mindMap.applyToMap')}
                </Button>
              ) : undefined
            }
            actions={
              <>
                <PropertyAction
                  icon={Group}
                  label={label('group')}
                  shortcut={keysOf('group')}
                  iconOnly
                  disabledReason={groupReason}
                  onClick={group}
                />
                <PropertyAction
                  icon={Ungroup}
                  label={label('ungroup')}
                  shortcut={keysOf('ungroup')}
                  iconOnly
                  disabledReason={ungroupReason}
                  onClick={ungroup}
                />
                <PropertyAction
                  icon={Waypoints}
                  label={t('library:whiteboard.connectTo.button')}
                  shortcut={keysOf('connect-to')}
                  iconOnly
                  disabledReason={
                    connectSource ? undefined : t('library:whiteboard.connectTo.needOne')
                  }
                  onClick={() => connectSource && setConnectFrom(connectSource.id)}
                />
                <PropertyAction
                  icon={GitBranch}
                  label={t('library:whiteboard.mindMap.addIdea')}
                  shortcut={keysOf('mind-map-child')}
                  iconOnly
                  disabledReason={
                    ideaNode ? undefined : t('library:whiteboard.mindMap.addIdeaNeedsIdea')
                  }
                  onClick={() => ideaNode && addIdea(ideaNode.id, 'child')}
                />
                {tasksHost && (
                  <PropertyAction
                    icon={ListChecks}
                    label={t('library:whiteboard.tasks.button')}
                    shortcut={keysOf('make-tasks')}
                    iconOnly
                    disabledReason={
                      canMakeTasks
                        ? undefined
                        : t(
                            selected.size === 0
                              ? 'library:whiteboard.announce.tasksNothingSelected'
                              : 'library:whiteboard.announce.tasksNone'
                          )
                    }
                    onClick={openMakeTasks}
                  />
                )}
              </>
            }
          />
        )}
        {barEnd && <div className="wb-editor__bar-end">{barEnd}</div>}
      </div>

      <div
        className="wb-editor__tools"
        role="toolbar"
        aria-orientation="vertical"
        aria-label={t('library:whiteboard.tools')}
      >
        {tools.map((entry, index) => {
          const dot = toolDot(entry.id)
          return (
            <Fragment key={entry.id}>
              {index > 0 && tools[index - 1].group !== entry.group && (
                <span className="wb-editor__tool-divider" aria-hidden="true" />
              )}
              <span className="wb-editor__tool">
                <IconButton
                  icon={entry.id === 'shape' ? SHAPE_ICONS[shapeKind] : entry.icon}
                  label={label(entry.id)}
                  shortcut={keysOf(entry.id)}
                  pressed={tool === entry.id}
                  onClick={() => chooseTool(entry.id)}
                />
                {dot && (
                  <span
                    className={[
                      'wb-editor__tool-dot',
                      dot.light ? 'wb-swatch--light' : '',
                      `wb-swatch--${dot.colour}`
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-hidden="true"
                  />
                )}
              </span>
            </Fragment>
          )
        })}
        {pictures && !readOnly && (
          <>
            <span className="wb-editor__tool-divider" aria-hidden="true" />
            <IconButton
              ref={pictureButtonRef}
              icon={ImageIcon}
              label={label('picture')}
              shortcut={keysOf('picture')}
              aria-haspopup="menu"
              aria-expanded={pictureMenuOpen}
              onClick={() => setPictureMenuOpen((open) => !open)}
            />
            <MenuList
              label={label('picture')}
              entries={pictureMenuOpen ? pictureEntries : []}
              open={pictureMenuOpen}
              onClose={() => setPictureMenuOpen(false)}
              anchorRef={pictureButtonRef}
              placement="right-start"
            />
          </>
        )}
        {!readOnly && (
          <IconButton
            icon={Link2}
            label={label('link')}
            shortcut={keysOf('link')}
            disabled={linkRefusal !== null}
            onClick={openLinkTool}
          />
        )}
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
            onBorder && !panning ? 'wb-editor__board--on-border' : '',
            readOnly ? 'wb-editor__board--read-only' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => endDrag(event, false)}
          onPointerCancel={(event) => endDrag(event, true)}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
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
              <>
                {drawingPreview}
                <SelectionOverlay
                  selected={selectedRects}
                  box={box}
                  handlesFor={handlesFor}
                  ends={endsFor}
                  bends={bendsFor}
                  splits={splitsFor}
                  groups={groupOutlines}
                  groupTag={(count) => t('library:whiteboard.group.tag', { count })}
                  attachTo={attachRect}
                  nodes={nodeMarks}
                  zoom={viewport.zoom}
                />
              </>
            }
          />
        </div>
        {!readOnly && (
          // The board's own undo and redo float at its lower right (MOP-28).
          <div
            className="wb-editor__history"
            role="toolbar"
            aria-label={t('library:whiteboard.historyBar')}
          >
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
          </div>
        )}
        {dropHint && (
          <p className="wb-editor__drop-hint">{t('library:whiteboard.picture.dropHint')}</p>
        )}
        {editingObject && (
          <TextEditor
            object={editingObject}
            viewport={viewport}
            labelAt={
              editingObject.kind === 'connector'
                ? connectorLabelPoint(connectorGeometry(editingObject, present).points)
                : undefined
            }
            onText={editText}
            onDone={finishEditing}
            onBranch={branchFromEditing}
          />
        )}
        <MenuList
          label={t('library:whiteboard.menu.label')}
          entries={menuEntries}
          open={menuAt !== null}
          point={menuAt}
          onClose={() => setMenuAt(null)}
          anchorRef={boardRef}
        />
        <span ref={afterRef} tabIndex={-1} className="wb-editor__after" data-skip-target="" />
      </div>
      {libraryOpen && pictures && (
        <PictureLibraryDialog
          load={pictures.listLibraryPictures}
          onInsert={fromLibrary}
          onClose={() => setLibraryOpen(false)}
        />
      )}
      {linking !== null && ('card' in linking || linkingObject) && (
        <LinkDialog
          mode={'card' in linking ? 'card' : 'link'}
          itemsOnly={linkingObject?.kind === 'card'}
          projectId={projectId}
          objectName={
            linkingObject ? objectName(linkingObject, present, links, pictureTitles) : undefined
          }
          canRemove={linkingObject !== undefined && linkingObject.link !== null}
          onChoose={chooseLink}
          onClose={() => setLinking(null)}
        />
      )}
      {makingTasks && tasksHost && (
        <MakeWhiteboardTasksDialog
          projectId={tasksHost.projectId}
          whiteboardId={tasksHost.whiteboardId}
          objects={selectedObjects}
          milestones={milestones}
          flush={tasksHost.flush}
          onMade={linkToTasks}
          onClose={closeMakeTasks}
        />
      )}
      {connectFrom !== null && present.has(connectFrom) && (
        <ConnectToDialog
          fromName={objectName(
            present.get(connectFrom) as WhiteboardObjectInput,
            present,
            links,
            pictureTitles
          )}
          candidates={order
            .filter((object) => object.id !== connectFrom && isConnectable(object))
            .map((object) => ({
              id: object.id,
              name: objectName(object, present, links, pictureTitles)
            }))}
          onConnect={connectTo}
          onClose={closeConnectTo}
        />
      )}
    </div>
  )
}
