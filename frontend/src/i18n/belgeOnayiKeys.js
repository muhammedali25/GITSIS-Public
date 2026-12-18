// ============================================================================
//  belgeOnayiKeys.js — belge düzeyinde onay (07-belge-onayi-tasarimi): onay paneli, belge
//  yetkileri, harita rozeti ve hata kodları (bo.*). Alt dosyalar: İşlerim ve bildirimler
//  (belgeOnayiInboxKeys.js), madde blokları (belgeOnayiItemKeys.js), eski gözden geçirmeler ve
//  onay kuralı kartı (belgeOnayiLegacyKeys.js). translations.js sonunda STRINGS'e birleştirilir.
// ============================================================================
import { BO_INBOX_STRINGS } from './belgeOnayiInboxKeys.js'
import { BO_ITEM_STRINGS } from './belgeOnayiItemKeys.js'
import { BO_LEGACY_STRINGS } from './belgeOnayiLegacyKeys.js'

const tr = {
  // --- Hata kodları (utils/errors.js -> bo.err.<KOD>) ---
  'bo.err.DOCUMENT_PERMISSIONS_FORBIDDEN':
    'Doküman yetkilerini yalnız doküman sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü ve Yönetici değiştirebilir.',
  'bo.err.APPROVER_IS_OWNER':
    'Dört göz ilkesi: doküman sahibi kendi dokümanının onaylayanı olamaz.',
  'bo.err.NOTHING_TO_APPROVE': 'Dokümanda onaylanacak madde yok.',
  'bo.err.APPROVAL_ALREADY_OPEN': 'Doküman zaten onayda.',
  'bo.err.DOCUMENT_APPROVED': 'Doküman onaylandı; değiştirmek için önce yeniden açın.',
  'bo.err.COMMENT_REQUIRED': 'Bir not yazın.',
  'bo.err.APPROVAL_NOT_OPEN': 'Doküman şu anda onayda değil.',
  'bo.err.NOT_AN_APPROVER': 'Bu dokümanın onaylayanları arasında değilsiniz.',
  'bo.err.APPROVAL_ROUND_CHANGED': 'Onay turu bu arada değişti; güncel hâli yüklendi.',
  'bo.err.DECISION_NOT_FOUND': 'Geri alınacak bir kararınız yok.',
  'bo.err.NOTHING_TO_RESUBMIT': 'Yanıt bekleyen düzeltme isteği yok.',
  'bo.err.ROUND_NOT_FOUND': 'Onay turu bulunamadı.',
  'bo.err.APPROVAL_NOT_SENT': 'Doküman onaya gönderilmemiş.',
  'bo.err.REOPEN_FORBIDDEN':
    'Dokümanı yalnız doküman sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü ve Yönetici yeniden açabilir.',
  'bo.err.NOT_IN_DOCUMENT': 'Onaya göndermek için maddeyi bir dokümana yerleştirin.',
  'bo.err.DOCUMENT_REOPEN_REQUIRED':
    'Madde onaylı bir dokümanda; kilidi açmak için dokümanı yeniden açın.',
  'bo.err.REASON_REQUIRED': 'Gerekçe zorunlu (en az 3 harf ya da rakam).',
  'bo.err.INVALID_FIELD': 'Girilen değerlerden biri geçersiz; denetleyip yeniden deneyin.',
  'bo.err.DOCUMENT_NOT_FOUND': 'Doküman bulunamadı ya da artık görülemiyor.',
  'bo.err.HIDDEN_ITEMS':
    'Dokümanda görme yetkiniz olmayan maddeler var; bu işlemi daha yetkili bir yönetici yapmalı.',
  'bo.err.APPROVAL_VIA_ROUND':
    'Durumu elle “Onaylandı” olarak değiştiremezsiniz. Dokümanı onaya gönderin.',
  'bo.err.PLACE_REQUIRES_WRITE':
    'Var olan bir maddeyi dokümana yerleştirmek için o madde türünde yazma yetkiniz olmalı; yeni madde ekleyebilirsiniz.',
  'bo.err.DOCUMENT_MANAGER_REQUIRED':
    'Bu işlemi yalnız doküman sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü ve Yönetici yapabilir.',
  'bo.err.DOCUMENT_GRANT_CONTENT_ONLY':
    'Yalnızca içeriği düzenleyebilirsiniz. Üst maddeyi, atananları, gizlilik derecesini ve doküman özelliklerini doküman yöneticisi değiştirir.',
  'bo.err.REMOVAL_VIA_DOCUMENT':
    'Madde onay sürecindeki bir dokümanda; bloğu dokümanda silin (silme önerisi açılır).',
  'bo.err.PENDING_CHANGES': 'Bekleyen değişiklikler sonuçlanmadan doküman onaylanamaz.',
  'bo.err.FOUR_EYES_OWNER':
    'Dört göz ilkesi: onaylayanlardan biri doküman sahibi olamaz; önce onaylayanlardan çıkarın.',
  // --- Onay paneli ---
  'bo.err.FOUR_EYES_DOCUMENT': 'Dört göz ilkesi: doküman sahibi kendi dokümanını onaylayamaz.',
  'bo.chip.draft': 'Onaya gönder',
  'bo.chip.open': 'Onayda {ok}/{n}',
  'bo.chip.waitingMe': 'Onayınız bekleniyor',
  'bo.chip.completed': 'Onaylandı',
  'bo.panel.title': 'Doküman onayı',
  'bo.panel.loading': 'Yükleniyor…',
  'bo.panel.round': 'Tur {no}',
  'bo.panel.progress': '{ok}/{n} onayladı',
  'bo.panel.sentBy': '{name} gönderdi · {date}',
  'bo.panel.completedAt': 'Onaylandı · {date}',
  'bo.panel.owner': 'Doküman sahibi: {name}',
  'bo.panel.more': 'Diğer işlemler',
  'bo.form.close': 'Kapat',
  'bo.menu.signoffXlsx': 'Onay imza özeti (XLSX)',
  'bo.panel.noApprovers': 'Henüz onaylayan seçilmedi.',
  'bo.panel.noCompletedApprovers': 'Tamamlanan turun onaylayan kayıtları bulunamadı.',
  'bo.state.draft': 'Taslak',
  'bo.state.open': 'Onayda',
  'bo.state.completed': 'Onaylandı',
  'bo.st.waiting': 'Bekliyor',
  'bo.st.approved': 'Onayladı',
  'bo.st.invalidated': 'Onayı düştü — doküman değişti',
  'bo.st.changes': 'Düzeltme istedi',
  'bo.st.answered': 'Yeniden bakması bekleniyor',
  'bo.pending.count': 'Bekleyen {n} değişiklik',
  'bo.pending.blocks': 'Bekleyen {n} değişiklik sonuçlanınca doküman onaylanır.',
  'bo.pending.hidden':
    '{n} bekleyen değişikliği görme yetkiniz yok; daha yetkili bir yönetici sonuçlandırmalı.',
  'bo.dec.addNote': 'Not ekle',
  'bo.dec.noteOptional': 'Not (isteğe bağlı)',
  'bo.dec.changesNote': 'Ne düzeltilmeli?',
  'bo.dec.noteRequired': 'Düzeltme isterken ne yapılması gerektiğini yazın.',
  'bo.dec.approve': 'Onayla',
  'bo.dec.changes': 'Düzeltme iste',
  'bo.dec.undo': 'Kararımı geri al',
  'bo.dec.youApproved': 'Onayladınız · {date}',
  'bo.dec.youAsked': 'Düzeltme istediniz · {date}',
  'bo.dec.invalidated': 'Onayınızdan sonra doküman değişti; yeniden karar verin.',
  'bo.dec.since': 'Onayınızdan beri {n} değişiklik',
  'bo.dec.sinceChanges': 'Düzeltme isteğinizden beri {n} değişiklik',
  'bo.dec.saved': 'Kararınız kaydedildi.',
  'bo.dec.blockedFourEyes':
    'Kararınız kaydedildi; doküman sahibi onaylayanlar arasında olduğu için tur tamamlanamaz (dört göz ilkesi).',
  'bo.dec.completed': 'Doküman onaylandı.',
  'bo.dec.withdrawn': 'Kararınız geri alındı.',
  'bo.send.block.none': 'Onaylayan seçilmedi; doküman yetkilerinden ekleyin.',
  'bo.send.block.min': 'En az {n} onaylayan gerekir.',
  'bo.send.block.owner': 'Dört göz ilkesi: doküman sahibi onaylayanlar arasında olamaz.',
  'bo.send.block.empty': 'Dokümanda onaylanacak madde yok.',
  'bo.send.note': 'Onaylayanlara not (isteğe bağlı)',
  'bo.send.extras': 'Not / son tarih ekle',
  'bo.sign.send': 'Onaya gönderme',
  'bo.sign.withdraw': 'Onaydan geri çekme',
  'bo.send.action': 'Onaya gönder',
  'bo.send.done': 'Doküman onaya gönderildi; {names} bilgilendirildi.',
  'bo.send.doneShort': 'Doküman onaya gönderildi.',
  'bo.manage.remind': 'Hatırlat',
  'bo.manage.resubmit': 'Düzeltmeleri yaptım, yeniden bakın',
  'bo.manage.resubmitted': 'Düzeltme isteyenler bilgilendirildi.',
  'bo.manage.withdraw': 'Onaydan geri çek',
  'bo.manage.withdrawReason': 'Gerekçe (en az 3 harf ya da rakam)',
  'bo.manage.withdrawConfirm': 'Geri çek',
  'bo.manage.withdrawn': 'Doküman onaydan geri çekildi.',
  'bo.reopen.action': 'Yeniden aç',
  'bo.reopen.warning': 'Dokümandaki bütün onaylar sıfırlanır; doküman yeniden onaya gönderilmeli.',
  'bo.reopen.hint': 'Gerekçe geçmişe yazılır ve önceki onaylayanlara gider.',
  'bo.round.past': 'Önceki turlar ({n})',
  'bo.round.row': 'Tur {no} · {status} · {date}',
  'bo.round.status.open': 'Onayda',
  'bo.round.status.completed': 'Onaylandı',
  'bo.round.status.withdrawn': 'Geri çekildi',
  'bo.round.approvedBy': 'Onaylayanlar: {names}',
  'bo.round.reason': 'Gerekçe: {reason}',
  'bo.round.changes': 'Bu turda değişen blok: {n}',
  // --- Belge yetkileri ---
  'bo.perm.open': 'Doküman yetkileri',
  'bo.perm.title': 'Doküman yetkileri',
  'bo.perm.ownerTag': '(sahip)',
  'bo.perm.change': 'Değiştir',
  'bo.perm.transferTo': 'Yeni sahibi seçin',
  'bo.perm.transferConfirm': 'Devret',
  'bo.perm.search': 'Üye ara',
  'bo.perm.member': 'Üye',
  'bo.perm.approves': 'Onaylar',
  'bo.perm.ownerOnly':
    'İçeriği yalnızca doküman sahibi düzenler. Onay kararı dokümanın tamamı için verilir.',
  'bo.perm.approvesFor': '{name} onaylar',
  'bo.perm.nobody': 'Eşleşen üye yok.',
  'bo.perm.countLow': 'En az {min} onaylayan gerekir; şu an {n}.',
  'bo.perm.tip.approves': 'Dokümanı onaylar; açık turda kararı beklenir.',
  'bo.perm.tip.ownerFourEyes': 'Dört göz ilkesi: doküman sahibi kendi dokümanını onaylayamaz.',
  'bo.perm.tip.ineligible':
    'Bu kişi projenin etkin üyesi değil. Yalnızca listeden çıkarabilirsiniz.',
  'bo.perm.impact.removed': 'Kararı silinecek: {names}',
  'bo.perm.impact.added': 'Onay isteği gidecek: {names}',
  'bo.perm.save': 'Kaydet',
  'bo.props.viaRound': 'Onay durumu yalnız doküman onay turuyla değişir.',
  // --- Belge haritası rozeti ---
  'bo.map.open': 'Onayda {ok}/{n}',
  'bo.map.waitingMe': 'Sizi bekliyor',
  'bo.map.completed': 'Onaylandı',
}

