import { SHAPES, replaceItem } from './diagramModel.js'
import { nearestOutline, outlinePoint } from './diagramShapes.js'

// A free attachment is stored as an index into a type-specific contour.
// Reproject it once during conversion, before checking for coincident bends.
export function changeShape(model, item, type) {
  if (!SHAPES.includes(type) || type === item.type) return model
  const node = { ...item, type }
  const edges = model.edges.map((edge) => {
    const side = edge.from === item.id ? 'from' : edge.to === item.id ? 'to' : null
    if (!side || edge[side + 'At'] == null) return edge
    const point = outlinePoint(item, edge[side + 'At'])
    const { at, port } = nearestOutline(node, point.x, point.y)
    return { ...edge, [side + 'At']: at, [side + 'Port']: port }
  })
  return replaceItem({ ...model, edges }, node)
}

function interval(node, vertical) {
  // A circle can be inscribed in a non-square box after a type change.
  const size = vertical ? node.h : node.w
  const mid = (vertical ? node.y : node.x) + size / 2
  const span = node.type === 'circle' ? Math.min(node.w, node.h) : size
  return { start: mid - span / 2, mid, end: mid + span / 2 }
}

export function selectionBounds(nodes, ids) {
  const members = nodes.filter((node) => ids.has(node.id))
  const x = Math.min(...members.map((node) => node.x))
  const y = Math.min(...members.map((node) => node.y))
  const right = Math.max(...members.map((node) => node.x + node.w))
  const bottom = Math.max(...members.map((node) => node.y + node.h))
  return { x, y, w: right - x, h: bottom - y }
}

export function selectionFrame({ x, y, w, h }, scale) {
  const unit = Math.min(1.6, 1 / scale)
  const pad = Math.min(9, 7 * unit)
  return {
    x: x - pad,
    y: y - pad,
    width: w + 2 * pad,
    height: h + 2 * pad,
    strokeWidth: 1.5 * unit,
    dash: [6 * unit, 4 * unit],
  }
}

function axisGuides(nodes, moving, vertical, tolerance) {
  const main = interval(moving, vertical)
  const cross = interval(moving, !vertical)
  const row = [{ main, cross }]
  let match
  for (const node of nodes) {
    if (node.id === moving.id) continue
    const along = interval(node, vertical)
    const across = interval(node, !vertical)
    if (Math.min(cross.end, across.end) > Math.max(cross.start, across.start))
      row.push({ main: along, cross: across })
    // A shared centre often runs straight along an existing connector.
    // Prefer the outer edge on a tie, without changing the dragged position.
    for (const key of ['start', 'end', 'mid']) {
      const delta = Math.abs(main[key] - along[key])
      if (delta > tolerance) continue
      const distance = Math.abs(cross.mid - across.mid)
      const score = delta * 1000 + distance
      if (!match || score < match.score)
        match = {
          key,
          value: along[key],
          start: Math.min(cross.start, across.start),
          end: Math.max(cross.end, across.end),
          score,
        }
    }
  }
  // Ortadaki şekli hizalarken aynı çizgideki iki komşudan biri kaybolmasın.
  if (match) {
    for (const node of nodes) {
      if (interval(node, vertical)[match.key] !== match.value) continue
      const across = interval(node, !vertical)
      match.start = Math.min(match.start, across.start)
      match.end = Math.max(match.end, across.end)
    }
  }
  // Only adjacent, non-overlapping triples in the same row or column.
  // Consider the dragged shape in all three positions, including either end.
  row.sort((a, b) => a.main.start - b.main.start)
  const index = row.findIndex((r) => r.main === main)
  for (const offset of [1, 0, 2]) {
    const first = index - offset
    if (first < 0 || first + 2 >= row.length) continue
    const [a, b, c] = row.slice(first, first + 3)
    const gap = b.main.start - a.main.end
    const otherGap = c.main.start - b.main.end
    const difference = Math.abs(gap - otherGap)
    if (gap <= 0 || otherGap <= 0 || difference > tolerance) continue
    const start = Math.max(a.cross.start, b.cross.start, c.cross.start)
    const end = Math.min(a.cross.end, b.cross.end, c.cross.end)
    if (start >= end) continue
    return {
      match,
      gaps: [a.main.end, b.main.end],
      gap,
      otherGap,
      exact: difference <= 1e-6,
      start,
      end,
    }
  }
  return { match }
}

