// ============================================================================
//  documentChangesService.js — Belge içi değişiklik izleme ve bekleyen değişiklikler
//  (07-belge-onayi-tasarimi §3, §5.1). Uçlar `/projects/:pid/spec-documents/:docId` altındadır:
//    GET  changes?since=…&userId=…           blok başına fark (noktalama düzeyi), düzenlemeler
//    GET  changes/pending?status=…           bekleyen (ve karara bağlanmış) değişiklikler
//    POST changes/:id/accept|reject|withdraw tekil karar (kabul/ret: belge yöneticisi; geri çek: yazar)
//    POST changes/resolve                    toplu karar { action, all | userId | ids, note }
//    POST changes/revert                     bir bloğu (ya da alanını) since noktasına döndürür
//    POST visit                              "son bakışımdan beri" için bakış damgası
// ============================================================================
import { get, post } from './apiClient.js'
import { specErrorText } from './specDocumentsService.js'

const enc = encodeURIComponent
const docPath = (pid, docId) => `/projects/${enc(pid)}/spec-documents/${enc(docId)}`

export const getDocumentChanges = (pid, docId, { since, userId } = {}, config) =>
  get(
    `${docPath(pid, docId)}/changes`,
    { ...(since ? { since } : {}), ...(userId ? { userId } : {}) },
    config,
  )

export const listPendingChanges = (pid, docId, status = 'all', config) =>
  get(`${docPath(pid, docId)}/changes/pending`, { status }, config)

export const acceptChange = (pid, docId, changeId) =>
  post(`${docPath(pid, docId)}/changes/${enc(changeId)}/accept`, {})

export const rejectChange = (pid, docId, changeId, note) =>
  post(`${docPath(pid, docId)}/changes/${enc(changeId)}/reject`, note ? { note } : {})

export const withdrawChange = (pid, docId, changeId) =>
  post(`${docPath(pid, docId)}/changes/${enc(changeId)}/withdraw`, {})

/** scope: { all: true } | { userId } | { ids: [...] } */
export const resolveChanges = (pid, docId, action, scope, note) =>
  post(`${docPath(pid, docId)}/changes/resolve`, {
    action,
    ...scope,
    ...(note ? { note } : {}),
  })

export const revertChange = (pid, docId, body) =>
  post(`${docPath(pid, docId)}/changes/revert`, body)

export const markDocumentVisit = (pid, docId) => post(`${docPath(pid, docId)}/visit`, {})

/** Onay görünümü (yalnız "onayımdan sonrakiler" için kendi karar zamanım okunur). */
export const getDocumentApprovalView = (pid, docId) => get(`${docPath(pid, docId)}/approval`)

// Bu ucun hata kodları -> arayüz dili (bd.err.*); bilinmeyenler belge hata metnine düşer.
export const CHANGE_ERROR_CODES = [
  'OWN_CHANGE',
  'NOT_CHANGE_AUTHOR',
  'CHANGE_NOT_FOUND',
  'CHANGE_NOT_PENDING',
  'DOCUMENT_PERMISSIONS_FORBIDDEN',
  'REVERT_ADDED_BLOCK',
  'BASELINE_NOT_FOUND',
  'NODE_NOT_FOUND',
  'ITEM_LOCKED',
  'DOCUMENT_APPROVED',
  'DOCUMENT_MANAGER_REQUIRED',
  'DOCUMENT_GRANT_CONTENT_ONLY',
  'REMOVAL_VIA_DOCUMENT',
]

export function changeErrorText(err, t) {
  const code = err?.code
  if (code && CHANGE_ERROR_CODES.includes(code)) return t(`bd.err.${code}`)
  return specErrorText(err, t, 'bd.err.generic')
}
