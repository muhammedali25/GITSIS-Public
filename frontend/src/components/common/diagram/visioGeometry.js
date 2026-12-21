import { GRID, HEIGHT, MIN_HEIGHT, MIN_WIDTH, WIDTH } from './diagramModel.js'
import { nearestOutline } from './diagramShapes.js'

const names = [
  [/predefined process|subprocess|sub process|subroutine/, 'process'],
  [/decision|diamond|rhombus|karar/, 'diamond'],
  [/start\s*\/?\s*end|terminator|rounded|round rect|capsule|başlangıç/, 'rounded'],
  [/database|cylinder|data store|stored data|disk storage|veritabanı/, 'cylinder'],
  [/document|doküman|belge/, 'document'],
  [/parallelogram|input\s*\/?\s*output|^data\b|\bi\/o\b/, 'parallelogram'],
  [/preparation|hexagon/, 'hexagon'],
  [/manual operation|trapezoid/, 'trapezoid'],
  [/delay|gecikme/, 'delay'],
  [/on page reference|circle|daire/, 'circle'],
  [/ellipse|oval|elips/, 'ellipse'],
  [/sticky note|note|annotation|callout/, 'note'],
  [/^text|^metin/, 'text'],
  [/rectangle|square|process|^box|dikdörtgen|işlem/, 'box'],
]

// Read cached Geometry rows only. Visio formulas and foreign drawing data
// are never interpreted. Relative and absolute vertices use the same tests.
export function geometryType(rows) {
  if (rows.some((r) => r.getAttribute('T') === 'Ellipse')) return 'ellipse'
  if (rows.length < 4 || rows.length > 7) return
  const vertices = []
  for (const row of rows) {
    if (!/^(Rel)?(MoveTo|LineTo)$/.test(row.getAttribute('T'))) return
    const xy = {}
    for (const c of row.children) {
      const name = c.getAttribute('N')
      if (c.localName === 'Cell' && (name === 'X' || name === 'Y'))
        xy[name] = Number(c.getAttribute('V'))
    }
    if (!Number.isFinite(xy.X) || !Number.isFinite(xy.Y)) return
    vertices.push(xy)
  }
  const first = vertices[0]
  if (vertices.at(-1).X === first.X && vertices.at(-1).Y === first.Y) vertices.pop()
  const xs = new Set(vertices.map((p) => p.X))
  const ys = new Set(vertices.map((p) => p.Y))
  if (vertices.length === 6 && xs.size === 4 && ys.size === 3) return 'hexagon'
  if (vertices.length !== 4) return
  if (
    xs.size === 3 &&
    ys.size === 3 &&
    vertices.every((p, i) => {
      const opposite = vertices[(i + 2) % 4]
      return p.X === opposite.X || p.Y === opposite.Y
    })
  )
    return 'diamond'
  if (ys.size !== 2) return
  if (xs.size === 2) return 'box'
  const [bottom, top] = [...ys].map((y) => vertices.filter((p) => p.Y === y))
  if (bottom.length === 2 && top.length === 2) {
    const span = (pair) => Math.abs(pair[0].X - pair[1].X)
    return Math.abs(span(bottom) - span(top)) < 1e-6 ? 'parallelogram' : 'trapezoid'
  }
}

export function nodeType(shape) {
  for (const name of shape.names) {
    const match = names.find(([pattern]) => pattern.test(name))
    if (match) return match[1] === 'box' && shape.num('Rounding') > 0 ? 'rounded' : match[1]
  }
  if (shape.num('LinePattern') === 0 && shape.num('FillPattern') === 0 && shape.text) return 'text'
  return shape.geometry
}

// Pin is the page position of LocPin, which need not be the shape centre.
// Keep Visio's positive-up space until the final uniform page transform.
export function bounds({ num }) {
  const w = num('Width'),
    h = num('Height')
  const x = num('PinX'),
    y = num('PinY')
  if (!(w > 0 && h > 0) || x == null || y == null) return null
  const angle = num('Angle') ?? 0
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const dx = (w / 2 - (num('LocPinX') ?? w / 2)) * (num('FlipX') ? -1 : 1)
  const dy = (h / 2 - (num('LocPinY') ?? h / 2)) * (num('FlipY') ? -1 : 1)
  return {
    x: x + dx * cos - dy * sin,
    y: y + dx * sin + dy * cos,
    w: Math.abs(w * cos) + Math.abs(h * sin),
    h: Math.abs(h * cos) + Math.abs(w * sin),
  }
}

export function fitPage(items, warnings) {
  const left = Math.min(...items.map(({ box }) => box.x - box.w / 2))
  const right = Math.max(...items.map(({ box }) => box.x + box.w / 2))
  const bottom = Math.min(...items.map(({ box }) => box.y - box.h / 2))
  const top = Math.max(...items.map(({ box }) => box.y + box.h / 2))
  // Avoid blowing a single shape up to the whole board, but enlarge
  // miniature stencils together before applying per-node minimum sizes.
  const largestWidth = Math.max(...items.map(({ box }) => box.w))
  const largestHeight = Math.max(...items.map(({ box }) => box.h))
  const scale = Math.min(
    Math.max(120, Math.min(240 / largestWidth, 140 / largestHeight)),
    (WIDTH - 2 * GRID) / (right - left),
    (HEIGHT - 2 * GRID) / (top - bottom),
  )
  const adjusted = new Set()
  const clamp = (x, size, limit) => Math.max(GRID, Math.min(limit - GRID - size, x))
  const nodes = []
  for (const { box, node } of items) {
    const w = Math.round(box.w * scale),
      h = Math.round(box.h * scale)
    node.w = Math.max(MIN_WIDTH, w)
    node.h = Math.max(MIN_HEIGHT, h)
    const x = Math.round((WIDTH - node.w) / 2 + (box.x - (left + right) / 2) * scale)
    const y = Math.round((HEIGHT - node.h) / 2 - (box.y - (top + bottom) / 2) * scale)
    node.x = clamp(x, node.w, WIDTH)
    node.y = clamp(y, node.h, HEIGHT)
    if (node.w !== w || node.h !== h || node.x !== x || node.y !== y) adjusted.add(node)
    for (const other of nodes) {
      if (
        node.x < other.x + other.w &&
        other.x < node.x + node.w &&
        node.y < other.y + other.h &&
        other.y < node.y + node.h
      ) {
        adjusted.add(node)
        adjusted.add(other)
      }
    }
    nodes.push(node)
  }
  warnings.layout = adjusted.size
  return nodes
}

// A connector glued to a particular point can retain that attachment after
// resizing. Centre glue and unavailable coordinates use automatic ports.
export function attach(edge, side, { box, node }, x, y) {
  if (x == null || y == null) return
  const px = node.x + node.w * (0.5 + (x - box.x) / box.w)
  const py = node.y + node.h * (0.5 - (y - box.y) / box.h)
  if (!Number.isFinite(px) || !Number.isFinite(py)) return
  const { port, at, distance } = nearestOutline(node, px, py)
  if (distance > 4) return
  edge[side + 'Port'] = port
  edge[side + 'At'] = at
}
