import {
  GRID,
  HEIGHT,
  WIDTH,
  PORTS,
  connectionLine,
  linesOf,
  portPoint,
  portToward,
  validDiagram,
} from './diagramModel.js'
import {
  containsNode,
  details,
  nearestOutline,
  outline,
  outlineTween,
  roundedRect,
  textArea,
} from './diagramShapes.js'
import { drawGuides } from './diagramInteraction.js'
import { animateLayer, dragElbows, elbowTweens } from './diagramMotion.js'
import { prefersReducedMotion } from '../../../utils/motion.js'

// Canvas and exported files cannot depend on CSS variables. Mirror GİTSİS surface,
// accent, neutral and semantic colors here, including high-contrast label inks.
const paper = {
  background: '#ffffff',
  grid: '#dbe1ee',
  ink: '#0f172a',
  line: '#475569',
  focus: '#2f5cf0',
  target: '#00816a',
}
const night = {
  background: '#1e2742',
  grid: '#3a476c',
  ink: '#eef2fb',
  line: '#d2dbed',
  focus: '#86a8ff',
  target: '#5de1bf',
}
const colors = {
  white: ['#ffffff', '#64748b', paper.ink, '#ffffff', '#64748b', paper.ink],
  blue: ['#e9eeff', '#466add', '#2742b8', '#283670', '#86a8ff', '#c2d3ff'],
  teal: ['#dff6f3', '#09847c', '#075e59', '#123b42', '#59d4c6', '#92ebdf'],
  green: ['#def3e7', '#248357', '#0f5c37', '#103224', '#64cd96', '#99e9bb'],
  amber: ['#fbeed1', '#ab720b', '#774700', '#382c12', '#e8b754', '#ffda92'],
  orange: ['#ffeadb', '#c25617', '#903807', '#47291e', '#ff9b59', '#ffc59e'],
  red: ['#fce4e4', '#c44149', '#9b1c1c', '#40181e', '#ff858e', '#ffb6b9'],
  pink: ['#fce6f2', '#c03983', '#91205e', '#48223e', '#f897d0', '#ffc1e3'],
  violet: ['#ece5fc', '#7651ce', '#4a2aa3', '#2c2256', '#ae99ff', '#d3c6ff'],
  slate: ['#e3e8f4', '#64748b', '#2f3c54', '#323e60', '#aebbd4', '#dae3f4'],
}

export function colorTheme(token, dark = false) {
  const row = Object.hasOwn(colors, token) ? colors[token] : colors.blue
  const i = dark ? 3 : 0
  return { fill: row[i], stroke: row[i + 1], ink: row[i + 2] }
}

const clamp = (value, lo, hi) => Math.max(lo, Math.min(value, hi))
const font = (size, bold) => (bold ? '700 ' : '400 ') + size + 'px "Segoe UI", Arial, sans-serif'
const pointsOf = (line) => line.points ?? [line.a, line.b]
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
const nodeStroke = 1.7
const padding = 12
const pngScale = 2
const page = { x: 0, y: 0, width: WIDTH, height: HEIGHT }

function contentExtent() {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  return {
    include(x, y, w = 0, h = 0, radius = 0) {
      left = Math.min(left, x - radius)
      top = Math.min(top, y - radius)
      right = Math.max(right, x + w + radius)
      bottom = Math.max(bottom, y + h + radius)
    },
    padded() {
      if (left === Infinity) return { x: 0, y: 0, width: 0, height: 0 }
      // Outward rounding and a gutter even beyond the original board.
      const x = Math.floor(left) - padding
      const y = Math.floor(top) - padding
      return {
        x,
        y,
        width: Math.ceil(right) + padding - x,
        height: Math.ceil(bottom) + padding - y,
      }
    },
  }
}

function wrap(ctx, text, width) {
  const rows = []
  for (const paragraph of text.split('\n')) {
    let row = ''
    for (const word of paragraph.trim().split(/\s+/u)) {
      const next = row ? row + ' ' + word : word
      if (ctx.measureText(next).width <= width) {
        row = next
        continue
      }
      if (row) rows.push(row)
      row = ''
      for (const char of word) {
        if (row && ctx.measureText(row + char).width > width) {
          rows.push(row)
          row = ''
        }
        row += char
      }
    }
    rows.push(row)
  }
  return rows
}

