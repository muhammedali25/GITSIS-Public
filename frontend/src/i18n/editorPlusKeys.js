// ============================================================================
//  editorPlusKeys.js — Belge düzenleyicisi eklentileri (ep.*): yeni belgede gizlilik derecesi, otomatik
//  kayıt, bul-değiştir, EARS cümle kalıpları, odak kipi, yazdırma ve boş belgede ilk adım.
//  Her satır [anahtar, TR, EN]; TR/EN eşitliği yapısal olarak garantidir. translations.js sonunda
//  STRINGS'e birleştirilir.
// ============================================================================
const ROWS = [
  // --- Yeni belge: gizlilik derecesi --------------------------------------------------------
  ['ep.new.clearance', 'Gizlilik derecesi', 'Classification'],

  // --- Otomatik kayıt -------------------------------------------------------------------------
  ['ep.auto.offline', 'Çevrimdışı — kaydedilemedi', 'Offline — not saved'],
  ['ep.auto.manual', 'Kaydetmek için Ctrl+S', 'Press Ctrl+S to save'],
  ['ep.auto.pref', 'Taslak maddelerde otomatik kayıt', 'Autosave draft items'],
  [
    'ep.auto.pref.hint',
    'Yazmayı bıraktıktan yaklaşık 2 saniye sonra ve alandan çıkınca normal kayıt yoluyla kaydeder. Onay sürecindeki, taslak olmayan ya da not veya değişiklik talebi gerektiren maddeler yalnız Ctrl+S ile kaydedilir.',
    'Saves through the normal save path about 2 seconds after you stop typing and when you leave the field. Items in approval, items that are not drafts and items that need a note or a change request are saved only with Ctrl+S.',
  ],
  ['ep.auto.why.off', 'Otomatik kayıt kapalı.', 'Autosave is off.'],
  [
    'ep.auto.why.note',
    'Bu değişiklik için değişiklik notu gerekiyor.',
    'This change needs a change note.',
  ],
  [
    'ep.auto.why.changeRequest',
    'Bu değişiklik bir değişiklik talebine bağlanmalı.',
    'This change must be linked to a change request.',
  ],
  [
    'ep.auto.why.approval',
    'Onay sürecindeki madde otomatik kaydedilmez.',
    'Items in approval are not saved automatically.',
  ],
  [
    'ep.auto.why.workflow',
    'Taslak olmayan madde otomatik kaydedilmez.',
    'Items that are not drafts are not saved automatically.',
  ],
  [
    'ep.auto.why.document',
    'Taslak olmayan dokümanda otomatik kayıt yapılmaz.',
    'Documents that are not drafts are not saved automatically.',
  ],
  ['ep.auto.why.state', 'Önce bloktaki uyarıyı çözün.', 'Resolve the message on the block first.'],
  [
    'ep.auto.why.pending',
    'Düzenlenebilirlik denetleniyor.',
    'Checking whether the item can be edited.',
  ],

  // --- Bul ve değiştir --------------------------------------------------------------------------
  ['ep.replace.toggle', 'Değiştir', 'Replace'],
  ['ep.replace.hint', 'Dokümanda bul ve değiştir', 'Find and replace in the document'],
  ['ep.replace.label', 'Yerine yazılacak', 'Replace with'],
  ['ep.replace.one', 'Bunu değiştir', 'Replace this'],
  ['ep.replace.all', 'Tümünü değiştir…', 'Replace all…'],
  ['ep.replace.title', 'Tümünü değiştir', 'Replace all'],
  ['ep.replace.titleOne', 'Değiştir', 'Replace'],
  [
    'ep.replace.pair',
    '“{find}” yerine “{replace}” yazılacak.',
    '“{find}” will be replaced with “{replace}”.',
  ],
  [
    'ep.replace.preview',
    '{items} maddede {count} geçiş değişecek.',
    '{count} occurrences in {items} items will change.',
  ],
  [
    'ep.replace.skipped',
    '{n} madde kilitli olduğu için atlandı.',
    '{n} items were skipped because they are locked.',
  ],
  [
    'ep.replace.noPerm',
    '{n} madde düzenleme yetkiniz olmadığı için dışarıda kaldı.',
    '{n} items were left out because you cannot edit them.',
  ],
  [
    'ep.replace.skippedApproval',
    '{n} madde onay sürecinde olduğu için atlandı.',
    '{n} items were skipped because they are in the approval process.',
  ],
  [
    'ep.replace.approvalWarn',
    'Bu madde onay sürecinde. Değiştirirseniz verilmiş onay oyları sıfırlanır ve onaylayanların yeniden karar vermesi gerekir.',
    'This item is in the approval process. If you change it, the approval votes already given are reset and the approvers must decide again.',
  ],
  [
    'ep.replace.rich',
    'Biçimli metinde yalnız yazı değişir; biçim, tablo ve atıflar korunur. Her madde normal kayıt yoluyla kaydedilir ve geçmişe yazılır.',
    'In formatted text only the words change; formatting, tables and references are kept. Each item is saved through the normal save path and recorded in its history.',
  ],
  ['ep.replace.confirm', 'Değiştir', 'Replace'],
  ['ep.replace.progress', 'Değiştiriliyor… {i} / {n}', 'Replacing… {i} / {n}'],
  ['ep.replace.done', '{n} madde güncellendi.', '{n} items updated.'],
  [
    'ep.replace.failed',
    '{n} madde kaydedilemedi (başkası değiştirmiş ya da sunucu reddetti).',
    '{n} items could not be saved (changed by someone else or rejected by the server).',
  ],
  [
    'ep.replace.noteMissing',
    '{n} madde değişiklik notu gerektirdiği için kaydedilmedi.',
    '{n} items were not saved because they need a change note.',
  ],
  ['ep.replace.none', 'Değiştirilecek geçiş yok.', 'Nothing to replace.'],
  [
    'ep.replace.nothingEditable',
    'Değiştirilebilecek madde yok.',
    'There is no item you can change.',
  ],
  [
    'ep.replace.editorOpen',
    'Önce açık düzenleyiciyi kaydedin ya da kapatın.',
    'Save or close the open editor first.',
  ],
  [
    'ep.replace.locked',
    'Bu madde kilitli; değiştirilemez.',
    'This item is locked and cannot be changed.',
  ],
  [
    'ep.replace.pick',
    'Değişmesini istemediğiniz maddelerin işaretini kaldırın.',
    'Clear the items you do not want to change.',
  ],
  [
    'ep.replace.more',
    'Listede ilk {n} madde görünüyor. Diğerleri de değişecek.',
    'The first {n} items are listed. The others will change too.',
  ],
  ['ep.replace.undone', '{n} madde geri alındı.', '{n} items restored.'],
  [
    'ep.replace.undonePartly',
    '{n} madde geri alındı, {m} madde bu arada değiştiği için olduğu gibi kaldı.',
    '{n} items restored, {m} were left as they are because they changed in the meantime.',
  ],
  ['ep.replace.autoNote', 'Toplu değiştirme: “{from}” → “{to}”', 'Bulk replace: “{from}” → “{to}”'],

  // --- Odak kipi ------------------------------------------------------------------------------------
  ['ep.focus.toggle', 'Odak modu', 'Focus mode'],
  ['ep.focus.exit', 'Odak modundan çık', 'Exit focus mode'],
  [
    'ep.focus.hint',
    'Yalnız metin kalır; Esc ya da Ctrl+Shift+F ile çıkılır.',
    'Only the text remains; press Esc or Ctrl+Shift+F to leave.',
  ],

  // --- Yazdırma ---------------------------------------------------------------------------------------
  ['ep.print.action', 'Yazdır / PDF olarak kaydet', 'Print / save as PDF'],
  ['ep.print.banner', '{level}', '{level}'],
  ['ep.print.printed', 'Yazdırma: {date}', 'Printed: {date}'],
  ['ep.print.preparing', 'Yazdırma hazırlanıyor…', 'Preparing the print…'],

  // --- Boş belgede ilk adım --------------------------------------------------------------------
  ['ep.first.title', 'Doküman henüz boş', 'This document is empty'],
  ['ep.first.hint', 'İlk maddeyi yazmak için Alt+Enter', 'Press Alt+Enter to write the first item'],
  ['ep.first.heading', 'İlk başlığı ekle', 'Add the first heading'],
  ['ep.first.requirement', 'Gereksinim ekle', 'Add requirement'],
  ['ep.first.text', 'Düz metin ekle', 'Add plain text'],
  ['ep.first.textHint', 'Yazmaya başlamak için Alt+Enter', 'Press Alt+Enter to start writing'],
  ['ep.first.test', 'Test maddesi ekle', 'Add test item'],
]

export const EDITOR_PLUS_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
