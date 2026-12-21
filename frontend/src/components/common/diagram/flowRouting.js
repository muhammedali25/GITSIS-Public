// Orthogonal routing in diagram coordinates, independent of canvas scale.
// A stem at each end fixes the exit direction and leaves space for arrowheads.
const vectors = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }
const clamp = (value, limit) => Math.max(3, Math.min(value, limit - 3))
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const otherAxis = (axis) => (axis === 'x' ? 'y' : 'x')
const portAxis = (port) => (vectors[port][0] ? 'x' : 'y')
const STEM = 16

// A dragged leg can meet its neighbour or move back onto its original line.
// Collapse both duplicates and folded runs, including those created by a collapse.
function compactPath(points) {
  const result = []
  for (const point of points) {
    while (result.length) {
      const last = result.at(-1)
      const prev = result.at(-2)
      if (
        distance(last, point) &&
        !(
          prev &&
          ((prev.x === last.x && last.x === point.x) || (prev.y === last.y && last.y === point.y))
        )
      )
        break
      result.pop()
    }
    result.push(point)
  }
  return result
}

// Reattach the outside legs to live ports. Interior verticals own an x
// coordinate and horizontals own a y coordinate, independent of node position.
export function manualPath(a, b, fromPort, toPort, bends, width, height) {
  const lanes = []
  for (let i = 1; i < bends.length; i++) {
    const axis = bends[i].x === bends[i - 1].x ? 'x' : 'y'
    lanes.push({ axis, value: bends[i][axis] })
  }
  const attach = (p, port, first) => {
    const axis = portAxis(port)
    const direction = vectors[port][axis === 'x' ? 0 : 1]
    const lane = first ? lanes[0] : lanes.at(-1)
    const value = clamp(p[axis] + direction * STEM, axis === 'x' ? width : height)
    if (lane.axis !== axis) {
      // A reconnected end or a new automatic port may now face a different axis.
      if (first) lanes.unshift({ axis, value })
      else lanes.push({ axis, value })
    } else if ((lane.value - p[axis]) * direction <= 0) {
      lane.value = value
    }
  }
  if (lanes.length) {
    attach(a, fromPort, true)
    attach(b, toPort, false)
  } else if (portAxis(fromPort) === portAxis(toPort)) return null

  const points = [a]
  for (const { axis, value } of lanes) points.push({ ...points.at(-1), [axis]: value })
  const lastAxis = otherAxis(portAxis(toPort))
  points.push({ ...points.at(-1), [lastAxis]: b[lastAxis] }, b)
  const path = compactPath(points)
  const outward = (point, next, port) => {
    const [dx, dy] = vectors[port]
    return (next.x - point.x) * dx + (next.y - point.y) * dy > 0
  }
  // If moving a node leaves no room for a shared lane, use automatic routing
  // for this frame. The user's bends remain available when the node moves back.
  if (path.length < 2 || !outward(a, path[1], fromPort) || !outward(b, path.at(-2), toPort))
    return null
  return path
}

export function shiftSegment(points, index, delta, width, height, manual) {
  const last = points.length - 2
  if (index < 0 || index > last) return null
  const length = distance(points[index], points[index + 1])
  // A second drag on a short endpoint stem moves its parallel run instead
  // of recursively adding smaller and smaller steps at the attachment.
  if (manual && length <= STEM && last >= 3) {
    if (index === 0) index = 2
    else if (index === last) index = last - 2
  }
  const p = points[index]
  const q = points[index + 1]
  const axis = p.x === q.x ? 'x' : 'y'
  const along = otherAxis(axis)
  if (p[axis] !== q[axis] || p[along] === q[along]) return null
  let value = clamp(p[axis] + delta, axis === 'x' ? width : height)
  // Keep the first and last legs pointing out of their shapes. A pre-existing
  // narrow gap must not jump to a longer minimum as soon as dragging starts.
  const limit = (end) => {
    const gap = p[axis] - end[axis]
    const clearance = Math.min(12, Math.abs(gap))
    if (gap > 0) value = Math.max(value, end[axis] + clearance)
    if (gap < 0) value = Math.min(value, end[axis] - clearance)
  }
  if (index === 1) limit(points[0])
  if (index === last - 1) limit(points.at(-1))
  if (value === p[axis]) return null

  const offset = Math.sign(q[along] - p[along]) * Math.min(STEM, distance(p, q) / 3)
  const start = index === 0 ? { ...p, [along]: p[along] + offset } : p
  const end = index === last ? { ...q, [along]: q[along] - offset } : q
  return compactPath([
    ...points.slice(0, index),
    ...(index === 0 ? [p, start] : []),
    { ...start, [axis]: value },
    { ...end, [axis]: value },
    ...(index === last ? [end, q] : []),
    ...points.slice(index + 2),
  ])
}

function crosses(a, b, rect, pad) {
  return (
    Math.max(a.x, b.x) > rect.x - pad &&
    Math.min(a.x, b.x) < rect.x + rect.w + pad &&
    Math.max(a.y, b.y) > rect.y - pad &&
    Math.min(a.y, b.y) < rect.y + rect.h + pad
  )
}

// Remove duplicate vertices and redundant bends. Never collapse a U-turn
// through a shape (a negative dot product).
function simplify(points) {
  const result = []
  for (const p of points) {
    const q = result.at(-1)
    if (q && !distance(p, q)) continue
    const prev = result.at(-2)
    if (prev && (q.x - prev.x) * (p.x - q.x) + (q.y - prev.y) * (p.y - q.y) > 0) result.pop()
    result.push(p)
  }
  return result
}

