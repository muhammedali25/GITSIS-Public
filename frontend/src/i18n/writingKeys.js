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
  ['wr.sc.new', 'Kaydet, hemen altına yeni öğe ekle', 'Save and add a new item right below'],
  ['wr.sc.stay', 'Kaydet ve kapat', 'Save and close'],
  ['wr.sc.cancel', 'Değişikliği bırak (kirliyse onay sorar)', 'Discard the change (asks if dirty)'],
  // --- Düzenleyici ------------------------------------------------------------------------------------
  ['wr.details', 'Ayrıntılar', 'Details'],
  ['wr.newBelow', 'Altına yeni öğe', 'New item below'],
  [
    'wr.newBelow.hint',
    'Kaydet ve hemen altına aynı türde yeni öğe ekle (Alt Enter)',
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
  // --- Sürüm çakışması ve kilit kaybı -----------------------------------------------------------------
  ['wr.conflict.showDiff', 'Farkı gör', 'See the difference'],
  ['wr.conflict.reload', 'Yeniden yükle (benimkini bırak)', 'Reload (discard mine)'],
  ['wr.conflict.keepMine', 'Benimkini yine de kaydet', 'Save mine anyway'],
  ['wr.conflict.noDiff', 'Sizin değişiklikleriniz yok.', 'You have no changes.'],
  [
    'wr.conflict.legend',
    'Çizgili: sunucudaki güncel değer; altı çizili: sizin yazdığınız.',
    'Struck through: the current server value; underlined: what you wrote.',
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
    'Önce bu öğeyi doldurun; boş öğenin altına yenisi eklenmez.',
    'Fill this item first; no new item is added below an empty one.',
  ],
  ['wr.new.created', 'Yeni öğe eklendi.', 'A new item was added.'],
  ['wr.new.opened', 'Yeni öğe eklendi: {what}', 'New item added: {what}'],
]

export const WRITING_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
