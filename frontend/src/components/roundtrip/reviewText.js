import { getUiLang } from '../../utils/uiLang.js'

const messages = {
  IMPORT_DOCUMENT_REVIEW: [
    'Dokümanın onay turu tamamlanınca yeniden deneyin.',
    'Try again after the document approval round closes.',
  ],
  NODE_KIND_NOT_ALLOWED: [
    'Bu dokümana gereksinim eklenemez.',
    'This document does not accept requirements.',
  ],
  ITEM_TYPE_NOT_ALLOWED: [
    'Dokümana uygun bir gereksinim tipi seçin.',
    'Select a requirement type allowed in this document.',
  ],
  ROUNDTRIP_IMAGE_MISSING: [
    'Özgün görsel dosyada yok veya doğrulanamadı. Kayıttaki görsel korundu.',
    'An original image is missing or unverified. The stored image is retained.',
  ],
  ROUNDTRIP_IMAGE_CHANGED: [
    'Görsel dosyası değişmiş. Yeni görseli doküman düzenleyicisinde inceleyin.',
    'Image bytes changed. Review the replacement in the document editor.',
  ],
  ROUNDTRIP_IMAGE_EXTRA: [
    'Eklenen görsel doğrulanamadı. Doküman düzenleyicisinden ekleyin.',
    'An added image could not be verified. Add it in the document editor.',
  ],
  ROUNDTRIP_REFERENCE_CHANGED: [
    'Atıf değişmiş veya silinmiş. Kaynaktaki bağlantı korunur.',
    'A reference was changed or deleted. The stored link is retained.',
  ],
  ROUNDTRIP_NO_COMMENT_TEXT: ['Yorum metni bulunamadı.', 'Comment text was not found.'],
  ROUNDTRIP_MOVED: [
    'Alan sırası değişti. Taşınan alanlar uygulanmadı. Konumları özgün dosyayla karşılaştırın.',
    'Field order changed. Moved fields are excluded. Compare their positions with the original file.',
  ],
  ROUNDTRIP_TRACKED_MOVE: [
    'Word taşıma izleri bulundu. Metin son görünümden alınır. Dokümandaki sıralama değişmez.',
    'Word tracked moves were found. Text uses the final view. Document order is preserved.',
  ],
  ROUNDTRIP_TRACKED_FORMAT: [
    'Word biçim değişikliklerinin geçmişi aktarılmaz. Son görünümü kontrol edin.',
    'Formatting history is excluded. Check the final view in Word.',
  ],
  ROUNDTRIP_PARTIAL_STYLE: [
    'Yazı tipi, renk, hizalama veya liste düzeni tam karşılaştırılamıyor. Uygulamadan önce Word dosyasını inceleyin.',
    'Font, color, alignment or list layout cannot be fully compared. Check the Word file before applying.',
  ],
  ROUNDTRIP_OUTSIDE_TABLE: [
    'İşaretli alan dışındaki tablolar karşılaştırılmadı. Özgün dosyayı inceleyin.',
    'Tables outside marked fields were excluded. Review the original file.',
  ],
  ROUNDTRIP_OUTSIDE_MEDIA: [
    'İşaretli alan dışındaki görseller ve nesneler aktarılmaz.',
    'Images and objects outside marked fields are excluded.',
  ],
  ROUNDTRIP_COMMENT_UNBOUND: [
    'Bazı yorumlar tek bir güncel alana bağlanamadı. Word dosyasını kontrol edin.',
    'Some comments could not be linked to a single current field. Check the Word file.',
  ],
  ROUNDTRIP_READONLY_TEST: [
    'Test maddeleri salt okunur. Word üzerinde yapılan test değişiklikleri aktarılmaz.',
    'Test items are read-only. Edits to tests in Word are excluded.',
  ],
  ROUNDTRIP_UNKNOWN_FIELD: [
    'Dışa aktarım kaydıyla eşleşmeyen alanlar atlandı.',
    'Fields missing from the export record were excluded.',
  ],
  ROUNDTRIP_TARGET_UNAVAILABLE: [
    'Bazı alanlar doğrulanamadı. Dokümanı yeniden dışa aktarın.',
    'Some fields could not be verified in this document. Export it again.',
  ],
  ROUNDTRIP_LEGACY: [
    'Bu dosyada ayrıntılı biçim veya hücre karşılaştırması yapılamıyor.',
    'Detailed formatting or cell comparison is unavailable for this file.',
  ],
  ROUNDTRIP_MISSING_FIELD: [
    'İşaretli alan dosyada eksik. Mevcut içerik korunur.',
    'A marked field is missing. The current value is retained.',
  ],
  ROUNDTRIP_COMMENT_LIMIT: [
    'Yorum veya öneri çok uzun. Metni bölüp yeniden deneyin.',
    'The comment or proposal is too long. Split it and retry.',
  ],
  ROUNDTRIP_LOCAL_ONLY: [
    'Yalnız GİTSİS’te değişen alanlar korunur.',
    'Fields changed only in GİTSİS are preserved.',
  ],
  ROUNDTRIP_PLAN_CHANGED: [
    'Hedef değişti. Yeniden önizleyin.',
    'The target changed. Refresh the preview.',
  ],
  incoming: ['Word değişikliği', 'Word edit'],
  conflict: [
    'İki farklı düzenleme var. Güncel metin korunur.',
    'Conflicting edits. Current text is preserved.',
  ],
  local: ['Güncel metin korunur.', 'Current text is preserved.'],
  same: [
    'Metinler aynı. Biçim ve yapıyı kontrol edin.',
    'Text matches. Check formatting and structure.',
  ],
  original: ['Dışa aktarılan', 'Exported'],
  current: ['Güncel', 'Current'],
  returned: ['Word’den gelen', 'Returned in Word'],
  format: ['Yalnız biçim değişti', 'Formatting only'],
  formatHint: [
    'Yalnız biçimi değişen alanları aktarmak için seçin. Word’deki tüm biçimler desteklenmez.',
    'Select formatting-only edits to import them. Some Word styles are unsupported.',
  ],
  cells: ['Değişen hücreler (tablo / satır / sütun)', 'Changed cells (table / row / column)'],
  limited: [
    'Hücre listesi sınırlı. Dosyadaki tabloyu inceleyin.',
    'Partial cell list. Review the table in the file.',
  ],
  skipped: ['Atlanan alan', 'Skipped fields'],
  conflicts: ['Çakışan metin', 'Conflicting texts'],
  formatting: ['Biçim farkı', 'Format changes'],
  more: ['Daha fazla göster', 'Show more'],
  large: ['Uzun metni karşılaştırmak için ayrıntıyı açın.', 'Expand to compare this long text.'],
  review: ['İnceleme gerekenleri göster', 'Show only items needing review'],
}

export function reviewText(key) {
  return messages[key]?.[getUiLang() === 'en' ? 1 : 0]
}
