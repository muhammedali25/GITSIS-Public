// ============================================================================
//  approvalVoteEvents.js — madde panelinden verilen tek karar, açık olan İşlerim listesine bildirilir;
//  satır yeşile dönüp kayarak çıkar, liste ondan sonra yenilenir (toplu onayla aynı çıkış).
// ============================================================================
export const APPROVAL_VOTED_EVENT = 'gitsis:approval-voted'

let exiting = false
/** Çıkış animasyonu sürerken yazma bildirimiyle gelen liste yenilemesi beklemeli. */
export const isVoteExitPending = () => exiting
export const setVoteExitPending = (v) => {
  exiting = Boolean(v)
}

/** Panelde bir karar (onay / düzenleme iste / ret) başarıyla verildi. */
export function emitApprovalVoted(entityType, entityId) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(APPROVAL_VOTED_EVENT, { detail: { entityType, entityId } }))
}
