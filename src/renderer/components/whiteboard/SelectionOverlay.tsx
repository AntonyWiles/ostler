import {
  RESIZE_HANDLES,
  type Point,
  type Rect,
  type ResizeHandle
} from '@shared/whiteboard/geometry'

/** A resize handle's side, in screen pixels. */
export const HANDLE_SIZE = 8
/**
 * An object smaller than this on screen, both ways, shows no resize handles:
 * they would cover it, and a drag on it must move it. Zooming in, or Alt and
 * the arrow keys, still resize it.
 */
export const HANDLES_MIN_SPAN = 3 * HANDLE_SIZE

/** True when `rect` (board units) is big enough at `zoom` for its handles to leave it grabbable. */
export function hasRoomForHandles(rect: Rect, zoom: number): boolean {
  return rect.width * zoom >= HANDLES_MIN_SPAN || rect.height * zoom >= HANDLES_MIN_SPAN
}

/** The gap between an object and its dashed selection box, in screen pixels. */
const SELECTION_GAP = 3

export interface SelectionOverlayProps {
  /** The boxes of the selected objects, in board units. */
  selected: readonly Rect[]
  /** The selection box being dragged on empty board, if any. */
  box: Rect | null
  /** The one object to show resize handles for, or null for none. */
  handlesFor: Rect | null
  /** A single selected connector's drawn start and end: a handle on each (prompt 10). */
  ends?: readonly [Point, Point] | null
  /** The object a connector end being dragged would stick to, outlined. */
  attachTo?: Rect | null
  zoom: number
}

/** Where a handle sits on a box's edge or corner. */
function handleCentre(rect: Rect, handle: ResizeHandle): { x: number; y: number } {
  const x = handle.includes('w')
    ? rect.x
    : handle.includes('e')
      ? rect.x + rect.width
      : rect.x + rect.width / 2
  const y = handle.includes('n')
    ? rect.y
    : handle.includes('s')
      ? rect.y + rect.height
      : rect.y + rect.height / 2
  return { x, y }
}

/**
 * The whiteboard editor's selection (plan `docs/plans/whiteboards/`, prompt 05),
 * drawn in the scene's overlay slot in board units: a dashed box around each
 * selected object, the selection box while one is dragged, and eight resize
 * handles around a single resizable object, or a handle on each end of a
 * single connector (prompt 10), with the object a dragged end would stick to
 * outlined. Every size is divided by the zoom,
 * so lines stay one screen pixel wide at any zoom. Handles are for the mouse
 * only (keyboard resizing is Alt and the arrow keys), so all of it is hidden
 * from assistive technology.
 */
export function SelectionOverlay({
  selected,
  box,
  handlesFor,
  ends = null,
  attachTo = null,
  zoom
}: SelectionOverlayProps) {
  const line = 1 / zoom
  const gap = SELECTION_GAP / zoom
  const dash = `${4 / zoom} ${3 / zoom}`
  const handle = HANDLE_SIZE / zoom
  return (
    <g className="wb-selection-layer" aria-hidden="true">
      {selected.map((rect, index) => (
        <rect
          key={index}
          className="wb-selection"
          x={rect.x - gap}
          y={rect.y - gap}
          width={rect.width + 2 * gap}
          height={rect.height + 2 * gap}
          strokeWidth={line}
          strokeDasharray={dash}
        />
      ))}
      {box && (
        <rect
          className="wb-selection-box"
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          strokeWidth={line}
          data-selection-box=""
        />
      )}
      {handlesFor &&
        RESIZE_HANDLES.map((id) => {
          const centre = handleCentre(handlesFor, id)
          return (
            <rect
              key={id}
              className={`wb-handle wb-handle--${id}`}
              x={centre.x - handle / 2}
              y={centre.y - handle / 2}
              width={handle}
              height={handle}
              strokeWidth={line}
              data-handle={id}
            />
          )
        })}
      {ends?.map((end, index) => (
        <circle
          key={index}
          className="wb-handle wb-end-handle"
          cx={end.x}
          cy={end.y}
          r={handle / 2 + line}
          strokeWidth={line}
          data-end={index === 0 ? 'from' : 'to'}
        />
      ))}
      {attachTo && (
        <rect
          className="wb-attach-target"
          x={attachTo.x - gap}
          y={attachTo.y - gap}
          width={attachTo.width + 2 * gap}
          height={attachTo.height + 2 * gap}
          strokeWidth={2 * line}
          data-attach-target=""
        />
      )}
    </g>
  )
}
