// The same silhouette is used for painting, picking and connection targets.
// Keep curves in diagram coordinates so zoom and PNG resolution do not affect hits.
const halfTurn = Math.PI
const cut = ({ w, h }) => Math.min(w * 0.18, h * 0.3, 32)
const fold = ({ w, h }) => Math.min(w / 4, h / 3, 22)
const rim = ({ h }) => Math.min(h * 0.15, 15)
const radius = ({ w, h }) => Math.min(w / 2, h / 2, 16)
const rule = ({ w }) => Math.min(w / 8, 14)

function polygon(node) {
  const { x, y, w, h, type } = node
  const r = x + w
  const b = y + h
  const mid = y + h / 2
  const d = cut(node)
  switch (type) {
    case 'diamond':
      return [
        [x + w / 2, y],
        [r, mid],
        [x + w / 2, b],
        [x, mid],
      ]
    case 'parallelogram':
      return [
        [x + d, y],
        [r, y],
        [r - d, b],
        [x, b],
      ]
    case 'hexagon':
      return [
        [x + d, y],
        [r - d, y],
        [r, mid],
        [r - d, b],
        [x + d, b],
        [x, mid],
      ]
    case 'trapezoid':
      return [
        [x + d, y],
        [r - d, y],
        [r, b],
        [x, b],
      ]
    case 'note':
      return [
        [x, y],
        [r - fold(node), y],
        [r, y + fold(node)],
        [r, b],
        [x, b],
      ]
    case 'document': {
      const wave = Math.min(h * 0.09, 9)
      const points = [
        [x, y],
        [r, y],
      ]
      for (let i = 40; i >= 0; i--) {
        const t = i / 40
        points.push([x + w * t, b - wave + wave * Math.sin(2 * halfTurn * t)])
      }
      return points
    }
    default:
      return null
  }
}

function inPolygon(points, x, y) {
  let inside = false
  let [ax, ay] = points.at(-1)
  for (const [bx, by] of points) {
    const cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax)
    if (Math.abs(cross) < 1e-6 && (x - ax) * (x - bx) <= 0 && (y - ay) * (y - by) <= 0) return true
    const spansRow = (ay <= y && y < by) || (by <= y && y < ay)
    if (spansRow && (by > ay ? cross < 0 : cross > 0)) inside = !inside
    ax = bx
    ay = by
  }
  return inside
}

export function containsNode(node, x, y, legacy) {
  const { type, w, h } = node
  const dx = x - node.x - w / 2
  const dy = y - node.y - h / 2
  if (Math.abs(dx) > w / 2 || Math.abs(dy) > h / 2) return false
  if (type === 'ellipse' || type === 'circle') {
    const r = Math.min(w, h) / 2
    return type === 'circle' ? Math.hypot(dx, dy) <= r : Math.hypot(dx / w, dy / h) <= 0.5
  }
  if (type === 'rounded' || (legacy && type === 'box')) {
    const r = legacy ? 8 : radius(node)
    return (
      Math.hypot(Math.max(0, Math.abs(dx) - w / 2 + r), Math.max(0, Math.abs(dy) - h / 2 + r)) <= r
    )
  }
  if (type === 'delay') {
    const r = Math.min(w / 2, h / 2)
    return Math.hypot(Math.max(0, dx - w / 2 + r) / r, dy / (h / 2)) <= 1
  }
  if (type === 'cylinder') {
    const r = rim(node)
    return Math.hypot(dx / (w / 2), Math.max(0, Math.abs(dy) - h / 2 + r) / r) <= 1
  }
  const points = polygon(node)
  return !points || inPolygon(points, x, y)
}

export function roundedRect(ctx, x, y, w, h, r) {
  ctx.ellipse(x + w - r, y + r, r, r, 0, -halfTurn / 2, 0)
  ctx.ellipse(x + w - r, y + h - r, r, r, 0, 0, halfTurn / 2)
  ctx.ellipse(x + r, y + h - r, r, r, 0, halfTurn / 2, halfTurn)
  ctx.ellipse(x + r, y + r, r, r, 0, halfTurn, 1.5 * halfTurn)
  ctx.closePath()
}

export function outline(ctx, node, legacy) {
  const { x, y, w, h, type } = node
  const cx = x + w / 2
  const cy = y + h / 2
  const points = polygon(node)
  ctx.beginPath()
  if (points) {
    ctx.moveTo(...points[0])
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i])
  } else if (type === 'ellipse' || type === 'circle') {
    const r = Math.min(w, h) / 2
    ctx.ellipse(
      cx,
      cy,
      type === 'circle' ? r : w / 2,
      type === 'circle' ? r : h / 2,
      0,
      0,
      2 * halfTurn,
    )
  } else if (type === 'rounded' || (legacy && type === 'box')) {
    return roundedRect(ctx, x, y, w, h, legacy ? 8 : radius(node))
  } else if (type === 'delay') {
    const r = Math.min(w / 2, h / 2)
    ctx.moveTo(x, y)
    ctx.ellipse(x + w - r, cy, r, h / 2, 0, -halfTurn / 2, halfTurn / 2)
    ctx.lineTo(x, y + h)
  } else if (type === 'cylinder') {
    const r = rim(node)
    ctx.ellipse(cx, y + r, w / 2, r, 0, halfTurn, 2 * halfTurn)
    ctx.ellipse(cx, y + h - r, w / 2, r, 0, 0, halfTurn)
  } else ctx.rect(x, y, w, h)
  ctx.closePath()
}

