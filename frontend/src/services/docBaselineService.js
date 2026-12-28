// ============================================================================
//  docBaselineService.js — Aşama 5a: belge baseline'ı, imza, sürüm farkı, eski sürüme dönme.
//  Sözleşme: denetim/yol-haritasi/11-belge-baseline-api-sozlesmesi.md. Tüm çağrılar apiClient
//  üzerindedir; hata gövdesi `err.data` içindedir (warnings, holder, currentVersion, ...).
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`
const docPath = (pid, docId) => `${base(pid)}/spec-documents/${enc(docId)}`
const blPath = (pid, docId, id) => `${docPath(pid, docId)}/baselines/${enc(id)}`

export const SIGNATURE_DECISIONS = ['approved', 'conditional', 'rejected', 'reviewed']
export const DECISIONS_NEEDING_COMMENT = ['conditional', 'rejected']
export const DIFF_KINDS = ['document', 'node', 'item', 'link', 'compliance']
export const LIVE = 'live'

// --- Baseline listesi / ayrıntı --------------------------------------------------------
export const listDocBaselines = (pid, docId, { includeSafety = false } = {}) =>
  api.get(`${docPath(pid, docId)}/baselines`, includeSafety ? { includeSafety: 1 } : undefined)
export const getBaselinePreflight = (pid, docId, { includeDescendants = false } = {}) =>
  api.get(`${docPath(pid, docId)}/baselines/preflight`, {
    includeDescendants: includeDescendants ? 'true' : 'false',
  })
export const createDocBaseline = (pid, docId, body) =>
  api.post(`${docPath(pid, docId)}/baselines`, body)
// `{ text: 0 }`: Word dosyasının metni gerekmediğinde sunucu dosyayı okumaz.
export const getDocBaseline = (pid, docId, id, params) => api.get(blPath(pid, docId, id), params)
export const getBaselineConsistency = (pid, docId, id) =>
  api.get(`${blPath(pid, docId, id)}/consistency`)

// --- İmza -------------------------------------------------------------------------------
export const getSignatureRoles = (pid) => api.get(`${base(pid)}/baseline-signature-roles`)
export const putSignatureRoles = (pid, body) =>
  api.put(`${base(pid)}/baseline-signature-roles`, body)
export const addSignatories = (pid, docId, id, signatories) =>
  api.post(`${blPath(pid, docId, id)}/signatories`, { signatories })
export const removeSignatory = (pid, docId, id, signatoryId, reason) =>
  api.del(`${blPath(pid, docId, id)}/signatories/${enc(signatoryId)}`, { reason })
export const signBaseline = (pid, docId, id, body) =>
  api.post(`${blPath(pid, docId, id)}/sign`, body)

// --- Fark -------------------------------------------------------------------------------
export const getDocDiff = (pid, docId, params) =>
  api.get(`${docPath(pid, docId)}/baselines/diff`, params)
/** Kırmızı çizgili çıktı: format docx | html | xlsx. */
export function exportDocDiff(pid, docId, { from, to, format = 'docx', lang }) {
  const q = new URLSearchParams()
  q.set('from', from)
  q.set('to', to)
  q.set('format', format)
  if (lang === 'tr' || lang === 'en') q.set('lang', lang)
  q.set('download', '1')
  return api.downloadFile(`${docPath(pid, docId)}/baselines/diff/export?${q.toString()}`, {
    fallbackName: `Fark.${format}`,
  })
}

/** Baseline'dan belge çıktısı (06 §11 + 11 §3.6). */
export function exportBaselineDocument(pid, { baselineId, documentId, format = 'docx', lang }) {
  const extension = format === 'html' || format === 'xlsx' ? format : 'docx'
  const q = new URLSearchParams()
  q.set('baselineId', baselineId)
  if (documentId) q.set('documentId', documentId)
  q.set('format', extension)
  if (lang === 'tr' || lang === 'en') q.set('lang', lang)
  q.set('download', '1')
  return api.downloadFile(`${base(pid)}/export/document?${q.toString()}`, {
    fallbackName: `Baseline.${extension}`,
  })
}

// --- Toplu dönüş / belge geri yükleme -------------------------------------------------
export const previewBaselineRevert = (pid, docId, id, body) =>
  api.post(`${blPath(pid, docId, id)}/revert-preview`, body || {})
export const applyBaselineRevert = (pid, docId, id, body) =>
  api.post(`${blPath(pid, docId, id)}/revert`, body)
export const previewDocRestore = (pid, docId, id, { trashNewItems = false } = {}) =>
  api.get(`${blPath(pid, docId, id)}/restore-preview`, {
    trashNewItems: trashNewItems ? 'true' : 'false',
  })
export const applyDocRestore = (pid, docId, id, body) =>
  api.post(`${blPath(pid, docId, id)}/restore`, body)

// --- Öğe sürümleri ----------------------------------------------------------------------
/** kind: 'requirement' | 'testcase' | 'documentNode' (documentNode için docId şart). */
export function itemBase(pid, kind, id, docId) {
  if (kind === 'documentNode') return `${docPath(pid, docId)}/nodes/${enc(id)}`
  return `${base(pid)}/${kind === 'testcase' ? 'testcases' : 'requirements'}/${enc(id)}`
}
export const listItemVersions = (pid, kind, id, docId) =>
  api.get(`${itemBase(pid, kind, id, docId)}/versions`)
export const getItemVersion = (pid, kind, id, version, docId) =>
  api.get(`${itemBase(pid, kind, id, docId)}/versions/${enc(version)}`)
export const getItemVersionDiff = (pid, kind, id, { from, to = 'current' }, docId) =>
  api.get(`${itemBase(pid, kind, id, docId)}/versions/diff`, { from, to })
export const revertItem = (pid, kind, id, body, docId) =>
  api.post(`${itemBase(pid, kind, id, docId)}/revert`, body)