function fitText(ctx, { fontSize = 16, bold, label }, { w, h }) {
  let size = fontSize
  let rows
  // Prefer explicit lines and whole words. Only shrink a label that cannot fit.
  for (;;) {
    ctx.font = font(size, bold)
    rows = wrap(ctx, label, w)
    if (rows.length * (size + 2) <= h || size <= Math.min(fontSize, 12)) break
    size = Math.max(12, size - 2)
  }
  const capacity = Math.max(1, Math.floor(h / (size + 2)))
  if (rows.length > capacity) {
    // Preserve intentional breaks ahead of automatic wrapping. Canvas fits each
    // remaining line to maxWidth, so even a long identifier is never clipped.
    const paragraphs = label.split('\n')
    rows = paragraphs.length > 1 && paragraphs.length <= capacity ? paragraphs : []
    if (!rows.length) {
      const chars = Array.from(label.replace(/\n/g, ' '))
      const count = Math.ceil(chars.length / capacity)
      while (chars.length) rows.push(chars.splice(0, count).join(''))
    }
  }
  return { rows, size }
}

function textBlock(ctx, item, area, ink, extent, fitted) {
  if (!item.label) return
  const { x, y, w, h } = area
  const { align = 'center' } = item
  const { rows, size } = fitted ?? fitText(ctx, item, area)
  if (fitted) ctx.font = font(size, item.bold)
  ctx.textAlign = align
  if (!extent) ctx.fillStyle = ink
  const anchor = align === 'left' ? x : align === 'right' ? x + w : x + w / 2
  rows.forEach((row, i) => {
    if (!row) return
    const baseline = y + h / 2 + (i - (rows.length - 1) / 2) * (size + 2)
    if (!extent) return ctx.fillText(row, anchor, baseline, w)
    // Ink metrics are relative to the same textAlign and middle baseline as
    // fillText. Its maxWidth compresses the horizontal metrics only.
    const m = ctx.measureText(row)
    const width = Math.min(w, m.width)
    const scale = m.width > w ? w / m.width : 1
    const {
      actualBoundingBoxLeft: l,
      actualBoundingBoxRight: r,
      actualBoundingBoxAscent: up,
      actualBoundingBoxDescent: down,
    } = m
    if ([l, r, up, down].every(Number.isFinite) && r + l > 0 && up + down > 0) {
      extent.include(anchor - l * scale, baseline - up, (l + r) * scale, up + down)
    } else if (row.trim() && width > 0) {
      const offset = align === 'left' ? 0 : align === 'right' ? width : width / 2
      extent.include(anchor - offset, baseline - size / 2, width, size)
    }
  })
}

function arrowhead(ctx, tip, next, size, extent) {
  const length = distance(tip, next)
  if (!length) return
  const k = Math.min(size, length) / length
  const dx = (next.x - tip.x) * k
  const dy = (next.y - tip.y) * k
  if (extent) {
    extent.include(tip.x + dx - dy * 0.46, tip.y + dy + dx * 0.46)
    extent.include(tip.x + dx + dy * 0.46, tip.y + dy - dx * 0.46)
    return
  }
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(tip.x + dx - dy * 0.46, tip.y + dy + dx * 0.46)
  ctx.lineTo(tip.x + dx * 0.78, tip.y + dy * 0.78)
  ctx.lineTo(tip.x + dx + dy * 0.46, tip.y + dy - dx * 0.46)
  ctx.closePath()
  ctx.fill()
}

function drawArrow(ctx, line, edge, color, highlight) {
  const points = pointsOf(line)
  const { weight = 2, dashed } = edge
  const a = points[0]
  const b = points.at(-1)
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  // Round each orthogonal turn without consuming a short stem or changing
  // the actual endpoints. One continuous path keeps dash phase across turns.
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]
    const p = points[i]
    const next = points[i + 1]
    const dx = Math.sign(p.x - prev.x)
    const dy = Math.sign(p.y - prev.y)
    const ux = Math.sign(next.x - p.x)
    const uy = Math.sign(next.y - p.y)
    const turn = dx * uy - dy * ux
    if (!turn) ctx.lineTo(p.x, p.y)
    else {
      const r = Math.min(5, distance(prev, p) / 3, distance(p, next) / 3)
      ctx.ellipse(
        p.x + (ux - dx) * r,
        p.y + (uy - dy) * r,
        r,
        r,
        0,
        Math.atan2(-uy, -ux),
        Math.atan2(dy, dx),
        turn < 0,
      )
    }
  }
  ctx.lineTo(b.x, b.y)
  if (highlight) {
    ctx.lineWidth = weight + 6
    ctx.strokeStyle = highlight + '44'
    ctx.stroke()
  }
  ctx.lineWidth = weight
  ctx.strokeStyle = ctx.fillStyle = color
  if (dashed) ctx.setLineDash([6 + weight, 4 + weight])
  ctx.stroke()
  if (dashed) ctx.setLineDash([])
  arrowheads(ctx, points, edge)
}

