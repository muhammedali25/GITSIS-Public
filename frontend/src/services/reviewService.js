// ============================================================================
//  reviewService.js — Gözden geçirme kampanyaları, öğeler, bulgular, karar, kayıt ve
//  görev kutusu, belge onayı (Aşama 2). Sözleşme: 07-asama2-api-sozlesmesi.md §4–§6, §8.
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'

const base = (pid) => `/projects/${pid}`
const enc = encodeURIComponent
const cbase = (pid, id) => `${base(pid)}/review-campaigns/${enc(id)}`

export const CAMPAIGN_STATUSES = ['draft', 'open', 'in_disposition', 'closed', 'cancelled']
export const FINDING_TYPES = ['comment', 'question', 'change_proposal']
export const SEVERITIES = ['blocking', 'major', 'minor']
export const FINDING_STATUSES = ['open', 'dispositioned', 'reopened', 'closed', 'withdrawn']
export const DISPOSITIONS = ['accepted', 'partially_accepted', 'rejected']
export const VERDICTS = ['acceptable', 'acceptable_with_findings', 'not_acceptable']
/** Varsayılan zorunlu roller (sözleşme §4.1) ve proje rolü anahtarları. */
export const DEFAULT_REQUIRED_ROLES = ['system_engineer', 'designer', 'test_engineer', 'pm']
/**
 * V4 (sahip kararı 5): görevli listesiyle kurulan projede varsayılan zorunlu görevler
 * (sunucudaki `reviewCommon.DUTY_REQUIRED_ROLES` ile aynı). Projede bu görevlerden üyesi olan varsa
 * sihirbaz onları önerir; yoksa eski dört rol aynen önerilir.
 */
export const DUTY_REQUIRED_ROLES = ['project_technical_lead', 'quality_assurance_lead']
export const dutyRequiredRoles = (members = []) => {
  const present = new Set(members.map((m) => m?.roleKey).filter(Boolean))
  return DUTY_REQUIRED_ROLES.filter((k) => present.has(k))
}
export const SCOPE_TYPES = ['document', 'nodes', 'items']

// --- Kampanyalar ---------------------------------------------------------------------
export const listCampaigns = (pid, params) => api.get(`${base(pid)}/review-campaigns`, params)
export const createCampaign = (pid, body) => api.post(`${base(pid)}/review-campaigns`, body)
export const getCampaign = (pid, id) => api.get(cbase(pid, id))
export const patchCampaign = (pid, id, body) => api.patch(cbase(pid, id), body)
export const addReviewer = (pid, id, body) => api.post(`${cbase(pid, id)}/reviewers`, body)
export const removeReviewer = (pid, id, userId) =>
  api.del(`${cbase(pid, id)}/reviewers/${enc(userId)}`)
/** Açık kampanyadan gözden geçiren çıkarma (14 §11.1): bulgular ve karar korunur, gerekçe zorunlu. */
export const removeOpenReviewer = (pid, id, userId, reason) =>
  api.post(`${cbase(pid, id)}/reviewers/${enc(userId)}/remove`, { reason })
export const waiveReviewer = (pid, id, userId, reason) =>
  api.post(`${cbase(pid, id)}/reviewers/${enc(userId)}/waive`, { reason })
export const changeModerator = (pid, id, userId, reason) =>
  api.post(`${cbase(pid, id)}/moderator`, { userId, reason })
export const openCampaign = (pid, id) => api.post(`${cbase(pid, id)}/open`, {})
export const startDisposition = (pid, id) => api.post(`${cbase(pid, id)}/start-disposition`, {})
export const closeCampaign = (pid, id, body = {}) => api.post(`${cbase(pid, id)}/close`, body)
export const cancelCampaign = (pid, id, reason) => api.post(`${cbase(pid, id)}/cancel`, { reason })

// --- Öğeler / işaret ---------------------------------------------------------------------
export const listCampaignItems = (pid, id, params) => api.get(`${cbase(pid, id)}/items`, params)
export const getItemDiff = (pid, id, itemId) =>
  api.get(`${cbase(pid, id)}/items/${enc(itemId)}/diff`)
export const markItem = (pid, id, itemId, reviewed = true) =>
  api.put(`${cbase(pid, id)}/items/${enc(itemId)}/mark`, { reviewed })
