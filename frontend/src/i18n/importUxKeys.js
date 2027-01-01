export const IMPORT_UX_STRINGS = {
  tr: {
    'importUx.unmapped':
      'Tablo {table}, satır {row} içinde {unmapped} dolu hücre eşlenmedi. Sütun eşlemesini inceleyin.',
    'importUx.request': 'İstek kimliği {ref}',
    'importUx.bytes': '{n} bayt',
    'importUx.large': 'Dosya büyük olduğu için içeriği taranmadı. Uygun aktarım yolunu seçin.',
    'importUx.existing': 'Mevcut dokümana ekle veya revizyon oluştur',
    'importUx.destination':
      'Yeni doküman için boş bırakın. Mevcut dokümanı seçerseniz son adımda sonuna veya bir başlığın altına madde ekleyebilir ya da revizyon oluşturabilirsiniz.',
    'importUx.target': 'Hedef doküman',
    'importUx.targets': 'Hedef dokümanlar yüklenemedi. Listeyi yenileyin.',
    'importUx.refresh': 'Listeyi yenile',
    'importUx.drop': 'Dosyayı buraya bırakın veya gizlilik derecesini seçip yükleyin.',
    'importUx.noUpload': 'Yükleme için yazma izni gerekir. Kütüphaneden bir dosya seçin.',
    'importUx.upload': 'Bu seviyede kütüphaneye yükle',
    'importUx.similar':
      'Kütüphanede aynı ad ve boyutta bir dosya var. İçerik aynı olmayabilir. Mevcut kaydı kullanmak için listeden seçin.',
    'importUx.imported':
      'Bu kaynak daha önce içe aktarıldı. Tekrar aktarmadan önce geçmişi inceleyin.',
    'importUx.draft': 'Bu kaynağın bir taslağı var. Aşağıdaki listeden devam edebilirsiniz.',
    'importUx.historyError':
      'Bu kaynağın aktarım geçmişi alınamadı. Önceki aktarımları kontrol edin.',
    'importUx.missing': 'Seçili kaynağa erişilemiyor. Listeden başka bir dosya seçin.',
    'importUx.uncertain':
      'Yükleme sonucu doğrulanamadı. Yeniden denemeden önce kütüphaneyi yenileyip dosyayı arayın.',
    'importUx.levelChanged': 'Gizlilik derecesini yeniden seçin.',
    'importUx.emptyFile': 'Dosya boş. İçeriği olan bir dosya seçin.',
    'importUx.oneFile': 'Her seferinde tek dosya bırakın.',
    'importUx.readError':
      'İçerik alınamadı. Bağlantınızı ve erişim izninizi kontrol edip yeniden deneyin.',
    'importUx.retryHint': 'Kaynağı ve seçimlerinizi kontrol edip yeniden deneyin.',
    'importUx.review': 'Devam etmeden önce OCR sonucunu inceleyin',
    'importUx.emptyPages': 'Metin alınamayan sayfaları kaynakla karşılaştırın. Sayfalar {pages}.',
    'importUx.retained':
      'Özgün metin ve OCR metni birlikte korundu. Tekrar olabilecek sayfalar {pages}.',
    'importUx.unscored': 'OCR güven puanı hesaplanamadı. Kontrol edilecek sayfalar {pages}.',
    'importUx.level': 'Başlık düzeyi',
    'importUx.invalid': 'Metin boş olamaz ve 20.000 karakteri aşamaz.',
    'importUx.splitDirty': 'Bölmeden önce değişikliklerinizi kaydedin ya da vazgeçin.',
    'importUx.edit': 'Maddeyi düzenle',
    'importUx.confirmTitle': 'İçerik kaybı riski',
    'importUx.confirmBody':
      'Bu işlemde madde düz metne dönüşebilir. Bağlı görseller, tablolar ve biçimlendirme kaybolabilir. Bu işlem geri alınamaz.',
    'importUx.confirm': 'Kaybı kabul et ve uygula',
    'importUx.mergeWarn':
      'İkinci madde ayrı bir kayıt olmaktan çıkar. Numarası, başlığı, kararı ve nitelikleri ayrı olarak korunmaz.',
    'importUx.content': 'Tüm içerikler',
    'importUx.images': 'Görsel içerenler',
    'importUx.tables': 'Tablolar ve tablo satırları',
    'importUx.problems': 'Sorunlu maddeler',
    'importUx.criteria':
      'Düşük veya bilinmeyen güven, OCR uyarısı, kararsız işareti, eşlenmemiş sütun veya içerik kaybı riski.',
    'importUx.width': 'Kaynak genişliği',
    'importUx.zoom': 'Yakınlaştırma',
    'importUx.range': 'Kaynak konumu doğrulanamadı. Özgün dosyayı inceleyin.',
    'importUx.filtered': 'Bu madde süzgeç dışında. Görmek için süzgeçleri temizleyin.',
    'importUx.prev': 'Önceki sayfa',
    'importUx.next': 'Sonraki sayfa',
    'importUx.undo': 'Geri al',
    'importUx.redo': 'Yinele',
    'importUx.structure': 'Bu işlem geri alınamaz ve önceki geri alma geçmişini temizler.',
    'importUx.chooseFile': 'Dosya seç',
    'importUx.allowedTypes':
      'Son adımda madde ekleme yetkinizin olduğu şu doküman türlerinden birini seçin. {types}',
    'importUx.invalidThreshold':
      'Sıfırdan büyük, en fazla 1 olan bir değer girin. Örneğin 0,7 veya 0.7.',
    'importUx.commitPermission':
      'Aktarımı tamamlamak için doküman yönetimi ve hedefe gereksinim veya test ekleme yetkisi gerekir.',
    'importUx.targetPermission':
      'Bu hedefe madde ekleme yetkiniz yok. Başka bir hedef seçin veya Proje Yürütücüsüne başvurun.',
    'importUx.selectPage': 'Bu sayfadaki tüm maddeleri seç ({n})',
    'importUx.selectFiltered': 'Tüm sayfalardaki eşleşmeleri seç ({n})',
    'importUx.outside': 'Sayfa dışında {n} seçili',
    'importUx.rejectScope':
      '{n} madde reddedilecek. Bunların {outside} tanesi bu sayfanın dışında. Seçilenlerin tümünü reddetmek istiyor musunuz?',
    'importUx.neighbour': 'Birleştirmek için kaynaktaki sonraki madde de listede olmalıdır.',
    'importUx.scope':
      'Seçim kutuları bu sayfayı, önerileri kabul etme tüm eşleşen sayfaları kapsar.',
  },
  en: {
    'importUx.unmapped':
      'Table {table}, row {row} has {unmapped} unmapped non-empty cells. Review the column mapping.',
    'importUx.request': 'Request ID {ref}',
    'importUx.bytes': '{n} bytes',
    'importUx.large':
      'This file is too large for automatic detection. Select the appropriate import path.',
    'importUx.existing': 'Append to an existing document or create a revision',
    'importUx.destination':
      'Leave this unchecked for a new document. For an existing document, select the target below. In the final step, append at the end or under a selected heading, or apply as a revision.',
    'importUx.target': 'Target document',
    'importUx.targets': 'Could not load target documents. Refresh the list.',
    'importUx.refresh': 'Refresh list',
    'importUx.drop': 'Drop a file here or select its classification and upload it.',
    'importUx.noUpload': 'Uploading requires write permission. Choose a file from the library.',
    'importUx.upload': 'Upload to library at this level',
    'importUx.similar':
      'A library file has the same name and size. Its content may differ. Select the existing file from the list to reuse it.',
    'importUx.imported':
      'This source has already been imported. Review its history before importing again.',
    'importUx.draft': 'This source has a draft. Resume it from the list below.',
    'importUx.historyError':
      'Could not retrieve import history for this source. Check prior imports.',
    'importUx.missing':
      'The selected source is unavailable. Select an accessible file from the list.',
    'importUx.uncertain':
      'Could not confirm the upload. Refresh the library and look for the file before trying again.',
    'importUx.levelChanged': 'Select the classification again.',
    'importUx.emptyFile': 'The file is empty. Select a file with content.',
    'importUx.oneFile': 'Drop one file at a time.',
    'importUx.readError':
      'Could not retrieve the content. Check your connection and access, then try again.',
    'importUx.retryHint': 'Check the source and your selections, then try again.',
    'importUx.review': 'Review OCR results before continuing',
    'importUx.emptyPages':
      'No text was extracted on pages {pages}. Compare these pages with the source.',
    'importUx.retained':
      'Both original and OCR text were retained. Check for repeated content on pages {pages}.',
    'importUx.unscored': 'OCR confidence is unavailable. Review the text on pages {pages}.',
    'importUx.level': 'Heading level',
    'importUx.invalid': 'Text cannot be empty or exceed 20,000 characters.',
    'importUx.splitDirty': 'Save or cancel your edits before splitting.',
    'importUx.edit': 'Edit item',
    'importUx.confirmTitle': 'Risk of losing content',
    'importUx.confirmBody':
      'This action may convert the item to plain text. Linked images, tables and formatting may be lost. This action cannot be undone.',
    'importUx.confirm': 'Accept loss and apply',
    'importUx.mergeWarn':
      'The second item will no longer be a separate record. Its number, title, decision and attributes will not be kept separately.',
    'importUx.content': 'All content',
    'importUx.images': 'Items with images',
    'importUx.tables': 'Tables and table rows',
    'importUx.problems': 'Items with issues',
    'importUx.criteria':
      'Low or unknown confidence, OCR warnings, items marked undecided, unmapped columns or potential content loss.',
    'importUx.width': 'Source width',
    'importUx.zoom': 'Zoom',
    'importUx.range': 'Could not verify the source location. Review the original file.',
    'importUx.filtered': 'This item is filtered out. Clear the filters to see it.',
    'importUx.prev': 'Previous page',
    'importUx.next': 'Next page',
    'importUx.undo': 'Undo',
    'importUx.redo': 'Redo',
    'importUx.structure': 'This action cannot be undone and clears previous undo history.',
    'importUx.chooseFile': 'Choose file',
    'importUx.allowedTypes':
      'At the final step, choose a document type you can add items to. {types}',
    'importUx.invalidThreshold':
      'Enter a value greater than zero and at most 1, such as 0.7 or 0,7.',
    'importUx.commitPermission':
      'Completing an import requires document management and permission to add requirements or tests to the target.',
    'importUx.targetPermission':
      'You cannot add items to this target. Choose another target or contact the project manager.',
    'importUx.selectPage': 'Select all items on this page ({n})',
    'importUx.selectFiltered': 'Select matches across all pages ({n})',
    'importUx.outside': '{n} selected on other pages',
    'importUx.rejectScope':
      'You are about to reject {n} items, including {outside} on other pages. Reject the entire selection?',
    'importUx.neighbour': 'The next item in the source must also be listed to merge.',
    'importUx.scope':
      'Checkboxes apply to this page. Accepting suggestions applies to all matching pages.',
  },
}
