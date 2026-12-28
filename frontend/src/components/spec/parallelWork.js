import { LINK_TYPE } from '../../utils/constants.js'
import { canLinkPair } from '../../utils/linkPermissions.js'

export function endpoint(node) {
  const row =
    node?.kind === 'requirement'
      ? node.requirement
      : node?.kind === 'testItem'
        ? node.testCase
        : null
  if (!row?.id || row.deletedAt || node.pendingChange) return null
  return {
    id: row.id,
    node: row,
    kind: node.kind === 'testItem' ? 'test' : 'requirement',
    nodeId: node.id,
  }
}

// Only target records actually returned for the two readable documents.
export function linkedPeers(links, left, right) {
  const result = new Map()
  const append = (a, b) => {
    if (!a || !b) return
    if (!result.has(a.nodeId)) result.set(a.nodeId, new Map())
    result.get(a.nodeId).set(b.nodeId, b)
  }
  for (const { fromId, toId } of links || []) {
    if (fromId === toId) continue
    append(left.get(fromId), right.get(toId))
    append(left.get(toId), right.get(fromId))
  }
  return result
}

export function permittedDirections(a, b, model, auth) {
  const directions = new Set()
  if (!a || !b || a.id === b.id || ((a.node.locked || b.node.locked) && !auth.isProjectLead))
    return directions
  for (const [from, to, direction] of [
    [a, b, 'forward'],
    [b, a, 'reverse'],
  ]) {
    if (from.kind !== 'requirement') continue
    const type = to.kind === 'test' ? LINK_TYPE.VERIFIES : LINK_TYPE.SATISFIES
    if (canLinkPair({ model, can: auth.can, type, from, to }))
      directions.add(type + '|' + direction)
  }
  return directions
}
