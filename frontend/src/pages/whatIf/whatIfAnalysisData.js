import { entityKinds } from './whatIfFields.js'
import { isStructural, planRefKey } from './whatIfStructureModel.js'
import { formatDateTime } from '../../utils/format.js'

const directions = ['up', 'down', 'side']
const impactKinds = [...entityKinds, 'glossary']
const totalNames = {
  nodes: 'impactedNodes',
  requirements: 'requirements',
  testsToRerun: 'testsToRerun',
  approvalsToReset: 'approvalsToReset',
  suspectLinks: 'suspectLinks',
  documents: 'documents',
}
export const groupNames = [
  'documents',
  'customerClauses',
  'signedBaselines',
  'reviews',
  'proposals',
  'changeRequests',
  'compliance',
  'hazards',
]

export const coefficientKeys = [
  'requirementReview',
  'testRerun',
  'documentReview',
  'signedBaselineReview',
]

export const directionLabel = (value, t) =>
  ({ origin: t.origin, up: t.upstream, down: t.downstream, side: t.sideways })[value] || ''
export const statusLabel = (value, t) =>
  ({ READY: t.ready, STALE: t.stale, BLOCKED: t.blocked })[value] || value || '—'

export const isVisibleNode = (node) =>
  !node?.redacted &&
  impactKinds.includes(node?.entityType) &&
  (typeof node?.entityId === 'string' && !node.localKey
    ? Boolean(node.entityId)
    : typeof node?.localKey === 'string' && !node.entityId && Boolean(node.localKey))
export const indexNodes = (nodes) =>
  new Map((nodes || []).filter(isVisibleNode).map((node) => [planRefKey(node), node]))
export const nodeTitle = (node, t) =>
  [node.localKey ? t.simulatedItem : node.code, node.title].filter(Boolean).join(' · ') ||
  t[node.entityType]

export function frozenDocumentLabel(document, t) {
  return (
    [document.code, document.title]
      .filter((value) => typeof value === 'string' && value.trim())
      .join(' · ') || t.documentLabelUnavailable
  )
}

export function frozenRefLabel(ref, visible, t) {
  if (!isVisibleNode(ref)) return t.redactedPath
  return nodeTitle({ ...visible.get(planRefKey(ref)), ...ref }, t)
}

export const isSuspectLink = (link) =>
  !link?.redacted &&
  (link?.virtual === true
    ? isVisibleNode(link.from) && isVisibleNode(link.to) && typeof link.type === 'string'
    : typeof link?.id === 'string')

export const suspectKey = (link) =>
  link.virtual === true
    ? JSON.stringify([planRefKey(link.from), planRefKey(link.to), link.type])
    : link.id

export function analysisLabel(header, t) {
  const date = new Date(header.createdAt)
  const when = Number.isFinite(date.getTime()) ? formatDateTime(date) : ''
  return [`${t.analysis} ${header.seq}`, `${t.version} ${header.planVersion}`, when]
    .filter(Boolean)
    .join(' · ')
}

export function metricRows(data) {
  const rows = Object.entries(totalNames)
    .filter(([key]) => Number.isFinite(data.totals?.[key]))
    .map(([key, label]) => [label, data.totals[key]])
  for (const group of groupNames) {
    if (
      data.groups?.[group]?.available === true &&
      Number.isFinite(data.groups[group].count) &&
      !rows.some(([key]) => key === group)
    )
      rows.push([group, data.groups[group].count])
  }
  return rows
}

function phaseOrigins(data, phase) {
  const captured = data.structure?.origins
  if (Array.isArray(captured?.before) && Array.isArray(captured?.after)) {
    return new Set(captured[phase].filter(isVisibleNode).map(planRefKey))
  }
  const result = new Set()
  const include = (ref) => {
    if (isVisibleNode(ref)) result.add(planRefKey(ref))
  }
  for (const node of data.nodes || [])
    for (const path of node.paths || []) if (path.phase === phase) include(path.path?.[0])
  for (const op of data.operations || [])
    if (!isStructural(op) && op.status === 'READY') include(op.target)
  for (const change of data.structure?.changes || []) {
    const absent = new Set(
      (phase === 'before' ? change.added?.nodes : change.removed?.nodes)?.map(planRefKey),
    )
    for (const node of (phase === 'before' ? change.removed?.nodes : change.added?.nodes) || [])
      include(node)
    for (const pair of change.changed || []) include(pair[phase])
    for (const entry of change.unfiled || []) include(entry.item)
    for (const link of [...(change.added?.links || []), ...(change.removed?.links || [])])
      for (const endpoint of [link.from, link.to])
        if (!absent.has(planRefKey(endpoint))) include(endpoint)
  }
  return result
}

export function scenarioWave(data, t, phase) {
  const visible = indexNodes(data.nodes)
  const scopedOrigins = phase ? phaseOrigins(data, phase) : null
  const origins = []
  const nodes = []
  for (const [identity, node] of visible) {
    const base = {
      id: identity,
      entityType: node.entityType,
      code: node.localKey ? t.simulatedItem : node.code,
      title: node.title,
      typeName: t[node.entityType],
      approvals: { wouldReset: node.approvalsWouldReset },
      rerunNeeded: node.rerunNeeded,
    }
    if (node.directions?.includes('origin') && (!scopedOrigins || scopedOrigins.has(identity)))
      origins.push({ ...base, direction: 'origin', depth: 0 })
    for (const direction of directions) {
      if (!node.directions?.includes(direction)) continue
      const paths = (node.paths || []).filter(
        (candidate) =>
          candidate.direction === direction &&
          (!phase || candidate.phase === phase || !candidate.phase) &&
          Number.isInteger(candidate.depth) &&
          candidate.depth > 0 &&
          isVisibleNode(candidate.path?.at(-1)) &&
          planRefKey(candidate.path.at(-1)) === identity,
      )
      if (!paths.length) continue
      // A redacted step breaks the edge. No data from a masked step reaches ImpactWave.
      const shortest = Math.min(...paths.map((candidate) => candidate.depth))
      const path = paths.find((candidate) => {
        const previous = candidate.path.at(-2)
        return (
          candidate.depth === shortest &&
          isVisibleNode(previous) &&
          visible.has(planRefKey(previous))
        )
      })
      const parent = path && visible.get(planRefKey(path.path.at(-2)))
      nodes.push({
        ...base,
        direction,
        depth: shortest,
        reason: parent
          ? {
              fromId: planRefKey(parent),
              fromCode: parent.code ?? parent.title ?? t[parent.entityType],
            }
          : null,
      })
    }
  }
  nodes.sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id))
  return {
    origins,
    nodes,
    total: nodes.length,
    redacted: { total: data.redacted?.total },
    truncated: data.truncated,
  }
}
