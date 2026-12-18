import { csvRow } from '../../utils/csv.js'
import { chainOf } from './engine/index.js'
import { isPendingLink, KINDS } from './mapMath.js'
import { DOCUMENT_STATUSES } from '../../services/specDocumentsService.js'

// All scopes start with the reader's map DTO. Free-standing annotations have no
// document owner, so a partial scope can never claim a note/frame by proximity.
export function scopeMap(
  { documents, links, annotations, faded, selected, truncated, filter, queried, searched },
  options,
) {
  const { scope, notes, kind } = options
  if (documents.length > 500 || annotations.length > 200 || links.length > 100000)
    throw new Error('mapEx.capacity')
  if (truncated && scope !== 'selected') throw new Error('mapEx.truncated')
  if (!['all', 'filtered', 'selected', 'chain'].includes(scope)) throw new Error('mapEx.empty')
  let docs = documents.filter((doc) => scope === 'all' || !faded.docs.has(doc.id))
  if (scope === 'selected') docs = docs.filter((doc) => selected.has(doc.id))
  const ids = new Set(docs.map((doc) => doc.id))
  let edges = links.filter(
    (link) =>
      ids.has(link.fromDocumentId) &&
      ids.has(link.toDocumentId) &&
      (scope === 'all' || !faded.links.has(link.id)) &&
      (!kind || link.kind === kind),
  )
  if (edges.length > 10000) throw new Error('mapEx.large')
  if (scope === 'chain') {
    const [origin] = selected
    if (selected.size !== 1 || !ids.has(origin)) throw new Error('mapEx.empty')
    const chain = chainOf(origin, edges)
    docs = docs.filter((doc) => chain.docs.has(doc.id))
    edges = edges.filter((link) => chain.links.has(link.id))
  }
  if (!docs.length) throw new Error('mapEx.empty')
  const marks = scope === 'all' ? annotations.filter((ann) => ann.kind === 'frame' || notes) : []
  if (edges.some(isPendingLink) || marks.some(isPendingLink)) throw new Error('mapEx.pending')
  const filters =
    scope === 'all'
      ? null
      : {
          excludedStatuses: DOCUMENT_STATUSES.filter((s) => filter?.statuses.has(s)),
          excludedKinds: KINDS.filter((k) => filter?.kinds.has(k)),
          queryApplied: Boolean(queried),
          searchApplied: Boolean(searched),
        }
  return { docs, edges, marks, filters, origin: scope === 'chain' ? [...selected][0] : null }
}

function finite(n) {
  if (n == null) return null
  if (!Number.isFinite(n)) throw new Error('mapEx.invalid')
  return n
}
const textField = (value) => {
  if (value == null) return ''
  if (typeof value !== 'string' || value.length > 16384) throw new Error('mapEx.invalid')
  return value
}

export function mapSnapshot(
  { docs, edges, marks, filters, origin },
  positions,
  { scope, notes, kind },
) {
  let remaining = 2000000
  const field = (value) => {
    const text = textField(value)
    remaining -= text.length
    if (remaining < 0) throw new Error('mapEx.large')
    return text
  }
  const coord = (value) => {
    if (!Number.isFinite(value)) throw new Error('mapEx.invalid')
    return value
  }
  for (const group of [docs, edges, marks]) {
    const ids = new Set()
    for (const { id } of group) {
      if (!id || ids.has(id)) throw new Error('mapEx.invalid')
      ids.add(id)
    }
  }
  if (marks.some((a) => !['note', 'frame'].includes(a.kind) || !(a.w > 0 && a.h > 0)))
    throw new Error('mapEx.invalid')
  return {
    schemaVersion: 1,
    scope,
    includeNotes: notes,
    relationKind: kind || null,
    filters,
    origin,
    documents: docs.map((d) => {
      const p = positions.get(d.id)
      return {
        id: field(d.id),
        code: field(d.code),
        shortCode: field(d.shortCode),
        title: field(d.title),
        versionLabel: field(d.versionLabel),
        status: field(d.status),
        color: field(d.color),
        x: coord(p?.x),
        y: coord(p?.y),
        itemCount: finite(d.itemCount),
        approval:
          d.approval?.state === 'open'
            ? {
                state: 'open',
                approved: finite(d.approval.approved),
                total: finite(d.approval.total),
              }
            : d.approval?.state === 'completed'
              ? { state: 'completed' }
              : null,
      }
    }),
    links: edges.map((l) => ({
      id: field(l.id),
      fromDocumentId: field(l.fromDocumentId),
      toDocumentId: field(l.toDocumentId),
      kind: field(l.kind),
      ...(l.kind === 'other' ? { customName: field(l.customName) } : {}),
      coverage: l.coverage
        ? {
            percent: finite(l.coverage.percent),
            covered: finite(l.coverage.covered),
            total: finite(l.coverage.total),
          }
        : null,
      suspect: finite(l.suspect),
      missingRuleWarning: Boolean(l.missingRules?.length),
      ...(notes ? { note: field(l.note) } : {}),
    })),
    annotations: marks.map((a) => ({
      id: field(a.id),
      kind: field(a.kind),
      text: field(a.text),
      color: field(a.color),
      x: coord(a.x),
      y: coord(a.y),
      w: coord(a.w),
      h: coord(a.h),
    })),
  }
}

// Relation table for spreadsheets. JSON carries isolated documents and map geometry.
export function mapLinksCsv(snapshot, t, lang) {
  const separator = lang === 'tr' ? ';' : ','
  const row = (cells) => csvRow(cells, separator)
  const docs = new Map(snapshot.documents.map((d) => [d.id, d]))
  const keys = [
    'sourceId',
    'sourceCode',
    'sourceTitle',
    'kind',
    'targetId',
    'targetCode',
    'targetTitle',
    'percent',
    'covered',
    'total',
    'suspect',
    'missingRules',
    'customName',
  ]
  if (snapshot.includeNotes) keys.push('note')
  const lines = [row(keys.map((k) => t('mapEx.' + k)))]
  let remaining = 8000000
  for (const l of snapshot.links) {
    const from = docs.get(l.fromDocumentId)
    const to = docs.get(l.toDocumentId)
    const cells = [
      from.id,
      from.code,
      from.title,
      l.kind,
      to.id,
      to.code,
      to.title,
      l.coverage?.percent,
      l.coverage?.covered,
      l.coverage?.total,
      l.suspect,
      Number(l.missingRuleWarning),
      l.customName ?? '',
    ]
    if (snapshot.includeNotes) cells.push(l.note)
    const line = row(cells)
    remaining -= line.length + 2
    if (remaining < 0) throw new Error('mapEx.large')
    lines.push(line)
  }
  return '\uFEFF' + lines.join('\r\n')
}
