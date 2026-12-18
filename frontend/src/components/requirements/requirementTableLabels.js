export const requirementTableLabels = {
  tr: {
    encoding: 'CSV karakter kodlaması',
    delimiter: 'CSV ayracı',
    auto: 'Otomatik',
    comma: 'Virgül',
    semicolon: 'Noktalı virgül',
    tab: 'Sekme',
    decoded: 'Okunan kodlama',
    selectNew: 'Yalnızca yeni kayıtları seç',
    selectUpdates: 'Yalnızca güncellemeleri seç',
    save: 'Eşleştirmeyi bu tarayıcıda kaydet',
    restore: 'Kayıtlı eşleştirmeyi uygula',
    saved: 'Bu proje için eşleştirme kaydedildi.',
    unavailable: 'Bu başlık sırası için kayıtlı eşleştirme bulunamadı.',
    creationDenied:
      'Kayıtlı eşleştirme için yeni öznitelik oluşturma yetkisi gerekiyor. Mevcut eşleştirme korundu.',
    restrictedSkipped:
      'Aşağıdaki sütunları mevcut bir alanla veya öznitelikle eşleştirmezseniz verileri aktarılmayacak.',
    storage: 'Eşleştirme kaydedilemedi.',
    sheet: 'Çalışma sayfası',
    optional: 'Otomatik seçim',
    workbook:
      'Seçilen sayfanın hücre değerleri alınır. Gizli ve filtrelenmiş satırlar seçime dahildir. Görseller, biçimlendirme, açıklamalar ve açılır liste kuralları aktarılmaz.',
  },
  en: {
    encoding: 'CSV character encoding',
    delimiter: 'CSV delimiter',
    auto: 'Automatic',
    comma: 'Comma',
    semicolon: 'Semicolon',
    tab: 'Tab',
    decoded: 'Detected encoding',
    selectNew: 'Select new records only',
    selectUpdates: 'Select updates only',
    save: 'Save mapping in this browser',
    restore: 'Apply saved mapping',
    saved: 'Mapping saved for this project.',
    unavailable: 'No saved mapping matches these headers in this order.',
    creationDenied:
      'Saved mapping requires permission to create attributes. Your current mapping is unchanged.',
    restrictedSkipped:
      'Data from these columns will be skipped unless you map them to an existing field or attribute.',
    storage: 'The mapping could not be saved.',
    sheet: 'Worksheet',
    optional: 'Automatic selection',
    workbook:
      'Cell values from the selected sheet are imported. Hidden and filtered rows are included. Images, formatting, comments and validation rules are omitted.',
  },
}

const parserErrors = {
  IMPORT_DOCUMENT_REVIEW: 'Import the table after the open approval round has finished.',
  IMPORT_PARENT_SELECTION: 'Select the parent row as well, or change the parent column mapping.',
  IMPORT_ENCODING: 'Check the CSV character encoding or save the file as UTF-8.',
  IMPORT_DELIMITER: 'Choose the delimiter declared by the file.',
  IMPORT_CSV_QUOTES: 'Check quoted fields and escape embedded double quotes by doubling them.',
  IMPORT_NUMERIC_ID: 'Copy long numeric identifiers from the original source into text cells.',
  IMPORT_CELL_VALUE: 'Resolve error cells and paste formula cells as values.',
  IMPORT_HEADER_ROW: 'Choose a header row within the used range of the sheet.',
  IMPORT_TABLE_LIMIT:
    'The table exceeds the processing limit. Split the sheet or remove unused rows and columns.',
}

export function tableError(error, lang) {
  if (lang !== 'en' || !parserErrors[error.code]) return error.message
  const pos = /^Satır (\d+), sütun ([A-Z]+):/.exec(error.serverMessage || error.message)
  return (pos ? `Row ${pos[1]}, column ${pos[2]}. ` : '') + parserErrors[error.code]
}

const englishRowErrors = new Map([
  ['Satır kendi üstü olamaz.', 'A row cannot be its own parent.'],
  [
    'Açık onay turu tamamlandıktan sonra tabloyu yeniden içe aktarın.',
    parserErrors.IMPORT_DOCUMENT_REVIEW,
  ],
  [
    'Harici kimlik birden fazla kayda işaret ediyor. Kod ve kimlik sütunlarını kontrol edin.',
    'External identity is ambiguous. Review the code and ID columns.',
  ],
  [
    'Bu satırı güncellemek için görünümün Excel’den güncelleme işlemini kullanın.',
    'Update this exported row using the view’s update from Excel action.',
  ],
  [
    'Üst madde kimliği birden fazla satırla eşleşiyor.',
    'The parent identifier matches multiple rows.',
  ],
  [
    'Üst gereksinim bağlantısı için yetkiniz yok.',
    'You do not have permission to create the parent link.',
  ],
  ['Birden fazla satır aynı kaydı güncelliyor.', 'Multiple rows would update the same record.'],
  [
    'Biçimlendirilmiş metni korumak için değişikliği madde düzenleyicisinde yapın.',
    'Use the item editor to change this text and preserve its rich content.',
  ],
])

export function tableRowError(message, lang) {
  if (lang !== 'en') return message
  if (message.endsWith('sayısal alanda tam saklanamaz. Metin türünde bir öznitelik seçin.'))
    return 'This value exceeds numeric precision. Map the column to a text attribute.'
  return englishRowErrors.get(message) || message
}
