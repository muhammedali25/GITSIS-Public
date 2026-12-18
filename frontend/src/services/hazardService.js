// ============================================================================
//  hazardService.js — Adım 10 (İP-9.7): tehlike / risk modülü. Sözleşme 17 (denetim/yol-haritasi/
//  17-tehlike-risk-api-sozlesmesi.md). Tüm çağrılar apiClient üzerindedir; hata gövdesi `err.data`
//  içindedir (removed, unmet, allowed, roles, riskClass ...).
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'
import { impactQuery } from './changeService.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`

// --- Sözlükler (sözleşme §3, §4, §5) ---------------------------------------------------------
export const HAZARD_STATUSES = ['draft', 'open', 'controlled', 'accepted', 'closed', 'obsolete']
/** Elle geçişler (accepted yalnız kabul ucundan). Sunucu `transitions[]` ile ayrıca bildirir. */
export const HAZARD_TRANSITIONS = {
  draft: ['open', 'obsolete'],
  open: ['controlled', 'obsolete'],
  controlled: ['open', 'closed', 'obsolete'],
  accepted: ['closed', 'open'],
  closed: ['open'],
  obsolete: ['open'],
}
/** İçerik, değerlendirme ve bağların değişmediği durumlar. */
export const HAZARD_LOCKED_STATUSES = ['accepted', 'closed', 'obsolete']
export const LINK_KINDS = ['mitigation', 'related']
export const ASSESSMENT_KINDS = ['initial', 'residual']
export const ACCEPTABILITY = ['unacceptable', 'requires_acceptance', 'acceptable']
export const MITIGATION_STATES = ['none', 'pending', 'partial', 'verified', 'failed']
export const LINK_VERIFICATION = ['verified', 'pending', 'failed', 'missing']

// --- Ayar (§2) --------------------------------------------------------------------------------
export const getSettings = (pid) =>
  cachedRead(`${base(pid)}/hazard-settings`, null, () => api.get(`${base(pid)}/hazard-settings`))
/** body: { reason? } */
export const enableModule = (pid, body = {}) =>
  api.post(`${base(pid)}/hazard-settings/enable`, body)
/** body: { reason } */
export const disableModule = (pid, body) => api.post(`${base(pid)}/hazard-settings/disable`, body)
/** body: { settings?, reset?, reason, force?, expectedVersion? } */
export const putSettings = (pid, body) => api.put(`${base(pid)}/hazard-settings`, body)
export const checkSettings = (pid) => api.get(`${base(pid)}/hazard-settings/check`)

// --- Tehlikeler (§3) --------------------------------------------------------------------------
/** params: { status?, ownerId?, riskClass?, residualRiskClass?, safetyLevel?, requirementId?, q?, verification?, unverified? } */
export const listHazards = (pid, params, config) =>
  api.get(`${base(pid)}/hazards`, params, ...(config ? [config] : []))
export const listHazardTrash = (pid, { offset, limit, ...config } = {}) =>
  api.get(`${base(pid)}/hazards/trash`, { offset, limit }, config)
/** body: { title, description?, causes?, effects?, phase?, category?, safetyLevel?, ownerId?, clearanceLevel?, initial? } */
export const createHazard = (pid, body, config) =>
  api.post(`${base(pid)}/hazards`, body, ...(config ? [config] : []))
export const getHazard = (pid, id, config) =>
  api.get(`${base(pid)}/hazards/${enc(id)}`, ...(config ? [undefined, config] : []))
/** body: { title?, description?, causes?, effects?, phase?, category?, safetyLevel?, ownerId?, clearanceLevel?, status?, reason?, force?, expectedVersion? } */
export const updateHazard = (pid, id, body, config) =>
  api.patch(`${base(pid)}/hazards/${enc(id)}`, body, ...(config ? [config] : []))
/** body: { reason } — yalnız taslak. */
export const deleteHazard = (pid, id, reason, config) =>
  api.del(`${base(pid)}/hazards/${enc(id)}`, { reason }, ...(config ? [config] : []))
export const restoreHazard = (pid, id, config) =>
  api.post(`${base(pid)}/hazards/${enc(id)}/restore`, {}, ...(config ? [config] : []))

