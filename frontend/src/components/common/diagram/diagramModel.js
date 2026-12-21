import { manualPath, routeElbow, shiftSegment } from './flowRouting.js'
import { outlinePoint } from './diagramShapes.js'

export const WIDTH = 800
export const HEIGHT = 480
export const GRID = 10
export const MIN_WIDTH = 80
export const MIN_HEIGHT = 50
export const MAX_NODES = 48
export const MAX_EDGES = 96
export const MAX_BENDS = 16
export const MAX_LABEL = 80 // v1
export const MAX_NODE_LABEL = 160
export const MAX_EDGE_LABEL = 80
export const MAX_SOURCE = 65536
export const DIAGRAM_ATTR = 'data-gitsis-diagram'
export const emptyDiagram = () => ({ v: 1, nodes: [], edges: [] })

export const SHAPES = Object.freeze([
  'box',
  'rounded',
  'ellipse',
  'diamond',
  'parallelogram',
  'cylinder',
  'document',
  'process',
  'hexagon',
  'trapezoid',
  'delay',
  'circle',
  'note',
  'text',
])
export const COLORS = Object.freeze([
  'blue',
  'teal',
  'green',
  'amber',
  'orange',
  'red',
  'pink',
  'violet',
  'slate',
])
// An absent node color means transparent. White is an explicit fill only.
export const FILL_COLORS = Object.freeze(['white', ...COLORS])
export const PORTS = Object.freeze(['n', 's', 'e', 'w'])

export function upgradeDiagram(model) {
  if (model.v !== 1) return model
  return {
    v: 2,
    layout: 'flow',
    nodes: model.nodes.map((node) => ({ ...node })),
    edges: model.edges.map((edge) => ({ ...edge, route: 'straight' })),
  }
}

const oneOf = (options) => (value) => options.includes(value)
const boolean = (value) => typeof value === 'boolean'
const nodeStyle = {
  color: oneOf(FILL_COLORS),
  strokeColor: oneOf(COLORS),
  textColor: oneOf(COLORS),
  fontSize: (n) => Number.isInteger(n) && n >= 10 && n <= 32,
  align: oneOf(['left', 'center', 'right']),
  bold: boolean,
}
const attachment = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const edgeStyle = {
  bends: validBends,
  fromAt: attachment,
  toAt: attachment,
  fromPort: oneOf(PORTS),
  toPort: oneOf(PORTS),
  route: oneOf(['straight', 'elbow']),
  end: oneOf(['end', 'both', 'none']),
  color: oneOf(COLORS),
  dashed: boolean,
  weight: oneOf([1, 2, 3, 4]),
}
const keysMatch = (value, keys, optional = {}) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  keys.every((k) => Object.hasOwn(value, k)) &&
  Object.keys(value).every(
    (k) => keys.includes(k) || (Object.hasOwn(optional, k) && optional[k](value[k])),
  )

// Only intermediate corners are persisted. Their two outside legs follow
// live attachment points, so validate the interior independently of node moves.
function validBends(bends) {
  if (!Array.isArray(bends) || bends.length < 1 || bends.length > MAX_BENDS) return false
  if (Object.keys(bends).length !== bends.length) return false
  let previous
  let vertical
  for (const p of bends) {
    if (
      !keysMatch(p, ['x', 'y']) ||
      !Number.isFinite(p.x) ||
      p.x < 0 ||
      p.x > WIDTH ||
      !Number.isFinite(p.y) ||
      p.y < 0 ||
      p.y > HEIGHT
    )
      return false
    if (previous) {
      const sameX = previous.x === p.x
      if (sameX === (previous.y === p.y) || sameX === vertical) return false
      vertical = sameX
    }
    previous = p
  }
  return true
}

// Text only. No custom styles, resources, paths, HTML or arbitrary object properties.
export function validLabel(label, limit = MAX_NODE_LABEL, multiline = true) {
  return (
    typeof label === 'string' &&
    label.length <= limit &&
    !/[<>]|[\uD800-\uDFFF]/u.test(label) &&
    Array.from(label).every((c) => (multiline && c === '\n') || c.charCodeAt(0) >= 32)
  )
}

