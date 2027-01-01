const rows = [
  ['INVALID_PART_NO_FORMAT', 'Parça no biçimi geçersiz.', 'The part number format is invalid.'],
  ['INVALID_PART_NO_BLOCK', 'Parça no bloğu geçersiz.', 'The part number block is invalid.'],
  [
    'PART_NO_EXHAUSTED',
    'Atanabilecek parça no veya blok kalmadı.',
    'No part number or block is available.',
  ],
  [
    'PART_NO_ASSIGN_CONFLICT',
    'Parça no ayrılamadı. Yeniden deneyin.',
    'The part number could not be reserved. Try again.',
  ],
  [
    'INVALID_PART_NO_BLOCK_STEP',
    'Blok adımı pozitif bir tam sayı olmalıdır.',
    'The block increment must be a positive integer.',
  ],
  ['PART_NO_CONFIG_EMPTY', 'Güncellenecek ayar yok.', 'There are no settings to update.'],
  ['DUPLICATE_RECORD', 'Kayıt zaten mevcut.', 'The record already exists.'],
  [
    'EXPORT_ROW_LIMIT',
    'Dışa aktarma satır sınırı aşıldı. Katman veya süzgeçle kapsamı daraltın.',
    'The export exceeds the row limit. Narrow the scope using a layer or a filter.',
  ],
  ['WORKSHEET_NOT_FOUND', 'Çalışma sayfası bulunamadı.', 'The worksheet was not found.'],
  [
    'INVALID_IMPORT_ROWS',
    'Geçersiz satırlar nedeniyle içe aktarma tamamlanamadı.',
    'Invalid rows prevented the import.',
  ],
  ['REQIF_ARCHIVE_INVALID', 'ReqIF arşivi okunamadı.', 'The ReqIF archive could not be read.'],
  [
    'REQIF_XML_DECLARATION',
    'ReqIF dosyasını DOCTYPE ve ENTITY bildirimleri olmadan yeniden üretin.',
    'Generate the ReqIF file again without DOCTYPE or ENTITY declarations.',
  ],
  ['REQIF_PARSE_FAILED', 'ReqIF ayrıştırılamadı.', 'The ReqIF file could not be parsed.'],
  [
    'REQIF_NO_OBJECTS',
    'Dosyada içe aktarılacak gereksinim (SPEC-OBJECT) bulunamadı.',
    'No requirements (SPEC-OBJECT) were found to import.',
  ],
  [
    'NO_EXPORT_RECORDS',
    'Dışa aktarılacak gereksinim veya test senaryosu bulunamadı.',
    'No requirements or test cases were found to export.',
  ],
  [
    'IMPORT_TABLE_LIMIT',
    'Tablo içe aktarma sınırını aşıyor.',
    'The table exceeds an import limit.',
  ],
  ['INVALID_IMPORT_MAPPING', 'Sütun eşleştirmesi geçersiz.', 'The column mapping is invalid.'],
  [
    'INVALID_IMPORT_TARGET',
    'Geçerli bir hedef gereksinim dokümanı ve türü seçin.',
    'Select a valid target requirements document and type.',
  ],
  [
    'IMPORT_STALE_PREVIEW',
    'Dosya, eşleştirmeler veya proje verisi değişti. Ön izlemeyi yenileyin.',
    'The file, mapping, or project data changed. Refresh the preview.',
  ],
  [
    'IMPORT_CODE_ALREADY_USED',
    'Daha önce kullanılmış bir gereksinim kodu yeniden kullanılamaz.',
    'A previously used requirement code cannot be reused.',
  ],
]

export const LEGACY_IMPORT_TREE_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const LEGACY_IMPORT_TREE_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [LEGACY_IMPORT_TREE_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(rows.map(([code, , en]) => [LEGACY_IMPORT_TREE_ERROR_KEYS[code], en])),
}
