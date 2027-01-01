const ROWS = [
  ['sourceCompare.title', 'Kaynakla yan yana', 'Compare with source'],
  [
    'sourceCompare.history',
    'Kaynak haritası güncel dokümanı kullanır. Kaynakla karşılaştırmak için bugüne dönün.',
    'The source map uses the live document. Return to the present to compare with the source.',
  ],
  [
    'sourceCompare.blocked',
    'Kaynak karşılaştırmasını açmak için önce açık düzenlemeyi veya gözden geçirme modunu bitirin.',
    'Finish the open edit or leave review mode before opening source comparison.',
  ],
  ['sourceCompare.source', 'Kaynak metin', 'Source text'],
  ['sourceCompare.items', 'Gereksinimler ve kaynak maddeleri', 'Requirements and source clauses'],
  ['sourceCompare.sourceClause', 'Kaynak maddesi', 'Source clause'],
  ['sourceCompare.loading', 'Kaynak metin yükleniyor…', 'Loading source text…'],
  ['sourceCompare.noSource', 'Kaynak dosyaya erişilemiyor.', 'The source file is unavailable.'],
  [
    'sourceCompare.emptyText',
    'Bu dosya için çıkarılmış metin yok.',
    'Extracted text is unavailable for this file.',
  ],
  ['sourceCompare.mapError', 'Kaynak haritası yüklenemedi.', 'Could not load the source map.'],
  ['sourceCompare.retry', 'Yeniden dene', 'Try again'],
  ['sourceCompare.download', 'Özgün dosyayı indir', 'Download original file'],
  [
    'sourceCompare.downloadError',
    'Kaynak dosya indirilemedi.',
    'Could not download the source file.',
  ],
  ['sourceCompare.previous', 'Önceki parça', 'Previous chunk'],
  ['sourceCompare.next', 'Sonraki parça', 'Next chunk'],
  [
    'sourceCompare.position',
    'Karakter {start}–{end} / {total}',
    'Characters {start}–{end} of {total}',
  ],
  ['sourceCompare.page', 'Sayfa {page} (yaklaşık)', 'Page {page} (approximate)'],
  ['sourceCompare.linked', 'Gereksinime bağlı metin', 'Text linked to a requirement'],
  [
    'sourceCompare.unlinked',
    'Görünür gereksinime bağlı olmayan metin',
    'Text without a visible requirement',
  ],
  ['sourceCompare.noRange', 'Kaynak aralığı yok', 'No source range'],
  ['sourceCompare.outside', 'Bu dokümanın dışında', 'Outside this document'],
  [
    'sourceCompare.noPassage',
    'Seçili öğeyle eşleşen kaynak metin bulunamadı.',
    'No source text matched the selected item.',
  ],
  [
    'sourceCompare.noItems',
    'Bu dokümanda gösterilecek öğe yok.',
    'There are no items to show in this document.',
  ],
  ['sourceCompare.matching', 'Kaynak aralığı aranıyor…', 'Looking up the source range…'],
  ['sourceCompare.matched', '{count} öğe eşleşti.', '{count} matching items.'],
  [
    'sourceCompare.noRequirementMatch',
    'Bu kaynak aralığına bağlı görünür gereksinim yok.',
    'No visible requirement is linked to this source range.',
  ],
  [
    'sourceCompare.rangeError',
    'Kaynak aralığı sorgulanamadı.',
    'Could not look up the source range.',
  ],
]

export const SOURCE_COMPARISON_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([key, tr]) => [key, tr])),
  en: Object.fromEntries(ROWS.map(([key, , en]) => [key, en])),
}
