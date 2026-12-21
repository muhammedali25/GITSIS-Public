// ============================================================================
//  documentApprovalService.js — belge düzeyinde onay (07-belge-onayi-tasarimi §2, §5).
//  Katılımcılar (belge yetkileri), onay görünümü, tur (gönder / karar / geri al / yeniden bak /
//  geri çek / hatırlat / yeniden aç / devir), tur ayrıntısı ve sahiplik devri.
//  Değişiklik izleme uçları ayrı dosyadadır (documentChangesService.js).
// ============================================================================
import * as api from './apiClient.js'

const D = (pid, docId) => `/projects/${pid}/spec-documents/${encodeURIComponent(docId)}`

/** GET onay görünümü: { state, rights, approvers, currentRound, pastRounds, myDecision, … } */
export const getApprovalView = (pid, docId) => api.get(`${D(pid, docId)}/approval`)

/** GET katılımcılar (yalnız belge yöneticisi; aksi 403 DOCUMENT_PERMISSIONS_FORBIDDEN). */
export const getParticipants = (pid, docId) => api.get(`${D(pid, docId)}/participants`)

/** PUT katılımcılar: { approvers: [{ userId, editAlways }], editors: [userId] }. */
export const saveParticipants = (pid, docId, body) => api.put(`${D(pid, docId)}/participants`, body)

/** PATCH belge sahibi (sahiplik devri; yalnız belge yöneticisi). */
export const transferOwnership = (pid, docId, ownerId) => api.patch(`${D(pid, docId)}`, { ownerId })

/** POST onaya gönder (yeni tur): { note?, dueAt?, password? } (not gerekçe olarak da kullanılır). */
export const sendForApproval = (pid, docId, body = {}) =>
  api.post(`${D(pid, docId)}/approval`, body)

/** POST karar: { decision: 'approve' | 'changes', comment?, password? }. */
export const decideApproval = (pid, docId, body) =>
  api.post(`${D(pid, docId)}/approval/decision`, body)

/** DELETE kendi kararını geri al. */
export const withdrawDecision = (pid, docId) => api.del(`${D(pid, docId)}/approval/decision`)

/** POST "Düzeltmeleri yaptım, yeniden bakın": { note? }. */
export const resubmitApproval = (pid, docId, body = {}) =>
  api.post(`${D(pid, docId)}/approval/resubmit`, body)

/** POST turu geri çek: { reason, password? }. */
export const withdrawRound = (pid, docId, body, config) =>
  api.post(`${D(pid, docId)}/approval/withdraw`, body, config)

/** POST hatırlat (yalnız belge yöneticisi). */
export const remindApproval = (pid, docId, body = {}) =>
  api.post(`${D(pid, docId)}/approval/remind`, body)

/** GET tur ayrıntısı: RoundView + { closedBy, startVersions, endVersions, changes }. */
export const getRound = (pid, docId, roundId) =>
  api.get(`${D(pid, docId)}/approval/rounds/${encodeURIComponent(roundId)}`)

/** POST yeniden aç: { reason, password? }. */
export const reopenDocument = (pid, docId, body) => api.post(`${D(pid, docId)}/reopen`, body)

/** POST devir: { toId, reason, fromId? }. */
export const delegateApproval = (pid, docId, body) =>
  api.post(`${D(pid, docId)}/approval/delegate`, body)

/**
 * Bir andan beri değişenler (GET /changes?since=<ISO>): { total, othersSinceCount }.
 * "Onayınızdan beri N değişiklik" satırı yalnız `othersSinceCount` (başkalarının değişiklikleri)
 * kullanır; sunucu alanı vermezse null döner ve satır gösterilmez.
 */
export async function changesSince(pid, docId, sinceIso) {
  const out = await api.get(`${D(pid, docId)}/changes`, { since: sinceIso })
  const others = out?.othersSinceCount
  return {
    total: Number(out?.total) || 0,
    othersSinceCount: Number.isFinite(Number(others)) && others !== null ? Number(others) : null,
  }
}
