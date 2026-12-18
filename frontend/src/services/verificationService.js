// ============================================================================
//  verificationService.js — Adım 10: test ortamı / planı / döngüsü, kusur kaydı, çoklu kanıt eki.
//  Sözleşme: denetim/yol-haritasi/16-dogrulama-rapor-yonetim-api-sozlesmesi.md §4–§6.
//  Tüm çağrılar apiClient üzerindedir; hata gövdesi `err.data` (allowed, from, to, documentLevel ...).
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`

// --- Test ortamları (§4) -----------------------------------------------------------------------
export const listEnvironments = (pid, { all = false } = {}) =>
  api.get(`${base(pid)}/test-environments`, all ? { all: 1 } : undefined)
/** body: { name, description?, configuration? } */
export const createEnvironment = (pid, body) => api.post(`${base(pid)}/test-environments`, body)
/** body: { name?, description?, configuration?, isActive? } */
export const updateEnvironment = (pid, id, body) =>
  api.patch(`${base(pid)}/test-environments/${enc(id)}`, body)

// --- Test planları ---------------------------------------------------------------------------
export const listPlans = (pid, params) => api.get(`${base(pid)}/test-plans`, params)
/** body: { title, description?, clearanceLevel?, testCaseIds? } */
export const createPlan = (pid, body) => api.post(`${base(pid)}/test-plans`, body)
export const getPlan = (pid, id) => api.get(`${base(pid)}/test-plans/${enc(id)}`)
/** body: { title?, description?, status?, clearanceLevel?, expectedVersion?, reason? } */
export const updatePlan = (pid, id, body) => api.patch(`${base(pid)}/test-plans/${enc(id)}`, body)
export const addPlanItems = (pid, id, testCaseIds) =>
  api.post(`${base(pid)}/test-plans/${enc(id)}/items`, { testCaseIds })
export const removePlanItems = (pid, id, testCaseIds, reason) =>
  api.post(`${base(pid)}/test-plans/${enc(id)}/items/remove`, {
    testCaseIds,
    ...(reason ? { reason } : {}),
  })

// --- Döngüler -----------------------------------------------------------------------------------
/** body: { name?, build?, environmentId?, plannedStart?, plannedEnd? } */
export const createCycle = (pid, planId, body) =>
  api.post(`${base(pid)}/test-plans/${enc(planId)}/cycles`, body)
export const getCycle = (pid, cycleId) => api.get(`${base(pid)}/test-cycles/${enc(cycleId)}`)
/** body: { name?, build?, environmentId?, plannedStart?, plannedEnd?, status?, expectedVersion?, reason? } */
export const updateCycle = (pid, cycleId, body) =>
  api.patch(`${base(pid)}/test-cycles/${enc(cycleId)}`, body)

/** Döngü durum akışı (sözleşme §4): planned → in_progress | cancelled, in_progress → completed | cancelled. */
export const CYCLE_TRANSITIONS = {
  planned: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
}
export const CYCLE_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled']
export const PLAN_STATUSES = ['draft', 'active', 'closed']

// --- Kusurlar (§5) ----------------------------------------------------------------------------------
/** params: { status?: 'open' | <durum>, testCaseId?, cycleId?, requirementId? } */
export const listDefects = (pid, params) => api.get(`${base(pid)}/defects`, params)
/** body: { testRunId? | testCaseId?, title?, description?, severity?, stepIndex?, requirementIds?, assigneeId?, externalRef?, clearanceLevel? } */
export const createDefect = (pid, body) => api.post(`${base(pid)}/defects`, body)
export const getDefect = (pid, id) => api.get(`${base(pid)}/defects/${enc(id)}`)
/** body: { title?, description?, severity?, status?, resolution?, assigneeId?, externalRef?, clearanceLevel?, expectedVersion?, reason? } */
export const updateDefect = (pid, id, body) => api.patch(`${base(pid)}/defects/${enc(id)}`, body)
/** body: { entityType: 'testrun' | 'testcase' | 'requirement', entityId, kind?: 'reveals' | 'affects' } */
export const addDefectLink = (pid, id, body) =>
  api.post(`${base(pid)}/defects/${enc(id)}/links`, body)
export const removeDefectLink = (pid, id, linkId, reason) =>
  api.post(`${base(pid)}/defects/${enc(id)}/links/remove`, { linkId, reason })

export const DEFECT_SEVERITIES = ['critical', 'major', 'minor', 'trivial']
export const DEFECT_STATUSES = ['open', 'in_progress', 'resolved', 'verified', 'closed', 'rejected']
/** Durum akışı (sözleşme §5); `reasonTo`: gerekçe isteyen hedefler, `resolution`: çözüm isteyen. */
export const DEFECT_TRANSITIONS = {
  open: ['in_progress', 'resolved', 'rejected'],
  in_progress: ['open', 'resolved', 'rejected'],
  resolved: ['verified', 'open'],
  verified: ['closed', 'open'],
  closed: ['open'],
  rejected: ['open'],
}
/** Gerekçe isteyen geçiş: hedef `rejected` ya da yeniden açma (`→ open`). */
export const defectNeedsReason = (from, to) =>
  to === 'rejected' || (to === 'open' && from !== 'open')
export const defectNeedsResolution = (to) => to === 'resolved'
export const OPEN_DEFECT_STATUSES = ['open', 'in_progress', 'resolved']

// --- Ekler (§6) ---------------------------------------------------------------------------------------
export const ATTACHMENT_ENTITY_TYPES = ['testrun', 'requirement', 'testcase', 'defect']
export const listAttachments = (pid, entityType, entityId) =>
  api.get(`${base(pid)}/attachments`, { entityType, entityId })
/** body: { entityType, entityId, documentId, summary? } */
export const createAttachment = (pid, body) => api.post(`${base(pid)}/attachments`, body)
export const invalidateAttachment = (pid, id, reason) =>
  api.post(`${base(pid)}/attachments/${enc(id)}/invalidate`, { reason })
export const deleteAttachment = (pid, id, reason) =>
  api.del(`${base(pid)}/attachments/${enc(id)}`, { reason })

// --- Doğrulama matrisi (§5 son, §12) -----------------------------------------------------------------
export const getVerificationMatrix = (pid, params) =>
  api.get(`${base(pid)}/reports/verification-matrix`, params)

// --- D17: proje çapında koşum geçmişi --------------------------------------------------------------
export const RUNS_PAGE = 50
/**
 * En yeniden eskiye koşumlar. Sonraki sayfanın imleci `X-Next-Before-Seq` başlığındadır (dolu sayfada);
 * başlık okunamazsa dolu sayfanın son satırının `seq` değeri kullanılır. Yanıt: { rows, nextBeforeSeq }.
 */
export async function listProjectRuns(pid, { beforeSeq = null, limit = RUNS_PAGE } = {}) {
  try {
    const res = await api.http.get(`${base(pid)}/testruns`, {
      params: { limit, ...(beforeSeq ? { beforeSeq } : {}) },
    })
    const rows = Array.isArray(res?.data) ? res.data : []
    const header = res?.headers?.['x-next-before-seq'] ?? res?.headers?.get?.('x-next-before-seq')
    const fallback = rows.length === limit && rows.length ? rows[rows.length - 1].seq : null
    const next = header ? Number(header) : fallback
    return { rows, nextBeforeSeq: Number.isFinite(next) && next > 0 ? next : null }
  } catch (err) {
    throw api.toError(err)
  }
}