const en = {
  'bo.err.DOCUMENT_PERMISSIONS_FORBIDDEN':
    'Only the document owner, the project manager, the project technical lead and the Administrator can change document permissions.',
  'bo.err.APPROVER_IS_OWNER':
    'Four-eyes principle: the document owner cannot approve their own document.',
  'bo.err.NOTHING_TO_APPROVE': 'The document has no items to approve.',
  'bo.err.APPROVAL_ALREADY_OPEN': 'The document is already in approval.',
  'bo.err.DOCUMENT_APPROVED': 'The document is approved; reopen it before changing it.',
  'bo.err.COMMENT_REQUIRED': 'Write a note.',
  'bo.err.APPROVAL_NOT_OPEN': 'The document is not in approval right now.',
  'bo.err.NOT_AN_APPROVER': 'You are not one of the approvers of this document.',
  'bo.err.APPROVAL_ROUND_CHANGED':
    'The approval round changed in the meantime; the current state is loaded.',
  'bo.err.DECISION_NOT_FOUND': 'You have no decision to withdraw.',
  'bo.err.NOTHING_TO_RESUBMIT': 'No change request is waiting for an answer.',
  'bo.err.ROUND_NOT_FOUND': 'Approval round not found.',
  'bo.err.APPROVAL_NOT_SENT': 'The document has not been sent for approval.',
  'bo.err.REOPEN_FORBIDDEN':
    'Only the document owner, the project manager, the project technical lead and the Administrator can reopen the document.',
  'bo.err.NOT_IN_DOCUMENT': 'Place the item in a document to send it for approval.',
  'bo.err.DOCUMENT_REOPEN_REQUIRED':
    'The item is in an approved document; reopen the document to unlock it.',
  'bo.err.REASON_REQUIRED': 'A reason is required (at least 3 letters or digits).',
  'bo.err.INVALID_FIELD': 'One of the values is not valid; check it and try again.',
  'bo.err.DOCUMENT_NOT_FOUND': 'The document was not found or can no longer be seen.',
  'bo.err.HIDDEN_ITEMS':
    'The document has items you are not allowed to see; a manager with higher access must do this.',
  'bo.err.APPROVAL_VIA_ROUND':
    'A document is approved only through an approval round; you cannot set it to "Approved" by hand, send the document for approval.',
  'bo.err.PLACE_REQUIRES_WRITE':
    'Placing an existing item into the document needs write permission for that item type; you can add a new item instead.',
  'bo.err.DOCUMENT_MANAGER_REQUIRED':
    'Only the document owner, the project manager, the project technical lead and the Administrator can do this.',
  'bo.err.DOCUMENT_GRANT_CONTENT_ONLY':
    'You can edit content only. A document manager can change the parent item, assignees, classification and document properties.',
  'bo.err.REMOVAL_VIA_DOCUMENT':
    'The item is in a document under approval; delete its block in the document (a removal proposal is opened).',
  'bo.err.PENDING_CHANGES':
    'The document cannot be approved until the pending changes are resolved.',
  'bo.err.FOUR_EYES_OWNER':
    'Four-eyes principle: an approver cannot become the document owner; remove them from the approvers first.',
  'bo.err.FOUR_EYES_DOCUMENT':
    'Four-eyes principle: the document owner cannot approve their own document.',
  'bo.chip.draft': 'Send for approval',
  'bo.chip.open': 'In approval {ok}/{n}',
  'bo.chip.waitingMe': 'Your approval is needed',
  'bo.chip.completed': 'Approved',
  'bo.panel.title': 'Document approval',
  'bo.panel.loading': 'Loading…',
  'bo.panel.round': 'Round {no}',
  'bo.panel.progress': '{ok}/{n} approved',
  'bo.panel.sentBy': 'Sent by {name} · {date}',
  'bo.panel.completedAt': 'Approved · {date}',
  'bo.panel.owner': 'Document owner: {name}',
  'bo.panel.more': 'More actions',
  'bo.form.close': 'Close',
  'bo.menu.signoffXlsx': 'Approval sign-off summary (XLSX)',
  'bo.panel.noApprovers': 'No approvers chosen yet.',
  'bo.panel.noCompletedApprovers': 'No approver records are available for the completed round.',
  'bo.state.draft': 'Draft',
  'bo.state.open': 'In approval',
  'bo.state.completed': 'Approved',
  'bo.st.waiting': 'Waiting',
  'bo.st.approved': 'Approved',
  'bo.st.invalidated': 'Approval dropped — document changed',
  'bo.st.changes': 'Requested changes',
  'bo.st.answered': 'Asked to look again',
  'bo.pending.count': '{n} pending changes',
  'bo.pending.blocks': 'The document is approved once the {n} pending changes are resolved.',
  'bo.pending.hidden':
    'You are not allowed to see {n} pending changes; a manager with higher access must resolve them.',
  'bo.dec.addNote': 'Add a note',
  'bo.dec.noteOptional': 'Note (optional)',
  'bo.dec.changesNote': 'What needs to change?',
  'bo.dec.noteRequired': 'Write what needs to change.',
  'bo.dec.approve': 'Approve',
  'bo.dec.changes': 'Request changes',
  'bo.dec.undo': 'Withdraw my decision',
  'bo.dec.youApproved': 'You approved · {date}',
  'bo.dec.youAsked': 'You requested changes · {date}',
  'bo.dec.invalidated': 'The document changed after your approval; decide again.',
  'bo.dec.since': '{n} changes since your approval',
  'bo.dec.sinceChanges': '{n} changes since your change request',
  'bo.dec.saved': 'Your decision is saved.',
  'bo.dec.blockedFourEyes':
    'Your decision is saved; the round cannot complete because the document owner is an approver (four-eyes principle).',
  'bo.dec.completed': 'The document is approved.',
  'bo.dec.withdrawn': 'Your decision is withdrawn.',
  'bo.send.block.none': 'No approver chosen; add them in document permissions.',
  'bo.send.block.min': 'At least {n} approvers are required.',
  'bo.send.block.owner': 'Four-eyes principle: the document owner cannot be an approver.',
  'bo.send.block.empty': 'The document has no items to approve.',
  'bo.send.note': 'Note to approvers (optional)',
  'bo.send.extras': 'Add note / due date',
  'bo.sign.send': 'Sending for approval',
  'bo.sign.withdraw': 'Withdrawing from approval',
  'bo.send.action': 'Send for approval',
  'bo.send.done': 'The document was sent for approval; {names} notified.',
  'bo.send.doneShort': 'The document was sent for approval.',
  'bo.manage.remind': 'Remind',
  'bo.manage.resubmit': 'I made the changes, please look again',
  'bo.manage.resubmitted': 'Those who requested changes are notified.',
  'bo.manage.withdraw': 'Withdraw from approval',
  'bo.manage.withdrawReason': 'Reason (at least 3 letters or digits)',
  'bo.manage.withdrawConfirm': 'Withdraw',
  'bo.manage.withdrawn': 'The document was withdrawn from approval.',
  'bo.reopen.action': 'Reopen',
  'bo.reopen.warning': 'All approvals are reset; the document must be sent for approval again.',
  'bo.reopen.hint': 'The reason is written to the history and sent to the earlier approvers.',
  'bo.round.past': 'Earlier rounds ({n})',
  'bo.round.row': 'Round {no} · {status} · {date}',
  'bo.round.status.open': 'In approval',
  'bo.round.status.completed': 'Approved',
  'bo.round.status.withdrawn': 'Withdrawn',
  'bo.round.approvedBy': 'Approved by: {names}',
  'bo.round.reason': 'Reason: {reason}',
  'bo.round.changes': 'Blocks changed in this round: {n}',
  'bo.perm.open': 'Document permissions',
  'bo.perm.title': 'Document permissions',
  'bo.perm.ownerTag': '(owner)',
  'bo.perm.change': 'Change',
  'bo.perm.transferTo': 'Choose the new owner',
  'bo.perm.transferConfirm': 'Transfer',
  'bo.perm.search': 'Search members',
  'bo.perm.member': 'Member',
  'bo.perm.approves': 'Approves',
  'bo.perm.ownerOnly':
    'Only the document owner can edit the content. Approval applies to the whole document.',
  'bo.perm.approvesFor': '{name} approves',
  'bo.perm.nobody': 'No matching member.',
  'bo.perm.countLow': 'At least {min} approvers are required; now {n}.',
  'bo.perm.tip.approves': 'Approves the document; their decision is awaited in an open round.',
  'bo.perm.tip.ownerFourEyes':
    'Four-eyes principle: the document owner cannot approve their own document.',
  'bo.perm.tip.ineligible':
    'This person is not an active project member. You can only remove them from the list.',
  'bo.perm.impact.removed': 'Decision will be dropped: {names}',
  'bo.perm.impact.added': 'Approval request will be sent: {names}',
  'bo.perm.save': 'Save',
  'bo.props.viaRound': 'The approval state changes only through a document approval round.',
  'bo.map.open': 'In approval {ok}/{n}',
  'bo.map.waitingMe': 'Waiting for you',
  'bo.map.completed': 'Approved',
}

