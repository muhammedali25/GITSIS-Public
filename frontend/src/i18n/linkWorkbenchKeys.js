// ============================================================================
//  linkWorkbenchKeys.js — "Bağ kur" çalışma alanı (A4, lw.*): iki panelli sürükle-bırak bağ kurma, açılır
//  pencere (izinli bağ türleri, engellenen çiftler, sonuç, geri al), mevcut bağ ayrıntısı. Her satır
//  [anahtar, TR, EN]; TR/EN eşitliği yapısal olarak garantidir (i18n/__tests__/linkWorkbenchKeys.test.js yer
//  tutucuları ve koddaki kullanımı da denetler). Terimler sahip kararlarına uyar: "Bağ", "gizlilik", "doküman".
// ============================================================================
const ROWS = [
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
    'Doküman haritasında doğrudan bağlı iki doküman seçin. Bağın yönünü haritadaki ilişki belirler.',
    'Choose two directly linked documents. The document map determines the direction of the link.',
  ],
  [
    'lw.hint',
    'Bir maddeyi diğer paneldeki maddeye sürükleyin. Klavyeyle solda bir veya daha çok maddeyi, sağda bir maddeyi Boşluk tuşuyla seçip “Bağla”ya basın.',
    'Drag an item to the opposite pane. With the keyboard, use Space to select one or more items on the left and one on the right, then press Link.',
  ],
  // --- Doküman haritasından açılış (iki doküman önceden seçili) ----------------------------------------------
  [
    'lw.preload.done',
    'Solda {left}, sağda {right} dokümanı açıldı.',
    '{left} is open on the left, {right} on the right.',
  ],
  [
    'lw.preload.missing',
    'İstenen doküman çifti kullanılamıyor. Doküman haritasındaki doğrudan bağları kontrol edin.',
    'This document pair is unavailable. Check the direct links on the document map.',
  ],
  // --- Üst çubuk ------------------------------------------------------------------------------------
  ['lw.bar.bind', 'Bağla', 'Link'],
  ['lw.bar.needSource', 'Solda en az bir öğe seçin.', 'Select at least one item on the left.'],
  ['lw.bar.needTarget', 'Sağda bir öğe seçin.', 'Select an item on the right.'],
  ['lw.bar.ready', '{n} öğe ve {target}', '{n} item(s) and {target}'],
  // --- Paneller ---------------------------------------------------------------------------------------
  ['lw.pane.source.title', 'Sol doküman', 'Left document'],
  ['lw.pane.target.title', 'Bağlı doküman', 'Linked document'],
  ['lw.pane.count', '{n} / {total} öğe', '{n} of {total} items'],
  ['lw.pane.selected', '{n} seçili', '{n} selected'],
  ['lw.pane.search', 'Kod ya da başlıkta ara', 'Search by code or title'],
  ['lw.pane.unlinked', 'Hiç bağı olmayanlar', 'Items with no links'],
  ['lw.pane.clear', 'Seçimi temizle', 'Clear selection'],
  ['lw.pane.empty', 'Bu kaynakta öğe yok.', 'There are no items in this source.'],
  ['lw.pane.emptyFilter', 'Süzgece uyan öğe yok.', 'No item matches the filter.'],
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
    'Bu dokümana doğrudan bağlı uygun bir doküman yok. Doküman haritasında önce dokümanlar arasında bağ kurun.',
    'No eligible document is directly linked. Link the documents on the document map first.',
  ],
  [
    'lw.src.noPlacement',
    'Madde bir dokümanda bulunamadı veya dokümana erişilemiyor.',
    'The item is unfiled or its document is unavailable.',
  ],
  ['lw.row.select', '{code} öğesini seç', 'Select {code}'],
  ['lw.row.locked', 'onaylı', 'approved'],
  [
    'lw.row.locked.hint',
    'Onaylı ve kilitli: bu öğeye yalnız Proje Yürütücüsü bağ ekleyebilir ya da kaldırabilir.',
    'Approved and locked: only the project manager can add or remove links on this item.',
  ],
  ['lw.row.links.hint', 'Bu öğenin {n} bağı var', 'This item has {n} link(s)'],
  ['lw.row.links.sr', 'bağ', 'links'],
  ['lw.link.open', 'Bağ ayrıntısı / kaldır', 'Link details / remove'],
  // --- Sürükleme -------------------------------------------------------------------------------------
  ['lw.drop.ok', 'uygun', 'valid'],
  ['lw.drop.partial', '{n}/{total} kaynak', '{n} of {total} sources'],
  ['lw.drag.ghost', '{n} öğe', '{n} items'],
  [
    'lw.drag.loading',
    'Sürükleniyor: geçerli hedefler denetleniyor…',
    'Dragging: checking valid targets…',
  ],
  [
    'lw.drag.ready',
    '{n} öğe sürükleniyor: geçerli hedefler vurgulandı, geçersizler soluk ve nedeniyle yazıldı.',
    'Dragging {n} item(s): valid targets are highlighted, invalid ones are faded with the reason.',
  ],
  [
    'lw.drag.truncated',
    'Liste büyük: ilk hedefler kesin denetlendi, kalanlar bırakınca denetlenir.',
    'The list is large: the first targets were checked exactly, the rest are checked on drop.',
  ],
  [
    'lw.drag.error',
    'Ön denetim alınamadı; bırakınca kesin denetim yapılır.',
    'The pre-check is unavailable; an exact check is made on drop.',
  ],
  // --- Açılır pencere ----------------------------------------------------------------------------------
  ['lw.dlg.title', '{n} öğeyi {target} ile bağla', 'Link {n} item(s) to {target}'],
  ['lw.dlg.titleNoTarget', 'Bağ kur', 'Link items'],
  [
    'lw.dlg.sub',
    'Bağın türü ve yönü doküman haritasına göre belirlenir. Yalnızca izinli çiftler bağlanır.',
    'The document map sets the link type and direction. Only permitted pairs are linked.',
  ],
  ['lw.dlg.checking', 'İzinli bağ türleri denetleniyor…', 'Checking the allowed link types…'],
  ['lw.dlg.checkError', 'Bağ türleri denetlenemedi.', 'The link types could not be checked.'],
  ['lw.dlg.createError', 'Bağlar kurulamadı.', 'The links could not be created.'],
  ['lw.dlg.pickType', 'Bağ türü ve yönü', 'Link type and direction'],
  ['lw.dlg.satisfies', 'Karşılar', 'Satisfies'],
  ['lw.dlg.verifies', 'Doğrular', 'Verifies'],
  ['lw.dlg.pairsOk', '{n} / {total} çift', '{n} of {total} pair(s)'],
  [
    'lw.dlg.noTypes',
    'Bu çift için kurulabilecek bağ türü yok. Nedenleri aşağıda.',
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
    'Engellenen çift varsa hiçbirini kurma (hepsi ya da hiçbiri; zaten bağlı çiftler yalnız atlanır)',
    'If any pair is blocked, create none (all or nothing; already linked pairs are only skipped)',
  ],
  [
    'lw.dlg.tooMany',
    '{n} çift seçildi; tek seferde en çok {max} bağ kurulabilir. Seçimi küçültüp yeniden deneyin.',
    '{n} pairs were selected; at most {max} links can be created at once. Reduce the selection and try again.',
  ],
  ['lw.dlg.create', 'Bağ kur ({n})', 'Create links ({n})'],
  ['lw.dlg.createNone', 'Bağ kur', 'Create links'],
  // --- Neden kodları (sunucu kodlarının kullanıcı cümlesi) -------------------------------------------------------
  [
    'lw.reason.PERMISSION_DENIED',
    'Bu bağ türü için izniniz yok.',
    'You have no permission for this link type.',
  ],
  [
    'lw.reason.LOCKED_ENDPOINT',
    'Onaylı ve kilitli öğe: yalnız Proje Yürütücüsü bağ ekleyebilir ya da kaldırabilir.',
    'Approved and locked item: only the project manager can add or remove links.',
  ],
  [
    'lw.reason.NOT_FOUND',
    'Öğe bulunamadı veya görüntüleme izniniz yok.',
    'The item was not found or you do not have permission to view it.',
  ],
  [
    'lw.reason.DOCUMENT_LINK_REQUIRED',
    'Bu maddelerin dokümanları arasında uygun bir doğrudan bağ gerekiyor.',
    'A suitable direct link between the documents is required.',
  ],
  [
    'lw.reason.DOCUMENT_LINK_DIRECTION',
    'Bağın yönü doküman haritasındaki ilişkiye uymuyor.',
    'The link direction conflicts with the document map.',
  ],
  [
    'lw.reason.DOCUMENT_LINK_AMBIGUOUS',
    'İki doküman birbirinin üstü olamaz. Doküman haritasındaki bağları kontrol edin.',
    'Two documents cannot be parents of each other. Check the document map.',
  ],
  ['lw.reason.SELF_LINK', 'Bir öğe kendine bağlanamaz.', 'An item cannot be linked to itself.'],
  [
    'lw.reason.NO_RULE',
    'Doküman haritası ve bağ kuralları bu iki madde arasında bağ kurulmasına izin vermiyor.',
    'The document map and link rules do not allow a link between these items.',
  ],
  ['lw.reason.ALREADY_LINKED', 'Zaten bağlı.', 'Already linked.'],
  ['lw.reason.already_linked', 'Zaten bağlı.', 'Already linked.'],
  ['lw.reason.duplicate', 'İstekte yinelenen bağ.', 'Duplicate link in the request.'],
  [
    'lw.reason.LINK_RULE_FORBIDDEN',
    'Bu bağ veri modelinin kurallarında izinli değil.',
    'This link is not allowed by the data model rules.',
  ],
  ['lw.reason.LINK_TYPE_INACTIVE', 'Bu bağ türü pasif.', 'This link type is inactive.'],
  [
    'lw.reason.ITEM_TYPE_INACTIVE',
    'Uçlardan birinin öğe tipi pasif.',
    'The item type of one end is inactive.',
  ],
  ['lw.reason.UNKNOWN_LINK_TYPE', 'Bilinmeyen bağ türü.', 'Unknown link type.'],
  [
    'lw.reason.HIERARCHY_CYCLE',
    'Hiyerarşide döngü oluşur; bağ kurulamaz.',
    'This would create a cycle in the hierarchy; the link cannot be created.',
  ],
  [
    'lw.reason.PRIMARY_LINK_REQUIRED',
    'Ağaç üstü (birincil karşılama) bağı silinemez: önce öğeyi başka bir üste taşıyın ya da öğeyi silin.',
    'A tree-parent (primary Satisfies) link cannot be removed: move the item under another parent or delete the item first.',
  ],
  [
    'lw.reason.PROJECT_ACCESS_DENIED',
    'Bu projeye erişiminiz yok.',
    'You have no access to this project.',
  ],
  // --- Sonuç ve geri al -----------------------------------------------------------------------------------------
  ['lw.result.created', '{n} bağ kuruldu', '{n} link(s) created'],
  [
    'lw.result.none',
    'Hiçbir bağ kurulamadı; nedenleri aşağıda.',
    'No link could be created; the reasons are below.',
  ],
  [
    'lw.result.aborted',
    '"Hepsi ya da hiçbiri" seçildi ve bazı çiftler engelli: hiçbir bağ yazılmadı.',
    '"All or nothing" was chosen and some pairs are blocked: no link was written.',
  ],
  [
    'lw.result.tree',
    '{n} bağ ağaç üstü olarak kuruldu: bu maddelerin hiyerarşideki üstü artık bu bağdır.',
    "{n} link(s) became the tree parent (primary Satisfies): that is now the item's parent in the hierarchy.",
  ],
  ['lw.result.skipped', '{n} çift atlandı', '{n} pair(s) skipped'],
  ['lw.result.blocked', '{n} çift engellendi', '{n} pair(s) blocked'],
  ['lw.undo.button', 'Geri al', 'Undo'],
  [
    'lw.undo.hint',
    'İşlemi yapan kişi 15 dakika içinde geri alabilir. Yalnız bu işlemde kurulan bağlar birlikte kaldırılır; sonradan değişen bir bağ varsa hiçbir şey geri alınmaz.',
    'The creator can undo within 15 minutes. Only links and tree parents created by this batch are removed together; if a link has changed since, nothing is undone.',
  ],
  [
    'err.BULK_UNDO_EXPIRED',
    'Toplu işlemi geri almak için ayrılan 15 dakika doldu.',
    'The 15-minute window for undoing this batch has expired.',
  ],
  [
    'err.BULK_UNDO_CHANGED',
    'Toplu işlemden sonra bağ veya ağaç üstü değişmiş. Hiçbir bağ geri alınmadı.',
    'A link or tree parent has changed since the batch. No links were undone.',
  ],
  ['lw.undo.running', 'Bağlar kaldırılıyor…', 'Removing the links…'],
  ['lw.undo.done', '{n} bağ geri alındı.', '{n} link(s) were undone.'],
  [
    'lw.undo.failed',
    '{n} bağ geri alınamadı (sunucu reddetti):',
    '{n} link(s) could not be undone (the server refused):',
  ],
  // --- Mevcut bağ ayrıntısı -----------------------------------------------------------------------------------
  ['lw.detail.title', 'Bağ ayrıntısı', 'Link details'],
  ['lw.detail.hidden', 'erişiminiz dışındaki öğe', 'an item outside your access'],
  ['lw.detail.meta', 'Bağı oluşturan: {by} · {at}', 'Created by: {by} · {at}'],
  ['lw.detail.unknownCreator', 'Kullanıcı bilgisi yok', 'User unavailable'],
  ['lw.detail.suspect', 'şüpheli bağ', 'suspect link'],
  ['lw.detail.reason', 'Kaldırma gerekçesi (zorunlu)', 'Reason for removing (required)'],
  [
    'lw.detail.reasonPlaceholder',
    'Neden kaldırıyorsunuz? (en az 3 harf ya da rakam)',
    'Why are you removing it? (at least 3 letters or digits)',
  ],
  ['lw.detail.remove', 'Bağı kaldır', 'Remove link'],
  ['lw.detail.removeError', 'Bağ kaldırılamadı.', 'The link could not be removed.'],
]

export const LINK_WORKBENCH_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
