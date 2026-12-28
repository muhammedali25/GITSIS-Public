// eksikDKeys.js — eksik ve eleştiri listesi düzeltmeleri, paket D. translations.js içine kayıtlıdır.
// Var olan anahtarı burada tanımlamak metnini değiştirir (ör. app.loading, tek dört göz cümlesi).
export const EKSIK_D_STRINGS = {
  tr: {
    // U36 / C16: geliştirici jargonu yerine sade yükleme metni
    'app.loading': 'Yükleniyor…',
    'eksikD.loading.approval': 'Onay bilgisi yükleniyor…',
    'eksikD.loading.campaigns': 'Gözden geçirmeler yükleniyor…',
    'eksikD.loading.campaign': 'Gözden geçirme yükleniyor…',
    'eksikD.loading.record': 'Gözden geçirme kaydı yükleniyor…',
    'eksikD.loading.changes': 'Değişiklikler yükleniyor…',
    'eksikD.loading.preview': 'Önizleme hazırlanıyor…',
    'eksikD.loading.diff': 'Farklar yükleniyor…',
    'eksikD.loading.item': 'Madde yükleniyor…',
    'eksikD.loading.notifications': 'Bildirimler yükleniyor…',
    'eksikD.loading.prefs': 'Bildirim tercihleri yükleniyor…',
    'eksikD.loading.doors': 'DOORS ayarları yükleniyor…',
    // U31: alıcısız onaya gönderme
    'eksikD.ap.noRecipients': 'Bu projede onaylayabilecek başka üye yok; önce projeye üye ekleyin.',
    'eksikD.ap.sentNobody':
      'Kayıt onaya gönderildi ama bildirim giden kimse yok: onaylayabilecek başka üye bulunmuyor. Projeye üye ekleyin.',
    // U30 / C45: tek dört göz cümlesi
    'eksikD.fourEyes':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'ap.info.author':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'err.FOUR_EYES':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'apm.bulk.blockedRow':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'apm.bulk.blocked':
      '{n} kaydı siz yazdınız ya da son değiştirdiniz. Bunları başka biri onaylamalı, bu yüzden atlanacak.',
    'apm.fourEyes.lock': 'Kendi kaydınızı onaylayamazsınız',
    'eksikD.approve.checking': 'Hangi maddeleri onaylayabileceğiniz denetleniyor…',
    'eksikD.approve.noneOpen':
      'Bu dokümanda onaylanacak açık madde yok: hepsi onaylandı ya da kilitli.',
    'eksikD.approve.openCount': 'Dokümanda onay bekleyen {n} madde var.',
    'eksikD.approve.eligible': 'Onay oyunuz {total} açık maddeden {n} maddeye gider.',
    'eksikD.approve.own':
      '{n} maddeyi siz yazdınız ya da son değiştirdiniz. Bunları başka biri onaylamalı.',
    'eksikD.approve.noneEligible':
      'Onaylayabileceğiniz madde yok. Dokümanın onaylayan listesine başka bir kişi ekleyin.',
    'eksikD.approve.why': 'Neden onaylayamıyorum?',
    'eksikD.approve.why.closed': 'Onaylanmış ya da kilitli madde yeniden onaylanmaz.',
    'eksikD.approve.why.list':
      'Dokümanın onaylayan listesi varsa yalnız listedeki kişiler onaylar.',
    'eksikD.approve.why.gate':
      'Proje gözden geçirme ya da kalite şartı istiyorsa, şartı karşılamayan madde atlanır.',
    // U32: kapı önceden
    'eksikD.gate.approveOff':
      'Onay şu an kapalı: yukarıdaki gözden geçirme şartı karşılanınca açılır.',
    // U37: sade hata metinleri
    'eksikD.retry': 'Yeniden dene',
    'eksikD.err.load': 'Liste yüklenemedi.',
    'eksikD.err.campaigns': 'Gözden geçirmeler yüklenemedi.',
    'eksikD.err.notifications': 'Bildirimler yüklenemedi.',
    'eksikD.err.timeout': 'Sunucu zamanında yanıt vermedi. Biraz sonra yeniden deneyin.',
    'eksikD.err.forbidden': 'Bunu görme ya da yapma izniniz yok. Proje Yürütücünüze başvurun.',
    'eksikD.err.notFound': 'Aradığınız kayıt bulunamadı; silinmiş ya da taşınmış olabilir.',
    'eksikD.err.conflict': 'Kayıt bu arada değişmiş. Sayfayı yenileyip yeniden deneyin.',
    'eksikD.err.server':
      'Sunucuda beklenmeyen bir sorun oluştu. Biraz sonra yeniden deneyin; sorun sürerse hata kodunu destek ekibine iletin.',
    'eksikD.err.generic':
      'İşlem tamamlanamadı. Yeniden deneyin; sorun sürerse hata kodunu destek ekibine iletin.',
    // U39: boş durumların ilk eylemi
    'eksikD.empty.filter': 'Bu süzgece uyan gözden geçirme yok.',
    'eksikD.filter.clear': 'Süzgeci temizle',
    'eksikD.items.add': 'Madde ekle',
    'eksikD.notif.noUnread': 'Okunmamış bildiriminiz yok.',
    'eksikD.notif.showAll': 'Tüm bildirimleri göster',
    'eksikD.audit.createFirst': 'İlk denetim paketini oluşturun',
    'eksikD.audit.leadCreates': 'Denetim paketini Proje Yürütücüsü oluşturur.',
    // U38: bildirim tür etiketleri
    'eksikD.notif.kind.approval': 'Onay',
    'eksikD.notif.kind.review': 'Gözden geçirme',
    'eksikD.notif.kind.discussion': 'Yorum',
    'eksikD.notif.kind.proposal': 'Öneri',
    // U40: yardım
    'eksikD.help.go': 'Oraya git',
    'eksikD.help.goAria': 'Oraya git: {place}',
    'eksikD.help.status.title': 'Doküman onayı durumları',
    'eksikD.help.status.draft': 'Doküman hazırlanıyor. Henüz onaya gönderilmedi.',
    'eksikD.help.status.review': 'Gözden geçirme sürüyor. Katılımcılar görüşlerini iletebilir.',
    'eksikD.help.status.review_comments': 'Henüz sonuçlandırılmamış görüşler var.',
    'eksikD.help.status.review_closed': 'Görüş bildirme süresi doldu.',
    'eksikD.help.status.reviewed': 'Gözden geçirme aşaması tamamlandı.',
    'eksikD.help.status.control': 'Kontrol edenler dokümanı inceliyor.',
    'eksikD.help.status.control_comments': 'Henüz sonuçlandırılmamış kontrol yorumları var.',
    'eksikD.help.status.control_closed': 'Kontrol için ayrılan süre doldu.',
    'eksikD.help.status.checked': 'Kontrol aşaması tamamlandı.',
    'eksikD.help.status.preparing': 'Doküman onaya gönderilmek üzere hazırlanıyor.',
    'eksikD.help.status.approval':
      'Doküman onaya gönderildi. Turda “{open}” görünür. Bir onaylayan “{changes}” kararını verdiyse düzeltmelerden sonra yeniden değerlendirme istenir.',
    'eksikD.help.status.approved':
      'Tüm onaylayanlar onay verdi. Doküman ve maddeleri kilitlidir. Değişiklik için doküman yeniden açılır.',
    'eksikD.help.status.publishing': 'Onaylanan doküman yayımlanıyor.',
    'eksikD.help.status.published': 'Doküman yayımlandı, yürürlükteki sürüm budur.',
    'eksikD.help.status.obsolete': 'Doküman artık kullanılmıyor. Geçmişte saklanır.',
    'eksikD.help.status.archive':
      'Proje “{archive}” durumundayken dokümanlar salt okunur. Onay durumları korunur.',
    // U34: içe aktarma merkezi
    'eksikD.imp.accepted': 'Kabul edilen biçimler',
    'eksikD.imp.noPerm': 'Bu yol için “{perm}” izni gerekir. Proje Yürütücünüzden isteyin.',
    'eksikD.imp.perm.addRequirement': 'Gereksinim ekleme',
    'eksikD.imp.perm.write': 'Yazma / düzenleme',
    'eksikD.imp.perm.doors': 'Müşteri dokümanından madde çıkarma (ya da Proje Yürütücüsü)',
    'eksikD.imp.guide': 'Hangi yol?',
    'eksikD.imp.guide.customerDoc': 'Müşteriden gelen PDF veya Word dosyası',
    'eksikD.imp.guide.requirementSheet': 'Gereksinim listesi olan Excel ya da CSV',
    'eksikD.imp.guide.viewUpdate': 'Buradan dışa aktarıp düzenlediğiniz Excel',
    'eksikD.imp.guide.traceability': 'ReqIF dosyası ya da izlenebilirlik matrisi Excel’i',
    'eksikD.imp.guide.roundTrip': 'Dışa aktarıp Word’de düzenlediğiniz dosya',
    'eksikD.imp.guide.doors': 'Klasik DOORS’tan gelen dışa aktarım',
    // U33: ReqIF / izlenebilirlik içe aktarma hemen yazar
    'eksikD.imp.traceWarn':
      'Önizleme yoktur, dosya hemen yazılır. ReqIF’te silinmiş işaretli nesnelerin gereksinim numaraları emekliye ayrılır.',
    'eksikD.timp.writesNow': 'İçe aktarma önizlemesizdir: dosya düğmeye basınca hemen yazılır.',
    'eksikD.timp.retire':
      'ReqIF dosyasında silinmiş olarak işaretli nesnelerin gereksinim numaraları emekliye ayrılır ve bir daha kullanılmaz. Kodu aynı olan gereksinimler güncellenir.',
    'eksikD.timp.agree':
      'Dosyanın hemen yazılacağını ve gereksinim numaralarının emekliye ayrılabileceğini anladım.',
  },
  en: {
    'app.loading': 'Loading…',
    'eksikD.loading.approval': 'Loading approval information…',
    'eksikD.loading.campaigns': 'Loading reviews…',
    'eksikD.loading.campaign': 'Loading review…',
    'eksikD.loading.record': 'Loading review record…',
    'eksikD.loading.changes': 'Loading changes…',
    'eksikD.loading.preview': 'Preparing preview…',
    'eksikD.loading.diff': 'Loading differences…',
    'eksikD.loading.item': 'Loading item…',
    'eksikD.loading.notifications': 'Loading notifications…',
    'eksikD.loading.prefs': 'Loading notification preferences…',
    'eksikD.loading.doors': 'Loading DOORS settings…',
    'eksikD.ap.noRecipients':
      'No other member of this project can approve it; add members to the project first.',
    'eksikD.ap.sentNobody':
      'The record was sent for approval but nobody was notified: no other member can approve it. Add members to the project.',
    'eksikD.fourEyes':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'ap.info.author':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'err.FOUR_EYES':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'apm.bulk.blockedRow':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'apm.bulk.blocked':
      'Records you wrote or last changed: {n}. Someone else must approve them, so they will be skipped.',
    'apm.fourEyes.lock': 'You cannot approve your own record',
    'eksikD.approve.checking': 'Checking which items you can approve…',
    'eksikD.approve.noneOpen':
      'This document has no open items to approve: all are approved or locked.',
    'eksikD.approve.openCount': '{n} item(s) in the document are waiting for approval.',
    'eksikD.approve.eligible': 'Your approval vote goes to {n} of {total} open item(s).',
    'eksikD.approve.own': 'Items you wrote or last changed: {n}. Someone else must approve them.',
    'eksikD.approve.noneEligible':
      'There are no items you can approve. Add another person to the document approver list.',
    'eksikD.approve.why': 'Why can I not approve?',
    'eksikD.approve.why.closed': 'Approved or locked items are not approved again.',
    'eksikD.approve.why.list':
      'If the document has an approver list, only the people on it approve.',
    'eksikD.approve.why.gate':
      'If the project requires a review or quality check, items that do not meet it are skipped.',
    'eksikD.gate.approveOff':
      'Approval is off for now: it opens once the review requirement above is met.',
    'eksikD.retry': 'Try again',
    'eksikD.err.load': 'The list could not be loaded.',
    'eksikD.err.campaigns': 'Reviews could not be loaded.',
    'eksikD.err.notifications': 'Notifications could not be loaded.',
    'eksikD.err.timeout': 'The server did not answer in time. Try again shortly.',
    'eksikD.err.forbidden':
      'You do not have permission to see or do this. Contact your project manager.',
    'eksikD.err.notFound': 'The record could not be found; it may have been deleted or moved.',
    'eksikD.err.conflict': 'The record changed in the meantime. Refresh the page and try again.',
    'eksikD.err.server':
      'Something unexpected went wrong on the server. Try again shortly; if it persists, send the error code to support.',
    'eksikD.err.generic':
      'The operation could not be completed. Try again; if it persists, send the error code to support.',
    'eksikD.empty.filter': 'No reviews match this filter.',
    'eksikD.filter.clear': 'Clear filter',
    'eksikD.items.add': 'Add items',
    'eksikD.notif.noUnread': 'You have no unread notifications.',
    'eksikD.notif.showAll': 'Show all notifications',
    'eksikD.audit.createFirst': 'Create the first audit package',
    'eksikD.audit.leadCreates': 'The project manager creates audit packages.',
    'eksikD.notif.kind.approval': 'Approval',
    'eksikD.notif.kind.review': 'Review',
    'eksikD.notif.kind.discussion': 'Comment',
    'eksikD.notif.kind.proposal': 'Proposal',
    'eksikD.help.go': 'Go there',
    'eksikD.help.goAria': 'Go there: {place}',
    'eksikD.help.status.title': 'Document approval states',
    'eksikD.help.status.draft': 'The document has not yet been sent for approval.',
    'eksikD.help.status.review': 'Reviewers can comment on the document.',
    'eksikD.help.status.review_comments': 'Some review comments are still unresolved.',
    'eksikD.help.status.review_closed': 'The review period has ended.',
    'eksikD.help.status.reviewed': 'The review is complete.',
    'eksikD.help.status.control': 'Checkers are examining the document.',
    'eksikD.help.status.control_comments': 'Some control comments are still unresolved.',
    'eksikD.help.status.control_closed': 'The control period has ended.',
    'eksikD.help.status.checked': 'The control stage is complete.',
    'eksikD.help.status.preparing': 'The document is being prepared for submission.',
    'eksikD.help.status.approval':
      'The document was sent for approval. The round shows “{open}”. If an approver chose “{changes}”, request another review after making the changes.',
    'eksikD.help.status.approved':
      'All approvers have approved. Reopen the document to edit it or its locked items.',
    'eksikD.help.status.publishing': 'The approved document is being published.',
    'eksikD.help.status.published': 'The document is published. This is the version in effect.',
    'eksikD.help.status.obsolete': 'The document is no longer in use. It remains in the history.',
    'eksikD.help.status.archive':
      'When a project is marked “{archive}”, its documents are read-only and keep their approval states.',
    'eksikD.imp.accepted': 'Accepted formats',
    'eksikD.imp.noPerm': 'This way needs the “{perm}” permission. Ask your project manager.',
    'eksikD.imp.perm.addRequirement': 'Add requirement',
    'eksikD.imp.perm.write': 'Write / edit',
    'eksikD.imp.perm.doors': 'Extract items from customer documents (or project manager)',
    'eksikD.imp.guide': 'Which way?',
    'eksikD.imp.guide.customerDoc': 'A PDF or Word document from the customer',
    'eksikD.imp.guide.requirementSheet': 'An Excel or CSV file with a requirement list',
    'eksikD.imp.guide.viewUpdate': 'An Excel file you exported from here and edited',
    'eksikD.imp.guide.traceability': 'A ReqIF file or a traceability matrix Excel file',
    'eksikD.imp.guide.roundTrip': 'A document you took from here and edited in Word',
    'eksikD.imp.guide.doors': 'An export from classic DOORS',
    'eksikD.imp.traceWarn':
      'There is no preview; the file is written at once. Requirement numbers of objects marked deleted in ReqIF are retired.',
    'eksikD.timp.writesNow':
      'This import has no preview: the file is written as soon as you press the button.',
    'eksikD.timp.retire':
      'Requirement numbers of objects marked deleted in the ReqIF file are retired and never reused. Requirements with the same code are updated.',
    'eksikD.timp.agree':
      'I understand that the file is written at once and that requirement numbers may be retired.',
  },
}