export function validDiagram(model) {
  const flow = model?.v === 2
  if (
    !keysMatch(
      model,
      flow ? ['v', 'layout', 'nodes', 'edges'] : ['v', 'nodes', 'edges'],
      flow ? { background: oneOf(['white']) } : undefined,
    ) ||
    (flow ? model.layout !== 'flow' : model.v !== 1) ||
    !Array.isArray(model.nodes) ||
    (!flow && !model.nodes.length) ||
    model.nodes.length > MAX_NODES ||
    !Array.isArray(model.edges) ||
    model.edges.length > MAX_EDGES
  )
    return false

  const ids = new Set()
  const register = ({ id, label }, limit) => {
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id) || !validLabel(label, limit, flow))
      return false
    ids.add(id)
    return true
  }
  for (const n of model.nodes) {
    if (
      !keysMatch(n, ['id', 'type', 'x', 'y', 'w', 'h', 'label'], flow ? nodeStyle : undefined) ||
      !register(n, flow ? MAX_NODE_LABEL : MAX_LABEL) ||
      !(flow ? SHAPES : ['box', 'ellipse']).includes(n.type) ||
      ![n.x, n.y, n.w, n.h].every(Number.isInteger) ||
      n.x < GRID ||
      n.y < GRID ||
      n.w < MIN_WIDTH ||
      n.h < MIN_HEIGHT ||
      n.x + n.w > WIDTH - GRID ||
      n.y + n.h > HEIGHT - GRID
    )
      return false
  }
  const nodes = new Set(ids)
  const pairs = new Set()
  for (const e of model.edges) {
    if (
      !keysMatch(e, ['id', 'from', 'to', 'label'], flow ? edgeStyle : undefined) ||
      (e.bends && e.route === 'straight') ||
      !register(e, MAX_EDGE_LABEL) ||
      (e.fromAt !== undefined && !e.fromPort) ||
      (e.toAt !== undefined && !e.toPort) ||
      !nodes.has(e.from) ||
      !nodes.has(e.to) ||
      e.from === e.to
    )
      return false
    const pair = e.from + '-' + e.to
    if (pairs.has(pair)) return false
    pairs.add(pair)
  }
  for (const edge of model.edges) {
    if (edge.bends && includesAttachment(edge.bends, attachments(...edgeArgs(model, edge))))
      return false
  }
  return true
}

function base64url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function encodeDiagram(model) {
  if (!validDiagram(model) || !model.nodes.length) return null
  const bytes = new TextEncoder().encode(JSON.stringify(model))
  return bytes.length <= (MAX_SOURCE * 3) / 4 ? base64url(bytes) : null
}

export function decodeDiagram(source) {
  if (
    typeof source !== 'string' ||
    !source ||
    source.length > MAX_SOURCE ||
    !/^[A-Za-z0-9_-]+$/.test(source)
  )
    return null
  try {
    const raw = atob(source.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
    if (base64url(bytes) !== source) return null
    const model = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
    )
    return validDiagram(model) && model.nodes.length ? model : null
  } catch {
    return null
  }
}

export function nextId(model) {
  const used = new Set([...model.nodes, ...model.edges].map((item) => item.id))
  let id = 1
  while (used.has(id)) id++
  return id
}

const sizes = {
  diamond: [140, 100],
  ellipse: [140, 80],
  cylinder: [120, 100],
  circle: [90, 90],
  document: [150, 100],
  note: [140, 100],
  text: [160, 50],
  process: [170, 80],
}

// Prefer evenly spaced rows. On a crowded board, minimize covered area instead
// of repeatedly stacking new shapes on the same occupied square.
function freePosition(nodes, w, h) {
  let best
  let score = Infinity
  for (const gap of [30, GRID, 0]) {
    for (let y = gap || GRID; y <= HEIGHT - GRID - h; y += GRID) {
      for (let x = gap || GRID; x <= WIDTH - GRID - w; x += GRID) {
        let area = 0
        for (const n of nodes) {
          const dx = Math.min(x + w, n.x + n.w + gap) - Math.max(x, n.x - gap)
          const dy = Math.min(y + h, n.y + n.h + gap) - Math.max(y, n.y - gap)
          if (dx > 0 && dy > 0) area += dx * dy
          if (area && (gap || area >= score)) break
        }
        if (!area) return { x, y }
        if (!gap && area < score) {
          best = { x, y }
          score = area
        }
      }
    }
  }
  return best
}

