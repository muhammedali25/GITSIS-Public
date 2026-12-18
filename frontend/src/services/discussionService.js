// ============================================================================
//  discussionService.js — Zincirli yorumlar, değişiklik önerileri ve izleme (Aşama 2).
//  Sözleşme: denetim/yol-haritasi/07-asama2-api-sozlesmesi.md (§2, §3, §7.3).
//  Tüm çağrılar apiClient üzerindedir. Hata gövdesi `err.data`, kod `err.code`.
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'

const base = (pid) => `/projects/${pid}`
const enc = encodeURIComponent

/** 'requirement' | 'testcase' | 'documentNode' | 'glossary' (sözleşme öğe türleri). */
export const THREAD_ENTITY_TYPES = ['requirement', 'testcase', 'documentNode', 'glossary', 'hazard']
export const THREAD_FILTERS = ['active', 'resolved', 'all']

// --- Zincirler ------------------------------------------------------------------
// İptal sinyali taşıyan çağrı paylaşılmaz (her çağıran kendi isteğini iptal edebilmeli).
export const listThreads = (pid, params, config) =>
  config
    ? api.get(`${base(pid)}/threads`, params, config)
    : cachedRead(`${base(pid)}/threads`, params, () => api.get(`${base(pid)}/threads`, params))
export const getThread = (pid, id) => api.get(`${base(pid)}/threads/${enc(id)}`)
export const createThread = (pid, body, config) =>
  api.post(`${base(pid)}/threads`, body, ...(config ? [config] : []))
export const addThreadComment = (pid, threadId, body, config) =>
  api.post(`${base(pid)}/threads/${enc(threadId)}/comments`, body, ...(config ? [config] : []))
export const editThreadComment = (pid, threadId, commentId, body, config) =>
  api.patch(
    `${base(pid)}/threads/${enc(threadId)}/comments/${enc(commentId)}`,
    body,
    ...(config ? [config] : []),
  )
export const deleteThreadComment = (pid, threadId, commentId, reason, config) =>
  api.del(
    `${base(pid)}/threads/${enc(threadId)}/comments/${enc(commentId)}`,
    { reason },
    ...(config ? [config] : []),
  )
export const getCommentHistory = (pid, threadId, commentId, config) =>
  api.get(
    `${base(pid)}/threads/${enc(threadId)}/comments/${enc(commentId)}/history`,
    ...(config ? [undefined, config] : []),
  )
export const resolveThread = (pid, threadId, note, config) =>
  api.post(
    `${base(pid)}/threads/${enc(threadId)}/resolve`,
    note ? { note } : {},
    ...(config ? [config] : []),
  )
export const reopenThread = (pid, threadId, reason, config) =>
  api.post(
    `${base(pid)}/threads/${enc(threadId)}/reopen`,
    reason ? { reason } : {},
    ...(config ? [config] : []),
  )
export const listMentionable = (pid, { entityType, entityId, q }, config) =>
  api.get(`${base(pid)}/mentionable`, { entityType, entityId, q }, ...(config ? [config] : []))

// --- Değişiklik önerileri ---------------------------------------------------------
export const listProposals = (pid, params) => api.get(`${base(pid)}/proposals`, params)
export const getProposal = (pid, id) => api.get(`${base(pid)}/proposals/${enc(id)}`)
const postProposal = (path, body, config) =>
  config === undefined ? api.post(path, body) : api.post(path, body, config)
export const createProposal = (pid, body, config) =>
  postProposal(`${base(pid)}/proposals`, body, config)
export const acceptProposal = (pid, id, body = {}) =>
  api.post(`${base(pid)}/proposals/${enc(id)}/accept`, body)
export const partialProposal = (pid, id, body, config) =>
  postProposal(`${base(pid)}/proposals/${enc(id)}/partial`, body, config)
export const rejectProposal = (pid, id, reason) =>
  api.post(`${base(pid)}/proposals/${enc(id)}/reject`, { reason })
export const withdrawProposal = (pid, id, reason) =>
  api.post(`${base(pid)}/proposals/${enc(id)}/withdraw`, reason ? { reason } : {})

// --- İzleme -------------------------------------------------------------------------
export const listWatches = (pid, params) => api.get(`${base(pid)}/watches`, params)
export const watch = (pid, entityType, entityId) =>
  api.post(`${base(pid)}/watches`, { entityType, entityId })
export const unwatch = (pid, entityType, entityId) =>
  api.del(`${base(pid)}/watches/${enc(entityType)}/${enc(entityId)}`)

// --- Öneri alanları (sözleşme §3.1) ------------------------------------------------------
/** Öğe türüne göre önerilebilir alanlar: { field, kind: 'text'|'html'|'method'|'attr' }. */
export function proposalFieldsFor(entityType, { nodeKind } = {}) {
  if (entityType === 'requirement')
    return [
      { field: 'title', kind: 'text' },
      { field: 'description', kind: 'html' },
      { field: 'plannedVerificationMethod', kind: 'method' },
    ]
  if (entityType === 'testcase')
    return [
      { field: 'title', kind: 'text' },
      { field: 'description', kind: 'html' },
      { field: 'preconditions', kind: 'html' },
      { field: 'verificationMethod', kind: 'tmethod' },
    ]
  if (entityType === 'documentNode')
    return nodeKind === 'heading'
      ? [{ field: 'heading', kind: 'text' }]
      : [{ field: 'body', kind: 'html' }]
  return []
}

/** Çapa alanları (sözleşme §2.1). */
export const ANCHOR_FIELDS = {
  requirement: ['title', 'description'],
  testcase: ['title', 'description', 'preconditions'],
  documentNode: ['heading', 'body'],
  glossary: ['term', 'definition'],
  hazard: ['title', 'description'],
}

/** Yorum / öneri hata kodları -> i18n anahtarı (`review.err.<KOD>`); bilinmeyen: sunucu metni. */
export const DISCUSSION_ERROR_CODES = [
  'MENTION_NOT_ALLOWED',
  'INVALID_ANCHOR',
  'INVALID_CLEARANCE',
  'COMMENT_DELETED',
  'THREAD_ALREADY_RESOLVED',
  'THREAD_NOT_RESOLVED',
  'THREAD_NOT_FOUND',
  'NO_CHANGE',
  'PROPOSAL_STALE',
  'PROPOSAL_NOT_OPEN',
  'PROPOSAL_NOT_FOUND',
  'FOUR_EYES',
  'ITEM_APPROVAL_LOCKED',
  'ITEM_LOCKED',
  'VERSION_CONFLICT',
  'REASON_REQUIRED',
  'PERMISSION_DENIED',
  'INVALID_FIELD',
  'SIGNATURE_REQUIRED',
  'SIGNATURE_INVALID',
  'account_locked',
]

/** Hata -> kullanıcı metni. `t`: i18n; kilit sahibi/ad gibi alanlar `err.data`dan okunur. */
export function discussionErrorText(err, t, fallbackKey = 'review.err.generic') {
  const code = err?.code
  if (code && DISCUSSION_ERROR_CODES.includes(code)) {
    const holder = err?.data?.holder
    return t(`review.err.${code}`, {
      name: holder?.name || '',
      status: err?.data?.status || '',
    })
  }
  return err?.message || t(fallbackKey)
}
