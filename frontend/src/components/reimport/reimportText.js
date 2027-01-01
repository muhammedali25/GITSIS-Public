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
    'Dokümana uygun bir gereksinim türü seçin.',
    'Select a requirement type allowed in this document.',
  ],
  REIMPORT_UNMAPPED_METADATA: [
    'Bu adım yalnız eşlenen alanları günceller. Hiyerarşi, durum ve eşlenmemiş üst verileri ayrıca inceleyin.',
    'Only mapped fields are updated. Review hierarchy, status and unmapped metadata separately.',
  ],
  REIMPORT_DUPLICATE: [
    'Kimlik birden fazla satırda kullanılmış. Tüm tekrarları düzeltin.',
    'This identifier occurs in multiple rows. Resolve every duplicate.',
  ],
  REIMPORT_IDENTITY_CONFLICT: [
    'Tek bir hedef doğrulanamadı. Kodu ve eşleştirme alanını kontrol edin.',
    'No unique target could be verified. Check the code and matching field.',
  ],
  REIMPORT_OUTSIDE_DOCUMENT: [
    'Kayıt seçilen dokümanda değil. Hedefi kontrol edin.',
    'This record is outside the selected document. Check the target.',
  ],
  REIMPORT_UNKNOWN_ATTRIBUTES: [
    'Tanımsız özel nitelikler aktarılmayacak. Eşleştirmeleri kontrol edin.',
    'Undefined attributes will be omitted. Check the mappings.',
  ],
  REIMPORT_REQIF_MEDIA: [
    'ReqIF görseli bu aktarım yolunda doğrulanamadı. Dosya işlenmedi. Ekleri destekleyen bir aktarım yolu kullanın.',
    'A ReqIF image could not be verified. The file was rejected. Use an import path that supports attachments.',
  ],
  REIMPORT_RICH_LOSS: [
    'Tablo, görsel veya bağlantı kaybı riski nedeniyle satır atlandı. Satırı dokümanda inceleyin.',
    'Tables, images or links could be lost. This row is excluded. Review it in the document.',
  ],
  REIMPORT_IGNORED_COLUMNS: [
    'Dolu sütunlar aktarım dışında. Sütun eşleştirmelerini gözden geçirin.',
    'Some populated columns are excluded. Review the column mappings.',
  ],
  REIMPORT_BLANK_KEEP: [
    'Boş hücreler mevcut değerleri silmez.',
    'Blank cells preserve existing values.',
  ],
  REIMPORT_NEW_CODE: [
    'Yeni kayıtlarda kaynak kodları korunur. Çakışan kodlara yeni numara verilmez.',
    'New records keep their source codes. Conflicting codes are never renumbered.',
  ],
  REIMPORT_NO_CODE: [
    'Kodu boş olan satırlara sistem kod verir. Aynı dosyayı tekrar yüklemeden önce bu kodları dosyaya ekleyin.',
    'Rows with blank codes receive system codes. Add these codes to the file before uploading it again.',
  ],
  REIMPORT_INVALID_CODE: [
    'Kaynak kodu korunamıyor. Kodu düzeltin veya benzersiz bir nitelikle eşleştirin.',
    'The source code cannot be preserved. Correct the code or map it to a unique attribute.',
  ],
  REIMPORT_CHANGED: [
    'Kaynak veya hedef önizlemeden sonra değişti. Kodları kontrol edip önizlemeyi yenileyin.',
    'The source or target changed after the preview. Check the codes and refresh the preview.',
  ],
  REIMPORT_RELATIONS: [
    'ReqIF bağlantıları bu adımda aktarılmaz. Bağları ayrı inceleyin.',
    'This step excludes ReqIF relations. Review links separately.',
  ],
  REIMPORT_SOURCE_WARNING: [
    'ReqIF içeriğinde uyarılar var. Boş nesneleri ve eksik bağlantı uçlarını inceleyin.',
    'The ReqIF source has warnings. Review empty objects and missing link endpoints.',
  ],
  REIMPORT_TOMBSTONES: [
    'Kaynakta silinmiş nesneler atlandı. GİTSİS kayıtları otomatik silinmez.',
    'Deleted source objects are excluded. GİTSİS records are never deleted automatically.',
  ],
  REIMPORT_ONE_SHEET: [
    'Yalnız seçili sayfa karşılaştırılır. Diğer sayfalardaki kayıtlar eksik görünebilir.',
    'Only the selected sheet is compared. Records on other sheets may appear missing.',
  ],
  REIMPORT_FORMAT_KEPT: [
    'Metni aynı olan alanlarda mevcut biçim korunur.',
    'Existing formatting is kept where text matches.',
  ],
  REIMPORT_FORMAT_LOSS: [
    'Metin güncellemesi satır içi biçimlendirmeyi değiştirebilir. Seçmeden önce karşılaştırın.',
    'Text updates may change inline formatting. Compare the values before selecting.',
  ],
  REIMPORT_LIMIT: [
    'Karşılaştırma sınırı aşıldı. Kapsamı daraltın veya dosyayı bölün.',
    'Comparison limit exceeded. Narrow the scope or split the file.',
  ],
  REIMPORT_MAPPING: [
    'Her hedefi yalnızca bir sütuna atayın ve tanımlı alanları kullanın.',
    'Assign each target to one column only and use defined fields.',
  ],
  REIMPORT_EMPTY: ['Metin ve başlık boş.', 'Both text and title are empty.'],
  REIMPORT_TITLE_LIMIT: ['Başlığı 500 karaktere indirin.', 'Shorten the title to 500 characters.'],
  REIMPORT_NO_MATCH: [
    'Kapsamda hiçbir kayıt güvenle eşleşmedi. Dosyada bulunmayan kayıtlar korunur.',
    'No records could be matched reliably in this scope. Records missing from the file are protected.',
  ],
  REIMPORT_UNCERTAIN_MISSING: [
    'Eksik kayıtları kaldırmadan önce eşleştirmeyi ve satır hatalarını inceleyin.',
    'Review matching and row errors before moving missing records to the trash.',
  ],
  REIMPORT_RECOMPUTE_PENDING: [
    'Kayıtlar yazıldı. Durumların yeniden hesaplanması tamamlanamadı.',
    'Records were saved. Status recalculation is still pending.',
  ],
  HIDDEN_MATCH: [
    'Kayıt doğrulanamıyor. Yetkilerinizi kontrol edin.',
    'Cannot verify this record. Check access.',
  ],
  IMPORT_CELL_VALUE: [
    'Formülleri ve hata içeren hücreleri kontrol edin. Sabit değerlerle yeniden deneyin.',
    'Review formulas and cell errors. Try again with fixed values.',
  ],
  IMPORT_NUMERIC_ID: [
    'Uzun sayıların basamaklarını kontrol edin ve metin biçiminde aktarın.',
    'Verify digits in long numbers and import them as text.',
  ],
  INTERNAL_ERROR: [
    'Kayıt işlenemedi. Önizlemeyi yenileyin.',
    'Unable to process this record. Refresh the preview.',
  ],
  scope: [
    'Doküman seçerseniz yalnızca içindeki kayıtlar güncellenir. Yeni kayıtlar da bu dokümana eklenir.',
    'A document selection limits updates to that document and places new records there.',
  ],
  more: ['Daha fazla göster', 'Show more'],
  partial: ['Aktarım sonucunu inceleyin', 'Review the import results'],
  excluded: ['Hatalı satırlar aktarılmadı', 'Rows with errors were excluded'],
  simplified: [
    'Uzun metinler için tam değerler gösteriliyor.',
    'Full values are shown for long text.',
  ],
}

export function reimportText(key) {
  return messages[key]?.[getUiLang() === 'en' ? 1 : 0]
}
