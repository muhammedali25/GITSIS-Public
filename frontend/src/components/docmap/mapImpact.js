import { isStructuralKind } from './engine/graph.js'
import { isPendingLink } from './mapMath.js'

// Stored arrows point FROM a dependent TO its requirement. Walk incoming edges only.
// References are context, never a bridge between two dependency chains.
export function mapImpact(origin, byId, links) {
  const incoming = new Map()
  const references = []
  for (const link of links) {
    const { id, fromDocumentId: from, toDocumentId: to, kind } = link
    if (!id || isPendingLink(link) || from === to || !byId.has(from) || !byId.has(to)) continue
    if (kind === 'references' && to === origin) references.push(link)
    if (!isStructuralKind(kind)) continue
    if (!incoming.has(to)) incoming.set(to, [])
    incoming.get(to).push(link)
  }

  // Stable BFS independent of API order and UI language. Keep the first shortest
  // predecessor per document, but check parallel links for a warning as well.
  const queue = [origin]
  const parents = new Map()
  let stop = null
  for (let i = 0; i < queue.length && !stop; i++) {
    const current = queue[i]
    const edges = incoming.get(current) || []
    edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    for (const link of edges) {
      const next = link.fromDocumentId
      if (next === origin) continue
      if (Number(link.suspect) > 0) {
        // Ignore a back edge to an ancestor, even with malformed cyclic data.
        let ancestor = current
        while (ancestor !== next && parents.has(ancestor))
          ancestor = parents.get(ancestor).toDocumentId
        if (ancestor === next) continue
        stop = link
        break
      }
      if (parents.has(next)) continue
      parents.set(next, link)
      queue.push(next)
    }
  }
  // When a warning exists, show only its route. Otherwise show the dependency tree.
  const route = []
  for (let edge = stop; edge; edge = parents.get(edge.toDocumentId)) route.push(edge)
  const docs = new Map([[origin, 0]])
  const steps = new Map()
  const levels = new Map()
  let maxDepth = 1
  for (const link of stop ? route.reverse() : parents.values()) {
    const depth = docs.get(link.toDocumentId) + 1
    maxDepth = Math.max(maxDepth, depth)
    docs.set(link.fromDocumentId, depth)
    levels.set(link.id, depth)
    steps.set(link.id, { link, depth })
  }
  const duration = Math.min(460, 2200 / maxDepth)
  return { docs, links: levels, steps, stop, references, duration }
}