function arrowheads(ctx, points, { weight = 2, end = 'end' }, extent) {
  if (end === 'none') return
  const a = points[0]
  const b = points.at(-1)
  const size = Math.min(
    7 + weight * 1.7,
    points.length === 2 && end === 'both' ? distance(a, b) / 2 : Infinity,
  )
  arrowhead(ctx, b, points.at(-2), size, extent)
  if (end === 'both') arrowhead(ctx, a, points[1], size, extent)
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

// Place labels on an actual run of the route, not the diagonal between endpoints.
function labelArea(ctx, line, label, occupied) {
  const points = pointsOf(line)
  const segments = points
    .slice(1)
    .map((b, i) => ({ a: points[i], b, length: distance(points[i], b) }))
  segments.sort((a, b) => b.length - a.length)
  ctx.font = font(14, true)
  const desired = Math.max(...label.split('\n').map((s) => ctx.measureText(s).width)) + 14
  let area
  placement: for (const { a, b } of segments) {
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
    const max = horizontal ? clamp(Math.abs(b.x - a.x) - 28, 54, 190) : 158
    const w = clamp(desired, 24, max)
    const h = Math.min(4, wrap(ctx, label, w - 12).length) * 16 + 6
    const short = horizontal ? Math.abs(b.x - a.x) < w + 24 : Math.abs(b.y - a.y) < h + 24
    const offsets = short ? [-1, 1] : [0, -1, 1]
    for (const side of offsets) {
      const dx = horizontal ? 0 : side * (w / 2 + 4)
      const dy = horizontal ? side * (h / 2 + 4) : 0
      const x = clamp((a.x + b.x - w) / 2 + dx, 1, WIDTH - w - 1)
      const y = clamp((a.y + b.y - h) / 2 + dy, 1, HEIGHT - h - 1)
      const candidate = { x, y, w, h }
      area ??= candidate
      if (!occupied.some((box) => overlaps(box, candidate))) {
        area = candidate
        break placement
      }
    }
  }
  occupied.push(area)
  return area
}

function edgeLabel(ctx, line, label, palette, active, occupied, extent) {
  const area = labelArea(ctx, line, label, occupied)
  const { x, y, w, h } = area
  if (extent) extent.include(x, y, w, h, 0.5)
  // Leave a gap in the connector without painting a label background.
  else ctx.clearRect?.(x, y, w, h)
  textBlock(
    ctx,
    { label, fontSize: 14, bold: true },
    { x: x + 6, y: y + 3, w: w - 12, h: h - 6 },
    active ? palette.focus : palette.ink,
    extent,
  )
  return area
}

// Measure both layouts once. A changing width must not re-wrap a word on
// every frame, nor should two different line breaks be visible at once.
function shapeTransition(ctx, from, to) {
  const morph = { from, trace: outlineTween(from, to) }
  if (!from.label || from.label !== to.label) return morph
  const a = textArea(from)
  const b = textArea(to)
  const first = fitText(ctx, from, a)
  const last = fitText(ctx, to, b)
  const sameRows =
    first.rows.length === last.rows.length && first.rows.every((row, i) => row === last.rows[i])
  morph.label = (progress, ink) => {
    if (!sameRows) {
      const blend = Math.min(1, Math.max(0, (progress - 0.35) / 0.3))
      ctx.globalAlpha = 1 - blend
      if (blend < 1) textBlock(ctx, from, a, ink, null, first)
      ctx.globalAlpha = blend
      if (blend > 0) textBlock(ctx, to, b, ink, null, last)
      ctx.globalAlpha = 1
      return
    }
    const mix = (x, y) => x + (y - x) * progress
    const area = { x: mix(a.x, b.x), y: mix(a.y, b.y), w: mix(a.w, b.w), h: mix(a.h, b.h) }
    textBlock(ctx, to, area, ink, null, { rows: last.rows, size: mix(first.size, last.size) })
  }
  return morph
}

// A retained shape translates in local coordinates. Reflow only when its
// dimensions, text or styling change, even during a multi-shape drag.
export function nodePainter(node, dark) {
  const local = { ...node, x: 0, y: 0 }
  let fitted
  return (ctx) => {
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.textBaseline = 'middle'
    if (local.label) fitted ??= fitText(ctx, local, textArea(local))
    drawNode(ctx, local, dark, dark ? night : paper, false, null, 1, fitted)
  }
}

function drawNode(ctx, node, dark, palette, legacy, morph, progress, fitted) {
  const fallback = node.type === 'ellipse' ? 'teal' : node.type === 'note' ? 'amber' : 'blue'
  const theme = colorTheme(node.color ?? fallback, dark)
  if (morph || node.type !== 'text') {
    if (morph) {
      morph.trace(ctx, progress)
      if (morph.from.type === 'text') ctx.globalAlpha = progress
      else if (node.type === 'text') ctx.globalAlpha = 1 - progress
    } else outline(ctx, node, legacy)
    if (node.color) {
      ctx.fillStyle = theme.fill
      ctx.fill()
    }
    ctx.strokeStyle = node.strokeColor ? colorTheme(node.strokeColor, dark).stroke : theme.stroke
    ctx.lineWidth = nodeStroke
    ctx.stroke()
    if (morph) {
      ctx.save?.()
      ctx.clip?.()
      ctx.globalAlpha = Math.abs(1 - progress * 2)
      details(ctx, progress < 0.5 ? morph.from : node)
      ctx.restore?.()
      ctx.globalAlpha = 1
    } else details(ctx, node)
  }
  const white = node.color === 'white' && node.type !== 'text'
  const ink = node.textColor
    ? colorTheme(node.textColor, dark && !white).ink
    : white
      ? paper.ink
      : palette.ink
  if (morph?.label) morph.label(progress, ink)
  else textBlock(ctx, legacy ? { ...node, bold: true } : node, textArea(node), ink, null, fitted)
}

function preview(model, link) {
  const source = model.nodes.find((n) => n.id === link.from)
  const target = model.nodes.find((n) => n.id === link.to)
  if (!source) return null
  if (target) {
    const reverse = model.edges.some(
      (e) => e.id !== link.replacing && e.from === target.id && e.to === source.id,
    )
    const line = connectionLine(source, target, link, reverse, model.nodes)
    if (line) return line
  }
  const port = link.fromPort ?? portToward(source, link.point)
  const a = portPoint(source, port, link.fromAt)
  const b = link.point
  if (link.route === 'straight' || a.x === b.x || a.y === b.y) return { a, b }
  const bend = port === 'e' || port === 'w' ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
  return { a, b, points: [a, bend, b] }
}

function corners({ x, y, w, h }) {
  return [
    { handle: 'nw', x, y },
    { handle: 'ne', x: x + w, y },
    { handle: 'se', x: x + w, y: y + h },
    { handle: 'sw', x, y: y + h },
  ]
}

// Match the document map's 12 CSS pixel ports with a larger grab area.
// Cap their world size so the middle of small shapes remains draggable.
const unitAt = (scale) => Math.min(1.6, 1 / (scale > 0 ? scale : 1))

// Return the direction of travel, perpendicular to the visible run. The first
// and last runs are movable too, including both legs of a single L.
function segmentAxis(a, b) {
  const dx = Math.abs(b.x - a.x)
  const dy = Math.abs(b.y - a.y)
  if (dy < 1e-6 && dx >= 1e-6) return 'y'
  if (dx < 1e-6 && dy >= 1e-6) return 'x'
  return null
}

function drawSegmentGrips(ctx, line, lines, occupied, palette, unit) {
  const points = pointsOf(line)
  const blocked = [...occupied]
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const axis = segmentAxis(a, b)
    const length = distance(a, b)
    if (!axis || length < 34 * unit) continue
    const horizontal = axis === 'y'
    const w = (horizontal ? 18 : 10) * unit
    const h = (horizontal ? 10 : 18) * unit
    // Offset the handle along the same run if a label or crossing occupies
    // its midpoint. Omit it on crowded runs without disabling the drag.
    for (const t of [0.5, 0.28, 0.72, 0.16, 0.84]) {
      if (Math.min(t, 1 - t) * length < 16 * unit) break
      const x = a.x + (b.x - a.x) * t
      const y = a.y + (b.y - a.y) * t
      const center = { x, y }
      if (Math.min(distance(center, line.a), distance(center, line.b)) < 21 * unit) continue
      const box = {
        x: x - w / 2 - 2 * unit,
        y: y - h / 2 - 2 * unit,
        w: w + 4 * unit,
        h: h + 4 * unit,
      }
      if (box.x < 0 || box.y < 0 || box.x + box.w > WIDTH || box.y + box.h > HEIGHT) continue
      if (blocked.some((area) => overlaps(area, box))) continue
      const crossing = lines.some((other) => {
        if (!other) return false
        return pointsOf(other).some((p, j, path) => {
          if (!j || (other === line && j === i + 1)) return false
          return segmentDistance(path[j - 1], p, x, y) < 12 * unit
        })
      })
      if (crossing) continue
      blocked.push(box)
      ctx.beginPath()
      roundedRect(ctx, x - w / 2, y - h / 2, w, h, 4 * unit)
      ctx.fillStyle = palette.background
      ctx.fill()
      ctx.strokeStyle = palette.focus
      ctx.lineWidth = 1.5 * unit
      ctx.stroke()
      ctx.beginPath()
      for (const offset of [-1.5 * unit, 1.5 * unit]) {
        if (horizontal) {
          ctx.moveTo(x - 4 * unit, y + offset)
          ctx.lineTo(x + 4 * unit, y + offset)
        } else {
          ctx.moveTo(x + offset, y - 4 * unit)
          ctx.lineTo(x + offset, y + 4 * unit)
        }
      }
      ctx.stroke()
      break
    }
  }
}

