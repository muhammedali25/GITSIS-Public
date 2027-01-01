// ============================================================================
//  linkWorkbenchKeys.js — "Bağ kur" çalışma alanı (A4, lw.*): iki panelli sürükle-bırak bağ kurma, açılır
//  pencere (izinli bağ türleri, engellenen çiftler, sonuç, geri al), mevcut bağ ayrıntısı. Her satır
//  [anahtar, TR, EN]; TR/EN eşitliği yapısal olarak garantidir (i18n/__tests__/linkWorkbenchKeys.test.js yer
//  tutucuları ve koddaki kullanımı da denetler). Terimler sahip kararlarına uyar: "Bağ", "gizlilik", "doküman".
// ============================================================================
const ROWS = [
  ['lw.bar.clearSelection', 'Seçimi temizle', 'Clear selection'],
  ['lw.bar.showSuggestions', 'Önerileri göster', 'Show suggestions'],
  ['lw.bar.hideSuggestions', 'Önerileri kapat', 'Close suggestions'],
  ['lw.bar.inspectExisting', 'Bağlantıyı incele', 'Inspect link'],
  ['lw.nav', 'Bağlantı merkezi', 'Link center'],
  ['lw.title', 'Bağlantı merkezi', 'Link center'],
  ['lw.detail.upper', 'Üst gereksinim', 'Parent requirement'],
  ['lw.detail.lower', 'Alt gereksinim', 'Child requirement'],
  ['lw.detail.verified', 'Doğrulanan gereksinim', 'Verified requirement'],
  ['lw.detail.verifier', 'Doğrulayan test', 'Verifying test'],
  [
    'lw.detail.satisfies',
    '{child} kodlu madde, {parent} kodlu maddeyi karşılar.',
    'Item {child} satisfies item {parent}.',
  ],
  [
    'lw.detail.verifies',
    '{child} kodlu test, {parent} kodlu gereksinimi doğrular.',
    'Test {child} verifies requirement {parent}.',
  ],
  [
    'lw.sub',
    'Doküman haritası’nda doğrudan bağlı iki doküman seçin. Bağlantının yönünü haritadaki ilişki belirler.',
    'Choose two directly linked documents. The document map determines the direction of the link.',
  ],
  [
    'lw.hint',
    'Maddeleri kutularından işaretleyin, birini tutup karşı listedeki maddeye sürükleyin. İşaretlilerin hepsi birlikte bağlanır. Klavyede Boşluk işaretler, karşı listede Enter bağlar.',
    'Tick items, then drag one of them onto an item in the opposite list. All ticked items are linked together. On the keyboard, Space ticks and Enter in the opposite list links.',
  ],
  // --- Doküman haritasından açılış (iki doküman önceden seçili) ----------------------------------------------
  [
    'lw.preload.done',
    'Solda {left}, sağda {right} dokümanı açıldı.',
    '{left} is open on the left, {right} on the right.',
  ],
  [
    'lw.preload.missing',
    'İstenen doküman çifti kullanılamıyor. Doküman haritası’ndaki doğrudan bağlantıları kontrol edin.',
    'This document pair is unavailable. Check the direct links on the document map.',
  ],
  // --- Üst çubuk ------------------------------------------------------------------------------------
  ['lw.bar.bind', 'Bağla', 'Link'],
  ['lw.bar.needSource', 'Solda en az bir madde seçin.', 'Select at least one item on the left.'],
  ['lw.bar.needTarget', 'Sağda en az bir madde seçin.', 'Select at least one item on the right.'],
  ['lw.bar.ready', '{n} madde ve {target}', '{n} items and {target}'],
  ['lw.bar.ready.one', '{n} madde ve {target}', '{n} item and {target}'],
  ['lw.bar.readyMany', 'Solda {n}, sağda {m} madde', '{n} on the left, {m} on the right'],
  // --- Paneller ---------------------------------------------------------------------------------------
  ['lw.pane.source.title', 'Sol doküman', 'Left document'],
  ['lw.pane.target.title', 'Bağlı doküman', 'Linked document'],
  ['lw.pane.count', '{n} / {total} madde', '{n} of {total} items'],
  ['lw.pane.selected', '{n} seçili', '{n} selected'],
  [
    'lw.pane.selectedHidden',
    '{n} seçili, {k} tanesi süzgeçte gizli',
    '{n} selected, {k} hidden by the filter',
  ],
  ['lw.pane.search', 'Kod ya da başlıkta ara', 'Search by code or title'],
  ['lw.pane.unlinked', 'Hiç bağlantısı olmayanlar', 'Items with no links'],
  ['lw.pane.empty', 'Bu dokümanda madde yok.', 'This document has no items.'],
  ['lw.pane.emptyFilter', 'Süzgece uyan madde yok.', 'No item matches the filter.'],
  ['lw.row.kindTest', 'Test', 'Test'],
  ['lw.row.kindReq', 'Gereksinim', 'Requirement'],
  ['lw.src.pick', 'Doküman seçin', 'Choose a document'],
  [
    'lw.src.start',
    'Maddeleri görmek için bir doküman seçin.',
    'Choose a document to see its items.',
  ],
  [
    'lw.src.none',
    'Bu projede görüntüleyebileceğiniz doküman yok.',
    'No documents are available to you in this project.',
  ],
  ['lw.src.error', 'Dokümanler yüklenemedi.', 'Could not load documents.'],
  ['lw.src.leftFirst', 'Önce solda bir doküman seçin.', 'Choose a document on the left first.'],
  [
    'lw.src.noNeighbor',
    'Bu dokümana doğrudan bağlı uygun bir doküman yok. Doküman haritası’nda önce dokümanlar arasında bağlantı kurun.',
    'No eligible document is directly linked. Link the documents on the document map first.',
  ],
  [
    'lw.src.noPlacement',
    'Madde bir dokümanda bulunamadı veya dokümana erişilemiyor.',
    'The item is unfiled or its document is unavailable.',
  ],
  ['lw.row.select', '{code} maddesini seç', 'Select {code}'],
  ['lw.row.locked', 'onaylı', 'approved'],
  [
    'lw.row.locked.hint',
    'Madde onaylı ve kilitli. Yeni bağlantıyı yalnız Proje Yürütücüsü ekleyebilir.',
    'The item is approved and locked. Only the Project Manager can add a new link.',
  ],
  ['lw.row.links.hint', 'Bu maddenin {n} bağlantısı var', 'This item has {n} links'],
  ['lw.row.links.hint.one', 'Bu maddenin {n} bağlantısı var', 'This item has {n} link'],
  ['lw.row.links.sr', 'bağlantı', 'links'],
  [
    'lw.row.missing',
    'Bu satır seçili dokümanda bulunamadı.',
    'This row was not found in the selected document.',
  ],
  ['lw.link.open', 'Bağlantı ayrıntısı / kaldır', 'Link details / remove'],
  // --- Sürükleme -------------------------------------------------------------------------------------
  ['lw.drop.ok', 'uygun', 'valid'],
  ['lw.drop.partial', '{n}/{total} madde', '{n}/{total} items'],
  [
    'lw.drop.miss',
    'Bağlantı kurulmadı. Maddeyi karşı listedeki bir satırın üzerine bırakın.',
    'No link was created. Drop the item onto a row in the opposite list.',
  ],
  [
    'lw.drop.blocked',
    '{code} ile bağlantı kurulmadı. {reason}',
    'No link was created with {code}. {reason}',
  ],
  ['lw.drag.ghost', '{n} madde', '{n} items'],
  [
    'lw.drag.loading',
    '{n} madde sürükleniyor, hedefler denetleniyor…',
    'Dragging {n} items, checking targets…',
  ],
  [
    'lw.drag.loading.one',
    '{n} madde sürükleniyor, hedefler denetleniyor…',
    'Dragging {n} item, checking targets…',
  ],
  [
    'lw.drag.ready',
    '{n} madde sürükleniyor. Uygun satırlar vurgulu, uygun olmayanlar soluk. Nedeni görmek için üzerine gelin.',
    'Dragging {n} items. Valid rows are highlighted, others are faded. Hover over a row to see why.',
  ],
  [
    'lw.drag.ready.one',
    '{n} madde sürükleniyor. Uygun satırlar vurgulu, uygun olmayanlar soluk. Nedeni görmek için üzerine gelin.',
    'Dragging {n} item. Valid rows are highlighted, others are faded. Hover over a row to see why.',
  ],
  [
    'lw.drag.truncated',
    '{n} madde sürükleniyor. Liste uzun olduğu için alttaki satırlar bırakınca denetlenir.',
    'Dragging {n} items. The list is long, so rows further down are checked on drop.',
  ],
  [
    'lw.drag.truncated.one',
    '{n} madde sürükleniyor. Liste uzun olduğu için alttaki satırlar bırakınca denetlenir.',
    'Dragging {n} item. The list is long, so rows further down are checked on drop.',
  ],
  [
    'lw.drag.error',
    '{n} madde sürükleniyor. Hedefler bırakınca denetlenir.',
    'Dragging {n} items. Targets are checked on drop.',
  ],
  [
    'lw.drag.error.one',
    '{n} madde sürükleniyor. Hedefler bırakınca denetlenir.',
    'Dragging {n} item. Targets are checked on drop.',
  ],
  [
    'lw.drag.noTarget',
    'Karşı listede madde yok. Önce orada bir doküman seçin.',
    'The opposite list has no items. Choose a document there first.',
  ],
  // --- Açılır pencere ----------------------------------------------------------------------------------
  ['lw.dlg.title', '{n} maddeyi {target} ile bağla', 'Link {n} items to {target}'],
  ['lw.dlg.title.one', '{n} maddeyi {target} ile bağla', 'Link {n} item to {target}'],
  ['lw.dlg.titleMany', '{n} maddeyi {m} maddeyle bağla', 'Link {n} items to {m} items'],
  ['lw.dlg.titleNoTarget', 'Bağlantı kur', 'Link items'],
  [
    'lw.dlg.sub',
    'Bağlantının türü ve yönü doküman haritasına göre belirlenir. Yalnızca izinli çiftler bağlanır.',
    'The document map sets the link type and direction. Only permitted pairs are linked.',
  ],
  ['lw.dlg.checking', 'İzinli bağlantı türleri denetleniyor…', 'Checking the allowed link types…'],
  ['lw.dlg.checkError', 'Bağlantı türleri denetlenemedi.', 'The link types could not be checked.'],
  ['lw.dlg.createError', 'Bağlantılar kurulamadı.', 'The links could not be created.'],
  ['lw.dlg.pickType', 'Bağlantı türü ve yönü', 'Link type and direction'],
  ['lw.dlg.satisfies', 'Karşılar', 'Satisfies'],
  ['lw.dlg.verifies', 'Doğrular', 'Verifies'],
  ['lw.dlg.pairsOk', '{n} / {total} çift', '{n} of {total} pair(s)'],
  [
    'lw.dlg.noTypes',
    'Bu çift için kurulabilecek bağlantı türü yok. Nedenleri aşağıda.',
    'There is no link type that can be created for this pair. The reasons are below.',
  ],
  ['lw.dlg.blocked', '{n} çift bağlanamıyor', '{n} pair(s) cannot be linked'],
  [
    'lw.dlg.skipped',
    '{n} çift zaten bağlı; atlanacak',
    '{n} pair(s) already linked; will be skipped',
  ],
  ['lw.dlg.existing', 'Zaten bağlı çiftler', 'Pairs that are already linked'],
  [
    'lw.dlg.abort',
    'Bir çift bile bağlanamıyorsa hiçbirini kurma (zaten bağlı olanlar sayılmaz)',
    'Create none if even one pair cannot be linked (already linked pairs do not count)',
  ],
  [
    'lw.dlg.tooMany',
    '{n} çift seçildi; tek seferde en çok {max} bağlantı kurulabilir. Seçimi küçültüp yeniden deneyin.',
    '{n} pairs were selected; at most {max} links can be created at once. Reduce the selection and try again.',
  ],
  ['lw.dlg.create', 'Bağlantı kur ({n})', 'Create links ({n})'],
  ['lw.dlg.createNone', 'Bağlantı kur', 'Create links'],
  ['lw.dlg.more', 've {n} çift daha', 'and {n} more pairs'],
  ['lw.dlg.rationaleRequired', 'Gerekçe (zorunlu)', 'Rationale (required)'],
  [
    'lw.dlg.rationaleRequiredHint',
    'Doküman gözden geçirmeye gönderilmiş. Yazdığınız gerekçe bu bağlantıların hepsine işlenir.',
    'The document has been submitted for review. Your rationale is recorded for all of these links.',
  ],
  // --- Neden kodları (sunucu kodlarının kullanıcı cümlesi) -------------------------------------------------------
  [
    'lw.reason.PERMISSION_DENIED',
    'Bu bağlantıyı kurma izniniz yok.',
    'You are not allowed to create this link.',
  ],
  [
    'lw.reason.LOCKED_ENDPOINT',
    'Maddelerden biri onaylı ve kilitli. Bağlantıyı yalnız Proje Yürütücüsü ekleyebilir.',
    'One of the items is approved and locked. Only the Project Manager can add a link.',
  ],
  ['lw.reason.NOT_FOUND', 'Bu maddeye bağlantı kuramazsınız.', 'You cannot link to this item.'],
  [
    'lw.reason.DOCUMENT_LINK_REQUIRED',
    'Bu maddelerin dokümanları arasında uygun bir doğrudan bağlantı gerekiyor.',
    'A suitable direct link between the documents is required.',
  ],
  [
    'lw.reason.DOCUMENT_LINK_DIRECTION',
    'Bağlantının yönü doküman haritasındaki ilişkiye uymuyor.',
    'The link direction conflicts with the document map.',
  ],
  [
    'lw.reason.DOCUMENT_LINK_AMBIGUOUS',
    'İki doküman birbirinin üstü olamaz. Doküman haritası’ndaki bağlantıları kontrol edin.',
    'Two documents cannot be parents of each other. Check the document map.',
  ],
  ['lw.reason.SELF_LINK', 'Bir madde kendine bağlanamaz.', 'An item cannot be linked to itself.'],
  [
    'lw.reason.NO_RULE',
    'Doküman haritası ve bağlantı kuralları bu iki madde arasında bağlantı kurulmasına izin vermiyor.',
    'The document map and link rules do not allow a link between these items.',
  ],
  ['lw.reason.ALREADY_LINKED', 'Zaten bağlı.', 'Already linked.'],
  ['lw.reason.already_linked', 'Zaten bağlı.', 'Already linked.'],
  ['lw.reason.duplicate', 'İstekte yinelenen bağlantı.', 'Duplicate link in the request.'],
  [
    'lw.reason.LINK_RULE_FORBIDDEN',
    'Bu bağlantı veri modelinin kurallarında izinli değil.',
    'This link is not allowed by the data model rules.',
  ],
  [
    'lw.reason.LINK_TYPE_INACTIVE',
    'Bu bağlantı türü kullanımda değil.',
    'This link type is not in use.',
  ],
  [
    'lw.reason.ITEM_TYPE_INACTIVE',
    'Maddelerden birinin türü kullanımda değil.',
    'The type of one of the items is not in use.',
  ],
  ['lw.reason.UNKNOWN_LINK_TYPE', 'Bilinmeyen bağlantı türü.', 'Unknown link type.'],
  [
    'lw.reason.HIERARCHY_CYCLE',
    'Madde kendi alt maddesinin altına giremez (döngü oluşur).',
    'An item cannot be placed under its own child (this would create a cycle).',
  ],
  [
    'lw.reason.PRIMARY_LINK_REQUIRED',
    'Ağaç üstü (birincil karşılama) bağlantısı silinemez: önce öğeyi başka bir üste taşıyın ya da öğeyi silin.',
    'A tree-parent (primary Satisfies) link cannot be removed: move the item under another parent or delete the item first.',
  ],
  [
    'lw.reason.PROJECT_ACCESS_DENIED',
    'Bu projeye erişiminiz yok.',
    'You have no access to this project.',
  ],
  [
    'lw.reason.LOCKED_LINK',
    'Onaylı maddenin bağlantısını yalnız doküman sahibi, Proje Yürütücüsü, Teknik Yürütücü ve Yönetici değiştirebilir veya silebilir.',
    'Only the document owner, Project Manager, Project Technical Lead and Application manager can change or remove a link of an approved item.',
  ],
  [
    'lw.reason.QDMS_OWNER_ONLY',
    'Bu bağlantı alt maddenin üst maddesini belirler. Yalnız doküman sahibi kurabilir.',
    'This link sets the parent of the child item. Only the document owner can create it.',
  ],
  [
    'lw.reason.QDMS_CONTENT_LOCKED',
    'Alt maddenin dokümanı onay sürecinde. Üst maddesi şimdi değiştirilemez.',
    'The document of the child item is in approval. Its parent cannot be changed now.',
  ],
  // --- Sonuç ve geri al -----------------------------------------------------------------------------------------
  ['lw.result.created', '{n} bağlantı kuruldu', '{n} link(s) created'],
  [
    'lw.result.none',
    'Hiçbir bağlantı kurulamadı; nedenleri aşağıda.',
    'No link could be created; the reasons are below.',
  ],
  [
    'lw.result.aborted',
    '"Hepsi ya da hiçbiri" seçildi ve bazı çiftler engelli: hiçbir bağlantı yazılmadı.',
    '"All or nothing" was chosen and some pairs are blocked: no link was written.',
  ],
  ['lw.result.skipped', '{n} çift atlandı', '{n} pair(s) skipped'],
  ['lw.result.blocked', '{n} çift engellendi', '{n} pair(s) blocked'],
  ['lw.undo.button', 'Geri al', 'Undo'],
  [
    'err.BULK_UNDO_EXPIRED',
    'Toplu işlemi geri almak için ayrılan 15 dakika doldu.',
    'The 15-minute window for undoing this batch has expired.',
  ],
  [
    'err.BULK_UNDO_CHANGED',
    'Toplu işlemden sonra bağlantı veya ağaç üstü değişmiş. Hiçbir bağlantı geri alınmadı.',
    'A link or tree parent has changed since the batch. No links were undone.',
  ],
  ['lw.undo.running', 'Bağlantılar kaldırılıyor…', 'Removing the links…'],
  ['lw.undo.done', '{n} bağlantı geri alındı.', '{n} link(s) were undone.'],
  [
    'lw.undo.failed',
    '{n} bağlantı geri alınamadı (sunucu reddetti):',
    '{n} link(s) could not be undone (the server refused):',
  ],
  // --- Mevcut bağ ayrıntısı -----------------------------------------------------------------------------------
  ['lw.detail.title', 'Bağlantı ayrıntısı', 'Link details'],
  ['lw.detail.hidden', 'erişiminiz dışındaki öğe', 'an item outside your access'],
  ['lw.detail.meta', 'Bağlantıyı oluşturan: {by} · {at}', 'Created by: {by} · {at}'],
  ['lw.detail.unknownCreator', 'Kullanıcı bilgisi yok', 'User unavailable'],
  ['lw.detail.suspect', 'şüpheli bağlantı', 'suspect link'],
  ['lw.detail.reason', 'Kaldırma gerekçesi (zorunlu)', 'Reason for removing (required)'],
  [
    'lw.detail.reasonPlaceholder',
    'Neden kaldırıyorsunuz? (en az 3 harf ya da rakam)',
    'Why are you removing it? (at least 3 letters or digits)',
  ],
  ['lw.detail.remove', 'Bağlantıyı kaldır', 'Remove link'],
  ['lw.detail.removeError', 'Bağlantı kaldırılamadı.', 'The link could not be removed.'],
  ['lw.done', 'Bağlandı', 'Linked'],
  ['lw.doneMany', '{n} bağlantı kuruldu', '{n} links created'],
  [
    'lw.remove.permission',
    'Bu bağlantıyı kaldırma izniniz yok.',
    'You are not allowed to remove this link.',
  ],
  [
    'lw.remove.owner',
    'Bu bağlantı {code} için üst maddeyi belirliyor. Yalnız doküman sahibi kaldırabilir.',
    'This link sets the parent of {code}. Only the document owner can remove it.',
  ],
  [
    'lw.remove.stage',
    'Bu bağlantı {code} için üst maddeyi belirliyor ve dokümanı onay sürecinde. Süreç bitince kaldırılabilir.',
    'This link sets the parent of {code} and its document is in approval. It can be removed when the process ends.',
  ],
  [
    'lw.readsOnly',
    'Bağlantı kurma izniniz yok. Bağları inceleyebilirsiniz.',
    'You may not create links. You can review existing ones.',
  ],
]

export const LINK_WORKBENCH_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
