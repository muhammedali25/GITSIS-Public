import { downloadFile, get, post } from './apiClient.js'

const PAGE_SIZE = 100
const enc = encodeURIComponent
const documentPath = (pid, docId) => `/projects/${enc(pid)}/spec-documents/${enc(docId)}`
const baselinePath = (pid, docId, baselineId) =>
  `${documentPath(pid, docId)}/baselines/${enc(baselineId)}`

const pointRef = (point) => (point.kind === 'baseline' ? point.baselineId : point.ref)

export function historyComparisonKind(from, to) {
  if (!from || !to || pointRef(from) === pointRef(to)) return null
  const kinds = [from.kind, to.kind]
  if (kinds.includes('baseline'))
    return kinds.includes('day') || kinds.includes('save') ? null : 'baseline'
  return 'at'
}

export const getHistoryTimepoints = (pid, docId, signal) =>
  get(`${documentPath(pid, docId)}/timepoints`, undefined, { signal })

export const HISTORY_CATEGORIES = [
  'content',
  'metadata',
  'comment',
  'approval',
  'ownership',
  'export',
  'other',
]

export async function getDocumentHistory(pid, docId, { q, category, after } = {}, config) {
  const query = { limit: 25 }
  if (after) query.after = after
  if (q?.trim()) query.q = q.trim()
  if (HISTORY_CATEGORIES.includes(category)) query.category = category
  const page = await get(`${documentPath(pid, docId)}/history`, query, config)
  if (
    !Array.isArray(page?.items) ||
    page.items.some((item) => !item || (item.documentId != null && item.documentId !== docId)) ||
    (page.nextAfter != null && typeof page.nextAfter !== 'string')
  )
    throw new Error('Invalid document history page')
  return page
}

/** Ekrandaki süzgeçle Excel. Satırları ve yetkiyi sunucu belirler. */
export const exportDocumentHistory = (pid, docId, { q, category, lang } = {}) =>
  downloadFile(`${documentPath(pid, docId)}/history/export`, {
    params: {
      ...(q?.trim() && { q: q.trim() }),
      ...(HISTORY_CATEGORIES.includes(category) && { category }),
      lang,
    },
    fallbackName: 'gecmis.xlsx',
  })

/** Dosyayı eski bir kaydına döndürür. `expectedSaveId`: ekranın bildiği en yeni kayıt. */
export const revertOfficeSave = (pid, docId, { saveId, expectedSaveId }) =>
  post(`${documentPath(pid, docId)}/euro-office/revert`, { saveId, expectedSaveId })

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