function drawControls(ctx, node, options, palette, legacy, morph, progress) {
  const { link, selected, scale } = options
  const unit = unitAt(scale)
  const active = node.id === selected
  const target = node.id === link?.to
  const accent = target ? palette.target : palette.focus
  if (morph) morph.trace(ctx, progress)
  else outline(ctx, node, legacy)
  ctx.strokeStyle = accent
  ctx.lineWidth = (target ? 4 : 2) * unit
  ctx.stroke()
  if (active && !link) {
    if (!legacy) {
      ctx.lineWidth = unit
      ctx.setLineDash([4 * unit, 3 * unit])
      ctx.strokeRect(node.x, node.y, node.w, node.h)
      ctx.setLineDash([])
    }
    for (const { x, y, handle } of corners(node)) {
      if (legacy && handle !== 'se') continue
      const radius = legacy ? 6 : 5 * unit
      ctx.fillStyle = palette.background
      ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
      ctx.lineWidth = 2 * unit
      ctx.strokeRect(x - radius, y - radius, 2 * radius, 2 * radius)
    }
  }
  if (legacy) return
  const indicator = link
    ? target
      ? { port: link.toPort, at: link.toAt }
      : { port: link.fromPort, at: link.fromAt }
    : options.freePort?.id === node.id
      ? options.freePort
      : null
  for (const port of PORTS) {
    const on = indicator?.port === port
    const point = portPoint(node, port, on ? indicator.at : undefined)
    if (morph) {
      const start = portPoint(morph.from, port)
      point.x = start.x + (point.x - start.x) * progress
      point.y = start.y + (point.y - start.y) * progress
    }
    const { x, y } = point
    const r = (on ? 7 : 5) * unit
    ctx.beginPath()
    ctx.ellipse(x, y, r, r, 0, 0, 2 * Math.PI)
    ctx.fillStyle = on ? accent : palette.background
    ctx.fill()
    ctx.strokeStyle = on ? palette.background : accent
    ctx.lineWidth = 2 * unit
    ctx.stroke()
  }
}