export const BELGE_ONAYI_STRINGS = {
  tr: { ...tr, ...BO_INBOX_STRINGS.tr, ...BO_ITEM_STRINGS.tr, ...BO_LEGACY_STRINGS.tr },
  en: { ...en, ...BO_INBOX_STRINGS.en, ...BO_ITEM_STRINGS.en, ...BO_LEGACY_STRINGS.en },
}

/** Belge onayının bütün hata kodları (bo.err.<KOD>). */
export const BELGE_ONAYI_ALL_ERROR_CODES = Object.keys(tr)
  .filter((k) => k.startsWith('bo.err.'))
  .map((k) => k.slice('bo.err.'.length))

/**
 * Başka özelliklerde de dönen genel kodlar: metinleri yalnız belge onayı ekranlarında kullanılır
 * (utils/errors.js documentApprovalErrorText), uygulama geneline bağlanmaz.
 */
export const BELGE_ONAYI_LOCAL_CODES = [
  'REASON_REQUIRED',
  'INVALID_FIELD',
  'DOCUMENT_NOT_FOUND',
  'HIDDEN_ITEMS',
  'PENDING_CHANGES',
  'FOUR_EYES_OWNER',
]

/** Belge onayı hata kodları (utils/errors.js bunları bo.err.<KOD> anahtarına bağlar). */
export const BELGE_ONAYI_ERROR_CODES = BELGE_ONAYI_ALL_ERROR_CODES.filter(
  (c) => !BELGE_ONAYI_LOCAL_CODES.includes(c),
)
