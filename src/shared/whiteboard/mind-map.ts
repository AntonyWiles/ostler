import type { MindmapObject, WhiteboardObjectInput, WhiteboardTextSize } from './model'

/**
 * Mind-map rules (plan `docs/plans/whiteboards/`, prompt 02c, decision D18):
 * the trees that `mindmap` objects form through `data.parentId` and
 * `data.order`, the automatic layout that grows to the right of the central
 * idea, the builders for new nodes and the moves the editor's keys make along
 * the tree. Every function returns copies and never mutates what it is given,
 * because the editor keeps every past state for undo. No DOM, Electron, Node
 * or interface words.
 *
 * A node with `parentId: null`, or whose parent is not on the board, is a
 * map's central idea. Every walk is guarded against cycles.
 */

export const MIND_MAP_H_GAP = 64
export const MIND_MAP_V_GAP = 16
export const MIND_MAP_ROOT_SIZE = { width: 200, height: 64 } as const
export const MIND_MAP_NODE_SIZE = { width: 160, height: 48 } as const

/** The keyboard moves along a map: up to the parent, down to the first child, or across siblings. */
export type MindMapDirection = 'parent' | 'firstChild' | 'previous' | 'next'

/** The size a node should have, from its text (the renderer measures); absent = keep its size. */
export type MindMapNodeSize = (node: MindmapObject) => { width: number; height: number }

/** A box in board units. Kept local so this module imports only the model. */
interface Rect {
  x: number
  y: number
  width: number
  height: number
}

type Objects = readonly WhiteboardObjectInput[]

export function isMindmap(object: WhiteboardObjectInput): object is MindmapObject {
  return object.kind === 'mindmap'
}

function mindmapById(objects: Objects): Map<string, MindmapObject> {
  const map = new Map<string, MindmapObject>()
  for (const object of objects) if (isMindmap(object)) map.set(object.id, object)
  return map
}