export function drawDiagram(canvas, model, options = {}) {
  const { layer, moving, previous, fromShape, selected, guides } = options
  const dark = model.background !== 'white' && options.dark
  const palette = dark ? night : paper
  const scene = options.scene
  const cached = scene?.background(model, options, dark)
  const lines = cached?.lines ?? linesOf(model)
  const paint = (transition) => {
    const layout = cached ?? render(canvas, model, options, page, lines, true, transition)
    if (!layout) return null
    layout.edges = model.edges
    if (scene) {
      const painted = scene.paint({
        model,
        options,
        dark,
        layout,
        transition,
        focus: palette.focus,
        tools: (ctx) => drawTools(ctx, model, options, palette, layout, transition),
      })
      if (!painted) {
        // A failed optional layer must never leave the board without its shapes.
        render(canvas, model, { ...options, scene: null }, page, lines, true, transition)
      }
    }
    return layout
  }
  if (
    !layer ||
    (!moving && !fromShape) ||
    typeof requestAnimationFrame !== 'function' ||
    prefersReducedMotion()
  )
    return paint()
  if (options.dragOrigin && guides) dragElbows(model, options.dragOrigin, guides, lines)
  const target = fromShape && model.nodes.find((node) => node.id === selected)
  const tweens = elbowTweens(model, target?.id ?? moving, previous, lines, Boolean(target))
  const context = layer.getContext('2d')
  if ((!target && !tweens.size) || !context?.clearRect) return paint()
  const morph = target && shapeTransition(context, fromShape, target)
  const controls = tweens.size
    ? model.nodes.find((node) => node.id === moving && node.id === selected)
    : null
  const layout = paint({ tweens, target, controls })
  if (!layout) return null
  const cutouts = tweens.size ? layout.labels.filter(Boolean) : []
  layout.preview = [...lines]
  const paintFrame = (ctx, progress) => {
    ctx.setTransform(layer.width / WIDTH, 0, 0, layer.height / HEIGHT, 0, 0)
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.textBaseline = 'middle'
    for (const [i, tween] of tweens) {
      const edge = model.edges[i]
      const color = edge.color ? colorTheme(edge.color, dark).stroke : palette.line
      layout.preview[i] = tween(progress)
      drawArrow(ctx, layout.preview[i], edge, color)
    }
    for (const box of cutouts) ctx.clearRect(box.x, box.y, box.w, box.h)
    if (morph) {
      drawNode(ctx, target, dark, palette, false, morph, progress)
      drawControls(ctx, target, options, palette, false, morph, progress)
    }
    // Preserve the normal stacking order where the moving shafts meet grips.
    if (controls) drawControls(ctx, controls, options, palette, false)
  }
  const cancel = animateLayer(layer, morph ? 310 : 180, paintFrame, () => {
    layout.preview = null
    if (layout.afterMotion) layout.afterMotion()
    else paint()
  })
  layout.stop = () => {
    cancel()
    layout.preview = null
  }
  return layout
}