function stem(p, port, obstacles, width, height, reach) {
  const [dx, dy] = vectors[port]
  // Shorten a stem in a narrow alley instead of tunnelling into a neighbour.
  for (const length of [reach, 10, 5, 2]) {
    if (length > reach) continue
    const tip = { x: clamp(p.x + dx * length, width), y: clamp(p.y + dy * length, height) }
    if (length === 2 || !obstacles.some((r) => crosses(p, tip, r, 1))) return tip
  }
}

export function routeElbow({ a, b, from, to, fromPort, toPort, nodes, reverse, width, height }) {
  const others = nodes.filter((n) => n.id !== from.id && n.id !== to.id)
  const obstacles = [from, to, ...others]
  const [dx, dy] = vectors[fromPort]
  const [tx, ty] = vectors[toPort]
  const forward = (b.x - a.x) * dx + (b.y - a.y) * dy
  const facing = dx === -tx && dy === -ty && forward > 0
  const aligned = dx ? a.y === b.y : a.x === b.x
  if (facing && aligned && (!reverse || forward < 12) && !others.some((r) => crosses(a, b, r, 5)))
    return [a, b]

  // Leave a central lane even when the distance is less than two full stems.
  const reach = facing ? Math.max(2, Math.min(18, forward / 3)) : 18
  const start = stem(a, fromPort, [to, ...others], width, height, reach)
  const end = stem(b, toPort, [from, ...others], width, height, reach)
  if (!distance(a, b) && !distance(start, end)) {
    const offset = dx ? (a.y < height / 2 ? 20 : -20) : a.x < width / 2 ? 20 : -20
    const near = { x: (start.x + a.x) / 2, y: (start.y + a.y) / 2 }
    const shift = (p) => (dx ? { x: p.x, y: p.y + offset } : { x: p.x + offset, y: p.y })
    return [a, start, shift(start), shift(near), near, b]
  }

  let best
  let bestCost = Infinity
  const consider = (...bends) => {
    const points = simplify([a, start, ...bends, end, b])
    const last = points.length - 1
    if (last < 1) return
    let cost = (last - 1) * 14
    for (let i = 1; i <= last; i++) {
      const p = points[i - 1]
      const q = points[i]
      const prev = points[i - 2]
      if (prev && (prev.x === q.x || prev.y === q.y)) cost += 10000
      cost += distance(p, q)
      if (cost >= bestCost) return
      for (const rect of obstacles) {
        if ((i === 1 && rect === from) || (i === last && rect === to)) continue
        if (crosses(p, q, rect, 5)) cost += crosses(p, q, rect, 0) ? 5000 : 100
      }
    }
    if (cost < bestCost) {
      bestCost = cost
      best = points
    }
  }
  const viaX = (x) => consider({ x, y: start.y }, { x, y: end.y })
  const viaY = (y) => consider({ x: start.x, y }, { x: end.x, y })
  const midX = (start.x + end.x) / 2
  const midY = (start.y + end.y) / 2

  // Opposite links use different lanes while preserving the exact port positions.
  if (reverse && from.id > to.id && !facing) {
    if (fromPort === toPort) {
      if (dx)
        viaX(clamp((dx > 0 ? Math.max(start.x, end.x) : Math.min(start.x, end.x)) + dx * 16, width))
      else
        viaY(
          clamp((dy > 0 ? Math.max(start.y, end.y) : Math.min(start.y, end.y)) + dy * 16, height),
        )
    } else if (dx * tx + dy * ty === 0) {
      const corner = { x: midX, y: midY }
      if (dx) consider({ x: midX, y: start.y }, corner, { x: end.x, y: midY })
      else consider({ x: start.x, y: midY }, corner, { x: midX, y: end.y })
    }
    if (bestCost < 5000) return best
  }
  if (reverse && facing && aligned && forward >= 12) {
    if (dx) viaY(clamp(midY + dx * 16, height))
    else viaX(clamp(midX - dy * 16, width))
    if (bestCost < 5000) return best
  }
  const shift = reverse ? Math.min(14, Math.abs(forward) / 6) : 0
  viaX(clamp(midX + dx * shift, width))
  viaY(clamp(midY + dy * shift, height))
  consider({ x: start.x, y: end.y })
  consider({ x: end.x, y: start.y })
  const shortest = distance(a, start) + distance(start, end) + distance(end, b)
  if (bestCost <= shortest + 28) return best

  // Search only lanes along obstacle boundaries, never the full pixel grid.
  // At most 2 * (2 * MAX_NODES + 2) extra candidates, with a stable tie order.
  const xs = new Set([4, width - 4])
  const ys = new Set([4, height - 4])
  const margin = reverse && from.id > to.id ? 22 : 12
  for (const r of obstacles) {
    xs.add(clamp(r.x - margin, width)).add(clamp(r.x + r.w + margin, width))
    ys.add(clamp(r.y - margin, height)).add(clamp(r.y + r.h + margin, height))
  }
  for (const x of xs) viaX(x)
  for (const y of ys) viaY(y)
  if (bestCost < 5000) return best

  // A pair of offset blockers may need both a horizontal and a vertical bypass.
  // Bound the second pass even on a full board. In an impossible layout keep
  // the lowest-cost path, so a temporarily overlapping drag remains editable.
  const nearest = (set, mid) =>
    [...set].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)).slice(0, 8)
  const lanesY = nearest(ys, midY)
  for (const x of nearest(xs, midX)) {
    for (const y of lanesY) {
      consider({ x, y: start.y }, { x, y }, { x: end.x, y })
      consider({ x: start.x, y }, { x, y }, { x, y: end.y })
    }
  }
  return best
}