function byOrder(a: MindmapObject, b: MindmapObject): number {
  if (a.data.order !== b.data.order) return a.data.order - b.data.order
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Every node's children, each list sorted by `order`, then `id`. */
function childrenIndex(objects: Objects): Map<string, MindmapObject[]> {
  const index = new Map<string, MindmapObject[]>()
  for (const object of objects) {
    if (!isMindmap(object) || object.data.parentId === null) continue
    const list = index.get(object.data.parentId)
    if (list) list.push(object)
    else index.set(object.data.parentId, [object])
  }
  for (const list of index.values()) list.sort(byOrder)
  return index
}

/** The node's parent, or null for a central idea (no parent, or the parent is not on the board). */
function parentOf(nodes: Map<string, MindmapObject>, node: MindmapObject): MindmapObject | null {
  return node.data.parentId === null ? null : (nodes.get(node.data.parentId) ?? null)
}

/** The central idea of the map holding `nodeId`; null when the node is missing or sits in a cycle. */
export function mindMapRoot(objects: Objects, nodeId: string): MindmapObject | null {
  const nodes = mindmapById(objects)
  let node = nodes.get(nodeId)
  const visited = new Set<string>()
  while (node) {
    if (visited.has(node.id)) return null
    visited.add(node.id)
    const parent = parentOf(nodes, node)
    if (!parent) return node
    node = parent
  }
  return null
}

/** The node's direct children, sorted by `data.order`, then `id`. */
export function mindMapChildren(objects: Objects, nodeId: string): MindmapObject[] {
  return childrenIndex(objects).get(nodeId) ?? []
}

function subtreeOf(
  nodes: Map<string, MindmapObject>,
  index: Map<string, MindmapObject[]>,
  nodeId: string
): MindmapObject[] {
  const start = nodes.get(nodeId)
  if (!start) return []
  const out: MindmapObject[] = []
  const visited = new Set<string>()
  const visit = (node: MindmapObject) => {
    if (visited.has(node.id)) return
    visited.add(node.id)
    out.push(node)
    for (const child of index.get(node.id) ?? []) visit(child)
  }
  visit(start)
  return out
}

/** The node and every descendant, depth first, children in order. Empty when the node is missing. */
export function mindMapSubtree(objects: Objects, nodeId: string): MindmapObject[] {
  return subtreeOf(mindmapById(objects), childrenIndex(objects), nodeId)
}

/** Steps from the node up to its central idea: 0 for a central idea (and for a missing node). */
export function mindMapDepth(objects: Objects, nodeId: string): number {
  const nodes = mindmapById(objects)
  let node = nodes.get(nodeId)
  const visited = new Set<string>()
  let depth = 0
  while (node) {
    visited.add(node.id)
    const parent = parentOf(nodes, node)
    if (!parent || visited.has(parent.id)) return depth
    depth += 1
    node = parent
  }
  return depth
}

/** D18: the central idea is large, its branches medium, everything further out small. */
export function textSizeForDepth(depth: number): WhiteboardTextSize {
  if (depth <= 0) return 'large'
  if (depth === 1) return 'medium'
  return 'small'
}

/**
 * Lays out the map under `rootId`, growing to the right. The central idea
 * keeps its `x` and `y`; with `size`, every node first takes that size. Each
 * child's left edge is its parent's right edge plus `MIND_MAP_H_GAP`. A
 * node's block is as tall as the larger of itself and its children's blocks
 * stacked with `MIND_MAP_V_GAP` between them; the stack is centred on the
 * parent's vertical centre, and each node on its own block. Returns copies of
 * only the nodes whose box changed.
 */
export function layoutMindMap(
  objects: Objects,
  rootId: string,
  size?: MindMapNodeSize
): MindmapObject[] {
  const nodes = mindmapById(objects)
  const index = childrenIndex(objects)
  const tree = subtreeOf(nodes, index, rootId)
  if (tree.length === 0) return []
  // Each node has one parent, so the children lists are disjoint; the only loop
  // possible leads back to `rootId` (when it sits in a cycle), so leave it out.
  const kids = new Map<string, MindmapObject[]>()
  for (const node of tree) {
    kids.set(
      node.id,
      (index.get(node.id) ?? []).filter((child) => child.id !== rootId)
    )
  }

  const boxes = new Map<string, Rect>()
  for (const node of tree) {
    const { width, height } = size ? size(node) : node
    boxes.set(node.id, { x: node.x, y: node.y, width, height })
  }

  const blocks = new Map<string, number>()
  const blockHeight = (id: string): number => {
    const known = blocks.get(id)
    if (known !== undefined) return known
    const children = kids.get(id) ?? []
    let stack = 0
    children.forEach((child, i) => {
      stack += blockHeight(child.id) + (i > 0 ? MIND_MAP_V_GAP : 0)
    })
    const block = Math.max(boxes.get(id)!.height, stack)
    blocks.set(id, block)
    return block
  }

  const placeChildren = (id: string) => {
    const parent = boxes.get(id)!
    const children = kids.get(id) ?? []
    if (children.length === 0) return
    let stack = 0
    children.forEach((child, i) => {
      stack += blockHeight(child.id) + (i > 0 ? MIND_MAP_V_GAP : 0)
    })
    let top = parent.y + parent.height / 2 - stack / 2
    const left = parent.x + parent.width + MIND_MAP_H_GAP
    for (const child of children) {
      const block = blockHeight(child.id)
      const box = boxes.get(child.id)!
      box.x = left
      box.y = top + block / 2 - box.height / 2
      placeChildren(child.id)
      top += block + MIND_MAP_V_GAP
    }
  }
  placeChildren(rootId)

  const changed: MindmapObject[] = []
  for (const node of tree) {
    const box = boxes.get(node.id)!
    if (
      box.x !== node.x ||
      box.y !== node.y ||
      box.width !== node.width ||
      box.height !== node.height
    ) {
      changed.push({ ...node, ...box, data: { ...node.data } })
    }
  }
  return changed
}

/** A new central idea at `at`: `MIND_MAP_ROOT_SIZE`, blue, large text. */
export function newMindMapRoot(at: {
  id: string
  x: number
  y: number
  z: number
  text?: string
}): MindmapObject {
  return {
    id: at.id,
    kind: 'mindmap',
    x: at.x,
    y: at.y,
    ...MIND_MAP_ROOT_SIZE,
    z: at.z,
    colour: 'blue',
    text: at.text ?? '',
    link: null,
    groupId: null,
    data: { parentId: null, order: 0, textSize: 'large' }
  }
}

/**
 * A new last child of `parentId`, placed provisionally to the parent's right
 * and centred on it; the caller then runs `layoutMindMap`. Throws when the
 * parent is not a mind-map node on the board.
 */
export function addMindMapChild(
  objects: Objects,
  parentId: string,
  at: { id: string; z: number }
): MindmapObject {
  const parent = mindmapById(objects).get(parentId)
  if (!parent) throw new Error(`Mind map: ${parentId} is not a mind-map node`)
  const siblings = mindMapChildren(objects, parentId)
  const order = siblings.length === 0 ? 0 : Math.max(...siblings.map((s) => s.data.order)) + 1
  return {
    id: at.id,
    kind: 'mindmap',
    x: parent.x + parent.width + MIND_MAP_H_GAP,
    y: parent.y + parent.height / 2 - MIND_MAP_NODE_SIZE.height / 2,
    ...MIND_MAP_NODE_SIZE,
    z: at.z,
    colour: parent.colour,
    text: '',
    link: null,
    groupId: null,
    data: {
      parentId,
      order,
      textSize: textSizeForDepth(mindMapDepth(objects, parentId) + 1)
    }
  }
}

/**
 * A new node straight after `nodeId` under the same parent, with the later
 * siblings' `order` moved up by one (returned as copies in `renumbered`).
 * Null for a central idea, which has no siblings, or a missing node. The new
 * node is placed provisionally just below `nodeId`; the caller then runs
 * `layoutMindMap`.
 */
export function addMindMapSibling(
  objects: Objects,
  nodeId: string,
  at: { id: string; z: number }
): { node: MindmapObject; renumbered: MindmapObject[] } | null {
  const nodes = mindmapById(objects)
  const node = nodes.get(nodeId)
  if (!node) return null
  const parent = parentOf(nodes, node)
  if (!parent) return null
  const siblings = mindMapChildren(objects, parent.id)
  const later = siblings.slice(siblings.findIndex((s) => s.id === nodeId) + 1)
  const renumbered = later.map((s) => ({ ...s, data: { ...s.data, order: s.data.order + 1 } }))
  return {
    node: {
      id: at.id,
      kind: 'mindmap',
      x: node.x,
      y: node.y + node.height + MIND_MAP_V_GAP,
      ...MIND_MAP_NODE_SIZE,
      z: at.z,
      colour: node.colour,
      text: '',
      link: null,
      groupId: null,
      data: {
        parentId: parent.id,
        order: node.data.order + 1,
        textSize: textSizeForDepth(mindMapDepth(objects, nodeId))
      }
    },
    renumbered
  }
}

/** The ids to delete with a node: the node and all its descendants. */
export function removeMindMapBranch(objects: Objects, nodeId: string): string[] {
  return mindMapSubtree(objects, nodeId).map((node) => node.id)
}

/** The node an arrow key moves to from `nodeId`, or null when there is none. */
export function mindMapNeighbour(
  objects: Objects,
  nodeId: string,
  direction: MindMapDirection
): string | null {
  const nodes = mindmapById(objects)
  const node = nodes.get(nodeId)
  if (!node) return null
  if (direction === 'firstChild') return mindMapChildren(objects, nodeId)[0]?.id ?? null
  const parent = parentOf(nodes, node)
  if (!parent) return null
  if (direction === 'parent') return parent.id
  const siblings = mindMapChildren(objects, parent.id)
  const at = siblings.findIndex((s) => s.id === nodeId)
  const target = siblings[direction === 'previous' ? at - 1 : at + 1]
  return target?.id ?? null
}

/** Copies of every node of the map under `rootId`, shifted by `dx`, `dy`. */
export function moveMindMap(
  objects: Objects,
  rootId: string,
  dx: number,
  dy: number
): MindmapObject[] {
  return mindMapSubtree(objects, rootId).map((node) => ({
    ...node,
    x: node.x + dx,
    y: node.y + dy,
    data: { ...node.data }
  }))
}

function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return String(rounded === 0 ? 0 : rounded)
}

/**
 * The SVG path `d` of a branch: one cubic curve from the parent's right
 * middle to the child's left middle, both control points halfway across.
 */
export function branchPath(parent: Rect, child: Rect): string {
  const x1 = parent.x + parent.width
  const y1 = parent.y + parent.height / 2
  const x2 = child.x
  const y2 = child.y + child.height / 2
  const mx = (x1 + x2) / 2
  const [a, b, m, c, d] = [x1, y1, mx, x2, y2].map(oneDecimal)
  return `M ${a} ${b} C ${m} ${b}, ${m} ${d}, ${c} ${d}`
}