let gridDots
function paintGrid(ctx) {
  // One immutable path replaces thousands of individual drawing calls during
  // a live reroute. Keep fillRect for contexts without Path2D support.
  if (gridDots) return ctx.fill(gridDots)
  const dots = typeof Path2D === 'function' ? new Path2D() : null
  for (let x = GRID; x < WIDTH; x += GRID)
    for (let y = GRID; y < HEIGHT; y += GRID) {
      const radius = x % (GRID * 5) || y % (GRID * 5) ? 0.5 : 1
      if (dots) dots.rect(x - radius, y - radius, radius * 2, radius * 2)
      else ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
  if (dots) {
    gridDots = dots
    ctx.fill(dots)
  }
}

function paintBackground(ctx, view, palette, grid) {
  // Keep grid dots behind colored shapes and visible through unfilled ones.
  const fill = ctx.fillStyle
  ctx.globalCompositeOperation = 'destination-over'
  if (grid) {
    ctx.fillStyle = palette.grid
    paintGrid(ctx)
  }
  ctx.fillStyle = palette.background
  ctx.fillRect(view.x, view.y, view.width, view.height)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = fill
}

function render(canvas, model, options, view, lines, editor = false, transition) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const { grid, selected, hovered, link } = options
  const dark = model.background !== 'white' && options.dark
  const legacy = model.v === 1
  const palette = dark ? night : paper
  const sx = canvas.width / view.width
  const sy = canvas.height / view.height
  ctx.setTransform(sx, 0, 0, sy, -view.x * sx || 0, -view.y * sy || 0)
  if (editor) ctx.clearRect?.(view.x, view.y, view.width, view.height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.textBaseline = 'middle'
  const active = (edge) => edge.id === selected || edge.id === hovered
  lines.forEach((line, i) => {
    if (!line) return
    const edge = model.edges[i]
    if (link?.replacing === edge.id || transition?.tweens.has(i)) return
    const color = edge.color ? colorTheme(edge.color, dark).stroke : palette.line
    drawArrow(ctx, line, edge, color, active(edge) ? palette.focus : null)
  })
  const occupied = [...model.nodes]
  const labels = lines.map((line, i) => {
    const edge = model.edges[i]
    return line && edge.label && link?.replacing !== edge.id
      ? edgeLabel(ctx, line, edge.label, palette, active(edge), occupied)
      : null
  })
  const layout = { lines, labels }
  if (!options.scene) {
    for (const node of model.nodes)
      if (node !== transition?.target) drawNode(ctx, node, dark, palette, legacy)
    if (editor) drawTools(ctx, model, options, palette, layout, transition)
  }
  if (editor) paintBackground(ctx, view, palette, grid)
  return layout
}

// The native and retained layers share the same port, label and grip geometry.
function drawTools(ctx, model, options, palette, { lines, labels }, transition) {
  const { selected, hovered, link, guides, group, bounds } = options
  const legacy = model.v === 1
  const unit = unitAt(options.scale)
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.textBaseline = 'middle'
  if (link) {
    const line = preview(model, link)
    if (line) {
      const temporary = link.reverse ? { points: [...pointsOf(line)].reverse() } : line
      drawArrow(
        ctx,
        temporary,
        { dashed: true, weight: 2.5, end: link.end },
        link.to ? palette.target : palette.focus,
      )
    }
  }
  for (const node of model.nodes) {
    if (node === transition?.target || node === transition?.controls) continue
    if (group?.has(node.id) && node.id !== selected && node.id !== hovered) {
      outline(ctx, node, legacy)
      ctx.lineWidth = 2 * unit
      ctx.strokeStyle = palette.focus
      ctx.stroke()
    }
    if (
      link
        ? node.id === link.from || node.id === link.to
        : node.id === selected || node.id === hovered
    )
      drawControls(ctx, node, options, palette, legacy)
  }
  if (!legacy && !link && selected != null) {
    const edgeIndex = model.edges.findIndex((e) => e.id === selected)
    const line = lines[edgeIndex]
    if (line) {
      if (model.edges[edgeIndex].route !== 'straight') {
        const occupied = [...model.nodes, ...labels.filter(Boolean)]
        drawSegmentGrips(ctx, line, lines, occupied, palette, unit)
      }
      const radius = 5 * unit
      for (const p of [line.a, line.b]) {
        ctx.beginPath()
        ctx.ellipse(p.x, p.y, radius, radius, 0, 0, Math.PI * 2)
        ctx.fillStyle = palette.focus
        ctx.fill()
        ctx.lineWidth = 1.5 * unit
        ctx.strokeStyle = palette.background
        ctx.stroke()
      }
    }
  }
  if (guides) {
    const nodes = group ? [...model.nodes.filter((n) => !group.has(n.id)), bounds] : model.nodes
    drawGuides(ctx, nodes, bounds ?? guides, palette, unit, labels)
  }
}

export function nodeAt(model, x, y, excludeId) {
  return (
    model.nodes.findLast(
      (node) => node.id !== excludeId && containsNode(node, x, y, model.v === 1),
    ) ?? null
  )
}

function segmentDistance(a, b, x, y) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length2 = dx * dx + dy * dy
  const t = length2 ? clamp(((x - a.x) * dx + (y - a.y) * dy) / length2, 0, 1) : 0
  return Math.hypot(x - a.x - dx * t, y - a.y - dy * t)
}

