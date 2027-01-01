// Metin ve tablo editörünün (serbest doküman, Excel) menü, düğme ve iletileri: spec.office.*
export const OFFICE_EDITOR_STRINGS = {
  tr: {
    'spec.office.editor': 'Klasik metin editörü',
    'spec.office.edit': 'Dokümanı düzenle',
    'spec.office.view': 'Dokümanı aç',
    'spec.office.close': 'Kapat',
    'spec.office.cancel': 'Vazgeç',
    'spec.office.retry': 'Yeniden dene',
    'spec.office.save': 'Kaydet',
    'spec.office.saveClose': 'Kaydet ve kapat',
    'spec.office.keepClose': 'Kaydetmeden kapat',
    'spec.office.resume': 'Kaldığım yerden devam et',
    'spec.office.saved': 'Kaydedildi.',
    'spec.office.savedAt': 'Kaydedildi {time}',
    'spec.office.nothingSaved':
      'Kaydedilecek değişiklik bulunmadı. Yazdığınız bir şey eksikse dokümanı açıp yeniden yazın.',
    'spec.office.reasonHint':
      'Doküman daha önce gözden geçirmeye gönderildi. Yazdığınız neden, düzenlemeyi kapatana kadar yaptığınız bütün değişiklikler için kullanılır.',
    'spec.office.reasonConfirm': 'Devam et',
    'spec.office.state.view': 'Salt okunur',
    'spec.office.state.clean': 'Kaydedilmemiş değişiklik yok',
    'spec.office.state.changed': 'Kaydedilmemiş değişiklikler var',
    'spec.office.state.save': 'Kaydediliyor…',
    'spec.office.state.keep': 'Değişiklikleriniz saklanıyor…',
    'spec.office.state.release': 'Kapatılıyor…',
    'spec.office.state.discard': 'Değişiklikler atılıyor…',
    'spec.office.opening': 'Editör açılıyor…',
    'spec.office.closing': 'Editör bir soru gösterirse yanıtlayın.',
    'spec.office.waiting': 'Son değişikliklerin sunucuya ulaşması bekleniyor…',
    'spec.office.prior':
      'Bu doküman başka bir sekmede açık olabilir. Orada kaydedip kapatın. Açık değilse birkaç saniye bekleyin.',
    'spec.office.leave': 'Kaydedilmemiş değişiklikler var',
    'spec.office.leaveHelp':
      'Kaydetmeden kapatırsanız değişiklikleriniz 7 gün saklanır. Dokümanı yeniden açınca kaldığınız yerden devam edebilirsiniz.',
    'spec.office.idleClosed':
      '7 gündür yazılmadığı için editör kapandı. Kaydedilmemiş değişiklik varsa saklandı.',
    'spec.office.recovery': 'Kaydedilmemiş değişiklikleriniz var',
    'spec.office.recoveryHelp':
      'Son düzenlemenizi kaydetmeden kapattınız. Değişiklikler {date} tarihine kadar saklanır.',
    'spec.office.readOnlyDraft':
      'Bu değişiklikleri yalnızca dokümanı düzenleyebilen kişi kaydedebilir.',
    'spec.office.copyFile': 'Kaydedilmemiş kopya',
    'spec.office.download': 'Kaydedilmemiş kopyayı indir',
    'spec.office.discard': 'Kaydedilmemiş değişiklikleri at',
    'spec.office.discardAsk': 'Kaydedilmemiş değişiklikler atılsın mı?',
    'spec.office.discardHelp':
      'Bu değişiklikler geri getirilemez. Doküman başka bir sekmede açıksa orada kaydedilmeyenler de kaybolur.',
    'spec.office.endPrior': 'Önceki düzenlemeyi kapat',
    'spec.office.risk': 'Kaydetmeden çıkılsın mı?',
    'spec.office.riskHelp':
      'Son değişikliklerin sunucuya ulaştığı doğrulanamadı. Şimdi çıkarsanız yalnızca sunucuya ulaşanlar 7 gün saklanır.',
    'spec.office.leavePending': 'Kaydetmeden çık',
    'spec.office.exit': 'Yine de çık',
    'spec.office.choose': 'Bu kayıt hangi değişiklik talebini uyguladı?',
    'spec.office.chooseHelp':
      'Bu dokümanı birden çok değişiklik talebi kapsıyor. Uyguladığınız talepleri işaretleyin, hiçbiri değilse boş bırakın.',
    'spec.office.sourceChanged': 'Doküman bu arada değişti',
    'spec.office.loadFailed': 'Doküman yüklenemedi',
    'spec.office.loadHelp':
      'Editör dosyayı açamadı. Kayıtlı dokümanınız korunuyor. Yeniden deneyebilirsiniz.',
    'spec.office.error.changed':
      'Kaydedilmemiş değişiklikleriniz güncel dokümana eklenemiyor. Kopyayı indirin, sonra dokümanı yeniden açın.',
    'spec.office.error.changedOpening': 'Doküman açılırken değişti. Yeniden deneyin.',
    'spec.office.error.incomplete':
      'Dokümanın tamamı aynı gizlilik derecesiyle DOCX’e aktarılamadı. Görselleri, tabloları ve atıfları kontrol edin. Özgün doküman korundu.',
    'spec.office.error.incompatible':
      'Bu dokümanda klasik metin editörüne aktarılamayan öğeler var. Mevcut düzenleyicide çalışabilirsiniz.',
    'spec.office.error.openingError':
      'Editör açılamadı. Bağlantınızı kontrol edip yeniden deneyin.',
    'spec.office.error.editorError':
      'Editör yanıt vermedi. Son değişiklikler henüz sunucuya ulaşmamış olabilir.',
    'spec.office.error.saveError': 'Kaydedilemedi. Yeniden deneyin.',
    'spec.office.error.ended':
      'Bu düzenleme sona erdi. Yazdıklarınızı kopyalayın, sonra dokümanı yeniden açın.',
    'spec.office.error.closeError':
      'Düzenleme kapatılamadı. Bağlantınızı kontrol edip yeniden deneyin.',
    'spec.office.error.checkError':
      'Son kayıt durumu doğrulanamadı. Yeniden deneyin veya varsa kaydedilmemiş kopyayı indirin.',
    'spec.office.error.failed':
      'Son değişiklikler alınamadı. Kurtarılan son kopyayı indirebilirsiniz.',
    'spec.office.error.failedEmpty':
      'Son değişiklikler alınamadı ve kurtarılabilecek bir kopya yok. Kayıtlı dokümanınız korundu. Yeniden deneyin. Sonuç değişmezse önceki düzenlemeyi kapatıp dokümanı yeniden açın.',
    'spec.office.error.rejected':
      'Dosyada GİTSİS’in kabul etmediği bir öğe olduğu için değişiklikler kaydedilmedi. Gömülü nesne veya grafik buna yol açabilir. Yazdıklarınız saklandı, bir kopyasını indirin.',
    'spec.office.error.oversize':
      'Dosya izin verilen boyut veya yapı sınırını aştığı için değişiklikler kaydedilmedi. Yazdıklarınız saklandı, bir kopyasını indirip dosyayı küçültün.',
    'spec.office.error.saveFailed':
      'Kaydedilemedi. Yazdıklarınız saklandı. Yeniden deneyin veya kaydedilmemiş kopyayı indirin.',
    'spec.office.error.deleteError': 'Değişiklikler atılamadı. Yeniden deneyin.',
    'spec.office.error.downloadError': 'Kopya indirilemedi. Yeniden deneyin.',
    'spec.office.closedLink':
      'Kaydedilmedi. Excel hücrelerinde web ve e-posta bağlantısı kullanılamaz: {cells}. Yazdıklarınız 7 gün saklanır, bir kopyasını indirin.',
    'spec.office.closedFormula':
      'Kaydedilmedi. Bu formül kullanılamaz: {cells}. Yazdıklarınız 7 gün saklanır, bir kopyasını indirin.',
    'spec.office.sheet.editor': 'Hesap tablosu editörü',
    'spec.office.sheet.edit': 'Hesap tablosunu düzenle',
    'spec.office.sheet.view': 'Hesap tablosunu aç',
    'spec.office.sheet.opening': 'Hesap tablosu açılıyor…',
    'spec.office.sheet.loadFailed': 'Hesap tablosu yüklenemedi',
    'spec.office.sheet.error.incompatible':
      'Bu hesap tablosu açılamadı. Kayıtlı XLSX dosyanız korundu.',
    'spec.office.sheet.error.incomplete':
      'Hesap tablosu eksiksiz yüklenemedi. Kayıtlı XLSX dosyanız korundu.',
    'spec.office.sheet.error.rejected':
      'Dosyada GİTSİS’in kabul etmediği bir öğe olduğu için değişiklikler kaydedilmedi. Dış bağlantı, HYPERLINK veya IMAGE formülü buna yol açabilir. Yazdıklarınız saklandı, bir kopyasını indirin.',
    'spec.office.cover.open': 'Metin editöründe aç',
    'spec.office.cover.own': 'Bu dokümanın sahibi sizsiniz.',
    'spec.office.cover.locked': 'Bu doküman şu an düzenlemeye kapalı.',
    'spec.office.cover.ready': 'Bu dokümanı yalnızca sahibi düzenleyebilir.',
    'spec.office.cover.viewerOffline': 'Metin görüntüleyici şu anda kapalı.',
    'spec.office.cover.unavailable':
      'Metin editörü şu anda kapalı. Kayıtlı DOCX dosyasını indirebilirsiniz.',
    'spec.office.cover.file': 'Word olarak indir',
    'spec.office.cover.fileSaved': 'Son kaydedilen hali indirilir.',
    'spec.office.cover.history': 'Geçmiş',
    'spec.office.cover.properties': 'Özellikler',
    'spec.office.cover.propertiesBusy': 'Özellikler için düzenlemeyi kapatın.',
    'spec.office.cover.loading': 'Düzenleyici yükleniyor…',
    'spec.office.cover.downloadError': 'Word dosyası indirilemedi. Yeniden deneyin.',
    'spec.office.cover.convert': 'Düzenlemeye başla',
    'spec.office.cover.convertNow':
      'İlk kayıtta bu dokümanın asıl dosyası DOCX olacak. Mevcut başlık ve metinler bu dosyaya aktarılır. Kaydetmeden önce özellikle tabloları, görselleri ve sayfa düzenini kontrol edin.',
    'spec.office.cover.convertNext':
      'İlk kayıttan sonra eski metin alanı kilitlenir. Düzenlemeleri klasik metin editöründe yapabilirsiniz. Yorumlar ve onay GİTSİS’te kalır. Kaydedilen DOCX sürümlerini indirebilirsiniz. Paragraf bazında karşılaştırma ve geri alma desteklenmez.',
    'spec.office.sheet.cover.ready': 'Hesap tablosunu yalnızca doküman sahibi düzenleyebilir.',
    'spec.office.sheet.cover.viewerOffline': 'Hesap tablosu görüntüleyicisi şu anda kapalı.',
    'spec.office.sheet.cover.unavailable':
      'Hesap tablosu editörü şu anda kapalı. Kayıtlı XLSX dosyasını indirebilirsiniz.',
    'spec.office.sheet.cover.file': 'Excel olarak indir',
    'spec.office.sheet.cover.downloadError': 'Excel dosyası indirilemedi. Yeniden deneyin.',
    'spec.office.window.ask': 'Doküman kapatılsın mı?',
    'spec.office.window.closeUnsaved': 'Kaydetmeden kapat',
    'spec.office.window.closeAnyway': 'Yorumu sil ve kapat',
    'spec.office.window.savedPart':
      'Kapatmadan önce başlamış otomatik kayıt tamamlandı. O ana kadar yazdıklarınız dokümanda kaldı.',
    'spec.office.window.other':
      'Bu dokümanı kapatırsanız kaydetmediğiniz değişiklikler ve göndermediğiniz yorumlar silinecek.',
    'spec.office.window.office':
      'Kaydedilmemiş değişiklikleriniz 7 gün saklanır. Kaydetmek için dokümanı açın.',
    'spec.office.window.officeNote':
      'Kaydedilmemiş değişiklikleriniz 7 gün saklanır. Kaydetmek için dokümanı açın. Göndermediğiniz yorum silinir.',
    'spec.office.window.note': 'Göndermediğiniz yorum silinir.',
    'spec.office.window.saveFirst':
      'Önce değişikliklerinizi kaydedin ya da vazgeçin. Yorum taslağınız varsa gönderin ya da temizleyin.',
    'spec.office.window.noteFirst': 'Önce yorumunuzu gönderin veya temizleyin.',
    'spec.office.draftFile': 'Taslak',
    'spec.office.cover.pdf': 'PDF olarak indir',
    'spec.office.cover.pdfOff': 'PDF hizmeti şu anda kapalı. Yöneticinize bildirin.',
    'spec.office.cover.pdfEmpty': 'Önce dokümanı yazıp kaydedin.',
    'spec.office.cover.pdfError': 'PDF hazırlanamadı. Biraz sonra yeniden deneyin.',
    'spec.office.cover.pdfUnmarked': 'Tasnif işareti basılamadığı için PDF verilmedi.',
    'spec.office.cover.pdfChanged': 'PDF hazırlanırken doküman değişti. Yeniden deneyin.',
    'spec.office.cover.pdfBusy': 'Önceki PDF istekleriniz sürüyor. Bitince yeniden deneyin.',
    'spec.office.cover.pdfDenied': 'Bu dokümanı PDF olarak almaya yetkiniz yok.',
    'spec.office.cover.print': 'Yazdır',
    'spec.office.cover.printSaved': 'Son kaydedilen hali yazdırılır.',
    'spec.office.cover.printError': 'Yazdırma penceresi açılamadı. PDF olarak indirip yazdırın.',
    'spec.office.cover.comments': 'Yorumlar',
    'spec.office.cover.commentsLater': 'Yorumlar gözden geçirme başlayınca açılır.',
    'spec.office.cover.report': 'Hata bildir',
  },
  en: {
    'spec.office.editor': 'Classic text editor',
    'spec.office.edit': 'Edit document',
    'spec.office.view': 'Open document',
    'spec.office.close': 'Close',
    'spec.office.cancel': 'Cancel',
    'spec.office.retry': 'Try again',
    'spec.office.save': 'Save',
    'spec.office.saveClose': 'Save and close',
    'spec.office.keepClose': 'Close without saving',
    'spec.office.resume': 'Continue where I left off',
    'spec.office.saved': 'Saved.',
    'spec.office.savedAt': 'Saved {time}',
    'spec.office.nothingSaved':
      'There were no changes to save. If something you typed is missing, open the document and type it again.',
    'spec.office.reasonHint':
      'This document has already been sent for review. The reason you enter is used for every change you make until you close the editor.',
    'spec.office.reasonConfirm': 'Continue',
    'spec.office.state.view': 'Read only',
    'spec.office.state.clean': 'No unsaved changes',
    'spec.office.state.changed': 'Unsaved changes',
    'spec.office.state.save': 'Saving…',
    'spec.office.state.keep': 'Keeping your changes…',
    'spec.office.state.release': 'Closing…',
    'spec.office.state.discard': 'Discarding changes…',
    'spec.office.opening': 'Opening editor…',
    'spec.office.closing': 'If the editor asks a question, answer it.',
    'spec.office.waiting': 'Waiting for the server to receive the final changes…',
    'spec.office.prior':
      'This document may be open in another tab. Save and close it there. If it is not open, wait a few seconds.',
    'spec.office.leave': 'You have unsaved changes',
    'spec.office.leaveHelp':
      'If you close without saving, your changes are kept for 7 days. Reopen the document to continue where you left off.',
    'spec.office.idleClosed':
      'The editor closed because nothing was typed for 7 days. Any unsaved changes were kept.',
    'spec.office.recovery': 'You have unsaved changes',
    'spec.office.recoveryHelp':
      'You closed your last edit without saving. The changes are kept until {date}.',
    'spec.office.readOnlyDraft': 'Only a person who can edit the document can save these changes.',
    'spec.office.copyFile': 'Unsaved copy',
    'spec.office.download': 'Download unsaved copy',
    'spec.office.discard': 'Discard unsaved changes',
    'spec.office.discardAsk': 'Discard unsaved changes?',
    'spec.office.discardHelp':
      'These changes cannot be recovered. If the document is open in another tab, unsaved changes there are lost too.',
    'spec.office.endPrior': 'End the previous session',
    'spec.office.risk': 'Leave without saving?',
    'spec.office.riskHelp':
      'Could not confirm that the server received your latest changes. If you leave now, only the changes it received are kept for 7 days.',
    'spec.office.leavePending': 'Leave without saving',
    'spec.office.exit': 'Leave anyway',
    'spec.office.choose': 'Which change request does this save implement?',
    'spec.office.chooseHelp':
      'More than one change request covers this document. Select the ones you implemented, or leave all clear if none.',
    'spec.office.sourceChanged': 'The document has changed',
    'spec.office.loadFailed': 'Document could not be loaded',
    'spec.office.loadHelp':
      'The editor could not open this file. Your saved document is intact. You can try again.',
    'spec.office.error.changed':
      'Your unsaved changes cannot be added to the current document. Download the copy, then reopen the document.',
    'spec.office.error.changedOpening': 'The document changed while it was opening. Try again.',
    'spec.office.error.incomplete':
      'The full DOCX could not be created at the same classification. Review images, tables and references. The original is unchanged.',
    'spec.office.error.incompatible':
      'This document contains items that the classic editor cannot import. You can keep using the current editor.',
    'spec.office.error.openingError':
      'Could not open the editor. Check your connection and try again.',
    'spec.office.error.editorError':
      'The editor did not respond. Recent changes may not have reached the server.',
    'spec.office.error.saveError': 'Could not save. Try again.',
    'spec.office.error.ended':
      'This editing session has ended. Copy what you wrote, then reopen the document.',
    'spec.office.error.closeError':
      'Could not close the editor. Check your connection and try again.',
    'spec.office.error.checkError':
      'Could not confirm the final save status. Try again or download the unsaved copy if available.',
    'spec.office.error.failed':
      'Could not retrieve the latest changes. You can download the last recovered copy.',
    'spec.office.error.failedEmpty':
      'Could not retrieve the latest changes and there is no copy to recover. Your saved document is intact. Try again. If nothing changes, end the previous session and reopen the document.',
    'spec.office.error.rejected':
      'Changes were not saved because the file contains an item GİTSİS does not accept, such as an embedded object or chart. Your work is kept. Download a copy.',
    'spec.office.error.oversize':
      'Changes were not saved because the file exceeds the size or structure limit. Your work is kept. Download a copy and reduce the file.',
    'spec.office.error.saveFailed':
      'Could not save. Your work is kept. Try again or download the unsaved copy.',
    'spec.office.error.deleteError': 'Could not discard the changes. Try again.',
    'spec.office.error.downloadError': 'Could not download the copy. Try again.',
    'spec.office.closedLink':
      'Not saved. Web and email links cannot be used in spreadsheet cells: {cells}. Your work is kept for 7 days. Download a copy.',
    'spec.office.closedFormula':
      'Not saved. This formula cannot be used: {cells}. Your work is kept for 7 days. Download a copy.',
    'spec.office.sheet.editor': 'Spreadsheet editor',
    'spec.office.sheet.edit': 'Edit spreadsheet',
    'spec.office.sheet.view': 'Open spreadsheet',
    'spec.office.sheet.opening': 'Opening spreadsheet…',
    'spec.office.sheet.loadFailed': 'Spreadsheet could not be loaded',
    'spec.office.sheet.error.incompatible':
      'This spreadsheet could not be opened. Your saved XLSX file is intact.',
    'spec.office.sheet.error.incomplete':
      'The spreadsheet could not be loaded in full. Your saved XLSX file is intact.',
    'spec.office.sheet.error.rejected':
      'Changes were not saved because the workbook contains an item GİTSİS does not accept, such as an external link or a HYPERLINK or IMAGE formula. Your work is kept. Download a copy.',
    'spec.office.cover.open': 'Open in text editor',
    'spec.office.cover.own': 'You own this document.',
    'spec.office.cover.locked': 'This document is currently locked for editing.',
    'spec.office.cover.ready': 'Only the document owner can edit this document.',
    'spec.office.cover.viewerOffline': 'The document viewer is currently unavailable.',
    'spec.office.cover.unavailable':
      'The text editor is unavailable. You can still download the saved DOCX file.',
    'spec.office.cover.file': 'Download as Word',
    'spec.office.cover.fileSaved': 'Downloads the last saved version.',
    'spec.office.cover.history': 'History',
    'spec.office.cover.properties': 'Properties',
    'spec.office.cover.propertiesBusy': 'Close the editor to change properties.',
    'spec.office.cover.loading': 'Loading the editor…',
    'spec.office.cover.downloadError': 'The Word file could not be downloaded. Try again.',
    'spec.office.cover.convert': 'Start editing',
    'spec.office.cover.convertNow':
      'The first save will make DOCX the source for this document. Existing headings and text will be copied into the file. Check the tables, images and page layout before saving.',
    'spec.office.cover.convertNext':
      'The first save locks the previous text area. Use the classic text editor for further changes. Comments and approval stay in GİTSİS. You can download saved DOCX versions. You cannot compare or restore individual paragraphs.',
    'spec.office.sheet.cover.ready': 'Only the document owner can edit this spreadsheet.',
    'spec.office.sheet.cover.viewerOffline': 'The spreadsheet viewer is currently unavailable.',
    'spec.office.sheet.cover.unavailable':
      'The spreadsheet editor is unavailable. You can download the saved XLSX file.',
    'spec.office.sheet.cover.file': 'Download as Excel',
    'spec.office.sheet.cover.downloadError': 'The Excel file could not be downloaded. Try again.',
    'spec.office.window.ask': 'Close document?',
    'spec.office.window.closeUnsaved': 'Close without saving',
    'spec.office.window.savedPart':
      'An automatic save that had already started was completed. What you had written until then stays in the document.',
    'spec.office.window.closeAnyway': 'Delete comment and close',
    'spec.office.window.other':
      'Closing this document will discard its unsaved changes and comment drafts.',
    'spec.office.window.office':
      'Your unsaved changes are kept for 7 days. Open the document to save them.',
    'spec.office.window.officeNote':
      'Your unsaved changes are kept for 7 days. Open the document to save them. Your unsent comment will be deleted.',
    'spec.office.window.note': 'Your unsent comment will be deleted.',
    'spec.office.window.saveFirst': 'Save or cancel your changes and comment drafts first.',
    'spec.office.window.noteFirst': 'Send or clear your comment first.',
    'spec.office.draftFile': 'Draft',
    'spec.office.cover.pdf': 'Download as PDF',
    'spec.office.cover.pdfOff': 'The PDF service is off. Tell your administrator.',
    'spec.office.cover.pdfEmpty': 'Write and save the document first.',
    'spec.office.cover.pdfError': 'The PDF could not be prepared. Try again shortly.',
    'spec.office.cover.pdfUnmarked':
      'The PDF was not provided because the classification marking could not be added.',
    'spec.office.cover.pdfChanged':
      'The document changed while the PDF was being prepared. Try again.',
    'spec.office.cover.pdfBusy':
      'Your earlier PDF requests are still running. Try again when they finish.',
    'spec.office.cover.pdfDenied': 'You do not have permission to get this document as PDF.',
    'spec.office.cover.print': 'Print',
    'spec.office.cover.printSaved': 'Prints the last saved version.',
    'spec.office.cover.printError':
      'The print window could not be opened. Download the PDF and print it.',
    'spec.office.cover.comments': 'Comments',
    'spec.office.cover.commentsLater': 'Comments open when the review starts.',
    'spec.office.cover.report': 'Report an error',
  },
}
