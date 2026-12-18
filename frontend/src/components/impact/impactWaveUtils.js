export const WAVE_DIRECTIONS = ['up', 'down', 'side']

// Rows use two cards so the same map fits both a wide document and a narrow editor.
export const WAVE_WIDTH = 1000
export const WAVE_ROW_HEIGHT = 70
export const WAVE_CARD_TOP = 21
export const WAVE_CARD_HEIGHT = 40

const COLLAPSED_PER_DIRECTION = 2
const COLLAPSED_ORIGINS = 4

export function waveNodes({ origins = [], nodes = [], totals = {}, total }) {
  const visibleOrigins = origins.filter((node) => node.id && !node.redacted)
  const groups = Object.fromEntries(WAVE_DIRECTIONS.map((dir) => [dir, []]))
  for (const node of nodes) {
    if (node.id && !node.redacted) groups[node.direction]?.push(node)
  }
  const counts = Object.fromEntries(
    WAVE_DIRECTIONS.map((dir) => [dir, totals[dir] ?? groups[dir].length]),
  )
  const loaded = Object.values(groups).reduce((sum, group) => sum + group.length, 0)
  const available = total ?? totals.nodes ?? loaded
  return {
    origins: visibleOrigins,
    groups,
    counts,
    loaded,
    available,
    canExpand:
      visibleOrigins.length > COLLAPSED_ORIGINS ||
      Object.values(groups).some((group) => group.length > COLLAPSED_PER_DIRECTION),
  }
}

function bucketByDepth(nodes) {
  const depths = new Map()
  for (const node of nodes) {
    if (!depths.has(node.depth)) depths.set(node.depth, [])
    depths.get(node.depth).push(node)
  }
  return [...depths].map(([depth, nodes]) => ({ depth, nodes }))
}

export function waveLayout(wave, suspectLinks = [], expanded = false) {
  const layers = []
  const shown = (dir) => {
    const group = wave.groups[dir]
    return expanded ? group : group.slice(0, COLLAPSED_PER_DIRECTION)
  }
  const directions = (direction, order) =>
    bucketByDepth(shown(direction))
      .sort((a, b) => order * (a.depth - b.depth))
      .map((layer) => ({ ...layer, direction }))

  layers.push(...directions('up', -1))
  const origins = expanded ? wave.origins : wave.origins.slice(0, COLLAPSED_ORIGINS)
  if (origins.length) layers.push({ direction: 'origin', depth: 0, nodes: origins })
  layers.push(...directions('down', 1), ...directions('side', 1))

  const rows = []
  const points = new Map()
  const suspect = new Map(suspectLinks.map((link) => [link.linkId, link]))
  for (const layer of layers) {
    for (let i = 0; i < layer.nodes.length; i += 2) {
      const nodes = layer.nodes.slice(i, i + 2)
      const y = rows.length * WAVE_ROW_HEIGHT + WAVE_CARD_TOP
      const entries = nodes.map((node, column) => {
        const key = `${layer.direction}:${node.id}`
        const x = ((column + 0.5) * WAVE_WIDTH) / nodes.length
        const point = { key, node, x, y, suspect: false }
        points.set(key, point)
        return point
      })
      rows.push({ direction: layer.direction, depth: layer.depth, first: i === 0, entries })
    }
  }

  const edges = []
  for (const point of points.values()) {
    const { node } = point
    const reason = node.reason
    // A visible path can pass through redacted or unreturned records. Draw only direct edges
    // whose actual predecessor is on the map, without displaying any redacted path fields.
    if (!reason?.fromId || reason.fromCode === null || node.path?.at(-2)?.redacted) continue
    const fromDirection = node.depth === 1 ? 'origin' : node.direction
    const parent = points.get(`${fromDirection}:${reason.fromId}`)
    if (!parent || parent.node.depth !== node.depth - 1) continue

    const planned = suspect.get(reason.linkId)
    point.suspect = Boolean(
      planned &&
      ((planned.fromId === parent.node.id && planned.toId === node.id) ||
        (planned.toId === parent.node.id && planned.fromId === node.id)),
    )
    const upward = point.y < parent.y
    edges.push({
      key: point.key,
      x1: parent.x,
      y1: parent.y + (upward ? 0 : WAVE_CARD_HEIGHT),
      x2: point.x,
      y2: point.y + (upward ? WAVE_CARD_HEIGHT : 0),
      depth: node.depth,
      suspect: point.suspect,
    })
  }
  return { rows, points, edges, height: rows.length * WAVE_ROW_HEIGHT }
}