export function newNode(model, type, label = '', point) {
  const id = nextId(model)
  if (model.v === 2) {
    const [w, h] = sizes[type] || [150, 80]
    const position = point
      ? {
          x: clamp(Math.round(point.x - w / 2), GRID, WIDTH - GRID - w),
          y: clamp(Math.round(point.y - h / 2), GRID, HEIGHT - GRID - h),
        }
      : freePosition(model.nodes, w, h)
    return { id, type, label, w, h, ...position }
  }
  const node = { id, type, label, w: 150, h: 80, x: GRID, y: GRID }
  for (let y = 40; y <= HEIGHT - 120; y += 150) {
    for (let x = 30; x <= WIDTH - 170; x += 290) {
      if (
        !model.nodes.some(
          (n) => n.x < x + 160 && n.x + n.w > x - 10 && n.y < y + 90 && n.y + n.h > y - 10,
        )
      )
        return { ...node, x, y }
    }
  }
  for (let y = GRID; y <= HEIGHT - 90; y += GRID) {
    for (let x = GRID; x <= WIDTH - 160; x += GRID) {
      if (!model.nodes.some((n) => n.x < x + 150 && n.x + n.w > x && n.y < y + 80 && n.y + n.h > y))
        return { ...node, x, y }
    }
  }
  return { ...node, x: 20 + ((id * 70) % 610), y: 40 + ((id * 30) % 350) }
}

const clamp = (x, min, max) => Math.max(min, Math.min(x, max))

// Move the requested corner only. The opposite corner stays fixed even at
// the minimum size, on an unsnapped origin or against the board margin.
export function resizeNode(node, handle, dx, dy, snap = false) {
  if (!['nw', 'ne', 'se', 'sw'].includes(handle)) return node
  const west = handle[1] === 'w'
  const north = handle[0] === 'n'
  const anchorX = west ? node.x + node.w : node.x
  const anchorY = north ? node.y + node.h : node.y
  const maxW = west ? anchorX - GRID : WIDTH - GRID - anchorX
  const maxH = north ? anchorY - GRID : HEIGHT - GRID - anchorY
  const step = snap ? GRID : 1
  const moved = (pos, delta) => (delta ? Math.round((pos + delta) / step) * step : pos)
  let w = west ? anchorX - moved(node.x, dx) : moved(node.x + node.w, dx) - anchorX
  let h = north ? anchorY - moved(node.y, dy) : moved(node.y + node.h, dy) - anchorY
  if (node.type === 'circle' && Math.min(maxW, maxH) >= MIN_WIDTH) {
    const size = Math.abs(dx) >= Math.abs(dy) ? w : h
    w = h = clamp(size, MIN_WIDTH, Math.min(maxW, maxH))
  } else {
    w = clamp(w, MIN_WIDTH, maxW)
    h = clamp(h, MIN_HEIGHT, maxH)
  }
  return { ...node, x: west ? anchorX - w : anchorX, y: north ? anchorY - h : anchorY, w, h }
}

export function transformNode(node, dx, dy, resize, snap) {
  if (resize && node.type === 'circle') return resizeNode(node, 'se', dx, dy, snap)
  const step = snap ? GRID : 1
  const offset = (value, delta, min, max) =>
    delta ? clamp(Math.round((value + delta) / step) * step, min, max) : value
  return resize
    ? {
        ...node,
        w: offset(node.w, dx, MIN_WIDTH, WIDTH - GRID - node.x),
        h: offset(node.h, dy, MIN_HEIGHT, HEIGHT - GRID - node.y),
      }
    : {
        ...node,
        x: offset(node.x, dx, GRID, WIDTH - GRID - node.w),
        y: offset(node.y, dy, GRID, HEIGHT - GRID - node.h),
      }
}

export function alignNode(node, reference, axis) {
  const dx = reference.x + (reference.w - node.w) / 2 - node.x
  const dy = reference.y + (reference.h - node.h) / 2 - node.y
  return transformNode(node, axis === 'x' ? dx : 0, axis === 'y' ? dy : 0, false, false)
}

export function removeItem(model, id) {
  return {
    ...model,
    nodes: model.nodes.filter((n) => n.id !== id),
    edges: model.edges.filter((e) => e.id !== id && e.from !== id && e.to !== id),
  }
}

export function replaceItem(model, item) {
  const key = item.type ? 'nodes' : 'edges'
  if (model.v === 2 && key === 'edges' && item.route === 'straight' && item.bends) {
    item = { ...item }
    delete item.bends
  }
  const updated = {
    ...model,
    [key]: model[key].map((entry) => (entry.id === item.id ? item : entry)),
  }
  return repairBends(model, updated, new Set([item.id]))
}

