import { motionDuration, sure } from '../../../utils/motionTempo.js'
import { prefersReducedMotion } from '../../../utils/motion.js'

// Slide only intermediate lanes. The outside legs always meet the current
// ports. Switching sides, adding turns or crossing an obstacle uses the
// router's answer immediately, without trying to interpolate through a node.
function elbowStart(previous, next, nodes, edge) {
  if (!previous || !next || next.length < 4 || previous.length !== next.length) return
  const last = next.length - 1
  const start = [...next]
  let moved = false
  // The number of bends can stay the same when the router switches ports.
  // Every leg must still run along the same axis in the same direction.
  for (let i = 1; i <= last; i++) {
    const dx = next[i].x - next[i - 1].x
    const dy = next[i].y - next[i - 1].y
    const ox = previous[i].x - previous[i - 1].x
    const oy = previous[i].y - previous[i - 1].y
    if (dx * dy !== 0 || ox * oy !== 0 || dx * ox + dy * oy <= 0) return
  }
  for (let i = 1; i < last - 1; i++) {
    const a = next[i]
    const b = next[i + 1]
    const axis = a.x === b.x ? 'x' : 'y'
    const old = previous[i][axis]
    const delta = old - a[axis]
    if (!delta) continue
    // Bound the amount of lag on quick drags.
    const value = a[axis] + Math.max(-16, Math.min(16, delta))
    start[i] = { ...start[i], [axis]: value }
    start[i + 1] = { ...start[i + 1], [axis]: value }
    moved ||= Math.abs(delta) >= 0.5
  }
  if (!moved) return
  for (let i = 1; i <= last; i++) {
    const a = start[i - 1]
    const b = start[i]
    const c = next[i - 1]
    const d = next[i]
    if ((a.x - b.x) * (c.x - d.x) + (a.y - b.y) * (c.y - d.y) <= 0) return
    if ((i === 1 && edge.end === 'both') || (i === last && edge.end !== 'none')) {
      const head = Math.min(7 + (edge.weight ?? 2) * 1.7, Math.hypot(c.x - d.x, c.y - d.y))
      if (Math.hypot(a.x - b.x, a.y - b.y) < head) return
    }
    const left = Math.min(a.x, b.x, c.x, d.x)
    const top = Math.min(a.y, b.y, c.y, d.y)
    const right = Math.max(a.x, b.x, c.x, d.x)
    const bottom = Math.max(a.y, b.y, c.y, d.y)
    for (const node of nodes) {
      if ((i === 1 && node.id === edge.from) || (i === last && node.id === edge.to)) continue
      if (left < node.x + node.w && top < node.y + node.h && right > node.x && bottom > node.y)
        return
    }
  }
  return start
}

// Sinyal şemasında dikey sürükleme iki yatay kolun orta eksenini değiştirmez.
// Sürüklerken dirseği hareketli uca yaklaştır, bırakınca yönlendiricinin tam
// orta hattına dön. Yalnız bu kare için üretilen çizgiler değişir.
export function dragElbows(model, origin, node, lines) {
  for (const [i, edge] of model.edges.entries()) {
    if (edge.route === 'straight' || edge.bends) continue
    if (edge.from !== node.id && edge.to !== node.id) continue
    const points = lines[i]?.points
    if (points?.length !== 4) continue
    const [a, b, c, d] = points
    const axis = b.x === c.x ? 'x' : 'y'
    const cross = axis === 'x' ? 'y' : 'x'
    if ((a[axis] - b[axis]) * (d[axis] - c[axis]) >= 0) continue
    const travel = Math.min(Math.abs(origin[cross] - node[cross]), Math.abs(b[cross] - c[cross]))
    if (!travel) continue
    const stem = (edge.from === node.id ? a : d)[axis] - b[axis]
    const lane = b[axis] + Math.sign(stem) * Math.min(travel / 4, Math.abs(stem) / 3)
    const candidate = [a, { ...b, [axis]: lane }, { ...c, [axis]: lane }, d]
    const safe = elbowStart(candidate, points, model.nodes, edge)
    if (safe) lines[i] = { ...lines[i], points: safe }
  }
}

// Bir şekil daralırken bağlı okun ucu da aynı hızda ilerlesin. Güzergâhın
// topolojisi değiştiyse çapraz kestirme çizmek yerine yeni rotayı kullan.
function shapeStart(previous, next) {
  if (!previous || !next || previous.length !== next.length) return
  const last = next.length - 1
  const changed = (i) => previous[i].x !== next[i].x || previous[i].y !== next[i].y
  if (!changed(0) && !changed(last)) return
  if (last > 1) {
    for (let i = 1; i <= last; i++) {
      const oldX = previous[i].x - previous[i - 1].x
      const oldY = previous[i].y - previous[i - 1].y
      const newX = next[i].x - next[i - 1].x
      const newY = next[i].y - next[i - 1].y
      if (oldX * newX + oldY * newY <= 0) return
    }
  }
  return previous
}

export function elbowTweens(model, id, previous, lines, morphing = false) {
  const tweens = new Map()
  if (!id || !previous) return tweens
  for (const [i, edge] of model.edges.entries()) {
    if (edge.from !== id && edge.to !== id) continue
    if (!morphing && (edge.route === 'straight' || edge.bends)) continue
    const end = lines[i]?.points
    const start = morphing
      ? shapeStart(previous[i]?.points, end)
      : elbowStart(previous[i]?.points, end, model.nodes, edge)
    if (!start) continue
    tweens.set(i, (progress) => {
      const points = end.map((p, j) => ({
        x: start[j].x + (p.x - start[j].x) * progress,
        y: start[j].y + (p.y - start[j].y) * progress,
      }))
      return { ...lines[i], a: points[0], b: points.at(-1), points }
    })
  }
  return tweens
}

// Reuse a single transparent layer for transient ink. No layout or routing in
// the animation loop. The final frame always belongs to the normal renderer.
export function animateLayer(layer, duration, paint, finish) {
  const ctx = layer.getContext('2d')
  let frame
  const start = performance.now()
  function clear() {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, layer.width, layer.height)
  }
  function tick(now) {
    clear()
    const elapsed = Math.min(1, Math.max(0, (now - start) / sure(motionDuration(duration))))
    if (elapsed === 1 || prefersReducedMotion()) {
      frame = null
      finish()
      return
    }
    paint(ctx, 1 - (1 - elapsed) ** 3)
    frame = requestAnimationFrame(tick)
  }
  tick(start)
  return () => {
    if (frame != null) {
      cancelAnimationFrame(frame)
      frame = null
      clear()
    }
  }
}