export const markItems = (pid, id, itemIds, reviewed = true) =>
  api.post(`${cbase(pid, id)}/items/mark`, { itemIds, reviewed })

// --- Faz 11: kapsam, katılımcı, gezinme, hatırlatma, toplu işlemler ----------------------------
/** Açık kampanyaya madde ekle: { scope: { type, documentId?, nodeIds? | items }, reason } (§Faz 11). */
export const addCampaignItems = (pid, id, body) => api.post(`${cbase(pid, id)}/items`, body)
export const removeCampaignItems = (pid, id, itemIds, reason) =>
  api.post(`${cbase(pid, id)}/items/remove`, { itemIds, reason })
export const patchReviewer = (pid, id, userId, body) =>
  api.patch(`${cbase(pid, id)}/reviewers/${enc(userId)}`, body)
export const replaceReviewer = (pid, id, userId, body) =>
  api.post(`${cbase(pid, id)}/reviewers/${enc(userId)}/replace`, body)
/** Tüm kapsamda sıradaki incelenmemiş öğe: { item|null, remaining, total }. */
export const nextUnreviewed = (pid, id, { after, dir = 1 } = {}) =>
  api.get(`${cbase(pid, id)}/next-unreviewed`, {
    ...(after ? { after } : {}),
    ...(dir < 0 ? { dir: -1 } : {}),
  })
/**
 * Bir öğenin yerleştiği belge (sözleşme 06 §ek: GET /requirements|testcases/:id -> documentPlacement).
 * Gereksinim ve test dışındaki öğe türlerinde (başlık/metin düğümü) null döner.
 */
export async function getItemPlacement(pid, entityType, entityId) {
  const path =
    entityType === 'requirement' ? 'requirements' : entityType === 'testcase' ? 'testcases' : null
  if (!path) return null
  const rec = await api.get(`${base(pid)}/${path}/${enc(entityId)}`)
  return rec?.documentPlacement || null
}
export const listChanges = (pid, id, params) => api.get(`${cbase(pid, id)}/changes`, params)
/** userId verilirse tek kişiye (hız sınırı 429 REMINDER_TOO_SOON); yoksa kararsız herkese. */
export const remindReviewers = (pid, id, userId) =>
  api.post(`${cbase(pid, id)}/remind`, userId ? { userId } : {})
export const bulkDisposition = (pid, id, body) =>
  api.post(`${cbase(pid, id)}/findings/bulk-disposition`, body)
export const applyProposals = (pid, id, body = {}) =>
  api.post(`${cbase(pid, id)}/apply-proposals`, body)
export const linkFindingThread = (pid, id, fid, threadId) =>
  api.put(`${cbase(pid, id)}/findings/${enc(fid)}/thread`, { threadId: threadId || null })

// --- Karar (verdict) -----------------------------------------------------------------------
export const submitVerdict = (pid, id, body) => api.put(`${cbase(pid, id)}/verdict`, body)

// --- Bulgular --------------------------------------------------------------------------------
export const listFindings = (pid, id, params) => api.get(`${cbase(pid, id)}/findings`, params)
export const getFinding = (pid, id, fid) => api.get(`${cbase(pid, id)}/findings/${enc(fid)}`)
export const createFinding = (pid, id, body) => api.post(`${cbase(pid, id)}/findings`, body)
export const patchFinding = (pid, id, fid, body) =>
  api.patch(`${cbase(pid, id)}/findings/${enc(fid)}`, body)
export const withdrawFinding = (pid, id, fid, reason) =>
  api.post(`${cbase(pid, id)}/findings/${enc(fid)}/withdraw`, reason ? { reason } : {})
export const dispositionFinding = (pid, id, fid, body) =>
  api.post(`${cbase(pid, id)}/findings/${enc(fid)}/disposition`, body)
export const verifyFinding = (pid, id, fid, note, { resolveThread = false } = {}) =>
  api.post(`${cbase(pid, id)}/findings/${enc(fid)}/verify`, {
    ...(note ? { note } : {}),
    ...(resolveThread ? { resolveThread: true } : {}),
  })
export const reopenFinding = (pid, id, fid, reason) =>
  api.post(`${cbase(pid, id)}/findings/${enc(fid)}/reopen`, { reason })

