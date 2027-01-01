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
    'gs.restore': 'İlk adımları yeniden göster',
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
    'help.resources': 'Yardım ve kaynaklar',
    'help.title': 'Yardım',
    'help.close': 'Yardımı kapat',
    'help.search': 'Yardımda ara',
    'help.none': 'Eşleşen yardım yok.',
    'help.shortcuts': 'Klavye kısayolları',
    'help.card.createDoc.title': 'Doküman oluştur',
    'help.card.createDoc.body':
      'Dokümanlar › Doküman haritası sayfasında “Yeni doküman”ı seçin. “Ne hazırlayacaksınız?” sorusunda türü, ardından adı, kısa kodu ve gizlilik derecesini belirleyin. Boş başlayabilir, Word dosyasından veya mevcut bir dokümandan başlıkları alabilirsiniz. Kısa kod sonradan değiştirilemez. Haritada bloğa çift tıklayınca doküman açılır.',
    'help.card.createDoc.words': 'belge yeni şablon word new document template',
    'help.card.linkDocs.title': 'Dokümanları bağla',
    'help.card.linkDocs.body':
      'Bloğun kenarındaki noktayı diğer dokümana sürükleyin. Okun başladığı doküman işi yapar. Örneğin “Test → SGD” için Doğrular seçerseniz testler SGD’deki gereksinimleri doğrular. “Tasarım → SGD” için Karşılar seçerseniz tasarım bu gereksinimleri karşılar. Önizlemede cümle tersse “Yönü çevir”e basın. Ek dokümandan ana dokümana Ekidir bağlantısı kurun. Özel ilişkiler için Diğer’i seçip ad verin.',
    'help.card.linkDocs.words':
      'bağ bağlantı kur ilişki ek atıf karşılar doğrular relation appendix',
    'help.card.writeItem.title': 'Madde yaz',
    'help.card.writeItem.body':
      'Dokümanda “Ekle”den madde türünü seçin. Alt+Enter kaydedip altına yeni madde açar. Taslaklar otomatik kaydedilir. Bunu “Düzenleme kısayolları”ndan kapatabilirsiniz. Diğer maddeleri Ctrl+S ile kaydedin. Her kayıt sürüm geçmişine eklenir. Gereksinimler için “Kalıp”ı kullanın. Ctrl+F ile arayın, Ctrl+H ile değiştirin. “Diğer” menüsünden veya Ctrl+Shift+F ile odak moduna geçin. Dokümanlar › Dokümansız maddeler bölümünde “Bir dokümana yerleştir” ile maddeleri taşıyın.',
    'help.card.writeItem.words': 'gereksinim kural metin başlık yaz item requirement heading text',
    'help.card.import.title': 'İçe aktar',
    'help.card.import.body':
      'Aktarım ve kayıtlar › İçe aktar sayfasını açıp dosyanızı bırakın. Dosyayı olduğu gibi saklayabilir, görseli bir başlığa yerleştirebilir veya gereksinim çıkarmayı seçebilirsiniz. Geri almayı destekleyen işlemlerde geçmişi açıp etkilenecek kayıtları kontrol edin.',
    'help.card.import.words': 'yükle word excel csv upload file',
    'help.card.approval.title': 'Onaya gönder',
    'help.card.approval.body':
      'Doküman hazır olunca başlıktaki düğme sıradaki adımı gösterir. Önce “Gözden geçirmeye gönder”: katılımcıları, onaylayanı ve son tarihi seçersiniz, katılımcılar yorum yazar. Yorumlar çözülünce “Kontrole gönder”, sonra “Onaya gönder”. Onaylayan “Onayla” veya “Düzeltme iste”yi seçer. Onaydan sonra “Yayımla” sürümü saklar. Sizden beklenen işler İşlerim sayfasındadır.',
    'help.card.approval.words':
      'onay süreç gözden geçirme kontrol yayımla imza inceleme geri gönder approve review control publish workflow sign',
    'help.card.matrix.title': 'Bağlantı tablosu',
    'help.card.matrix.body':
      'Sol menüde Dokümanlar › Bağlantı tablosu’nu açın. Hazır görünümü ve satır ile sütun dokümanlarını seçin. Tabloyu Excel veya Word dosyası olarak indirebilirsiniz.',
    'help.card.matrix.words': 'matris matrix izlenebilirlik traceability kapsam coverage',
    'help.card.export.title': 'İndir ve dışa aktar',
    'help.card.export.body':
      'Aktarım ve kayıtlar › Dışa aktar sayfasında dokümanın “İndir” düğmesinden Word veya Excel’i seçin. Birkaç dokümanı işaretleyip birlikte de indirebilirsiniz. Açık dokümanda aynı seçenekler Diğer › Dosyalar ve çıktılar altındadır. Bir seçenek kapalıysa nedeni yanında yazar.',
    'help.card.openProject.title': 'Proje aç',
    'help.card.openProject.body':
      'Projeler sayfasında “Yeni proje”yi seçin, adını ve kısa kodunu yazın. Proje boş başlar. Düğmeyi görmüyorsanız proje açma yetkiniz yoktur, Proje Yürütücünüzden veya Admin’den isteyin.',
    'help.card.openProject.words': 'yeni proje oluştur kur başlat create new project start',
    'help.card.addMember.title': 'Kişi ekle',
    'help.card.addMember.body':
      'Proje Yürütücüsü, Proje ayarları › Üyeler ve roller bölümünde kişiyi seçip rolünü belirler. Listede olmayan kişinin önce hesabı açılmalıdır. Hesapları Admin açar.',
    'help.card.addMember.words':
      'üye ekle üyeler kullanıcı davet rol yetki ekip çalışan member user invite role permission team',
    'help.card.reader.title': 'Okuyucu olarak neler yapabilirim',
    'help.card.reader.body':
      'Size açık dokümanları Dokümanlar bölümünden açıp okursunuz. Doküman içinde aramak için Ctrl+F kullanın. Doküman yoruma açıksa maddeye tıklayıp Yorumlar bölümüne yazın. Onaylı dokümanda “Hata bildir” ile sahibine haber verin. Onaylı dokümanı PDF olarak indirebilirsiniz.',
    'help.card.reader.words':
      'okumak okuma okur yorum yaz hata yazım hatası soru indir görüş read comment typo report mistake download',
    'help.card.work.title': 'İş ver ve takip et',
    'help.card.work.body':
      'Dokümanı oluşturup “Sahipliği devret” ile kişiye verin. Son tarihi gözden geçirmeye gönderirken seçersiniz. Bekleyen işler İşlerim sayfasında son tarihiyle görünür.',
    'help.card.work.words':
      'görev görev ver son tarih süre sorumlu ata takip hatırlatma task due date deadline assign reminder owner',
    'help.card.versions.title': 'Sürümler ve Baseline',
    'help.card.versions.body':
      'Yayımladığınız her doküman bir sürüm numarası alır ve o hali değişmeden saklanır. Eski sürümleri dokümanın Geçmiş bölümünden açarsınız. Baseline, bütün projenin seçilen bir andaki kilitli kaydıdır. Proje Yürütücüsü teslim veya karar öncesinde alır, sonraki değişiklikler onunla karşılaştırılır.',
    'help.card.versions.words': 'versiyon kilit eski hal karşılaştır compare lock history',
    'help.card.suspect.title': 'Şüpheli bağlantılar',
    'help.card.suspect.body':
      'Bağlı iki maddeden biri değişince bağlantı “şüpheli” olur. Bu bir hata değildir, diğer maddeye de bakmanız gerektiğini söyler. Bağlantıyı açıp iki metni okuyun. Uyumluysa şüpheli işaretini temizleyin, değilse maddeyi düzeltin. Hepsi Bağlantı merkezi sayfasında listelenir.',
    'help.card.suspect.words': 'uyarı ünlem değişti geçerli kontrol warning changed valid check',
    'help.card.mapWork.words': 'harita renk not note color',
    'help.card.groups.title': 'Dokümanları grupla',
    'help.card.groups.body':
      'Klasör yoktur. Haritada boş alana sağ tıklayıp “Çerçeve çiz” ile dokümanları bir çerçevede toplayın ve çerçeveye ad verin. Listede “Grupla” ile türe veya çerçeveye göre ayırın. Durum, tür ve sahip süzgeçleri listenin üstündedir.',
    'help.card.groups.words': 'etiket grup kategori düzenle folder tag label category',
    'help.card.export.words': 'çıktı yazdır rapor pdf zip print output report',
    'help.card.trash.title': 'Silineni geri getir',
    'help.card.trash.body':
      'Silinen madde ve dokümanlar ile dokümandan kaldırılan bölümler Çöp kutusu’nda durur, oradan geri yüklersiniz. Bir maddenin önceki metnine dönmek için maddenin Geçmiş bölümünü açın.',
    'help.card.trash.words':
      'sil geri al kurtar kaldır kaldırılan bölüm başlık blok delete undo recover remove removed section',
    'help.card.search.title': 'Arama',
    'help.card.search.body':
      'Üstteki arama kutusu (Ctrl+K) doküman, madde, sayfa ve ayar adlarını bulur. Bir ifadeyi aynen aramak için tırnak içinde yazın. Bütün sonuçlar Ara sayfasında açılır, tür, durum ve doküman süzgeçleri oradadır.',
    'help.card.search.words': 'ara bul sorgu filtre find query',
    'help.card.account.words': 'şifre dil tema language theme',
    'help.card.vModel.words': 'süreç rehber guide process',
    'help.card.adminUser.title': 'Hesap aç',
    'help.card.adminUser.body':
      'Kullanıcı yönetimi sayfasında “Yeni kullanıcı”yı seçin. Kullanıcı adını, ilk parolayı ve rolleri yazın. Kişi ilk girişte kendi parolasını belirler. Hesap açmak kişiyi bir projeye eklemez.',
    'help.card.adminUser.words': 'kullanıcı oluştur ekle rol new user add role',
    'help.card.adminPassword.title': 'Parolayı sıfırla',
    'help.card.adminPassword.body':
      'Kullanıcının satırındaki menüden “Parolayı sıfırla”yı seçin. Kişinin açık oturumları kapanır ve ilk girişte yeni parola belirler.',
    'help.card.adminPassword.words': 'şifre unuttu kilit forgot locked',
    'help.card.adminLead.title': 'Proje Yürütücüsü ata',
    'help.card.adminLead.body':
      'Proje Yürütücüleri sayfasında projenin satırından yürütücüyü atayın. Üyeleri yürütücü ekler. Admin proje içeriğini açamaz.',
    'help.card.adminLead.words': 'üye sorumlu yönetici member owner',
    'help.card.adminBackup.title': 'Yedekleme',
    'help.card.adminBackup.body':
      'Yedekleme sayfası son yedekleri ve sonuçlarını gösterir. “Şimdi yedek al” ile yeni yedek alırsınız. Düzenli yedekler sunucuda zamanlanır.',
    'help.card.adminBackup.words': 'yedek geri yükle kurtarma restore recovery',
    'help.card.adminLogs.title': 'Kim ne yaptı',
    'help.card.adminLogs.body':
      'Denetim kayıtları sayfası hesap, giriş ve ayar işlemlerini gösterir. Proje içeriğindeki değişiklikler projenin kendi Değişiklik geçmişi’ndedir.',
    'help.card.adminLogs.words': 'log geçmiş değişiklik giriş history sign-in',
    // 29 Yazı boyutu
    'font.label': 'Yazı boyutu',
    'font.small': 'Küçük',
    'font.normal': 'Normal',
    'font.large': 'Büyük',
    'font.xlarge': 'Çok büyük',
    'account.appearance.title': 'Görünüm',
    'account.coffeeDemo.title': 'Canlı demo',
    'account.coffeeDemo.detail':
      'Örnek Ürün projelerinde örnek kullanıcı hareketlerini gösterir. Yalnızca bu tarayıcıda görünür ve proje kayıtlarını değiştirmez.',
    'account.coffeeDemo.failed': 'Tercih kaydedilemedi. Tarayıcının depolama iznini kontrol edin.',
    'account.appearance.intro': 'Tablo yoğunluğu ve yazı boyutu bu tarayıcıda sizin için saklanır.',
    // 45 Canlı parola kuralları
    'pw.live.met': 'karşılandı',
    'pw.live.unmet': 'karşılanmadı',
    'pw.show': 'Göster',
    'pw.hide': 'Gizle',
    'pw.showPassword': 'Parolayı göster',
    'pw.hidePassword': 'Parolayı gizle',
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
    'gs.restore': 'Show getting started again',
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
    'conn.retry': 'Try again',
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
    'help.resources': 'Help and resources',
    'help.title': 'Help',
    'help.close': 'Close help',
    'help.search': 'Search help',
    'help.none': 'No matching help.',
    'help.shortcuts': 'Keyboard shortcuts',
    'help.card.createDoc.title': 'Create a document',
    'help.card.createDoc.body':
      'In Documents › Document map choose “New document”. Answer “What will you prepare?”, then enter the name, short code and classification. Start blank, or take the headings from a Word file or another document. You cannot change the short code later. Double-click the block on the map to open the document.',
    'help.card.createDoc.words': 'belge yeni şablon word new document template',
    'help.card.linkDocs.title': 'Link documents',
    'help.card.linkDocs.body':
      'Drag the dot on the edge of a block to another document. The document where the arrow starts does the work. For example, choose Verifies for “Test → SGD” and the tests verify the requirements in SGD. Choose Satisfies for “Design → SGD” and the design satisfies those requirements. If the sentence in the preview reads backwards, press “Reverse direction”. Point from an appendix to its main document. For a custom relationship choose Other and name it.',
    'help.card.linkDocs.words':
      'bağ bağlantı kur ilişki ek atıf karşılar doğrular relation appendix',
    'help.card.writeItem.title': 'Write an item',
    'help.card.writeItem.body':
      'In the document, choose the item type from “Add”. Alt+Enter saves and opens a new item below. Drafts save automatically. You can turn this off in “Editing shortcuts”. Save other items with Ctrl+S. Every save is added to the version history. Use “Pattern” for requirements. Search with Ctrl+F, replace with Ctrl+H. Open focus mode from the “More” menu or with Ctrl+Shift+F. Move items in Documents › Unfiled items with “Place in a document”.',
    'help.card.writeItem.words': 'gereksinim kural metin başlık yaz item requirement heading text',
    'help.card.import.title': 'Import',
    'help.card.import.body':
      'Open Transfers and records › Import and drop your file. You can store the file as is, place an image under a heading or choose to extract requirements. For actions that can be undone, open the history and check the records that will be affected.',
    'help.card.import.words': 'yükle word excel csv upload file',
    'help.card.approval.title': 'Send for approval',
    'help.card.approval.body':
      'When the document is ready, the button in its header shows the next step. First “Send for review”: choose the participants, the approver and the due date, and participants write comments. When the comments are resolved, “Send for control”, then “Submit for approval”. The approver chooses “Approve” or “Request changes”. After approval, “Publish” keeps the version. Work waiting for you is in My work.',
    'help.card.approval.words':
      'onay süreç gözden geçirme kontrol yayımla imza inceleme geri gönder approve review control publish workflow sign',
    'help.card.matrix.title': 'Link table',
    'help.card.matrix.body':
      'Open Documents › Link table in the left menu. Choose a ready view and the row and column documents. You can download the table as an Excel or Word file.',
    'help.card.matrix.words': 'matris matrix izlenebilirlik traceability kapsam coverage',
    'help.card.export.title': 'Download and export',
    'help.card.export.body':
      'In Transfers and records › Export, choose Word or Excel from the document’s “Download” button. You can also select several documents and download them together. In an open document the same options are under More › Files and exports. If an option is unavailable, the reason is shown next to it.',
    'help.card.openProject.title': 'Create a project',
    'help.card.openProject.body':
      'On the Projects page choose “New project” and enter a name and a short code. The project starts empty. If you do not see the button, you are not allowed to create projects. Ask your project manager or an Admin.',
    'help.card.openProject.words': 'yeni proje oluştur kur başlat create new project start',
    'help.card.addMember.title': 'Add people',
    'help.card.addMember.body':
      'The project manager adds a person and sets their role in Project settings › Members and roles. A person who is not in the list needs an account first. An Admin creates accounts.',
    'help.card.addMember.words':
      'üye ekle üyeler kullanıcı davet rol yetki ekip çalışan member user invite role permission team',
    'help.card.reader.title': 'What can I do as a reader',
    'help.card.reader.body':
      'Open and read the documents you have access to in Documents. Use Ctrl+F to search in a document. If the document is open for comments, select an item and write under Comments. In an approved document, use “Report an error” to tell its owner. You can download an approved document as PDF.',
    'help.card.reader.words':
      'okumak okuma okur yorum yaz hata yazım hatası soru indir görüş read comment typo report mistake download',
    'help.card.work.title': 'Assign and follow work',
    'help.card.work.body':
      'Create the document and hand it over with “Transfer ownership”. You set the due date when you send it for review. Waiting tasks appear in My work with their due date.',
    'help.card.work.words':
      'görev görev ver son tarih süre sorumlu ata takip hatırlatma task due date deadline assign reminder owner',
    'help.card.versions.title': 'Versions and baselines',
    'help.card.versions.body':
      'Every document you publish gets a version number and that state is kept unchanged. Open older versions from the document’s History. A baseline is a locked record of the whole project at a chosen moment. The project manager takes one before a delivery or a decision, and later changes are compared with it.',
    'help.card.versions.words': 'versiyon kilit eski hal karşılaştır compare lock history',
    'help.card.suspect.title': 'Suspect links',
    'help.card.suspect.body':
      'When one of two linked items changes, the link becomes “suspect”. This is not an error. It means the other item needs a look. Open the link and read both texts. If they still agree, clear the suspect flag. If not, correct the item. All of them are listed under Link center.',
    'help.card.suspect.words': 'uyarı ünlem değişti geçerli kontrol warning changed valid check',
    'help.card.mapWork.words': 'harita renk not note color',
    'help.card.groups.title': 'Group documents',
    'help.card.groups.body':
      'There are no folders. On the map, right-click an empty spot and use “Draw frame” to collect documents in a frame and name it. In the list, use “Group by” to group by type or frame. The status, type and owner filters are above the list.',
    'help.card.groups.words': 'etiket grup kategori düzenle folder tag label category',
    'help.card.export.words': 'çıktı yazdır rapor pdf zip print output report',
    'help.card.trash.title': 'Restore deleted content',
    'help.card.trash.body':
      'Deleted items and documents, and sections removed from a document, stay in the Trash, where you can restore them. To return to the earlier text of an item, open the item’s History.',
    'help.card.trash.words':
      'sil geri al kurtar kaldır kaldırılan bölüm başlık blok delete undo recover remove removed section',
    'help.card.search.title': 'Search',
    'help.card.search.body':
      'The search box at the top (Ctrl+K) finds documents, items, pages and settings. Put a phrase in quotation marks to search for it exactly. All results open in the Search page, where you can filter by type, status and document.',
    'help.card.search.words': 'ara bul sorgu filtre find query',
    'help.card.account.words': 'şifre dil tema language theme',
    'help.card.vModel.words': 'süreç rehber guide process',
    'help.card.adminUser.title': 'Create an account',
    'help.card.adminUser.body':
      'On the User management page choose “New user”. Enter a user name, a first password and the roles. The person sets their own password at first sign-in. An account does not add the person to a project.',
    'help.card.adminUser.words': 'kullanıcı oluştur ekle rol new user add role',
    'help.card.adminPassword.title': 'Reset a password',
    'help.card.adminPassword.body':
      'Choose “Reset password” from the menu in the user’s row. Open sessions end and the person sets a new password at the next sign-in.',
    'help.card.adminPassword.words': 'şifre unuttu kilit forgot locked',
    'help.card.adminLead.title': 'Assign a project manager',
    'help.card.adminLead.body':
      'On the Project Managers page, assign the manager from the project’s row. The project manager adds the members. An Admin cannot open project content.',
    'help.card.adminLead.words': 'üye sorumlu yönetici member owner',
    'help.card.adminBackup.title': 'Backup',
    'help.card.adminBackup.body':
      'The Backup page shows recent backups and their results. Use “Back up now” to take a new one. Regular backups are scheduled on the server.',
    'help.card.adminBackup.words': 'yedek geri yükle kurtarma restore recovery',
    'help.card.adminLogs.title': 'Who did what',
    'help.card.adminLogs.body':
      'The Audit logs page shows account, sign-in and settings actions. Changes in project content are in the Change history of each project.',
    'help.card.adminLogs.words': 'log geçmiş değişiklik giriş history sign-in',
    'font.label': 'Font size',
    'font.small': 'Small',
    'font.normal': 'Normal',
    'font.large': 'Large',
    'font.xlarge': 'Extra large',
    'account.appearance.title': 'Appearance',
    'account.coffeeDemo.title': 'Live demo',
    'account.coffeeDemo.detail':
      'Show simulated activity in the coffee machine projects. Only visible in this browser. Project records stay unchanged.',
    'account.coffeeDemo.failed':
      'Could not save this preference. Check browser storage permissions.',
    'account.appearance.intro': 'Table density and font size are saved for you in this browser.',
    'pw.live.met': 'met',
    'pw.live.unmet': 'not met',
    'pw.show': 'Show',
    'pw.hide': 'Hide',
    'pw.showPassword': 'Show password',
    'pw.hidePassword': 'Hide password',
  },
}