// Visual feedback only. Never adjust pointer coordinates or the grid setting.
export function drawGuides(ctx, nodes, moving, palette, unit, labels = []) {
  const occupied = [...nodes, ...labels.filter(Boolean)]
  const axes = [false, true].map((vertical) => ({
    vertical,
    ...axisGuides(nodes, moving, vertical, 2 * unit),
  }))
  for (const { match, vertical } of axes) {
    if (!match) continue
    const { value, start, end } = match
    const blocked = occupied
      .filter((box) => {
        const range = interval(box, vertical)
        return value >= range.start - 2 * unit && value <= range.end + 2 * unit
      })
      .map((box) => interval(box, !vertical))
      .sort((a, b) => a.start - b.start)
    // Only draw the visible spans between shapes, outside ports and labels.
    let cursor = start - 6 * unit
    const drawTo = (limit) => {
      if (limit - cursor < 3 * unit) return
      ctx.moveTo(vertical ? cursor : value, vertical ? value : cursor)
      ctx.lineTo(vertical ? limit : value, vertical ? value : limit)
    }
    ctx.beginPath()
    ctx.setLineDash([5 * unit, 4 * unit])
    const limit = end + 6 * unit
    for (const box of blocked) {
      drawTo(Math.min(limit, box.start - 7 * unit))
      cursor = Math.max(cursor, box.end + 7 * unit)
      if (cursor >= limit) break
    }
    drawTo(limit)
    // Separate the guide from an arrow even for centre-only alignments.
    ctx.strokeStyle = palette.background
    ctx.lineWidth = 3.5 * unit
    ctx.stroke()
    ctx.strokeStyle = palette.target
    ctx.lineWidth = 1.7 * unit
    ctx.stroke()
    ctx.setLineDash([])
  }
  for (const { gaps, gap, otherGap, exact, start, end, vertical } of axes) {
    if (!gaps) continue
    const spans = [gap, otherGap]
    const label = String(Math.round(gap * 100) / 100)
    ctx.font = '600 ' + 11 * unit + 'px "Segoe UI", Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const width = ctx.measureText(label).width + 6 * unit
    const fits = exact && gap >= (vertical ? 20 * unit : width + 4 * unit)
    const padding = fits ? (vertical ? width / 2 : 7 * unit) : 4 * unit
    // Prefer a lane away from centre connectors. Keep the pair together.
    const across = [0.25, 0.75, 0.5]
      .map((t) => start + (end - start) * t)
      .find((at) => {
        if (at - padding < start || at + padding > end) return false
        return !occupied.some((box) => {
          const cross = interval(box, !vertical)
          if (at + padding <= cross.start || at - padding >= cross.end) return false
          const main = interval(box, vertical)
          return gaps.some((x, i) => main.start < x + spans[i] - 1e-6 && main.end > x + 1e-6)
        })
      })
    if (across == null) continue
    const line = (x1, y1, x2, y2) => {
      ctx.moveTo(vertical ? y1 : x1, vertical ? x1 : y1)
      ctx.lineTo(vertical ? y2 : x2, vertical ? x2 : y2)
    }
    ctx.strokeStyle = palette.target
    ctx.lineWidth = 1.6 * unit
    ctx.beginPath()
    // Yaklaşırken gerçek aralıkları kesik çiz, sayıyı yalnız eşit olduklarında göster.
    if (!exact) ctx.setLineDash([3 * unit, 3 * unit])
    for (const [i, x] of gaps.entries()) {
      line(x, across, x + spans[i], across)
      for (const at of [x, x + spans[i]]) line(at, across - 4 * unit, at, across + 4 * unit)
    }
    ctx.stroke()
    if (!exact) ctx.setLineDash([])
    if (!fits) continue
    for (const x of gaps) {
      const cx = vertical ? across : x + gap / 2
      const cy = vertical ? x + gap / 2 : across
      ctx.fillStyle = palette.background
      ctx.fillRect(cx - width / 2, cy - 7 * unit, width, 14 * unit)
      ctx.fillStyle = palette.target
      ctx.fillText(label, cx, cy)
    }
  }
}