export function hitItem(model, selected, layout, x, y, { hovered, scale } = {}) {
  const unit = unitAt(scale)
  const active = model.nodes.find((n) => n.id === selected)
  if (model.v === 2 && selected != null && !active) {
    const line = layout?.lines?.[model.edges.findIndex((e) => e.id === selected)]
    if (line) {
      const a = Math.hypot(x - line.a.x, y - line.a.y)
      const b = Math.hypot(x - line.b.x, y - line.b.y)
      if (Math.min(a, b) <= 10 * unit) return { id: selected, endpoint: a < b ? 'from' : 'to' }
    }
  }
  if (model.v === 1) {
    if (
      active &&
      Math.abs(x - active.x - active.w) <= 14 &&
      Math.abs(y - active.y - active.h) <= 14
    )
      return { id: selected, resize: true }
  } else {
    let hit = null
    let nearest = Infinity
    for (const node of model.nodes) {
      if (node !== active && node.id !== hovered) continue
      if (node === active) {
        for (const corner of corners(node)) {
          const delta = Math.hypot(x - corner.x, y - corner.y)
          if (delta <= 11 * unit && delta <= nearest) {
            nearest = delta
            hit = { id: node.id, resize: true, handle: corner.handle }
          }
        }
      }
      for (const port of PORTS) {
        const point = portPoint(node, port)
        const delta = Math.hypot(x - point.x, y - point.y)
        if (delta <= 12 * unit && delta <= nearest) {
          nearest = delta
          hit = { id: node.id, port }
        }
      }
    }
    if (hit) return hit
    for (let i = model.nodes.length - 1; i >= 0; i--) {
      const shape = model.nodes[i]
      if (shape !== active && shape.id !== hovered) continue
      const p = nearestOutline(shape, x, y)
      if (p.distance <= 4 * unit) return { id: shape.id, port: p.port, at: p.at }
    }
  }
  const node = nodeAt(model, x, y)
  if (node) return { id: node.id }
  const index = layout?.labels?.findLastIndex(
    (r) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h,
  )
  if (index >= 0) return { id: model.edges[index].id }
  let best = null
  let nearest = Infinity
  const hitLines = layout?.preview ?? layout?.lines
  hitLines?.forEach((line, i) => {
    if (!line) return
    const edge = model.edges[i]
    const points = pointsOf(line)
    const tolerance = model.v === 1 ? 9 : 6 * unit + (edge.weight ?? 2) / 2
    for (let j = 1; j < points.length; j++) {
      const delta = segmentDistance(points[j - 1], points[j], x, y)
      if (delta > tolerance || delta > nearest) continue
      if (delta === nearest && best?.id === selected && edge.id !== selected) continue
      const axis =
        model.v === 2 && edge.route !== 'straight' ? segmentAxis(points[j - 1], points[j]) : null
      nearest = delta
      best = axis ? { id: edge.id, segment: j - 1, axis } : { id: edge.id }
    }
  })
  return best
}

