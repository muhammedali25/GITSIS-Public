// Build a search tree from readable records only. Ancestors supply context; they
// never turn a hidden/missing parent into a synthetic record. Lazy tree state is
// deliberately separate so clearing the query restores the user's expansion.
import { buildRequirementTree, ROOT_KEY } from './components.js'

export function queryTreeContext(
  matches,
  readableRows,
  { excluded = new Set(), collapsed = new Set() } = {},
) {
  const matchIds = new Set((matches || []).filter((r) => !excluded.has(r.id)).map((r) => r.id))
  const byId = new Map(
    (readableRows || []).filter((r) => !excluded.has(r.id)).map((r) => [r.id, r]),
  )
  for (const row of matches || []) if (!excluded.has(row.id)) byId.set(row.id, row)
  const included = new Set()
  for (const id of matchIds) {
    let row = byId.get(id)
    const seen = new Set()
    while (row && !seen.has(row.id)) {
      seen.add(row.id)
      included.add(row.id)
      row = byId.get(row.parentId)
    }
  }
  const full = buildRequirementTree([...byId.values()])
  const rows = []
  const seen = new Set()
  const walk = (id, depth) => {
    if (seen.has(id) || !included.has(id)) return
    seen.add(id)
    const children = (full.childrenOf.get(id) || []).filter((r) => included.has(r.id))
    rows.push({
      ...byId.get(id),
      _depth: depth,
      _outline: full.infoById.get(id)?.outline || '',
      _hasChildren: children.length > 0,
      _expanded: !collapsed.has(id),
      _queryContext: !matchIds.has(id),
    })
    if (!collapsed.has(id)) for (const child of children) walk(child.id, depth + 1)
  }
  for (const root of full.childrenOf.get(ROOT_KEY) || []) walk(root.id, 0)
  // Defensive fallback for malformed cycles: a matched record remains reachable.
  for (const id of matchIds) if (!seen.has(id) && !full.infoById.has(id)) walk(id, 0)
  return { rows, matches: matchIds.size, context: included.size - matchIds.size }
}

export function componentQueryScope(componentId, components) {
  return componentId && (components || []).some((c) => c.id === componentId)
    ? `inComponent(${JSON.stringify(String(componentId))})`
    : ''
}
