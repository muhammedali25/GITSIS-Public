import { linesOf } from './diagramModel.js'

const MAX_STEPS = 24
const MAX_BRANCHES = 4

// Visit each source once, including components with no entry node. A back edge
// still plays, but does not enqueue another trip around the cycle.
export function planFlow(model, lines = linesOf(model)) {
  const outgoing = new Map()
  const incoming = new Set()
  function add(index, from, to, reverse) {
    const line = lines[index]
    if (!line) return
    const path = line.points ?? [line.a, line.b]
    const points = reverse ? [...path].reverse() : path
    const { id, label, weight = 2, end } = model.edges[index]
    const branch = { id, from, to, points, label, weight, both: end === 'both' }
    if (!outgoing.has(from)) outgoing.set(from, [])
    outgoing.get(from).push(branch)
    incoming.add(to)
  }
  model.edges.forEach(({ from, to, end }, index) => {
    if (end === 'none') return
    add(index, from, to, false)
    if (end === 'both') add(index, to, from, true)
  })
  const steps = []
  const order = model.nodes.map(({ id }) => id).filter((id) => outgoing.has(id))
  let wave = new Set(order.filter((id) => !incoming.has(id)))
  while (outgoing.size) {
    if (!wave.size) wave.add(order.find((id) => outgoing.has(id)) ?? outgoing.keys().next().value)
    const branches = []
    for (const id of wave) {
      branches.push(...(outgoing.get(id) || []))
      outgoing.delete(id)
    }
    // Opposite runs of the same connection must not hide each other.
    const next = new Set()
    let step = []
    for (const branch of branches) {
      const { from, to } = branch
      if (outgoing.has(to)) next.add(to)
      if (step.length === MAX_BRANCHES || step.some((b) => b.from === to && b.to === from))
        step = []
      if (!step.length) {
        if (steps.length === MAX_STEPS) return { steps, limited: true }
        steps.push(step)
      }
      step.push(branch)
    }
    wave = next
  }
  return { steps, limited: false }
}

// Match the editor's rounded turns and shortened end caps, also on the reverse run.
export function flowGeometry({ points, weight = 2, both }) {
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
  const tip = points.at(-1)
  const prev = points.at(-2)
  const stem = distance(prev, tip)
  const size = Math.min(7 + weight * 1.7, both && points.length === 2 ? stem / 2 : stem)
  let length = stem
  let path = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1]
    const p = points[i]
    const b = points[i + 1]
    const run = distance(a, p)
    length += run
    const dx = Math.sign(p.x - a.x)
    const dy = Math.sign(p.y - a.y)
    const ux = Math.sign(b.x - p.x)
    const uy = Math.sign(b.y - p.y)
    const turn = dx * uy - dy * ux
    if (!turn) {
      path += `L${p.x} ${p.y}`
      continue
    }
    const r = Math.min(5, run / 3, distance(p, b) / 3)
    length -= (2 - Math.PI / 2) * r
    path += `L${p.x - dx * r} ${p.y - dy * r}`
    path += `A${r} ${r} 0 0 ${turn > 0 ? 1 : 0} ${p.x + ux * r} ${p.y + uy * r}`
  }
  return {
    size,
    length,
    // End the broad stroke inside the head to keep the point sharp.
    shaft: length - size * 0.42,
    path: path + `L${tip.x} ${tip.y}`,
    head: `M0 0L${-size} ${-size * 0.46}L${-size * 0.78} 0L${-size} ${size * 0.46}Z`,
    rest: tipTransform(tip, prev),
  }
}

export function tipTransform(tip, before) {
  const angle = (Math.atan2(tip.y - before.y, tip.x - before.x) * 180) / Math.PI
  return `translate(${tip.x} ${tip.y}) rotate(${angle})`
}
