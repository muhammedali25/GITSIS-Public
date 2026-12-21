// ============================================================================
//  shellPlusKeys.js — Kabuk+ (50 madde, D-shell): sık kullanılanlar (23), ilk adımlar (24),
//  tüm projeler (25), bağlantı çubuğu (26), oturum süresi (27), yardım (28), yazı boyutu (29),
//  canlı parola kuralları (45). translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği sınanır.
// ============================================================================
export const SHELL_PLUS_STRINGS = {
  tr: {
    // 23 Sık kullanılanlar
    'fav.add': 'Sık kullanılanlara ekle',
    'fav.remove': 'Sık kullanılanlardan çıkar',
    'fav.group': 'Sık kullanılanlar',
    'fav.failed': 'Sık kullanılanlar güncellenemedi.',
    'fav.type.document': 'Doküman',
    'fav.type.requirement': 'Gereksinim',
    'fav.type.testcase': 'Test',
    'shell.palette.group.favorites': 'Sık kullanılanlar',
    // 24 İlk adımlar
    'gs.title': 'İlk adımlar',
    'gs.progress': '{done} / {total} adım tamamlandı',
    'gs.dismiss': 'Gizle',
    'gs.done': 'Tamamlandı',
    'gs.todo': 'Yapılacak',
    'gs.step.document': 'İlk dokümanınızı oluşturun',
    'gs.step.item': 'İlk maddenizi yazın',
    'gs.step.link': 'İki dokümanı birbirine bağlayın',
    'gs.step.approval': 'Bir dokümanı onaya gönderin',
    'gs.step.export': 'İlk dışa aktarımınızı yapın',
    // 25 Tüm projeler
    'inbox.allProjects': 'Tüm projeler',
    // 26 Bağlantı çubuğu
    'conn.down': 'Bağlantı yok — yeniden deneniyor',
    'conn.restored': 'Bağlantı geri geldi',
    'conn.retry': 'Yeniden dene',
    // 27 Oturum süresi
    'session.warn.title': 'Oturumunuz kilitlenmek üzere',
    'session.warn.body':
      'Çalışmaya devam edin veya “Oturumu sürdür”ü seçin. Süre dolarsa bu ekran kilitlenir.',
    'session.keep': 'Oturumu sürdür',
    'session.leave': 'Çıkış yap',
    'session.idle.title': 'Oturum süresi doldu',
    'session.idle.body':
      'Kaydedilmemiş değişiklikleriniz olduğu için sayfa değiştirilmedi. Oturumu sürdürün ya da yazdıklarınızı kopyalayıp çıkış yapın. Süre bitince oturum kapanır; metin ekranda kalır.',
    'session.ended.title': 'Oturumunuz sona erdi',
    'session.ended.body':
      'Kaydedilmemiş metniniz ekranda duruyor; kopyalayıp saklayın, kaydedemezsiniz. Hazır olduğunuzda giriş ekranına geçin.',
    'session.ended.go': 'Giriş ekranına git',
    'session.idle.grace': 'Oturum {time} içinde kapanacak.',
    'session.locked.title': 'Oturum sona erdi — yeniden giriş yapın',
    'session.locked.body':
      'Kaldığınız yerden devam etmek için burada yeniden giriş yapın. Giriş ekranına geçerseniz kaydedilmemiş değişiklikleriniz kaybolur.',
    'session.locked.user': 'Kullanıcı',
    'session.locked.password': 'Parola',
    'session.locked.submit': 'Yeniden giriş yap',
    'session.locked.failed': 'Giriş yapılamadı. Parolanızı kontrol edin.',
    // 28 Yardım
    'help.menu': 'Yardım',
    'help.title': 'Yardım',
    'help.close': 'Yardımı kapat',
    'help.search': 'Yardımda ara',
    'help.none': 'Eşleşen yardım yok.',
    'help.shortcuts': 'Klavye kısayolları',
    'help.card.createDoc.title': 'Doküman oluştur',
    'help.card.createDoc.body':
      'Doküman haritasında “Yeni doküman”ı seçin veya boş alana sağ tıklayın. Harita boşsa “İlk dokümanınızı oluşturun”a basın. Adı ve kısa kodu girin. İçerik türünü ve gizlilik derecesini seçin. Şablon gerekmez. Kısa kod sonradan değiştirilemez. Bloğa çift tıklayın veya bloğu seçip “Aç” düğmesine ya da Enter’a basın.',
    'help.card.linkDocs.title': 'Dokümanları bağla',
    'help.card.linkDocs.body':
      'Bloğun kenarındaki noktayı diğer dokümana sürükleyin. Okun başladığı doküman işi yapar. Örneğin “Test → SGD” için Doğrular seçerseniz testler SGD’deki gereksinimleri doğrular. “Tasarım → SGD” için Karşılar seçerseniz tasarım bu gereksinimleri karşılar. Önizlemede cümle tersse “Yönü çevir”e basın. Ek dokümandan ana dokümana Ekidir bağı kurun. Özel ilişkiler için Diğer’i seçip ad verin.',
    'help.card.writeItem.title': 'Madde yaz',
    'help.card.writeItem.body':
      'Dokümanda “Ekle”den madde türünü seçin. Alt+Enter kaydedip altına yeni madde açar. Taslaklar otomatik kaydedilir. Bunu “Düzenleme kısayolları”ndan kapatabilirsiniz. Diğer maddeleri Ctrl+S ile kaydedin. Her kayıt sürüm geçmişine eklenir. Gereksinimler için “Kalıp”ı kullanın. Ctrl+F ile arayın, Ctrl+H ile değiştirin. “Diğer” menüsünden veya Ctrl+Shift+F ile odak moduna geçin. Dokümanlar › Dokümansız maddeler bölümünde “Bir dokümana yerleştir” ile maddeleri taşıyın.',
    'help.card.import.title': 'İçe aktar',
    'help.card.import.body':
      'Dokümanlar › İçe aktar sekmesine dosyanızı bırakın. Dosyayı olduğu gibi saklayabilir, görseli bir başlığa yerleştirebilir veya gereksinim çıkarmayı seçebilirsiniz. Geri almayı destekleyen işlemlerde geçmişi açıp etkilenecek kayıtları kontrol edin.',
    'help.card.approval.title': 'Onaya gönder',
    'help.card.approval.body':
      '“⋯” menüsünden “Doküman yetkileri”ni açıp onaylayanları seçin. Doküman sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü veya Yönetici üstteki “Onaya gönder”i seçebilir. Onaylayanlar İşlerim’den dokümanı açıp “Onayla” veya “Düzeltme iste”yi seçer.',
    'help.card.matrix.title': 'Matris al',
    'help.card.matrix.body':
      'Çıktılar’dan veya komut paletinden “Bağ matrisi”ni açın. Hazır görünümü, satır ve sütun dokümanlarını seçin. Madde bağlarını “Dışa aktar” ile Excel veya Word dosyası olarak indirin.',
    'help.card.export.title': 'Dışa aktar',
    'help.card.export.body':
      'Dokümanda Diğer › Dışa aktar menüsünden Word, yazdırılabilir HTML veya Excel’i seçin. Şablon ve içerik için “Seçeneklerle…”, PDF için “Yazdır / PDF olarak kaydet”i kullanın. Matris ve raporları Çıktılar’dan indirin. Sunucudaki dışa aktarımlar denetim kaydına girer. Yazdırma ve harita görselleri kayda girmez.',
    // 29 Yazı boyutu
    'font.label': 'Yazı boyutu',
    'font.small': 'Küçük',
    'font.normal': 'Normal',
    'font.large': 'Büyük',
    'font.xlarge': 'Çok büyük',
    'account.appearance.title': 'Görünüm',
    'account.coffeeDemo.title': 'Canlı Demo',
    'account.coffeeDemo.detail':
      'Örnek Ürün projelerinde örnek kullanıcı hareketlerini gösterir. Yalnızca bu tarayıcıda görünür ve proje kayıtlarını değiştirmez.',
    'account.coffeeDemo.failed': 'Tercih kaydedilemedi. Tarayıcının depolama iznini kontrol edin.',
    'account.appearance.intro': 'Tablo yoğunluğu ve yazı boyutu bu tarayıcıda sizin için saklanır.',
    // 45 Canlı parola kuralları
    'pw.live.met': 'karşılandı',
    'pw.live.unmet': 'karşılanmadı',
  },
  en: {
    'fav.add': 'Add to favourites',
    'fav.remove': 'Remove from favourites',
    'fav.group': 'Favourites',
    'fav.failed': 'Could not update favourites.',
    'fav.type.document': 'Document',
    'fav.type.requirement': 'Requirement',
    'fav.type.testcase': 'Test',
    'shell.palette.group.favorites': 'Favourites',
    'gs.title': 'Getting started',
    'gs.progress': '{done} of {total} steps done',
    'gs.dismiss': 'Hide',
    'gs.done': 'Done',
    'gs.todo': 'To do',
    'gs.step.document': 'Create your first document',
    'gs.step.item': 'Write your first item',
    'gs.step.link': 'Link two documents',
    'gs.step.approval': 'Send a document for approval',
    'gs.step.export': 'Make your first export',
    'inbox.allProjects': 'All projects',
    'conn.down': 'No connection — retrying',
    'conn.restored': 'Connection restored',
    'conn.retry': 'Retry',
    'session.warn.title': 'Your session is about to lock',
    'session.warn.body':
      'Continue working or select “Keep session”. This screen will lock when time runs out.',
    'session.keep': 'Keep session',
    'session.leave': 'Sign out',
    'session.idle.title': 'Session time is up',
    'session.idle.body':
      'You have unsaved changes, so the page was not changed. Keep the session, or copy what you wrote and sign out. When the time runs out the session closes; the text stays on screen.',
    'session.ended.title': 'Your session has ended',
    'session.ended.body':
      'Your unsaved text is still on screen; copy and keep it, because it cannot be saved. Go to the sign-in screen when you are ready.',
    'session.ended.go': 'Go to sign-in',
    'session.idle.grace': 'The session closes in {time}.',
    'session.locked.title': 'Session ended — sign in again',
    'session.locked.body':
      'Sign in here to continue working. Going to the sign-in screen will discard unsaved changes.',
    'session.locked.user': 'User',
    'session.locked.password': 'Password',
    'session.locked.submit': 'Sign in again',
    'session.locked.failed': 'Could not sign in. Check your password.',
    'help.menu': 'Help',
    'help.title': 'Help',
    'help.close': 'Close help',
    'help.search': 'Search help',
    'help.none': 'No matching help.',
    'help.shortcuts': 'Keyboard shortcuts',
    'help.card.createDoc.title': 'Create a document',
    'help.card.createDoc.body':
      'In Documents › Document map, press “New document” on the toolbar (or right-click an empty spot; with no documents yet, “Create your first document”). Give a name, short code and content type; no template is needed and the short code cannot change later. The document shows as a block on the map: double-click it, or select it and press Enter, to open it.',
    'help.card.linkDocs.title': 'Link documents',
    'help.card.linkDocs.body':
      'Drag the dot on a block to another document. Read from the tail to the arrowhead. Tests verify requirements. A design satisfies requirements. If the sentence reads backwards, reverse the direction. Point from an appendix to its main document. Choose Other to name a custom relationship.',
    'help.card.writeItem.title': 'Write an item',
    'help.card.writeItem.body':
      'Open the document and choose what to add from the “Add” menu in its header (heading, text, requirement, test item…); Alt+Enter saves and opens a new item right below. Draft items save by themselves when you stop typing (turn this off with “Autosave draft items” in the “Editing shortcuts” panel); use Ctrl+S for the others. While writing a requirement, the “Pattern” button inserts a ready sentence pattern. Every save is written to the version history. Use “Search in document…” (Ctrl+F) and the “Replace” below it (Ctrl+H) to find and replace; “Focus mode” (Ctrl+Shift+F) in the “More” menu leaves only the text. Items without a document can be moved from the “Unfiled items” section of the Documents page with “Place in a document”.',
    'help.card.import.title': 'Import',
    'help.card.import.body':
      'Drop a file in Documents › Import. You can store the file as is, insert an image under a heading or choose to extract requirements. For supported imports, open the history to preview the affected records before undoing the import.',
    'help.card.approval.title': 'Send for approval',
    'help.card.approval.body':
      'Open the document and press “Send for approval” on the approval button in its header; choose the approvers under “Document permissions” in the “⋯” menu. The document owner, the project manager, the project technical lead or the Administrator sends it. Approvers open the document from “My work” and choose “Approve” or “Request changes”.',
    'help.card.matrix.title': 'Get a matrix',
    'help.card.matrix.body':
      'Open one of the ready views in the “Link matrix” section of the Outputs page; you can also type “Link matrix” in the command palette. Choose the row and column documents to see which item is linked to which. “Export” downloads the matrix as an Excel or Word file.',
    'help.card.export.title': 'Export',
    'help.card.export.body':
      'Open the document and use “Export” in the “More” menu to choose Word, printable HTML or an Excel table. “With options…” lets you pick the template and what to include (tests, link tables, attributes, change history…). For PDF, use “Print / save as PDF” in the same menu. Matrices and reports are downloaded from the Outputs page. Every export produced on the server is written to the audit log; printing and map images are not.',
    'font.label': 'Font size',
    'font.small': 'Small',
    'font.normal': 'Normal',
    'font.large': 'Large',
    'font.xlarge': 'Extra large',
    'account.appearance.title': 'Appearance',
    'account.coffeeDemo.title': 'Live Demo',
    'account.coffeeDemo.detail':
      'Show simulated activity in the coffee machine projects. Only visible in this browser. Project records stay unchanged.',
    'account.coffeeDemo.failed':
      'Could not save this preference. Check browser storage permissions.',
    'account.appearance.intro': 'Table density and font size are saved for you in this browser.',
    'pw.live.met': 'met',
    'pw.live.unmet': 'not met',
  },
}