// --- Değerlendirme (§4) ------------------------------------------------------------------------
export const listAssessments = (pid, id) => api.get(`${base(pid)}/hazards/${enc(id)}/assessments`)
/** body: { kind, severity, probability, rationale?, expectedVersion? } */
export const assess = (pid, id, body, config) =>
  api.post(`${base(pid)}/hazards/${enc(id)}/assessments`, body, ...(config ? [config] : []))

// --- Bağ ve kabul (§5) ---------------------------------------------------------------------------
/** body: { entityType?, entityId, kind?, rationale? } */
export const addLink = (pid, id, body, config) =>
  api.post(`${base(pid)}/hazards/${enc(id)}/links`, body, ...(config ? [config] : []))
/** body: { linkId, reason } */
export const removeLink = (pid, id, linkId, reason, config) =>
  api.post(
    `${base(pid)}/hazards/${enc(id)}/links/remove`,
    { linkId, reason },
    ...(config ? [config] : []),
  )
/** body: { rationale, password?, expectedVersion? } */
export const acceptRisk = (pid, id, body, config) =>
  api.post(`${base(pid)}/hazards/${enc(id)}/accept`, body, ...(config ? [config] : []))

// --- Etki ve raporlar (§6) -----------------------------------------------------------------------
/** opts: 12 §2 etki sorgusu (direction, depth, linkTypes, include, offset, limit). */
export const getHazardImpact = (pid, id, opts = {}, config) =>
  api.get(`${base(pid)}/hazards/${enc(id)}/impact`, impactQuery(opts), ...(config ? [config] : []))
export function exportHazardImpact(pid, id, { format = 'xlsx', ...opts } = {}, config) {
  return api.downloadFile(`${base(pid)}/hazards/${enc(id)}/impact`, {
    ...config,
    params: { ...impactQuery(opts), format },
    fallbackName: `Etki.${format}`,
  })
}
export const getMatrixReport = (pid, { includeObsolete = false } = {}) =>
  api.get(
    `${base(pid)}/hazard-reports/matrix`,
    includeObsolete ? { includeObsolete: 1 } : undefined,
  )
export const getCoverageReport = (pid) => api.get(`${base(pid)}/hazard-reports/coverage`)
export const getHazardMetrics = (pid, config) =>
  api.get(`${base(pid)}/hazard-reports/metrics`, undefined, ...(config ? [config] : []))
export const getHazardFmea = (pid, params, config) =>
  api.get(`${base(pid)}/hazard-reports/fmea`, params, ...(config ? [config] : []))
export const updateHazardFmea = (pid, hazardId, body, config) =>
  api.put(`${base(pid)}/hazards/${enc(hazardId)}/fmea`, body, ...(config ? [config] : []))
export const listHazardEvidence = (pid, hazardId, cursor, config) =>
  api.get(
    `${base(pid)}/hazards/${enc(hazardId)}/evidence`,
    cursor ? { cursor } : {},
    ...(config ? [config] : []),
  )
export const attachHazardEvidence = (pid, hazardId, documentId, config) =>
  api.post(
    `${base(pid)}/hazards/${enc(hazardId)}/evidence`,
    { documentId },
    ...(config ? [config] : []),
  )
export const invalidateHazardEvidence = (pid, hazardId, attachmentId, reason, config) =>
  api.post(
    `${base(pid)}/hazards/${enc(hazardId)}/evidence/${enc(attachmentId)}/invalidate`,
    { reason },
    ...(config ? [config] : []),
  )
/** Tehlike kütüğü dosyası: format xlsx | docx → { blob, filename }. */
export const exportHazardLog = (pid, format = 'xlsx', config) =>
  api.downloadFile(`${base(pid)}/hazard-log/export`, {
    ...config,
    params: { format },
    fallbackName: `Tehlike_Kutugu.${format}`,
  })

/** Denetim izi (tehlikenin "Geçmiş" sekmesi): GET /audit?entityType=hazard&entityId=. */
export const listHazardAudit = async (pid, id) => {
  const res = await api.get(`${base(pid)}/audit`, {
    entityType: 'hazard',
    entityId: id,
    limit: 100,
  })
  return Array.isArray(res) ? res : res?.data || []
}
