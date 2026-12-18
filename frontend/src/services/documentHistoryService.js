import { get } from './apiClient.js'

const PAGE_SIZE = 100
const enc = encodeURIComponent
const documentPath = (pid, docId) => `/projects/${enc(pid)}/spec-documents/${enc(docId)}`
const baselinePath = (pid, docId, baselineId) =>
  `${documentPath(pid, docId)}/baselines/${enc(baselineId)}`

const pointRef = (point) => (point.kind === 'baseline' ? point.baselineId : point.ref)

export function historyComparisonKind(from, to) {
  if (!from || !to || pointRef(from) === pointRef(to)) return null
  const kinds = [from.kind, to.kind]
  if (kinds.includes('baseline')) return kinds.includes('day') ? null : 'baseline'
  return 'at'
}

export const getHistoryTimepoints = (pid, docId, signal) =>
  get(`${documentPath(pid, docId)}/timepoints`, undefined, { signal })

export function getHistorySnapshot(pid, docId, point, { offset, signal } = {}) {
  if (point.kind === 'baseline') {
    return get(baselinePath(pid, docId, point.baselineId), undefined, { signal })
  }
  return get(
    `${documentPath(pid, docId)}/at`,
    { time: point.ref, offset, limit: PAGE_SIZE },
    { signal },
  )
}

export function getHistoryComparison(
  pid,
  docId,
  from,
  to,
  { offset, signal, parallelOffset } = {},
) {
  const kind = historyComparisonKind(from, to)
  if (!kind) throw new RangeError('Unsupported document history comparison')
  const endpoint = kind === 'baseline' ? 'baselines/diff' : 'at-diff'
  return get(
    `${documentPath(pid, docId)}/${endpoint}`,
    {
      from: pointRef(from),
      to: pointRef(to),
      offset,
      limit: PAGE_SIZE,
      ...(parallelOffset != null && { parallel: 1, parallelOffset }),
    },
    { signal },
  )
}

export const getHistoryBaselineItem = (pid, docId, baselineId, entityId, signal) =>
  get(`${baselinePath(pid, docId, baselineId)}/items/${enc(entityId)}`, undefined, { signal })
