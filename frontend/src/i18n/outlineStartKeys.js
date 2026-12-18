export const outlineStartKeys = {
  tr: {
    'outline.start': 'Başlangıç',
    'outline.blank': 'Boş doküman',
    'outline.word': 'Word şablonu',
    'outline.document': 'Mevcut doküman',
    'outline.source': 'Başlık kaynağı',
    'outline.pick': 'Kaynak dokümanı seçin',
    'outline.chooseFile': 'Word dosyası seçin',
    'outline.wordHelp':
      'DOCX veya DOTX · En fazla 10 MB. Word’de Başlık 1–9 stilini veya ana hat düzeyini kullanın. İlk başlıktan önceki metin düzenleyiciye aktarılmaz.',
    'outline.loading': 'Başlıklar okunuyor…',
    'outline.count': '{total} başlıktan {n} tanesi seçili',
    'outline.none': 'Seçimi kaldır',
    'outline.all': 'Tümünü seç',
    'outline.refresh': 'Önizlemeyi yenile',
    'outline.up': '{name} bölümünü yukarı taşı',
    'outline.down': '{name} bölümünü aşağı taşı',
    'outline.include': '{name} bölümünü ekle',
    'outline.rename': '{n}. başlığı düzenle',
    'outline.details': 'İçeriği göster ({n} blok)',
    'outline.descriptions': 'Açıklamaları al',
    'outline.tables': 'Tabloları al',
    'outline.keepFormat': 'Word çıktısında kurum biçimini kullan',
    'outline.scope':
      'Bölümler alt başlıklarıyla taşınır. Açıklamalar düz metin, tablolar basit hücreler olarak eklenir. Görseller, bağlantılar, maddeler, kimlikler ve onaylar kopyalanmaz.',
    'outline.formatHelp':
      'Stiller, sayfa düzeni ve varsa üst ve alt bilgiler logolarıyla birlikte saklanır. Bu alanlardaki sabit metinleri kontrol edin. Özgün gövde kopyalanmaz.',
    'outline.cover':
      'Kapaktaki desteklenen alanlar, dışa aktarırken yeni doküman bilgileriyle doldurulur.',
    'outline.noCover':
      'Kapak aktarılmayacak. Dinamik kapak için yalnızca başlık ve diğer doküman bilgi alanlarını kullanın ve ilk sayfayı sayfa sonuyla bitirin.',
    'outline.noFormat':
      'Burada yalnızca içerik aktarılabilir. Kurum biçimini yeni dokümanda Proje Yürütücüsü, desteklenen tek bölümlü DOTX ile etkinleştirebilir. Mevcut dışa aktarım şablonu değişmez.',
    'outline.append': 'Başlık ağacı ekle',
    'outline.add': 'Sonuna ekle',
    'outline.appendHelp':
      'Seçtiğiniz bölümler “{title}” dokümanının sonuna eklenir. Mevcut içerik korunur.',
    'outline.denied': 'Doküman oluşturma yetkiniz yok.',
    'outline.OUTLINE_MACRO': 'Makrolu dosyalar kabul edilmez. Makrosuz bir Word dosyası seçin.',
    'outline.OUTLINE_EMPTY': 'Aktarılabilir başlık bulunamadı. Kaynağın başlıklarını kontrol edin.',
    'outline.wordEmpty':
      'Başlık bulunamadı. Word’de bir başlık yazıp Başlık 1 stilini uygulayın. Dosyayı kaydedip yeniden seçin.',
    'outline.changeRequired': 'İmzalı sürüme bölüm eklemek için değişiklik talebi gerekiyor.',
    'outline.OUTLINE_LIMIT':
      'Aktarım sınırı aşıldı. En fazla 300 başlık ve 1 MB metin aktarın. Word dosyası 10 MB, her tablo 100 satır ve 32 sütunla sınırlı.',
    'outline.OUTLINE_STALE': 'Kaynak değişti. Önizlemeyi yenileyip başlıkları yeniden seçin.',
    'outline.OUTLINE_FILE':
      'Word dosyası okunamadı. Uzantısı içeriğiyle eşleşen, gömülü nesne veya dış kaynak içermeyen bir DOCX ya da DOTX seçin.',
    'outline.OUTLINE_BUSY': 'Word dosyaları işleniyor. Biraz sonra yeniden deneyin.',
    'outline.OUTLINE_CLASS': 'Hedefin gizlilik derecesi yetersiz. Seçimi veya hedefi değiştirin.',
    'outline.OUTLINE_SELECTION':
      'En az bir başlık seçin ve üst başlıkları koruyun. Başlıklar 1–500 karakter olmalı.',
  },
  en: {
    'outline.start': 'Start with',
    'outline.blank': 'Blank document',
    'outline.word': 'Word template',
    'outline.document': 'Existing document',
    'outline.source': 'Outline source',
    'outline.pick': 'Choose a source document',
    'outline.chooseFile': 'Choose a Word file',
    'outline.wordHelp':
      'DOCX or DOTX · Up to 10 MB. Use Word Heading 1–9 styles or outline levels. Text before the first heading is not imported into the editor.',
    'outline.loading': 'Reading headings…',
    'outline.count': '{n} of {total} headings selected',
    'outline.none': 'Clear selection',
    'outline.all': 'Select all',
    'outline.refresh': 'Reload preview',
    'outline.up': 'Move {name} up',
    'outline.down': 'Move {name} down',
    'outline.include': 'Include {name}',
    'outline.rename': 'Edit heading {n}',
    'outline.details': 'Show content ({n} blocks)',
    'outline.descriptions': 'Include descriptions',
    'outline.tables': 'Include tables',
    'outline.keepFormat': 'Use corporate formatting for Word exports',
    'outline.scope':
      'Sections move with their subheadings. Descriptions become plain text and tables use simple cells. Images, links, items, IDs and approvals are excluded.',
    'outline.formatHelp':
      'Styles, layout, headers and footers with logos are saved. Check headers and footers for fixed text. The original body is discarded.',
    'outline.cover': 'Supported cover fields will use the new document details on export.',
    'outline.noCover':
      'The cover will be omitted. For a dynamic cover, use only title and other document fields and end the first page with a page break.',
    'outline.noFormat':
      'Only content can be imported here. A project manager can enable corporate formatting for a new document with a supported single-section DOTX. The current export template stays unchanged.',
    'outline.append': 'Add an outline',
    'outline.add': 'Append sections',
    'outline.appendHelp':
      'Selected sections will be added at the end of “{title}”. Existing content stays in place.',
    'outline.denied': 'You do not have permission to create documents.',
    'outline.OUTLINE_MACRO': 'Macros are not allowed. Choose a macro-free Word file.',
    'outline.OUTLINE_EMPTY': 'No headings found. Check the heading styles in the source.',
    'outline.wordEmpty':
      'No headings found. In Word, type a heading and apply the Heading 1 style. Save the file and select it again.',
    'outline.changeRequired':
      'A change request is required to append sections to a signed baseline.',
    'outline.OUTLINE_LIMIT':
      'Import limit exceeded. Use up to 300 headings and 1 MB of text. Word files are limited to 10 MB and each table to 100 rows and 32 columns.',
    'outline.OUTLINE_STALE':
      'The source has changed. Reload the preview and select headings again.',
    'outline.OUTLINE_FILE':
      'Cannot read this Word file. Choose a DOCX or DOTX with a matching extension and no embedded objects or external resources.',
    'outline.OUTLINE_BUSY': 'Word processing is busy. Try again shortly.',
    'outline.OUTLINE_CLASS':
      'The target classification is too low. Change the selection or target.',
    'outline.OUTLINE_SELECTION':
      'Select at least one heading and keep its parents. Each heading must contain 1–500 characters.',
  },
}
