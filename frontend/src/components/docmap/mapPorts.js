import { NODE_H, NODE_W, ports } from './engine/index.js'

// Keep the hit radius in screen pixels. A direct hit always wins over the
// neighbouring ports, even on the source or an unavailable card.
export function linkHit(point, zoom, nodes, targets) {
  const radius = Math.min(18 / zoom, 40)
  let best = radius * radius
  let hit = null
  for (let i = nodes.length - 1; i >= 0; i--) {
    const { id, x, y, stack } = nodes[i]
    const dx = point.x - x
    const dy = point.y - y
    if (dx < -radius || dy < -radius || dx > NODE_W + radius || dy > NODE_H + radius) continue
    const inside = dx >= 0 && dy >= 0 && dx <= NODE_W && dy <= NODE_H
    if (stack && inside) return { blocked: true }
    if (inside) {
      hit = { id }
      best = radius * radius
    }
    const options = targets?.get(id)
    if (!stack && options?.valid && !options.reverseOnly) {
      for (const [port, at] of Object.entries(ports({ x, y }))) {
        const distance = (point.x - at.x) ** 2 + (point.y - at.y) ** 2
        if (distance < best) {
          best = distance
          hit = { id, port }
        }
      }
    }
    if (inside) return hit
  }
  return hit
}
