// ============================================================================
//  docPageKeys.js — V6 tek belge sayfası (S10) dizeleri (TR / EN): Yaz / Tablo / Geçmiş
//  geçişi, Tablo kipinin açıklaması, Geçmiş kipinin bölümleri ve belge tipinin ekleme
//  kurallarına takılan sunucu hatalarının (409 NODE_KIND_NOT_ALLOWED / ITEM_TYPE_NOT_ALLOWED)
//  kullanıcı metni. Kip adlarının kendisi matrixKeys.js'tedir (`matrix.mode.*`).
// ============================================================================

export const DOC_PAGE_STRINGS = {
  tr: {
    'docPage.mode.label': 'Doküman görünümü',
    'docPage.mode.write.hint': 'Dokümanı bölüm bölüm okuyun ve yazın.',
    'docPage.mode.table.hint': 'Maddeleri ve bağlantılarını tabloda görün. Sütunları siz seçin.',
    'docPage.mode.history.hint': 'Doküman geçmişini ve sürümleri görüntüleyin.',
    'docPage.mode.blocked':
      'Görünümü değiştirmeden önce düzenlemeyi kaydedin veya iptal edin ve açık pencereleri kapatın.',
    'docPage.mode.read.hint': 'Dokümanı bölüm bölüm okuyun. İçeriği yalnızca sahibi düzenler.',
    'docPage.table.hint':
      'Kaydı sağda açmak için satıra, tam metni okumak için üst maddeye tıklayın. Görünen alanları “Sütunlar”dan seçin.',
    'docPage.parent.open': 'Üst maddenin tamamını oku · {code}',
    'docPage.parent.loading': 'Üst madde yükleniyor…',
    'docPage.parent.unavailable': 'Üst maddeye erişilemiyor.',
    'docPage.history.versions': 'Geçmiş',
    'docPage.history.baselines': 'Kayıtlı sürümler',
    'docPage.history.showBaselines': 'Kayıtlı sürümleri göster',
    'spec.err.NODE_KIND_NOT_ALLOWED':
      'Bu dokümana bu tür madde eklenemez. İzin verilen türler: {allowed}.',
    'spec.err.ITEM_TYPE_NOT_ALLOWED':
      'Bu dokümana bu türde kayıt eklenemez. İzin verilen türler: {allowed}.',
  },
  en: {
    'docPage.mode.label': 'How do you want to see the document?',
    'docPage.mode.write.hint': 'Read and write the document section by section.',
    'docPage.mode.table.hint':
      'See the items of the document with their links as a table; choose the columns yourself.',
    'docPage.mode.history.hint': 'Look at the history and versions of the document.',
    'docPage.mode.blocked':
      'There is an unsaved change or an open dialog. Save or cancel it first, then change the view.',
    'docPage.mode.read.hint':
      'Read the document section by section. Only the owner edits the content.',
    'docPage.table.hint':
      'Click a row to open its record on the right or a parent item to read it in full. Use “Columns” to choose what you see.',
    'docPage.parent.open': 'Read the full parent item · {code}',
    'docPage.parent.loading': 'Loading parent item…',
    'docPage.parent.unavailable': 'The parent item is unavailable.',
    'docPage.history.versions': 'History',
    'docPage.history.baselines': 'Saved versions',
    'docPage.history.showBaselines': 'Show saved versions',
    'spec.err.NODE_KIND_NOT_ALLOWED':
      'This kind of item cannot be added to this document. Allowed here: {allowed}.',
    'spec.err.ITEM_TYPE_NOT_ALLOWED':
      'A record of this type cannot be added to this document. Allowed types here: {allowed}.',
  },
}