// Keep the attachment on the same edge and at the same fraction along it
// when a block is moved or resized. The outline has a stable segment order
// per shape. Sample each quarter arc at fixed angles, not at screen pixels.
const contours = new WeakMap()
function contour(node) {
  const cached = contours.get(node)
  if (
    cached &&
    cached.x === node.x &&
    cached.y === node.y &&
    cached.w === node.w &&
    cached.h === node.h &&
    cached.type === node.type
  )
    return cached.points
  const points = []
  const add = (x, y) => points.push({ x, y })
  outline(
    {
      beginPath() {},
      closePath() {},
      moveTo: add,
      lineTo: add,
      rect(x, y, w, h) {
        add(x, y)
        add(x + w, y)
        add(x + w, y + h)
        add(x, y + h)
      },
      ellipse(cx, cy, rx, ry, rotation, start, end) {
        const steps = Math.round(((end - start) * 64) / Math.PI)
        for (let i = 0; i <= steps; i++) {
          const angle = start + ((end - start) * i) / steps
          add(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle))
        }
      },
    },
    node,
    false,
  )
  contours.set(node, { x: node.x, y: node.y, w: node.w, h: node.h, type: node.type, points })
  return points
}

export function outlinePoint(node, at) {
  const points = contour(node)
  const position = at * points.length
  const index = Math.floor(position)
  const t = position - index
  const a = points[index % points.length]
  const b = points[(index + 1) % points.length]
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
}

// The contour's native point density (particularly around curves) differs
// by type. Match equal distances clockwise from the top centre for morphing.
function perimeter(node) {
  const points = contour(node)
  const { at } = nearestOutline(node, node.x + node.w / 2, node.y)
  const start = outlinePoint(node, at)
  const first = Math.floor(at * points.length) + 1
  const path = [start, ...points.slice(first), ...points.slice(0, first), start]
  const lengths = [0]
  for (let i = 1; i < path.length; i++) {
    const p = path[i]
    const q = path[i - 1]
    lengths.push(lengths[i - 1] + Math.hypot(p.x - q.x, p.y - q.y))
  }
  const total = lengths.at(-1)
  return { path, stops: lengths.map((distance) => distance / total) }
}

function samplePerimeter({ path, stops }, positions) {
  let i = 1
  return positions.map((position) => {
    while (stops[i] <= position) i++
    const a = path[i - 1]
    const b = path[i]
    const k = (position - stops[i - 1]) / (stops[i] - stops[i - 1])
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
  })
}

export function outlineTween(from, to) {
  // Preserve the actual corners at both ends instead of cutting across them
  // with a fixed sampling grid. The closing point is supplied by closePath.
  const source = perimeter(from)
  const target = perimeter(to)
  const positions = [...new Set([...source.stops, ...target.stops])]
    .filter((value) => value < 1)
    .sort((a, b) => a - b)
  const start = samplePerimeter(source, positions)
  const end = samplePerimeter(target, positions)
  return (ctx, progress) => {
    ctx.beginPath()
    start.forEach((a, i) => {
      const b = end[i]
      const x = a.x + (b.x - a.x) * progress
      const y = a.y + (b.y - a.y) * progress
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    })
    ctx.closePath()
  }
}

export function nearestOutline(node, x, y) {
  const points = contour(node)
  let closest
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const dx = b.x - a.x,
      dy = b.y - a.y
    const length2 = dx * dx + dy * dy
    if (length2 < 1e-10) continue
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / length2))
    const px = a.x + t * dx,
      py = a.y + t * dy
    const distance = Math.hypot(px - x, py - y)
    if (closest && distance >= closest.distance) continue
    // Clockwise screen coordinates. Leave a sloping edge outwards.
    const port = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 'e' : 'w') : dx > 0 ? 'n' : 's'
    closest = { port, at: (i + t) / points.length, distance }
  }
  return closest
}

export function details(ctx, node) {
  const { x, y, w, h, type } = node
  ctx.beginPath()
  if (type === 'cylinder') {
    ctx.ellipse(x + w / 2, y + rim(node), w / 2, rim(node), 0, 0, halfTurn)
  } else if (type === 'note') {
    const f = fold(node)
    ctx.moveTo(x + w - f, y)
    ctx.lineTo(x + w - f, y + f)
    ctx.lineTo(x + w, y + f)
  } else if (type === 'process') {
    for (const xx of [x + rule(node), x + w - rule(node)]) {
      ctx.moveTo(xx, y)
      ctx.lineTo(xx, y + h)
    }
  } else return
  ctx.stroke()
}

// Inscribe the text area clear of the folded corner, wave, rim and side rules.
export function textArea(node) {
  const { type, x, y, w, h } = node
  let left = 7,
    right = 7,
    top = 4,
    bottom = 4
  if (type === 'diamond') {
    left = right = w * 0.23
    top = bottom = h * 0.29
  } else if (type === 'ellipse' || type === 'circle') {
    const size = Math.min(w, h)
    left = right = w / 2 - (type === 'circle' ? size : w) * 0.36
    top = bottom = h / 2 - (type === 'circle' ? size : h) * 0.33
  } else if (type === 'cylinder') {
    top = 2 * rim(node) + 2
    bottom = rim(node) + 2
  } else if (type === 'document') bottom += Math.min(h * 0.18, 18)
  else if (type === 'note') right += fold(node)
  else if (type === 'process') left = right = rule(node) + 4
  else if (type === 'delay') right += Math.min(w, h) / 5
  else if (['parallelogram', 'hexagon', 'trapezoid'].includes(type)) left = right = cut(node) + 2
  return { x: x + left, y: y + top, w: w - left - right, h: h - top - bottom }
}
