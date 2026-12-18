// ============================================================================
//  belgeOnayiInboxKeys.js — belge onayı: İşlerim bölümleri (bo.inbox.*) ve bildirimler (bo.notif.*).
//  belgeOnayiKeys.js içinde birleştirilir; TR/EN anahtar ve yer tutucu eşitliği sınanır.
// ============================================================================
export const BO_INBOX_STRINGS = {
  tr: {
    // --- İşlerim ---
    'bo.inbox.documentApprovals': 'Onayınızı bekleyen dokümanlar',
    'bo.inbox.documentApprovals.empty': 'Onayınızı bekleyen doküman yok',
    'bo.inbox.documentChangesRequested': 'Düzeltme istenen dokümanlarınız',
    'bo.inbox.documentChangesRequested.empty': 'Düzeltme istenen dokümanınız yok',
    'bo.inbox.round': 'Tur {n}',
    'bo.inbox.sentBy': 'Gönderen: {name}',
    'bo.inbox.pendingChanges': '{n} bekleyen değişiklik',
    'bo.inbox.state.waiting': 'Onayınız bekleniyor',
    'bo.inbox.state.changed': 'Doküman değişti',
    'bo.inbox.state.again': 'Yeniden bakmanız bekleniyor',
    'bo.inbox.state.requested': 'Düzeltme istediniz',
    // --- Bildirim türü etiketleri ---
    'bo.notif.type.approval_invalidated': 'Onayınız düştü',
    'bo.notif.type.approval_changes_requested': 'Düzeltme istendi',
    'bo.notif.type.approval_resubmitted': 'Yeniden bakın',
    'bo.notif.type.approval_withdrawn': 'Tur geri çekildi',
    'bo.notif.type.change_rejected': 'Değişiklik reddedildi',
    'bo.notif.type.change_accepted': 'Değişiklik kabul edildi',
  },
  en: {
    'bo.inbox.documentApprovals': 'Documents awaiting your approval',
    'bo.inbox.documentApprovals.empty': 'No document is awaiting your approval',
    'bo.inbox.documentChangesRequested': 'Your documents with requested changes',
    'bo.inbox.documentChangesRequested.empty': 'None of your documents has requested changes',
    'bo.inbox.round': 'Round {n}',
    'bo.inbox.sentBy': 'Sent by: {name}',
    'bo.inbox.pendingChanges': '{n} pending change(s)',
    'bo.inbox.state.waiting': 'Awaiting your approval',
    'bo.inbox.state.changed': 'Document changed',
    'bo.inbox.state.again': 'Please look again',
    'bo.inbox.state.requested': 'You requested changes',
    'bo.notif.type.approval_invalidated': 'Approval invalidated',
    'bo.notif.type.approval_changes_requested': 'Changes requested',
    'bo.notif.type.approval_resubmitted': 'Look again',
    'bo.notif.type.approval_withdrawn': 'Round withdrawn',
    'bo.notif.type.change_rejected': 'Change rejected',
    'bo.notif.type.change_accepted': 'Change accepted',
  },
}
