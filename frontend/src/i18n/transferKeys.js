const messages = {
  statusProbe: ['Durum sorgusu {n}/{total}', 'Status check {n} of {total}'],
  targetSearch: ['Hedef maddede ara', 'Find destination item'],
  emptySelection: [
    'Aktarılacak içerik kalmadı. Ayıklama kararlarını veya kararsız maddeler için seçiminizi değiştirin.',
    'No content remains to transfer. Review your decisions or change how undecided items are handled.',
  ],
  typeFailure: [
    'Doküman türleri alınamadı. Kaydetmek için listeyi yeniden yükleyin.',
    'Document types could not be loaded. Reload the list before saving.',
  ],
  typeLoading: ['Doküman türleri alınıyor…', 'Loading document types…'],
  targetRange: [
    '{total} eşleşme · {first}–{last} arası gösteriliyor · {left} hedef kaldı.',
    '{total} matches · showing {first}–{last} · {left} targets remaining.',
  ],
  pinnedTarget: ['Seçili hedef ayrıca gösteriliyor.', 'The selected target is also shown.'],
  prevTargets: ['Önceki hedefler', 'Previous targets'],
  nextTargets: ['Sonraki hedefler', 'Next targets'],
  receiptTitle: ['Aktarım makbuzu', 'Transfer receipt'],
  receiptOnly: [
    'Kayıtlı makbuz gösteriliyor. Bağlantı kurallarını ve varsa değişiklik talebini ayrıca kontrol edin.',
    'Showing the saved receipt. Check link rules and any change request separately.',
  ],
  checkingCommit: [
    'Kayıt yanıtı alınamadı. Taslağın durumu kontrol ediliyor…',
    'No reply about the save. Checking the draft…',
  ],
  uncertainCommit: [
    'Sonuç henüz doğrulanamadı. Yeniden göndermeden önce durumu kontrol edin veya aktarım geçmişinden makbuzu açın.',
    'The outcome is still unknown. Check the status or open the receipt in import history before submitting again.',
  ],
  queryCommit: ['Durumu kontrol et', 'Check status'],
  committing: ['Kaydediliyor…', 'Saving…'],
  shortDiff: [
    'Fark önizlemesi ilk 20.000 karakterle sınırlı. Karar vermeden önce tam metinleri karşılaştırın.',
    'Only the first 20,000 characters are compared here. Check both full texts before deciding.',
  ],
  blockedImages: ['Çakışma nedeniyle kaydedilmeyen görsel', 'Images not saved due to conflicts'],
  blockedTables: [
    'Çakışma nedeniyle kaydedilmeyen tablo bloğu',
    'Table blocks not saved due to conflicts',
  ],
  emptyPicture: [
    'Bu işlem bir maddeyi boş bırakıyor. Görseli yerinde tutun veya ayıklama adımında madde kararını değiştirin.',
    'This would leave an empty item. Keep the image in place or change your decision in triage.',
  ],
  counts: ['Aktarım denetimi', 'Transfer check'],
  detected: ['Kaynakta saptanan görsel kullanımı', 'Image placements detected in source'],
  ready: ['Aktarılabilecek görsel', 'Eligible image placements'],
  rows: ['Aktarılabilecek tablo bloğu', 'Eligible table blocks'],
  saved: ['Kaydedilen görsel', 'Saved image placements'],
  savedRows: ['Kaydedilen tablo bloğu', 'Saved table blocks'],
  unique: [
    'Bir görselin her kullanımı ayrı sayılır. Tablo satırları ayrı bloklara dönüşebilir.',
    'Each use of an image is counted. Table rows may become separate blocks.',
  ],
  excluded: ['Seçim dışında kalan görsel', 'Excluded image placements'],
  excludedTables: ['Seçim dışında kalan tablo bloğu', 'Excluded table blocks'],
  missing: ['Eşleşmeyen görsel', 'Unmatched image placements'],
  incompatible: ['Desteklenmeyen görsel', 'Unsupported images'],
  drawings: ['Taşınamayan çizim', 'Unsupported drawings'],
  scan: ['Görselleri yeniden tara', 'Rescan images'],
  hiddenWord: [
    'Word dosyasında gizlenmiş içerik var. Bu içerik görünür metne dönüştürülmedi.',
    'The Word file contains hidden content. It was not converted to visible text.',
  ],
  tadHidden: [
    'Word dosyasında gizli içerik bulunduğu için TAD aktarımı durduruldu. Gizli içeriği kaldırıp yeniden deneyin.',
    'The TAD import stopped because the Word file contains hidden content. Remove it and try again.',
  ],
  tadTextSkipped: [
    'Giriş başlığı veya son not güvenle eşleştirilemediği için atlandı. Kaynak paragrafı kontrol edin.',
    'The opening heading or closing note was skipped because it could not be mapped safely. Check the source paragraph.',
  ],
  tadTextLimit: [
    'Giriş başlığı veya son not uzunluk sınırını aştığı için atlandı. Başlık en fazla 500, not en fazla 4.000 karakter olabilir.',
    'The opening heading or closing note was skipped because it exceeds the limit of 500 characters for a heading or 4,000 for a note.',
  ],
  sample: ['Kaydetmeden örnek Word dosyası indir', 'Download a sample Word file without saving'],
  pageDefaults: [
    'Yerleşik Word şablonunun sayfa ve bölüm ayarları',
    'Page and section settings for the built-in Word template',
  ],
  scanError: [
    'Karşılaştırılamadı. Dokümanın özgün Word dosyasını seçtiğinizi ve erişiminizi kontrol edin.',
    'Could not compare. Check access and select the original Word file for this document.',
  ],
  scanCounts: [
    'Kaynakta {images} görsel · {matched} kullanım eşleşti · {unverified} doğrulanamadı · {unsupportedDrawings} desteklenmeyen çizim',
    'Source images {images} · Matched uses {matched} · Unverified {unverified} · Unsupported drawings {unsupportedDrawings}',
  ],
  scanNote: [
    'Yalnızca görsel içeriği ve kullanım sayısı karşılaştırıldı. Konumları ayrıca inceleyin. Doküman değişmedi.',
    'Only image content and occurrence counts were compared. Review placement separately. No document changes were made.',
  ],
  scanPlaces: ['Eşleşmeyen kaynak konumları (ilk 100)', 'Unmatched source locations (first 100)'],
  cropped: [
    'Kırpılan alanları açığa çıkarmamak için bu görsel atlandı. Yalnızca görünür alanı içeren bir kopya ekleyin.',
    'Cropped picture skipped to avoid exposing hidden pixels. Insert a copy containing only the visible area.',
  ],
  merged: [
    'Birleştirilmiş hücre düzenini asıl tabloyla karşılaştırın.',
    'Check the placement of merged cells against the original table.',
  ],
  unmapped: [
    'İçeriği olan bazı hücreler eşlenemedi. Kaynak sütunlarını kontrol edin.',
    'Some non-empty cells could not be mapped. Check the source columns.',
  ],
  details: ['Kaynak uyarıları ve konumlar', 'Source warnings and locations'],
  table: ['Tablo', 'Table'],
  row: ['Satır', 'Row'],
  column: ['Sütun', 'Column'],
  paragraph: ['Paragraf', 'Paragraph'],
  image: ['Görsel', 'Image'],
  editPictures: [
    'Görselleri düzenle ({n} kullanım, {changes} seçim)',
    'Edit pictures ({n} uses, {changes} choices)',
  ],
  which: ['Kaynak madde ve görsel', 'Source item and picture'],
  moveTo: ['Seçilen görseli şu maddenin sonuna taşı', 'Move this picture to the end of an item'],
  originalPlace: ['Özgün yerinde bırak', 'Keep original placement'],
  px: ['Genişlik (piksel)', 'Width (pixels)'],
  alt: ['Alternatif metin', 'Alternative text'],
  moveFilter: ['Hedef maddede ara (ilk 60 sonuç)', 'Find destination item (first 60 results)'],
  omit: ['Bu kullanımı aktarım dışında bırak', 'Exclude this occurrence'],
  movedImages: ['Taşınan görsel', 'Moved pictures'],
  resetPicture: ['Bu görseli sıfırla', 'Reset this picture'],
  pictureNote: [
    'Önizleme özgün görseli gösterir. Boyut değişince oran korunur. Bu seçimler yalnızca son kayıtta uygulanır. Ayıklamaya döner veya kararsız maddelerin işlem biçimini değiştirirseniz sıfırlanır.',
    'Preview shows the original. Resizing preserves proportions. Choices apply on final save and reset when returning to triage or changing the undecided rule.',
  ],
  downloadPicture: ['Özgün görseli indir', 'Download original image'],
  external: [
    'Dış bağlantı indirilmedi. Görseli Word dosyasına gömün.',
    'External image not fetched. Embed it in the Word file.',
  ],
  format: ['Biçim veya numaralandırma farklı görünebilir.', 'Formatting or numbering may differ.'],
  link: ['Bağlantının yalnızca görünen metni alındı.', 'Only the visible link text is retained.'],
  picture: [
    'Görsel okunamadı. PNG veya JPEG olarak yeniden ekleyin.',
    'Image could not be read. Reinsert it as PNG or JPEG.',
  ],
  size: [
    'İçerik işleme sınırını aşıyor. Dosyayı bölüp yeniden deneyin.',
    'Content exceeds the processing limit. Split the file and try again.',
  ],
  layout: [
    'Resmin konumu, boyutu veya kırpması kaynakla farklılık gösterebilir.',
    'Picture position, size or crop may differ from the original.',
  ],
  drawing: [
    'Grafik veya çizim aktarılamadı. Görsel olarak ekleyin.',
    'Chart or drawing could not be imported. Insert it as a picture.',
  ],
  markup: [
    'Yorumlar ve değişiklik geçmişi aktarılmaz. Word’deki son metni karşılaştırın.',
    'Comments and revision history are not imported. Compare the final text in Word.',
  ],
  content: [
    'Ek içerikleri, alanları, üst ve alt bilgileri kaynakta kontrol edin.',
    'Check additional content, fields, headers and footers in the source.',
  ],
  partialWord: [
    'Bazı bölümler yalnızca metin olarak okunabildi.',
    'Some sections could only be read as text.',
  ],
  unplaced: [
    'Görselin yeri belirlenemedi. Kaynak dosyada konumunu kontrol edin.',
    'Image position is uncertain. Check the original file.',
  ],
  changed: ['Düzenleme nedeniyle biçimi kaybolan', 'Formatting lost after editing'],
  partial: ['Kısmen okunan içerik', 'Partially readable items'],
  heading: ['Başlıkta korunamayacak zengin içerik', 'Rich content unavailable in headings'],
  pages: [
    'Metin bulunmayan PDF sayfaları ({n}) · {pages}',
    'PDF pages without text ({n}) · {pages}',
  ],
  unscoredPages: ['OCR güven puanı yok', 'OCR confidence unavailable'],
  retainedLayerPages: [
    'OCR ve kaynak metni birlikte korundu. Tekrarları kontrol edin.',
    'Both OCR and source text were kept. Check for duplicates.',
  ],
  lowConfidencePages: ['OCR güveni düşük', 'Low OCR confidence'],
  pdf: [
    'PDF’den metin alınır. Sayfa düzeni, görseller ve tablo yapısı taşınmaz.',
    'PDF imports text. Page layout, images and table structure are not retained.',
  ],
  pdfUnverified: [
    'Kaynak metninin sayfa konumları doğrulanamadı. Sayfa atıflarını asıl dosyayla karşılaştırın.',
    'Page positions could not be verified. Check references against the original file.',
  ],
  verify: [
    'Word içeriğinin tamamı doğrulanamadı. Görseller ve tablolar için asıl dosyayı kontrol edin.',
    'Word content could not be fully verified. Check the original file for images and tables.',
  ],
  consent: [
    'Eksikleri inceledim. Aktarılamayan içeriğin yalnızca kaynak dosyada kalacağını kabul ediyorum.',
    'I reviewed the omissions. I understand that unavailable content stays in the source file only.',
  ],
  blocked: [
    'Aktarım özeti değişti. Ayıklamaya dönüp güncel son kontrolü inceleyin.',
    'The transfer summary changed. Go back to triage and review the updated check.',
  ],
  review: [
    'Aktarım tamamlandı. Kontrol gereken içerikler var.',
    'Transfer finished with items to review.',
  ],
  status: [
    'Doküman kaydedildi. Durumlar güncellenemedi. Yeniden içe aktarmadan önce durumları kontrol edin.',
    'Document saved. Status updates failed. Review the statuses before importing again.',
  ],
  impact: [
    'Doküman kaydedildi. Etki analizi alınamadı. Etki ekranında yeniden inceleyin.',
    'Document saved. Review the impact separately on the impact page.',
  ],
  limitedImpact: [
    'Etki özeti ilk 500 değişiklikle sınırlı.',
    'The impact summary covers only the first 500 changes.',
  ],
  mismatch: [
    'Bazı içerikler kaydedilmedi. Çakışmaları ve kaynak dosyayı inceleyin.',
    'Some content was not saved. Review the conflicts and source file.',
  ],
  report: ['Aktarım raporunu indir (JSON)', 'Download transfer report (JSON)'],
  map: ['Doküman haritası’na git', 'Open document map'],
  links: ['Bağlantı kur', 'Create links'],
  found: ['Kaynakta geçen numarayı kullan · {number}', 'Use number found in source · {number}'],
  mode: ['Hedefe nasıl işlenecek?', 'How should the target be updated?'],
  revise: ['Revizyon olarak karşılaştır', 'Compare as a revision'],
  append: ['Yalnızca yeni içerik ekle', 'Append content only'],
  appendNote: [
    'Mevcut maddeler ve doküman numarası korunur. Yalnız yeni içerikleri seçin. Daha önce eklenen Word içeriği saptanırsa aktarım durur.',
    'Existing items and the document number are preserved. Select only new content. Import stops if previously added Word content is detected.',
  ],
  place: ['Eklenecek konum', 'Insert at'],
  end: ['Dokümanın sonuna', 'End of document'],
  loadFailed: [
    'Hedef yüklenemedi. Erişiminizi kontrol edip yeniden deneyin.',
    'Could not load the target. Check your access and try again.',
  ],
  retry: ['Yeniden dene', 'Try again'],
  loading: ['Başlıklar alınıyor…', 'Loading headings…'],
  appendDone: ['Seçili içerikler dokümana eklendi.', 'Selected content was appended.'],
  tests: ['Test maddesi', 'Test item'],
  choices: ['Seçilen içerik', 'Selected content'],
  conflicts: ['Çakışan kayıt', 'Conflicts'],
  ignored: ['Kuralların dışarıda bıraktığı', 'Excluded by rules'],
  skipped: ['Atlanan kayıt', 'Skipped items'],
  issueLimit: [
    'En fazla 100 konum gösterilir. Başka konumlarda da aynı sorun olabilir.',
    'Up to 100 locations are shown. Other locations may also be affected.',
  ],
  headingOutput: ['Dokümana yazılacak başlık', 'Heading to be saved'],
  headingChanges: ['Başlık değişiklikleri', 'Heading changes'],
  headingConflict: [
    'Başlık veya üst bölüm belirsiz. Numarayı ve düzeyi kontrol edin.',
    'Ambiguous heading or parent. Check its number and level.',
  ],
  missingRules: [
    'Bazı madde bağlantısı kuralları oluşturulamadı. Veri modelini yöneten kişiden bağlantı türlerini kontrol etmesini isteyin.',
    'Some item link rules could not be created. Ask the data model manager to review link types.',
  ],
}
const language = (i) =>
  Object.fromEntries(Object.entries(messages).map(([name, pair]) => ['transfer.' + name, pair[i]]))
export const TRANSFER_STRINGS = { tr: language(0), en: language(1) }
