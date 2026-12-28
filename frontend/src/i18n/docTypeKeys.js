// ============================================================================
//  docTypeKeys.js — V6 (S13): belge tipi ayarları, sade sözcüklerle (TR / EN).
//  Ayarlar › Belge tipleri formu: "V'deki yeri", "İçerebileceği maddeler", belgenin
//  davranışı (uyum, içe alma, Tablo görünümü, Word yöntem tablosu, listelerde görünme).
//  Hazır görünüm adları matrixKeys.js'teki `matrix.preset.*` anahtarlarından gelir.
// ============================================================================

export const DOC_TYPE_STRINGS = {
  tr: {
    'dtf.place': 'Dokümanın rolü',
    'dtf.place.hint': 'Seçtiğiniz rol, aşağıdaki seçeneklerin varsayılan değerlerini belirler.',
    'dtf.place.customer': 'Müşteri dokümanı',
    'dtf.place.system': 'Sistem gereksinimleri',
    'dtf.place.subsystem': 'Alt sistem gereksinimleri',
    'dtf.place.test-plan': 'Ana test planı',
    'dtf.place.test-description': 'Test açıklaması',
    'dtf.place.software-high': 'Yazılım üst düzey gereksinimleri',
    'dtf.place.software-low': 'Yazılım alt düzey gereksinimleri',
    'dtf.place.report': 'Rapor',
    'dtf.place.generic': 'Diğer doküman',

    'dtf.contents': 'İçerebileceği maddeler',
    'dtf.contents.hint': 'Seçim yapmazsanız bu türdeki dokümana her çeşit madde eklenebilir.',
    'dtf.contents.kinds': 'Madde türleri',
    'dtf.contents.reqTypes': 'Gereksinim türleri',
    'dtf.contents.testTypes': 'Test türleri',

    'dtf.behaviour': 'Dokümanın davranışı',
    'dtf.behaviour.hint':
      'Varsayılanlar dokümanın rolüne göre gelir. Değiştirdiğiniz seçenekler “değiştirildi” diye işaretlenir.',
    'dtf.changed': 'değiştirildi',
    'dtf.reset': 'Varsayılanlara dön',
    'dtf.f.complianceTracked': 'Uyum izlenir',
    'dtf.f.complianceTracked.hint':
      'Maddelerine uyum durumu, gerekçe, açıklama ve sorumlu yazılır (Tablo görünümünde ve Bağlantı Tablosu’nda).',
    'dtf.f.acceptsIngestion': 'Word dosyasından içe aktarılabilir',
    'dtf.f.acceptsIngestion.hint':
      'Word veya PDF dosyasındaki bölümler ve maddeler bu türdeki dokümana aktarılabilir.',
    'dtf.f.wordTable': 'Word çıktısında yöntem tablosu',
    'dtf.f.wordTable.hint':
      'Word çıktısına projedeki gereksinimlerin doğrulama yöntemi tablosu eklenir.',
    'dtf.f.listed': 'Listelerde ve seçicilerde görünür',
    'dtf.f.listed.hint':
      'Kapatılırsa bu tür yeni doküman, aktarma ve türetme seçeneklerinde gösterilmez.',
    'dtf.f.tableView': 'Tablo görünümü',
    'dtf.f.tableView.hint': 'Dokümanın Tablo sekmesi bu hazır görünümle açılır.',
    'dtf.f.tableScope': 'Tablonun kapsamı',
    'dtf.scope.document': 'Yalnız bu dokümanın maddeleri',
    'dtf.scope.project': 'Projedeki tüm gereksinimler',

    'dtf.flags': 'Diğer',
    'dtf.badge.complianceTracked': 'Uyum izlenir',
    'dtf.badge.acceptsIngestion': 'İçe aktarılabilir',
    'dtf.badge.wordTable': 'Word: yöntem tablosu',
    'dtf.badge.unlisted': 'Listelerde gizli',
    'dtf.badge.tableView': 'Tablo: {preset}',

    'dtf.err.INVALID_FEATURES':
      'Doküman türü seçeneklerinden biri geçersiz. Sayfayı yenileyip yeniden deneyin.',
  },
  en: {
    'dtf.place': 'Role of the document',
    'dtf.place.hint':
      'The role of the document in the project. The defaults of the options below follow this choice.',
    'dtf.place.customer': 'Customer document',
    'dtf.place.system': 'System requirements',
    'dtf.place.subsystem': 'Subsystem requirements',
    'dtf.place.test-plan': 'Master test plan',
    'dtf.place.test-description': 'Test description',
    'dtf.place.software-high': 'Software high-level requirements',
    'dtf.place.software-low': 'Software low-level requirements',
    'dtf.place.report': 'Report',
    'dtf.place.generic': 'Other document',

    'dtf.contents': 'Items it may contain',
    'dtf.contents.hint':
      'If no box is ticked, any kind of item can be added to a document of this type.',
    'dtf.contents.kinds': 'Item kinds',
    'dtf.contents.reqTypes': 'Requirement types',
    'dtf.contents.testTypes': 'Test types',

    'dtf.behaviour': 'How the document behaves',
    'dtf.behaviour.hint':
      'The defaults follow the role of the document. Options you change are marked “changed”.',
    'dtf.changed': 'changed',
    'dtf.reset': 'Back to defaults',
    'dtf.f.complianceTracked': 'Compliance is tracked',
    'dtf.f.complianceTracked.hint':
      'Its items carry compliance status, justification, remark and owner (in Table and the Link Table).',
    'dtf.f.acceptsIngestion': 'Can be imported from a Word file',
    'dtf.f.acceptsIngestion.hint':
      'Sections and items of a Word or PDF file can be imported into documents of this type.',
    'dtf.f.wordTable': 'Method table in the Word output',
    'dtf.f.wordTable.hint':
      'The Word output gets a table of the verification methods of the project requirements.',
    'dtf.f.listed': 'Shown in lists and pickers',
    'dtf.f.listed.hint':
      'When off, this type is not offered for new documents, transfers or derivations.',
    'dtf.f.tableView': 'Table view',
    'dtf.f.tableView.hint': 'The Table tab of the document opens with this ready view.',
    'dtf.f.tableScope': 'Table scope',
    'dtf.scope.document': 'Only the items of this document',
    'dtf.scope.project': 'All requirements of the project',

    'dtf.flags': 'Other',
    'dtf.badge.complianceTracked': 'Compliance tracked',
    'dtf.badge.acceptsIngestion': 'Can be imported',
    'dtf.badge.wordTable': 'Word: method table',
    'dtf.badge.unlisted': 'Hidden from lists',
    'dtf.badge.tableView': 'Table: {preset}',

    'dtf.err.INVALID_FEATURES':
      'One of the document type options is invalid. Reload the page and try again.',
  },
}
