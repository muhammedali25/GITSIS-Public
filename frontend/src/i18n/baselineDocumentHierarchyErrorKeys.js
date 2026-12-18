const rows = [
  [
    'BASELINE_FROZEN',
    'Dondurulmuş baseline için özel izin gerekir.',
    'A frozen baseline requires special authorization.',
  ],
  [
    'BASELINE_SAFETY_COPY',
    'Otomatik yedek baseline olarak işaretlenemez.',
    'A safety copy cannot be marked as a baseline.',
  ],
  [
    'BASELINE_SET_MODULES_REQUIRED',
    'Baseline seti için en az iki modül seçin.',
    'Select at least two modules for the baseline set.',
  ],
  [
    'BASELINE_SET_NAME_EXISTS',
    'Bu adla bir baseline seti zaten var.',
    'A baseline set with this name already exists.',
  ],
  [
    'BASELINE_SET_NAME_REQUIRED',
    'Baseline setinin adı zorunludur.',
    'A name is required for the baseline set.',
  ],
  [
    'DOCUMENT_PREVIEW_CLIENT',
    'PDF önizlemesi tarayıcıda açılır.',
    'PDF previews open in the browser.',
  ],
  ['DOCUMENT_PREVIEW_DOWNLOAD', 'Bu dosyayı açmak için indirin.', 'Download this file to open it.'],
  [
    'DOCUMENT_PREVIEW_TEXT',
    'Bu biçimi görüntülemek için Metin sekmesini kullanın.',
    'Use the Text tab to view this format.',
  ],
  ['FILE_EMPTY', 'Dosya boş.', 'The file is empty.'],
  ['FILE_REQUIRED', 'Bir dosya seçin.', 'Select a file.'],
  ['INVALID_REQUEST', 'Geçersiz istek.', 'Invalid request.'],
  [
    'INVALID_SELECTION',
    'Geri yükleme için geçerli kayıtları seçin.',
    'Select valid records to restore.',
  ],
  [
    'INVALID_UPLOAD',
    'Dosya yükleme isteği okunamadı.',
    'The file upload request could not be read.',
  ],
  [
    'SNAPSHOT_COMPARE_SAME_VERSION',
    'Karşılaştırma için iki farklı sürüm seçin.',
    'Select two different versions to compare.',
  ],
  [
    'SNAPSHOT_CONCURRENT_CHANGE',
    'Eşzamanlı bir işlemle çakıştı. Yeniden deneyin.',
    'A concurrent operation conflicted. Try again.',
  ],
  [
    'SNAPSHOT_INTEGRITY_FAILED',
    'Anlık görüntünün içerik özeti doğrulanamadı.',
    'The snapshot content hash could not be verified.',
  ],
  [
    'SNAPSHOT_NAME_EXISTS',
    'Bu adla bir anlık görüntü zaten var.',
    'A snapshot with this name already exists.',
  ],
  ['SNAPSHOT_NAME_REQUIRED', 'Anlık görüntünün adı zorunludur.', 'A snapshot name is required.'],
  ['SNAPSHOT_NO_CHANGES', 'Geri yüklenecek bir fark yok.', 'There are no changes to restore.'],
  ['SNAPSHOT_NOT_FOUND', 'Anlık görüntü bulunamadı.', 'The snapshot was not found.'],
  [
    'SNAPSHOT_RESTORE_CONFLICT',
    'Geri yüklenecek kaydın kodu veya parça numarası başka bir kayıtla çakışıyor.',
    'A record to restore has an identifier or part number already used by another record.',
  ],
  ['UPLOAD_LIMIT_EXCEEDED', 'Dosya yükleme sınırı aşıldı.', 'The upload limit was exceeded.'],
]

export const BASELINE_DOCUMENT_HIERARCHY_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const BASELINE_DOCUMENT_HIERARCHY_ERROR_STRINGS = {
  tr: Object.fromEntries(
    rows.map(([code, tr]) => [BASELINE_DOCUMENT_HIERARCHY_ERROR_KEYS[code], tr]),
  ),
  en: Object.fromEntries(
    rows.map(([code, , en]) => [BASELINE_DOCUMENT_HIERARCHY_ERROR_KEYS[code], en]),
  ),
}