// Snap the grabbed shape once. Constrain that same translation for every
// member, including off-grid Visio shapes and hand-routed internal corners.
export function moveSelection(model, ids, anchor, dx, dy, snap) {
  const target = transformNode(anchor, dx, dy, false, snap)
  let x = target.x - anchor.x
  let y = target.y - anchor.y
  const internal = (edge) => edge.bends && ids.has(edge.from) && ids.has(edge.to)
  for (const node of model.nodes) {
    if (!ids.has(node.id)) continue
    x = clamp(x, GRID - node.x, WIDTH - GRID - node.x - node.w)
    y = clamp(y, GRID - node.y, HEIGHT - GRID - node.y - node.h)
  }
  for (const edge of model.edges) {
    if (!internal(edge)) continue
    for (const point of edge.bends) {
      x = clamp(x, Math.ceil(-point.x), Math.floor(WIDTH - point.x))
      y = clamp(y, Math.ceil(-point.y), Math.floor(HEIGHT - point.y))
    }
  }
  if (!x && !y) return model
  const shift = (item) => ({ ...item, x: item.x + x, y: item.y + y })
  const nodes = model.nodes.map((node) => (ids.has(node.id) ? shift(node) : node))
  const edges = model.edges.some(internal)
    ? model.edges.map((edge) => (internal(edge) ? { ...edge, bends: edge.bends.map(shift) } : edge))
    : model.edges
  // Repair after all endpoints move, never against a partially moved group.
  return repairBends(model, { ...model, nodes, edges }, ids)
}

function repairBends(model, updated, ids) {
  // A moved outline can land exactly on a stored corner. Save the reattached
  // path in that case only, without rewriting other lanes on every pointer move.
  if (model.v !== 2) return updated
  for (const [i, edge] of updated.edges.entries()) {
    if (!edge.bends || (!ids.has(edge.id) && !ids.has(edge.from) && !ids.has(edge.to))) continue
    const line = connectionLine(...edgeArgs(updated, edge), updated.nodes)
    if (!line || !includesAttachment(edge.bends, line)) continue
    const next = { ...edge }
    const bends = line.points.slice(1, -1)
    if (validBends(bends) && !includesAttachment(bends, line)) next.bends = bends
    else delete next.bends
    if (updated.edges === model.edges) updated.edges = [...updated.edges]
    updated.edges[i] = next
  }
  return updated
}

export function reverseEdge(edge) {
  const result = { ...edge, from: edge.to, to: edge.from }
  if (edge.bends) result.bends = [...edge.bends].reverse()
  for (const suffix of ['Port', 'At']) {
    const from = 'from' + suffix,
      to = 'to' + suffix
    delete result[from]
    delete result[to]
    if (edge[to] !== undefined) result[from] = edge[to]
    if (edge[from] !== undefined) result[to] = edge[from]
  }
  return result
}

// Intersect the line from the centre with the shape boundary, recalculated on every move.
function boundary(node, dx, dy) {
  const u = (2 * dx) / node.w
  const v = (2 * dy) / node.h
  const factor = node.type === 'ellipse' ? Math.hypot(u, v) : Math.max(Math.abs(u), Math.abs(v))
  return { x: node.x + node.w / 2 + dx / factor, y: node.y + node.h / 2 + dy / factor }
}

export function arrowLine(from, to, reverseExists = false) {
  const dx = to.x + to.w / 2 - from.x - from.w / 2
  const dy = to.y + to.h / 2 - from.y - from.h / 2
  const distance = Math.hypot(dx, dy)
  if (!distance) return null
  const a = boundary(from, dx, dy)
  const b = boundary(to, -dx, -dy)
  const gap = ((b.x - a.x) * dx + (b.y - a.y) * dy) / distance
  if (gap < 14) return null
  const shift = reverseExists ? 0.32 : 0
  return {
    a: boundary(from, dx - shift * dy, dy + shift * dx),
    b: boundary(to, -dx - shift * dy, -dy + shift * dx),
  }
}

function center(node) {
  return { x: node.x + node.w / 2, y: node.y + node.h / 2 }
}

// Axis intersections with the silhouettes in diagramShapes.js. The document
// wave crosses its baseline at the centre, and slanted sides are inset by half a cut.
export function portPoint(node, port, at) {
  if (at !== undefined) return outlinePoint(node, at)
  const { type, w, h } = node
  const { x, y } = center(node)
  const inset =
    type === 'parallelogram' || type === 'trapezoid' ? Math.min(w * 0.18, h * 0.3, 32) / 2 : 0
  const rx = type === 'circle' ? Math.min(w, h) / 2 : w / 2 - inset
  const ry = type === 'circle' ? rx : h / 2
  switch (port) {
    case 'n':
      return { x, y: y - ry }
    case 's':
      return { x, y: y + ry - (type === 'document' ? Math.min(h * 0.09, 9) : 0) }
    case 'e':
      return { x: x + rx, y }
    case 'w':
      return { x: x - rx, y }
    default:
      return null
  }
}

export function portToward(node, point) {
  let nearest
  let best = Infinity
  for (const port of PORTS) {
    const p = portPoint(node, port)
    const distance = (p.x - point.x) ** 2 + (p.y - point.y) ** 2
    if (distance < best) {
      nearest = port
      best = distance
    }
  }
  return nearest
}

