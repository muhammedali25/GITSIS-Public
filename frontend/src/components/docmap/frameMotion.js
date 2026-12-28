import { createTimeline, stagger } from 'animejs'
import { NODE_H, NODE_W, bezier } from './engine/geometry.js'
import { arrowTransform } from './mapMath.js'

const halfW = NODE_W / 2
const halfH = NODE_H / 2
const mix = (a, b, t) => a + (b - a) * t
const smooth = (time, start, end) => {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

// Anime owns the stagger and easing. Seek a single paused timeline so the HTML
// cards and SVG ports always consume the same sample, including on reversal.
function deckTimeline(nodes, stage) {
  const spread = Math.min(120, (nodes.length - 1) * 75)
  const delay = spread ? stagger([0, spread]) : 0
  const landing = 540 + spread
  return createTimeline({ autoplay: false, defaults: { ease: 'inOutSine' } })
    .add(stage, { caption: 0, duration: 140 }, 0)
    .add(stage, { outline: 0, duration: 340 }, 80)
    .add(stage, { gather: 1, duration: landing - 40 }, 40)
    .add(
      nodes,
      {
        lift: [
          { to: 1, duration: 200 },
          { to: 0, duration: 340 },
        ],
        delay,
      },
      0,
    )
    .add(nodes, { phase: 1, duration: 500, delay }, 40)
    .add(stage, { cover: 1, duration: 150 }, landing - 90)
    .add(stage, { seat: 1, duration: 180, ease: 'outCubic' }, landing - 80)
}

// Lift before travelling and land without changing the underlying map coordinates.
// The same pose transforms the card and both the port and tangent of each curve.
export function cardPose(start, at, rank, phase, lift = 0) {
  return {
    x: mix(start.x, at.x, phase) + lift * (rank - 0.5) * 32,
    y: mix(start.y, at.y, phase) - lift * (16 + rank * 24),
    angle: (rank - 0.42) * 0.18 * lift,
    scale: 1 + lift * 0.035,
    phase,
  }
}

// Move along the perimeter when a folded path uses another side. A straight
// lerp between two ports would pull the end through the interior of the card.
function portTrack(start, end, p, c, q, d) {
  const x = p.x - start.x - halfW
  const y = p.y - start.y - halfH
  const u = q ? q.x - end.x - halfW : x
  const v = q ? q.y - end.y - halfH : y
  const turn = Math.atan2(y / halfH, x / halfW)
  const delta = Math.atan2(v / halfH, u / halfW) - turn
  const arc = Math.atan2(Math.sin(delta), Math.cos(delta))
  const nx = c.x - p.x
  const ny = c.y - p.y
  const normal = Math.atan2(ny, nx)
  const change = q ? Math.atan2(d.y - q.y, d.x - q.x) - normal : 0
  const bend =
    Math.abs(change) === Math.PI
      ? Math.sign(arc) * Math.PI
      : Math.atan2(Math.sin(change), Math.cos(change))
  const length = Math.hypot(nx, ny)
  const finalLength = q ? Math.hypot(d.x - q.x, d.y - q.y) : 0
  return (pose, progress) => {
    const t = pose?.phase ?? progress
    const angle = turn + arc * t
    const a = Math.cos(angle)
    const b = Math.sin(angle)
    const radius = 1 / Math.max(Math.abs(a), Math.abs(b))
    // Follow the 12px corner radius instead of letting the port float past it.
    const dx = a * halfW * radius
    const dy = b * halfH * radius
    const cornerX = Math.max(0, Math.abs(dx) - halfW + 12)
    const cornerY = Math.max(0, Math.abs(dy) - halfH + 12)
    const inset = 1 - 12 / Math.max(12, Math.hypot(cornerX, cornerY))
    const px = dx - Math.sign(dx) * cornerX * inset
    const py = dy - Math.sign(dy) * cornerY * inset
    const rotation = pose?.angle ?? 0
    const scale = pose?.scale ?? 1
    const cos = Math.cos(rotation) * scale
    const sin = Math.sin(rotation) * scale
    const point = {
      x: (pose?.x ?? mix(start.x, end.x, t)) + halfW + px * cos - py * sin,
      y: (pose?.y ?? mix(start.y, end.y, t)) + halfH + px * sin + py * cos,
    }
    const heading = normal + bend * t + rotation
    const reach = mix(length, finalLength, t) * scale
    const control = {
      x: point.x + Math.cos(heading) * reach,
      y: point.y + Math.sin(heading) * reach,
    }
    return { point, control }
  }
}

export function routeTrack({ open, end, a, b }) {
  const { ep } = open
  const source = portTrack(open.a, a, ep.from, ep.c1, end?.from, end?.c1)
  const target = portTrack(open.b, b, ep.to, ep.c2, end?.to, end?.c2)
  return (from, to, progress) => {
    const left = source(from, progress)
    const right = target(to, progress)
    return {
      ...bezier(left.point, left.control, right.control, right.point),
      from: left.point,
      to: right.point,
    }
  }
}

function edgeTrack(el, route) {
  const paths = Array.from(el.querySelectorAll('path')).filter(
    (path) => path.getAttribute('d') === route.open.ep.d,
  )
  const arrow = el.querySelector('.dm-edge-arrow')
  const labels = el.querySelector('.dm-edge-labels')
  const curve = routeTrack(route)
  const initial = route.open.ep
  const opacity = route.end ? null : Number(getComputedStyle(el).opacity || 1)
  // The bright core is drawn via <use> above the labels, outside the edge's
  // opacity group. Its referenced group needs the same internal-link fade.
  const core = route.end ? null : el.querySelector('.dm-impact-energy defs > g')
  let lastOpacity
  let last
  return {
    paint(poses, progress) {
      const from = poses.get(route.from)
      const to = poses.get(route.to)
      const ep = curve(from, to, progress)
      for (const path of paths) path.setAttribute('d', ep.d)
      arrow.setAttribute('transform', arrowTransform(ep))
      labels.setAttribute(
        'transform',
        `translate(${ep.mid.x - initial.mid.x} ${ep.mid.y - initial.mid.y})`,
      )
      // Only internal ink is absorbed by the stack, as the two sheets meet.
      if (!route.end) {
        const together = Math.min(from?.phase ?? progress, to?.phase ?? progress)
        const alpha = opacity * (1 - smooth(together, 0.65, 0.98))
        if (!last) el.style.transition = 'none'
        if (alpha !== lastOpacity) {
          el.style.opacity = alpha
          if (core) core.style.opacity = alpha
          labels.style.opacity = alpha
          lastOpacity = alpha
        }
      }
      last = ep
    },
    reset() {
      // A data refresh may already have committed a different route.
      for (const path of paths)
        if (path.getAttribute('d') === last?.d) path.setAttribute('d', initial.d)
      if (last && arrow.getAttribute('transform') === arrowTransform(last))
        arrow.setAttribute('transform', arrowTransform(initial))
      labels.removeAttribute('transform')
      if (!route.end) {
        core?.style.removeProperty('opacity')
        labels.style.removeProperty('opacity')
        el.style.removeProperty('opacity')
        el.style.removeProperty('transition')
      }
    },
  }
}

// Read the DOM once. No layout measurements, routing searches or React
// renders are needed on animation frames.
export function frameTracks(root, group, previewFold) {
  const canvas = root?.closest('.dm-canvas')
  // Match the map's instant auto-layout on dense canvases, before any route searches.
  if (!canvas || canvas.hasAttribute('data-dense') || !root.getBoundingClientRect().width) {
    return null
  }
  const nodes = []
  const members = new Map([...group.members].map(([id, point]) => [String(id), { id, point }]))
  for (const el of root.parentElement.children) {
    const member = members.get(el.dataset.nodeId)
    if (member) {
      const { x, y } = member.point
      const distance = Math.hypot(group.at.x - x, group.at.y - y)
      nodes.push({ el, ...member, distance, phase: 0, lift: 0 })
    }
  }
  if (!nodes.length || nodes.length !== members.size) return null
  // The nearest sheet clears the corner first. Keep DOM and keyboard order intact.
  nodes.sort((a, b) => a.distance - b.distance)
  const { cover, routes } = previewFold(group)
  const edges = []
  for (const el of canvas.getElementsByClassName('dm-edge')) {
    const route = routes.get(el.dataset.edgeId)
    if (route) edges.push(edgeTrack(el, route))
  }
  const frame = Array.from(canvas.getElementsByClassName('dm-frame')).find(
    (el) => el.dataset.annId === String(group.frame.id),
  )
  const poses = new Map()
  const { w, h } = group.frame
  const stage = { gather: 0, outline: 1, caption: 1, cover: 0, seat: 0 }
  const timeline = deckTimeline(nodes, stage)
  for (const [i, node] of nodes.entries()) {
    node.rank = nodes.length === 1 ? 0.5 : i / (nodes.length - 1)
    node.el.dataset.folding = ''
    node.el.style.setProperty('--dm-order', i)
  }
  root.style.setProperty('--dm-order', nodes.length)
  if (frame) frame.dataset.folding = ''
  return {
    cover,
    duration: timeline.duration,
    paint(time) {
      const landed = stage.gather === 1
      timeline.seek(time, true)
      root.style.setProperty('--dm-cover', stage.cover)
      root.style.setProperty('--dm-seat', stage.seat)
      // While only the cover settles, leave the paths and card transforms untouched.
      if (landed && stage.gather === 1) return
      for (const { el, id, point, rank, phase, lift } of nodes) {
        const pose = cardPose(point, group.at, rank, phase, lift)
        poses.set(id, pose)
        el.style.setProperty(
          '--dm-flight',
          `translate(${pose.x}px, ${pose.y}px) rotate(${pose.angle}rad) scale(${pose.scale})`,
        )
        el.style.setProperty('--dm-lift', lift)
      }
      for (const edge of edges) edge.paint(poses, stage.gather)
      if (frame) {
        const sx = mix(1, NODE_W / w, stage.gather)
        const sy = mix(1, NODE_H / h, stage.gather)
        frame.style.setProperty('--dm-flight', `var(--dm-at) scale(${sx}, ${sy})`)
        frame.style.opacity = stage.outline
        frame.style.setProperty('--dm-caption', stage.caption)
      }
    },
    reset() {
      timeline.cancel()
      for (const { el } of nodes) {
        delete el.dataset.folding
        el.style.removeProperty('--dm-order')
        el.style.removeProperty('--dm-flight')
        el.style.removeProperty('--dm-lift')
      }
      for (const edge of edges) edge.reset()
      if (frame) {
        delete frame.dataset.folding
        frame.style.removeProperty('--dm-flight')
        frame.style.removeProperty('--dm-caption')
        frame.style.removeProperty('opacity')
      }
      root.style.removeProperty('--dm-order')
      root.style.removeProperty('--dm-cover')
      root.style.removeProperty('--dm-seat')
    },
  }
}
