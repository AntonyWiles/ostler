import type { Rect } from '../ui/overlay/position'
import { overlayViewport } from '../ui/overlay/layer'
import { POINTER_PAD } from './placement'

/** A ring drawn round a control: where it goes and how round its corners are. */
export interface Outline extends Rect {
  radius: number
}

function intersect(a: Rect, b: Rect): Rect {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.left + a.width, b.left + b.width)
  const bottom = Math.min(a.top + a.height, b.top + b.height)
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.left >= outer.left - 0.5 &&
    inner.top >= outer.top - 0.5 &&
    inner.left + inner.width <= outer.left + outer.width + 0.5 &&
    inner.top + inner.height <= outer.top + outer.height + 0.5
  )
}

/**
 * The part of the window a ring round `element` can be seen in: the window
 * below the title bar, cut down by every ancestor that clips what overflows
 * it (a dialog, a scrolling list).
 */
function visibleArea(element: Element): Rect {
  const viewport = overlayViewport()
  const top = viewport.top ?? 0
  let area: Rect = { top, left: 0, width: viewport.width, height: viewport.height - top }
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node)
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      area = intersect(area, node.getBoundingClientRect())
    }
  }
  return area
}

/** Whether `inner` fills `outer`, give or take a pixel or two. */
function fills(outer: DOMRect, inner: DOMRect): boolean {
  return (
    Math.abs(outer.left - inner.left) <= 2 &&
    Math.abs(outer.top - inner.top) <= 2 &&
    Math.abs(outer.right - inner.right) <= 2 &&
    Math.abs(outer.bottom - inner.bottom) <= 2
  )
}

/**
 * The element's corner radius in pixels: a pill stays a pill, a square stays
 * square. A plain wrapper takes the corners of the control that fills it (a
 * status menu's rounded select inside its square box).
 */
function radiusOf(element: Element): number {
  const box = element.getBoundingClientRect()
  const cornerOf = (shape: Element) => parseFloat(getComputedStyle(shape).borderTopLeftRadius) || 0
  let radius = cornerOf(element)
  if (radius === 0) {
    // A few levels down is plenty: past that it is content, not the control's own shape.
    const inner = Array.from(element.querySelectorAll(':scope > *, :scope > * > *')).find(
      (child) => fills(box, child.getBoundingClientRect()) && cornerOf(child) > 0
    )
    if (inner) radius = cornerOf(inner)
  }
  return Math.min(radius, box.height / 2, box.width / 2)
}

/**
 * Where to draw the ring round `element` so it hugs it: just outside, with the
 * element's own corners grown by the gap. When that would spill past an edge
 * that cuts it off (a dialog's side, the title bar), the ring is drawn just
 * inside the element instead, so it is never cut in half or left floating
 * outside what it marks.
 */
export function outlineOf(element: Element, pad = POINTER_PAD): Outline {
  const box = element.getBoundingClientRect()
  const radius = radiusOf(element)
  const outside = {
    top: box.top - pad,
    left: box.left - pad,
    width: box.width + pad * 2,
    height: box.height + pad * 2
  }
  const area = visibleArea(element)
  if (contains(area, outside)) return { ...outside, radius: radius + pad }
  return { ...intersect(area, box), radius }
}