function measureContent(ctx, model, lines) {
  const extent = contentExtent()
  const occupied = [...model.nodes]
  ctx.textBaseline = 'middle'
  for (const node of model.nodes) {
    const { x, y, w, h, type } = node
    if (type === 'circle') {
      const d = Math.min(w, h)
      extent.include(x + (w - d) / 2, y + (h - d) / 2, d, d, nodeStroke / 2)
    } else if (type !== 'text') extent.include(x, y, w, h, nodeStroke / 2)
    textBlock(
      ctx,
      model.v === 1 ? { ...node, bold: true } : node,
      textArea(node),
      paper.ink,
      extent,
    )
  }
  lines.forEach((line, i) => {
    if (!line) return
    const edge = model.edges[i]
    const points = pointsOf(line)
    for (const p of points) extent.include(p.x, p.y, 0, 0, (edge.weight ?? 2) / 2)
    arrowheads(ctx, points, edge, extent)
    if (edge.label) edgeLabel(ctx, line, edge.label, paper, false, occupied, extent)
  })
  return extent.padded()
}

// Reuse a tiny text measurement surface. No editor bitmap, zoom or selection
// participates in the natural dimensions returned to the width control.
let measureCanvas
export function diagramBounds(model) {
  if (!model?.nodes?.length) return { x: 0, y: 0, width: 0, height: 0 }
  if (!measureCanvas && typeof document !== 'undefined') {
    measureCanvas = document.createElement('canvas')
    measureCanvas.width = measureCanvas.height = 1
  }
  const ctx = measureCanvas?.getContext('2d') ?? {
    measureText(text) {
      const size = parseFloat(this.font.split(' ')[1]) || 16
      return { width: Array.from(text).length * size * 0.55 }
    },
  }
  return measureContent(ctx, model, linesOf(model))
}

// Only inspect pixels on export. Some fonts paint accents or emoji slightly
// outside TextMetrics. Keep all geometric extents even for faint or dashed lines.
function includePaintedInk(ctx, view) {
  if (!ctx.getImageData) return view
  const w = view.width * pngScale
  const h = view.height * pngScale
  let pixels
  try {
    pixels = ctx.getImageData(0, 0, w, h).data
  } catch {
    // A browser can restrict readback without disabling canvas drawing.
    return view
  }
  const margin = padding * pngScale
  let left = margin,
    top = margin,
    right = w - margin,
    bottom = h - margin
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Read alpha before any optional background, including white ink.
      if (x === margin && y >= margin && y < h - margin) x = w - margin
      const i = (y * w + x) * 4
      if (!pixels[i + 3]) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + 1)
      bottom = Math.max(bottom, y + 1)
    }
  }
  if (left === margin && top === margin && right === w - margin && bottom === h - margin)
    return view
  const extent = contentExtent()
  extent.include(
    view.x + left / pngScale,
    view.y + top / pngScale,
    (right - left) / pngScale,
    (bottom - top) / pngScale,
  )
  return extent.padded()
}

function croppedCanvas(model, dark) {
  if (!validDiagram(model) || !model.nodes.length) throw new Error('Invalid diagram')
  const lines = linesOf(model)
  if (lines.includes(null)) throw new Error('Invalid diagram')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const view = measureContent(ctx, model, lines)
  if (!view.width || !view.height) throw new Error('Empty diagram')
  const paint = (bounds) => {
    canvas.width = bounds.width * pngScale
    canvas.height = bounds.height * pngScale
    render(canvas, model, { dark }, bounds, lines)
  }
  paint(view)
  const expanded = includePaintedInk(ctx, view)
  if (expanded !== view) paint(expanded)
  if (model.background === 'white') paintBackground(ctx, expanded, paper, false)
  return canvas
}

export function diagramPreviewUrl(model, dark = false) {
  return croppedCanvas(model, dark).toDataURL('image/png')
}

export async function diagramPng(model) {
  const canvas = croppedCanvas(model, false)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob?.size || blob.type !== 'image/png') throw new Error('PNG unavailable')
  return new File([blob], 'diagram.png', { type: 'image/png' })
}
