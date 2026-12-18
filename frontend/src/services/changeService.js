// ============================================================================
//  changeService.js — Aşama 3: uçtan uca etki, şüpheli motoru, değişiklik talebi.
//  Sözleşme: denetim/yol-haritasi/12-etki-ve-degisiklik-talebi-api-sozlesmesi.md. Tüm çağrılar
//  apiClient üzerindedir; hata gövdesi `err.data` içindedir (blockers, targets, signedBaselines ...).
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`

// --- Sözlükler (12 §5.1 / §5.2) ----------------------------------------------------------
export const CR_CATEGORIES = ['requirement', 'test', 'document', 'design', 'process', 'other']
export const CR_PRIORITIES = ['low', 'medium', 'high', 'critical']
export const CR_ORIGINS = ['customer', 'internal', 'review_finding', 'test_failure', 'other']
export const CR_STATUSES = [
  'draft',
  'submitted',
  'in_analysis',
  'approved',
  'rejected',
  'deferred',
  'in_implementation',
  'implemented',
  'verified',
  'closed',
]
export const CR_DECISIONS = ['approved', 'rejected', 'deferred']
/** Gerekçe zorunlu eylemler (12 §5.2). `close` yalnız reddedilmiş/ertelenmişte zorunludur. */
export const REASON_ACTIONS = ['return', 'reject', 'reopen_analysis', 'reopen_implementation']
/** Uygulanabilir durumlar (öğe güncellemesine `changeRequestId` bağlanabilir). */
export const IMPLEMENTABLE_STATUSES = ['approved', 'in_implementation']
export const SUSPECT_RESOLUTIONS = ['not_affected', 'updated']
export const IMPACT_DIRECTIONS = ['up', 'down', 'both']
export const IMPACT_ENTITY_TYPES = ['requirement', 'testcase', 'documentNode', 'glossary']

// --- Etki -------------------------------------------------------------------------------
/** Sorgu nesnesini temizler (boş değerler düşer; dizi virgüllü olur). */
export function impactQuery({ direction, depth, linkTypes, include, offset, limit } = {}) {
  const q = {}
  if (direction) q.direction = direction
  if (depth) q.depth = depth
  if (linkTypes?.length) q.linkTypes = linkTypes.join(',')
  if (include?.length) q.include = include.join(',')
  if (offset) q.offset = offset
  if (limit) q.limit = limit
  return q
}
export const getImpactReport = (pid, entityType, id, opts = {}) =>
  api.get(`${base(pid)}/impact/${enc(entityType)}/${enc(id)}`, impactQuery(opts))
export const previewImpact = (pid, entityType, id, body) =>
  api.post(`${base(pid)}/impact/${enc(entityType)}/${enc(id)}/preview`, body)
/** Etki raporu dosyası: format xlsx | docx. */
export function exportImpact(pid, entityType, id, { format = 'xlsx', ...opts } = {}) {
  const q = new URLSearchParams({ ...impactQuery(opts), format })
  return api.downloadFile(`${base(pid)}/impact/${enc(entityType)}/${enc(id)}?${q.toString()}`, {
    fallbackName: `Etki.${format}`,
  })
}

// --- Şüpheli ----------------------------------------------------------------------------
export const listSuspects = (pid, params) => api.get(`${base(pid)}/suspects`, params)
export const getLinkSuspectCauses = (pid, linkId, status = 'open') =>
  api.get(`${base(pid)}/links/${enc(linkId)}/suspect-causes`, { status })
export const clearSuspectBulk = (pid, body) => api.post(`${base(pid)}/suspects/clear`, body)
export const clearLinkSuspectCauses = (pid, linkId, body) =>
  api.post(`${base(pid)}/links/${enc(linkId)}/clear-suspect`, body)

// --- Politika ---------------------------------------------------------------------------
export const getChangePolicy = (pid) => api.get(`${base(pid)}/change-policy`)
export const putChangePolicy = (pid, body) => api.put(`${base(pid)}/change-policy`, body)

// --- Değişiklik talebi ------------------------------------------------------------------
const cr = (pid, id) => `${base(pid)}/change-requests/${enc(id)}`
export const getChangeRequestMeta = (pid) => api.get(`${base(pid)}/change-requests/meta`)
export const listChangeRequests = (pid, params) => api.get(`${base(pid)}/change-requests`, params)
export const createChangeRequest = (pid, body) => api.post(`${base(pid)}/change-requests`, body)
export const getChangeRequest = (pid, id) => api.get(cr(pid, id))
export const updateChangeRequest = (pid, id, body) => api.patch(cr(pid, id), body)
export const deleteChangeRequest = (pid, id, reason) => api.del(cr(pid, id), { reason })
export const addCrTargets = (pid, id, body) => api.post(`${cr(pid, id)}/targets`, body)
export const updateCrTarget = (pid, id, targetId, body) =>
  api.patch(`${cr(pid, id)}/targets/${enc(targetId)}`, body)
export const removeCrTarget = (pid, id, targetId, reason) =>
  api.del(`${cr(pid, id)}/targets/${enc(targetId)}`, { reason })
export const transitionChangeRequest = (pid, id, body) =>
  api.post(`${cr(pid, id)}/transition`, body)
export const decideChangeRequest = (pid, id, body) => api.post(`${cr(pid, id)}/decision`, body)
export const runCrImpactAnalysis = (pid, id, body) =>
  api.post(`${cr(pid, id)}/impact-analysis`, body || {})
export const getCrImpactAnalysis = (pid, id, seq) =>
  api.get(`${cr(pid, id)}/impact-analysis`, seq ? { seq } : undefined)
export const getCrImpactDiff = (pid, id, seq) =>
  api.get(`${cr(pid, id)}/impact-analysis/diff`, seq ? { seq } : undefined)
export const getCrChanges = (pid, id) => api.get(`${cr(pid, id)}/changes`)
export const getItemChangeRequests = (pid, entityType, entityId) =>
  api.get(`${base(pid)}/item-change-requests`, { entityType, entityId })
export const exportChangeRequestForm = (pid, id) =>
  api.downloadFile(`${cr(pid, id)}/export?format=docx`, { fallbackName: 'Degisiklik-talebi.docx' })
export function exportChangeLog(pid, { fromBaselineId, toBaselineId, format = 'xlsx' } = {}) {
  const q = new URLSearchParams({ format })
  if (fromBaselineId) q.set('fromBaselineId', fromBaselineId)
  if (toBaselineId) q.set('toBaselineId', toBaselineId)
  return api.downloadFile(`${base(pid)}/change-log/export?${q.toString()}`, {
    fallbackName: `Degisiklik-gunlugu.${format}`,
  })
}

// --- Baseline aralığı "neye dokunuyor" raporu (12 §6) --------------------------------------
export const getBaselineImpactReport = (pid, docId, { from, to, depth } = {}) =>
  api.get(`${base(pid)}/spec-documents/${enc(docId)}/baselines/impact-report`, {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(depth ? { depth } : {}),
  })
export function exportBaselineImpactReport(pid, docId, { from, to, depth } = {}) {
  const q = new URLSearchParams({ format: 'xlsx' })
  if (from) q.set('from', from)
  if (to) q.set('to', to)
  if (depth) q.set('depth', String(depth))
  return api.downloadFile(
    `${base(pid)}/spec-documents/${enc(docId)}/baselines/impact-report?${q.toString()}`,
    { fallbackName: 'Etki-raporu.xlsx' },
  )
}
