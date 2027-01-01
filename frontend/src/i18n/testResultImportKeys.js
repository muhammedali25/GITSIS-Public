const ROWS = [
  ['junit.title', 'JUnit sonuçlarını içe aktar', 'Import JUnit results'],
  ['junit.file', 'JUnit XML dosyası', 'JUnit XML file'],
  ['junit.fileHelp', 'En fazla 5 MiB ve 200 test sonucu.', 'Up to 5 MiB and 200 test results.'],
  ['junit.clearance', 'Kanıt dosyasının gizlilik derecesi', 'Evidence file clearance'],
  ['junit.preview', 'Eşlemeyi önizle', 'Preview mapping'],
  ['junit.loading', 'Dosya inceleniyor…', 'Checking the file…'],
  ['junit.importing', 'Koşumlar kaydediliyor…', 'Saving runs…'],
  ['junit.apply', 'Seçili sonuçları içe aktar ({n})', 'Import selected results ({n})'],
  ['junit.retry', 'Aynı içe aktarmayı yeniden dene', 'Try the same import again'],
  [
    'junit.previewCount',
    '{total} sonuçtan {ready} tanesi içe aktarılabilir.',
    '{ready} of {total} results can be imported.',
  ],
  [
    'junit.publication',
    'Onayladığınızda seçilmeyen satırlar ve günlükler dahil özgün XML dosyasının tamamı bu gizlilik derecesinde dosya kütüphanesine kaydedilir.',
    'Confirming saves the entire original XML in the file library at this clearance, including unselected rows and logs.',
  ],
  ['junit.selection', '{name} sonucunu seç', 'Select result for {name}'],
  ['junit.anonymous', 'Satır {n}', 'Row {n}'],
  ['junit.duplicate', 'Aynı test için başka bir sonuç var', 'Another result matches this test'],
  ['junit.ready', 'İçe aktarılabilir', 'Ready to import'],
  ['junit.unmatched', 'Eşleşme yok', 'No match'],
  ['junit.ambiguous', 'Birden çok eşleşme', 'Multiple matches'],
  ['junit.permissionDenied', 'Koşum kaydetme yetkisi yok', 'Permission required to save runs'],
  [
    'junit.evidenceClearance',
    'Kanıt bu testten daha yüksek gizlilik derecesinde',
    'Evidence clearance exceeds this test’s clearance',
  ],
  ['junit.skipped', 'Atlandı · Engelli olarak kaydedilir', 'Skipped · Saved as blocked'],
  [
    'junit.applied',
    '{n} test koşumu kanıtıyla birlikte kaydedildi.',
    'Saved test runs with evidence ({n}).',
  ],
  ['junit.failed', 'JUnit sonuçları işlenemedi.', 'Could not process the JUnit results.'],
  ['junit.JUNIT_FILE_REQUIRED', 'Bir JUnit XML dosyası seçin.', 'Choose a JUnit XML file.'],
  ['junit.JUNIT_FILE_TYPE', 'Yalnızca .xml dosyası kullanılabilir.', 'Choose an .xml file.'],
  [
    'junit.JUNIT_LIMIT',
    'Dosya veya ayrıştırma sınırı aşıldı.',
    'The file or parsing limit was exceeded.',
  ],
  [
    'junit.JUNIT_INVALID_XML',
    'Dosya geçerli bir JUnit XML raporu değil.',
    'The file is not a valid JUnit XML report.',
  ],
  [
    'junit.JUNIT_XML_DECLARATION',
    'JUnit dosyasında DOCTYPE veya ENTITY bildirimi kullanılamaz.',
    'JUnit files cannot include DOCTYPE or ENTITY declarations.',
  ],
  ['junit.JUNIT_EMPTY', 'Dosyada test sonucu yok.', 'The file contains no test results.'],
  [
    'junit.IMPORT_UPLOAD_DENIED',
    'Kanıtı dosya kütüphanesine yükleme yetkiniz yok.',
    'You do not have permission to upload evidence to the file library.',
  ],
  [
    'junit.IMPORT_EVIDENCE_CLEARANCE',
    'Kanıt dosyasının gizlilik derecesi en az {minimumClearance} olmalı.',
    'The evidence file clearance must be at least {minimumClearance}.',
  ],
  [
    'junit.IMPORT_INVALID_SELECTION',
    'Yalnız uygun satırlar içe aktarılabilir.',
    'Only eligible rows can be imported.',
  ],
  [
    'junit.IMPORT_PREVIEW_STALE',
    'Eşleme değişti. Yeniden önizleyin.',
    'The mapping changed. Preview it again.',
  ],
  [
    'junit.IMPORT_REQUEST_CONFLICT',
    'Bu içe aktarma isteği başka bir seçim için kullanıldı.',
    'This import request was used for a different selection.',
  ],
  [
    'junit.IMPORT_UNAVAILABLE',
    'İçe aktarma kaydına erişilemiyor.',
    'The import record is unavailable.',
  ],
]

export const TEST_RESULT_IMPORT_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([key, tr]) => [key, tr])),
  en: Object.fromEntries(ROWS.map(([key, , en]) => [key, en])),
}
