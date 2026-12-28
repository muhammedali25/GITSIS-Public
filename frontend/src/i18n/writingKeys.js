// ============================================================================
//  writingKeys.js — Belge içindeki yerinde düzenleyici metinleri (wr.*). Her satır [anahtar, TR, EN]; TR/EN eşitliği yapısal olarak garantidir
//  (i18n/__tests__/writingKeys.test.js yer tutucuları ve koddaki kullanımı da denetler).
//  Terimler sahip kararlarına uyar: "Bağ", "gizlilik", "belge", "Baseline", "gözden geçirme".
// ============================================================================
const ROWS = [
  // --- Kısayollar (genel "?" penceresinde; ayrı durum şeridi yoktur) ----------------------------
  ['wr.help.title', 'Düzenleme kısayolları', 'Editing shortcuts'],
  [
    'wr.sc.next',
    'Kaydet, kilidi bırak, sıradaki bloğa geç',
    'Save, release the lock, go to the next block',
  ],
  ['wr.sc.prev', 'Kaydet, önceki bloğa geç', 'Save, go to the previous block'],
  ['wr.sc.new', 'Kaydet ve yeni öğeyle devam et', 'Save and add a new item right below'],
  ['wr.sc.stay', 'Kaydet ve kapat', 'Save and close'],
  ['wr.sc.cancel', 'Değişikliği bırak (kirliyse onay sorar)', 'Discard the change (asks if dirty)'],
  // --- Düzenleyici ------------------------------------------------------------------------------------
  ['wr.details', 'Ayrıntılar', 'Details'],
  ['wr.newBelow', 'Yeni öğe ekle', 'Add item'],
  [
    'wr.newBelow.hint',
    'Kaydet ve aynı türde yeni öğe ekle (Alt+Enter)',
    'Save and add a new item of the same kind right below (Alt Enter)',
  ],
  ['wr.saving', 'Kaydediliyor…', 'Saving…'],
  ['wr.saved', 'Kaydedildi', 'Saved'],
  [
    'wr.note.hint',
    '(en az 3 karakter; Enter ile devam)',
    '(at least 3 characters; Enter to continue)',
  ],
  [
    'wr.cr.needed',
    "İmzalı bir doküman baseline'ındaki öğe: değişiklik talebi seçin. Seçtiğiniz talep bu dokümanda çalıştığınız sürece hatırlanır; kapsamı genişletmek her öğe için ayrıca sizin seçiminizdir.",
    'This item is in a signed document baseline: pick a change request. The request you pick is remembered while you work in this document; extending its scope is your own choice for each item.',
  ],
  [
    'wr.cr.notCovering',
    'Seçilen değişiklik talebi bu öğeyi kapsamıyor. Devam etmek için Kapsama ekle seçimini açıkça yapın veya başka bir talep seçin.',
    'The selected change request does not cover this item. Explicitly choose Add to scope or select another request to continue.',
  ],
  [
    'wr.err.escToLeave',
    'Değişikliğiniz korunuyor; Esc ile bırakabilirsiniz.',
    'Your change is kept; you can discard it with Esc.',
  ],
  [
    'wr.err.gone',
    'Öğe artık yok; düzenleme kapatıldı.',
    'The item no longer exists; editing was closed.',
  ],
  [
    'wr.err.docClosed',
    'Bu doküman artık düzenlemeye kapalı. Yazdıklarınız kaydedilmedi, kopyalayıp düzenleyiciyi kapatın.',
    'This document can no longer be edited. What you wrote was not saved. Copy it and close the editor.',
  ],
  // --- Sürüm çakışması ve kilit kaybı -----------------------------------------------------------------
  ['wr.conflict.showDiff', 'Farkı gör', 'See the difference'],
  [
    'wr.conflict.reload',
    'Güncel hâlini al, benimkini bırak',
    'Use the current version, discard mine',
  ],
  ['wr.conflict.keepMine', 'Benimkini kaydet', 'Save mine'],
  ['wr.conflict.noDiff', 'Sizin değişiklikleriniz yok.', 'You have no changes.'],
  [
    'wr.conflict.legend',
    'Üstü çizili: kayıtlı güncel metin. Altı çizili: sizin yazdığınız.',
    'Struck through: the text saved now. Underlined: what you wrote.',
  ],
  [
    'wr.conflict.by',
    '{name} bu maddeyi {time} tarihinde değiştirdi. Yazdıklarınız duruyor.',
    '{name} changed this item on {time}. What you wrote is still here.',
  ],
  [
    'wr.conflict.self',
    'Bu maddeyi {time} tarihinde başka bir pencerede siz değiştirdiniz. Yazdıklarınız duruyor.',
    'You changed this item in another window on {time}. What you wrote is still here.',
  ],
  [
    'wr.conflict.generic',
    'Bu madde siz yazarken değişti. Yazdıklarınız duruyor.',
    'This item changed while you were writing. What you wrote is still here.',
  ],
  [
    'wr.conflict.gone',
    'Bu madde siz yazarken dokümandan kaldırıldı. Yazdıklarınızı kopyalayıp düzenleyiciyi kapatın.',
    'This item was removed from the document while you were writing. Copy your text and close the editor.',
  ],
  ['wr.conflict.keepBoth', 'İkisini de tut', 'Keep both'],
  [
    'wr.conflict.merged',
    'İki metin alt alta kondu. Gözden geçirip kaydedin.',
    'The two texts are now one below the other. Review them and save.',
  ],
  ['wr.field.other', 'Alan', 'Field'],
  [
    'wr.lock.lost',
    'Düzenleme kilidi kaybedildi. Yeniden almayı deneyin.',
    'The edit lock was lost. Try to take it again.',
  ],
  [
    'wr.lock.lostBy',
    'Düzenleme kilidi kaybedildi: şu an {name} düzenliyor.',
    'The edit lock was lost: {name} is editing now.',
  ],
  ['wr.lock.reacquire', 'Kilidi yeniden al', 'Take the lock again'],
  // --- Atlanan bloklar ----------------------------------------------------------------------------------
  ['wr.badge.skip', 'Atlanır', 'Skipped'],
  ['wr.skip.PERMISSION_DENIED', 'yazma izniniz yok', 'you have no write permission'],
  [
    'wr.skip.DOCUMENT_LOCKED',
    'doküman yaşam döngüsü durumu yapıyı kilitliyor',
    'the document lifecycle state locks the structure',
  ],
  ['wr.skip.APPROVAL_LOCKED', 'onaylı ve kilitli', 'approved and locked'],
  ['wr.skip.ITEM_LOCKED', '{name} düzenliyor', '{name} is editing'],
  [
    'wr.skip.WORKFLOW_LOCKED',
    '"{state}" durumunda içerik kilitli',
    'content is locked in the "{state}" state',
  ],
  [
    'wr.skip.WORKFLOW_STATE_ROLE',
    '"{state}" durumunda yalnız şu roller yazabilir: {roles}',
    'in the "{state}" state only these roles may write: {roles}',
  ],
  ['wr.skip.NOT_FOUND', 'öğe bulunamadı', 'item not found'],
  ['wr.note.skipped', '{n} blok atlandı — {what}', '{n} block(s) skipped — {what}'],
  [
    'wr.note.endSkipped',
    'Düzenlenebilir başka blok yok; {n} blok atlandı — {what}',
    'No more editable block; {n} block(s) skipped — {what}',
  ],
  ['wr.note.end', 'Dokümanın sonu.', 'End of the document.'],
  ['wr.note.start', 'Dokümanın başı.', 'Start of the document.'],
  [
    'wr.note.saveFirst',
    'Açık blokta kaydedilmemiş değişiklik var: önce Ctrl Enter ile kaydedin ya da Esc ile bırakın.',
    'The open block has unsaved changes: save it with Ctrl Enter or discard it with Esc first.',
  ],
  [
    'wr.note.otherBusy',
    'Başka bir düzenleme penceresi açık; önce onu kapatın.',
    'Another edit window is open; close it first.',
  ],
  // --- Yeni öğe ------------------------------------------------------------------------------------------
  ['wr.new.none', 'Yeni öğe eklenecek blok yok.', 'There is no block to add an item after.'],
  [
    'wr.new.noPermission',
    'Bu türde yeni öğe ekleme izniniz yok.',
    'You have no permission to add an item of this kind.',
  ],
  [
    'wr.new.notAllowed',
    'Bu konumda bu türde yeni öğe eklenemez.',
    'An item of this kind cannot be added at this position.',
  ],
  [
    'wr.new.fillFirst',
    'Yeni öğe eklemek için önce bu öğeyi doldurun.',
    'Fill this item first; no new item is added below an empty one.',
  ],
  ['wr.new.created', 'Yeni öğe eklendi.', 'A new item was added.'],
  ['wr.new.opened', 'Yeni öğe eklendi: {what}', 'New item added: {what}'],
  ['wr.done', 'Bitti', 'Done'],
  ['wr.done.tip', 'Kaydeder ve kapatır (Ctrl+S)', 'Saves and closes (Ctrl+S)'],
  ['wr.undo', 'Değişikliği geri al', 'Undo changes'],
  [
    'wr.undo.tip',
    'Maddeyi açtığınız andaki hâline döndürür',
    'Restores the item to how it was when you opened it',
  ],
  [
    'wr.undo.ask',
    'Bu maddeyi açtığınızdan beri yazdıklarınız geri alınacak.',
    'Everything you wrote since opening this item will be undone.',
  ],
  ['wr.reason.label', 'Değişikliğin nedeni', 'Reason for change'],
  ['wr.reason.edit', 'Nedeni değiştir', 'Change reason'],
  [
    'wr.reason.hint',
    'Bu neden, düzenlemeyi bitirene kadar yapacağınız kayıtlara yazılır. Önceki kayıtlar değişmez.',
    'This reason is written to every save until you finish editing. Earlier saves do not change.',
  ],
  ['wr.reason.confirm', 'Değiştir', 'Change'],
  [
    'wr.undo.askNew',
    'Bu yeni blok ve yazdıklarınız dokümandan kaldırılır.',
    'This new block and what you wrote in it will be removed from the document.',
  ],
  [
    'wr.impact.linked',
    'Bu değişiklik bağlı {n} maddeyi etkileyebilir: {codes}',
    'This change may affect {n} linked items: {codes}',
  ],
  ['wr.impact.more', '{codes} ve {n} madde daha', '{codes} and {n} more'],
]

export const WRITING_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