// --- Kayıt ve rapor ----------------------------------------------------------------------------
export const getRecord = (pid, id) => api.get(`${cbase(pid, id)}/record`)
export const listReviewRecords = (pid, params) => api.get(`${base(pid)}/review-records`, params)
/** GET .../report?format=docx|xlsx|json&lang=tr|en (sözleşme §5). */
export function buildReportPath(pid, id, { format = 'docx', lang } = {}) {
  const q = new URLSearchParams()
  q.set('format', ['docx', 'xlsx', 'json'].includes(format) ? format : 'docx')
  if (lang === 'tr' || lang === 'en') q.set('lang', lang)
  return `${cbase(pid, id)}/report?${q.toString()}`
}
export const downloadReport = (pid, id, opts) =>
  api.downloadFile(buildReportPath(pid, id, opts), {
    fallbackName: `Gozden-gecirme.${opts?.format === 'xlsx' ? 'xlsx' : 'docx'}`,
  })

// --- Belgeyi onayla (§6) ---------------------------------------------------------------------------
export const approveDocument = (pid, docId, body = {}) =>
  api.post(`${base(pid)}/spec-documents/${enc(docId)}/approve`, body)

// --- Görev kutusu (§8) ----------------------------------------------------------------------------------
export const getMyWork = (pid, params) => api.get(`${base(pid)}/my-work`, params)
export const getMyWorkCounts = (pid) =>
  cachedRead(`${base(pid)}/my-work/counts`, null, () => api.get(`${base(pid)}/my-work/counts`))
export const getAllMyWork = (params) => api.get('/me/work', params)
export const getAllMyWorkCounts = () => api.get('/me/work/counts')
export const getProjectAccessRoles = (pid, requestId) =>
  api.get(`/project-access/${enc(pid)}/roles`, { requestId })
export const decideProjectAccess = (pid, requestId, body) =>
  api.post(`/project-access/${enc(pid)}/${enc(requestId)}/decide`, body)

// --- Politika ---------------------------------------------------------------------------------------------
export const REVIEW_ERROR_CODES = [
  'INVALID_SCOPE',
  'EMPTY_SCOPE',
  'SCOPE_TOO_LARGE',
  'SCOPE_NOT_VISIBLE',
  'DOCUMENT_NOT_FOUND',
  'NO_REVIEWERS',
  'REQUIRED_ROLE_UNASSIGNED',
  'DUPLICATE_REVIEWER',
  'TOO_MANY_REVIEWERS',
  'REVIEWER_NOT_MEMBER',
  'REVIEWER_NOT_ELIGIBLE',
  'REVIEWER_NOT_FOUND',
  'INVALID_MODERATOR',
  'PROJECT_LEAD_REQUIRED',
  'INVALID_CAMPAIGN_STATE',
  'INVALID_FINDING_STATE',
  'ITEM_NOT_IN_SCOPE',
  'INVALID_FINDING_TYPE',
  'INVALID_SEVERITY',
  'INVALID_DISPOSITION',
  'INVALID_VERDICT',
  'PROPOSAL_REQUIRED',
  'NOT_A_REVIEWER',
  'DISPOSITION_NOT_ALLOWED',
  'VERDICT_ALREADY_GIVEN',
  'ALREADY_WAIVED',
  'CLOSE_BLOCKED',
  'CAMPAIGN_NOT_FOUND',
  'FINDING_NOT_FOUND',
  'RECORD_NOT_FOUND',
  'REVIEW_REQUIRED',
  'NOTHING_TO_APPROVE',
  'MODERATOR_REQUIRED',
  'NOTHING_TO_ADD',
  'NOTHING_TO_REMOVE',
  'ITEM_HAS_OPEN_FINDINGS',
  'BULK_PARTIAL_UNSUPPORTED',
  'REMINDER_TOO_SOON',
  'THREAD_NOT_FOUND',
  'SIGNATURE_REQUIRED',
  'SIGNATURE_INVALID',
]

/** Kampanya/bulgu hatası -> metin (önce kampanya kodları, sonra tartışma/öneri kodları). */
export function reviewErrorText(err, t, discussionText) {
  const code = err?.code
  if (code && REVIEW_ERROR_CODES.includes(code)) {
    return t(`review.err.${code}`, {
      roles: (err?.data?.roles || []).join(', '),
      status: err?.data?.status || '',
      n: Math.ceil((err?.data?.retryAfterSeconds || 0) / 60),
    })
  }
  return discussionText ? discussionText(err, t) : err?.message || t('review.err.generic')
}