function attachments(from, to, edge, reverseExists) {
  const start = center(from)
  const end = center(to)
  let fromPort = edge.fromPort ?? portToward(from, end)
  let toPort = edge.toPort ?? portToward(to, start)
  // When auto ports meet or overlap, run around the outside. Never move a
  // user-chosen port, even temporarily while the other node is being dragged.
  if (!edge.fromPort && !edge.toPort) {
    const dx = end.x - start.x
    const dy = end.y - start.y
    const gapX = Math.abs(dx) - (from.w + to.w) / 2
    const gapY = Math.abs(dy) - (from.h + to.h) / 2
    if (gapX < 12 && gapY < 12) {
      const horizontal = Math.abs(dx) >= Math.abs(dy)
      const moreRoom = horizontal ? start.y < HEIGHT / 2 : start.x < WIDTH / 2
      const positive = reverseExists ? from.id > to.id : moreRoom
      fromPort = horizontal ? (positive ? 's' : 'n') : positive ? 'e' : 'w'
      toPort = fromPort
    }
  }
  const a = portPoint(from, fromPort, edge.fromAt)
  const b = portPoint(to, toPort, edge.toAt)
  return { a, b, fromPort, toPort }
}

function edgeArgs(model, edge) {
  const from = model.nodes.find((node) => node.id === edge.from)
  const to = model.nodes.find((node) => node.id === edge.to)
  const reverse = model.edges.some((e) => e.from === edge.to && e.to === edge.from)
  return [from, to, edge, reverse]
}

function includesAttachment(bends, { a, b }) {
  return bends.some((p) => (p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y))
}

export function connectionLine(from, to, edge = {}, reverseExists = false, nodes = []) {
  if (!from || !to || from === to || (from.id != null && from.id === to.id)) return null
  const { a, b, fromPort, toPort } = attachments(from, to, edge, reverseExists)
  if (!a || !b) return null
  if (edge.route === 'straight' && (a.x !== b.x || a.y !== b.y)) {
    // Retain the separated diagonal endpoints of opposite legacy links.
    if (
      reverseExists &&
      !edge.fromPort &&
      !edge.toPort &&
      [from, to].every((n) => n.type === 'box' || n.type === 'ellipse')
    ) {
      const line = arrowLine(from, to, true)
      if (line) return { ...line, points: [line.a, line.b] }
    }
    return { a, b, points: [a, b] }
  }
  if (edge.bends && edge.route !== 'straight' && validBends(edge.bends)) {
    const points = manualPath(a, b, fromPort, toPort, edge.bends, WIDTH, HEIGHT)
    if (points) return { a, b, points }
  }
  const points = routeElbow({
    from,
    to,
    a,
    b,
    fromPort,
    toPort,
    nodes,
    reverse: reverseExists,
    width: WIDTH,
    height: HEIGHT,
  })
  return { a, b, points }
}

// Index and delta refer to the path at pointer-down, in diagram coordinates.
export function dragSegment(model, edge, index, delta) {
  if (
    model.v !== 2 ||
    !edge ||
    edge.route === 'straight' ||
    !Number.isInteger(index) ||
    !Number.isFinite(delta) ||
    delta === 0
  )
    return edge
  const line = connectionLine(...edgeArgs(model, edge), model.nodes)
  if (!line) return edge
  const points = shiftSegment(line.points, index, delta, WIDTH, HEIGHT, Boolean(edge.bends))
  if (!points) return edge
  const bends = points.slice(1, -1)
  if (bends.length && (!validBends(bends) || includesAttachment(bends, line))) return edge
  const next = { ...edge }
  if (bends.length) next.bends = bends
  else delete next.bends
  return next
}

export function linesOf(model) {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]))
  if (model.v === 2) {
    const pairs = new Set(model.edges.map((e) => e.from + '-' + e.to))
    return model.edges.map((edge) =>
      connectionLine(
        nodes.get(edge.from),
        nodes.get(edge.to),
        edge,
        pairs.has(edge.to + '-' + edge.from),
        model.nodes,
      ),
    )
  }
  return model.edges.map((edge) => {
    const line = arrowLine(
      nodes.get(edge.from),
      nodes.get(edge.to),
      model.edges.some((e) => e.from === edge.to && e.to === edge.from),
    )
    // Leave enough room for the label background without hiding the arrowhead.
    if (line && edge.label) {
      const dx = Math.abs(line.a.x - line.b.x)
      const dy = Math.abs(line.a.y - line.b.y)
      if (Math.max(dx, dy) < 68) return null
    }
    return line
  })
}
