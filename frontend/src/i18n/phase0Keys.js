// ============================================================================
//  phase0Keys.js — Faz 0 ("Doğru temel") anahtarları: oy onayı, hata kodu
//  mesajları, sabit değer etiketleri (durum/öncelik/tip/bağ türü), proje bazlı
//  roller, üyelik, dosya seçici, çevrimdışı çıkarım önerileri.
//  translations.js sonunda STRINGS'e birleştirilir; TR/EN eşitliği testle korunur.
// ============================================================================
export const PHASE0_STRINGS = {
  tr: {
    // --- Oy: onay / ret / geri çekme için zorunlu onay adımı ---------------
    'vote.approve.title': 'Onay oyu ver',
    'vote.approve.confirm': 'Onay oyu ver',
    'vote.approve.meaning':
      'Bu kayıt için onay oyu veriyorsunuz. Oyunuz adınızla kayıt altına alınır; tüm yetkili üyeler onayladığında kayıt Onaylı olur ve kilitlenir. Oyunuzu sonradan geri çekebilirsiniz.',
    'vote.reject.title': 'Ret oyu ver',
    'vote.reject.confirm': 'Ret oyu ver',
    'vote.reject.meaning':
      'Bu kayıt için ret oyu veriyorsunuz. Ret oyu onayı engeller: kayıt, ret geri çekilene kadar onaylanamaz. Gerekçe zorunludur ve kayda yazılır.',
    'vote.rejectDef.title': 'Test tanımını reddet',
    'vote.rejectDef.confirm': 'Tanımı reddet',
    'vote.rejectDef.meaning':
      'Bu testin TANIMI reddedilecek ve düzeltme için kilidi açılacak. Test sonucunu (Geçti/Kaldı) etkilemez. Gerekçe zorunludur ve kayda yazılır.',
    'vote.withdraw.title': 'Oyu geri çek',
    'vote.withdraw.confirm': 'Oyu geri çek',
    'vote.withdraw.meaning':
      'Bu kayıt için daha önce verdiğiniz oyu geri çekiyorsunuz. Oyunuz bekleyen duruma döner ve kayıt yeniden oyunuzu bekler.',
    'vote.commentLabel': 'Gerekçe',
    'vote.commentPlaceholder': 'Neden reddettiğinizi kısaca yazın…',
    'vote.commentRequired': 'Ret için gerekçe yazmalısınız.',

    // --- Sabit değer etiketleri (depolanan değer değişmez) -----------------
    'val.status.Draft': 'Taslak',
    'val.status.In Review': 'Onay bekliyor',
    'val.status.Approved': 'Onaylandı',
    'val.status.Rejected': 'Reddedildi',
    'val.approval.Pending': 'Onay bekliyor',
    'val.approval.Approved': 'Onaylandı',
    'val.approval.Rejected': 'Reddedildi',
    'val.approval.In Review': 'Gözden geçirmede',
    'val.approval.Draft': 'Taslak',
    'val.priority.High': 'Yüksek',
    'val.priority.Medium': 'Orta',
    'val.priority.Low': 'Düşük',
    'val.type.Requirement': 'Gereksinim',
    'val.type.Test': 'Test',
    'val.type.Glossary Term': 'Sözlük terimi',
    'val.link.Satisfies': 'Karşılar',
    'val.link.Verifies': 'Doğrular',
    'val.link.Assigned To': 'Terim kullanımı',
    'dal.title': 'DO-178C tasarım güvence seviyesi (DAL)',

    // --- Roller (proje bazlı) ---------------------------------------------
    'role.pm': 'Proje Yürütücüsü',
    'role.pm.desc': 'Proje açar, projeye kişi ekler.',
    'role.system_engineer': 'Sistem Mühendisi',
    'role.developer': 'Geliştirici',
    'role.admin': 'Admin',
    'role.yonetici': 'Yönetici',
    'topbar.projects': 'Projeler',
    'topbar.projectsTitle': 'Proje seçimine dön',
    'topbar.roleInProject': 'Bu projedeki rolünüz',

    // --- Proje seçimi / yeni proje ---------------------------------------
    'proj.myRole': 'Rolünüz',
    'proj.prefixRequired': 'Kod öneki zorunludur.',
    'proj.prefixWarn':
      'Önek her gereksinim, test ve sözlük kodunun parçası olur ve kimlikler değişmez; önek sonradan yalnızca proje ayarlarından, bilinçli olarak değiştirilebilir. Lütfen şimdi doğru girin.',
    'proj.prefixSuggested': 'Proje adından önerildi: {value}',
    'proj.prefixPh': 'Örn: PRJ-01',
    'proj.details': 'Kayıt numaraları (isteğe bağlı)',
    'proj.createDenied': 'Yeni proje açma yetkiniz yok.',
    'proj.emptyNoCreate':
      'Henüz bir projeye atanmadınız. Bir Proje Yürütücüsünün sizi projeye eklemesini isteyin.',

    // --- Üyelik (proje bazlı roller) --------------------------------------
    'member.addRole': 'Rol',
    'member.pickRole': 'Rol seçin',
    'member.changeRole': 'Rolü değiştir',
    'member.roleChanged': '{name} için rol güncellendi.',
    'member.inactive': 'pasif',
    'member.rolesLoadError': 'Roller yüklenemedi.',

    // --- Hata kodu mesajları ----------------------------------------------
    'err.LOCKED_DESCENDANT':
      'Bu kaydın altında onaylı ve kilitli bir kayıt var; önce kilidi açılmalıdır.',
    'err.HAS_CHILDREN': 'Bu kaydın alt kayıtları var; önce alt kayıtları taşıyın veya silin.',
    'err.HIERARCHY_CYCLE': 'Bu taşıma hiyerarşide döngü oluşturur.',
    'err.INVALID_PARENT_TYPE': 'Seçilen üst kaydın seviyesi bu kayıt için geçerli değil.',
    'err.REPARENT_INVALID': 'Seçilen üst kayıt, alt kayıtların seviyesine uygun değil.',
    'err.INVALID_CHILD_POLICY': 'Alt kayıtlar için geçersiz bir işlem seçildi.',
    'err.PRIMARY_LINK_REQUIRED':
      'Bu bağlantı, kaydın ağaçtaki tek üstünü belirlediği için kaldırılamaz. Önce kaydı başka bir üstün altına taşıyın.',
    'err.DANGLING_RELATION': 'Bağlı kayıt bulunamadı; bağlantı geçersiz.',
    'err.PARENT_MISSING': 'Üst kayıt bulunamadı.',
    'err.MAX_DEPTH': 'Hiyerarşi için izin verilen en büyük derinliğe ulaşıldı.',
    'err.NO_LINKS_CREATED':
      'Hiçbir bağlantı oluşturulamadı; seçimleri ve bağlantı kurallarını kontrol edin.',
    'err.VERSION_CONFLICT':
      'Kayıt siz düzenlerken başka biri tarafından değiştirildi. Güncel sürümü yükleyip yeniden deneyin.',
    'err.DUPLICATE_IDENTIFIER': 'Bu kimlik (kod) zaten kullanılıyor.',
    'err.DUPLICATE_SIBLING_NAME': 'Aynı üstün altında bu adda bir kayıt zaten var.',
    'err.DUPLICATE_PART_NO': 'Bu parça numarası zaten kullanılıyor.',
    'err.MISSING_PART_NO': 'Parça numarası eksik.',
    'err.BLOCK_MISMATCH': 'Parça numarası, kaydın dal bloğuyla uyuşmuyor.',
    'err.EMPTY_OBJECT': 'Değiştirilecek bir bilgi gönderilmedi.',
    'err.INVALID_PAGINATION': 'Geçersiz sayfalama değeri.',
    'err.TEST_RUN_IMMUTABLE': 'Test koşumları kayıt altındadır ve değiştirilemez.',
    'err.VERDICT_REQUIRES_RUN': 'Test sonucu yalnızca bir test koşumuyla verilir.',
    'err.FOUR_EYES':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'err.SIGNATURE_REQUIRED': 'Bu oy için elektronik imza (parola) gerekir.',
    'err.SIGNATURE_INVALID': 'İmza doğrulanamadı; parolanızı kontrol edin.',
    'err.SIGNATURE_UNAVAILABLE': 'Bu hesap için elektronik imza kullanılamıyor.',
    'err.PURGE_EVIDENCE_REQUIRED': 'Bu işlem için kanıt gerekçesi gerekir.',
    'err.PERMISSION_DENIED': 'Bu işlem için yetkiniz yok.',
    'err.PROJECT_ACCESS_DENIED': 'Bu projeye erişiminiz yok.',
    'err.PROJECT_LEAD_REQUIRED': 'Bu işlemi yalnızca Proje Yürütücüsü yapabilir.',
    'err.CREATE_PROJECT_DENIED': 'Yeni proje açma yetkiniz yok.',
    'err.CODE_PREFIX_REQUIRED':
      'Kod öneki zorunludur. Kimlikler değişmez olduğundan önek proje açılırken onaylanmalıdır.',
    'err.LAST_PROJECT_LEAD':
      'Projenin son Proje Yürütücüsü çıkarılamaz veya rolü değiştirilemez. Önce başka bir üyeyi Proje Yürütücüsü yapın.',
    'err.INVALID_PROJECT_ROLE': 'Seçilen rol geçerli değil.',
    'err.ADMIN_CREATE_PROJECT_FORBIDDEN':
      'Admin rolü proje açamaz. Bu rol yalnızca yönetim konsolunu kullanabilir.',
    'err.SYSTEM_ROLE_DEACTIVATION_DENIED': 'PM ve Admin rolleri pasifleştirilemez.',
    'err.SYSTEM_ROLE_DELETION_DENIED': 'Hazır roller silinmez, devre dışı bırakılabilir.',
    'err.ROLE_IN_USE': 'Rol kullanıldığı sürece silinemez. Önce rol atamalarını değiştirin.',
    'err.PROJECT_MEMBER_INELIGIBLE':
      'Devre dışı hesaplar ve Admin rolündeki kişiler projeye eklenemez.',
    'err.PROJECT_LEAD_INELIGIBLE':
      'Devre dışı hesaplar ve Admin rolündeki kişiler Proje Yürütücüsü olamaz.',
    'err.ROLE_REQUIRED': 'Bir rol seçmelisiniz.',
    'err.SESSION_REVOKED': 'Oturumunuz sonlandırıldı. Lütfen yeniden giriş yapın.',
    'err.PASSWORD_CHANGE_REQUIRED': 'Devam etmeden önce parolanızı değiştirmelisiniz.',
    'err.PASSWORD_UNCHANGED': 'Yeni parola eskisiyle aynı olamaz.',
    'err.CURRENT_PASSWORD_INVALID': 'Mevcut parola yanlış.',
    'err.DIRECTORY_FIELDS_MANAGED':
      'Kurumsal hesabın parolasını dizin hizmeti yönetir. Rolü bu pencereden değiştirebilirsiniz.',
    'err.SELF_DEACTIVATION_DENIED': 'Kendi hesabınızı devre dışı bırakamazsınız.',
    'err.SELF_DELETION_DENIED': 'Kendi hesabınızı silemezsiniz.',
    'err.ADMIN_DELETION_DENIED': 'Admin hesabı silinemez.',
    'err.SELF_PASSWORD_VERIFICATION_REQUIRED':
      'Parolanızı Hesabım bölümünden mevcut parolanızı doğrulayarak değiştirin.',
    'err.REGISTRATION_DISABLED': 'Kayıt devre dışı bırakıldı.',
    'err.ACCOUNT_CHANGED': 'Hesap değişti. Yeniden giriş yapın.',
    'err.DIRECTORY_ACCOUNT': 'Kurumsal hesabın parolası dizin üzerinden değiştirilmelidir.',
    'err.LDAP_SETTINGS_UNREADABLE':
      'Kayıtlı dizin ayarları okunamadı; yönetici ayarları yeniden girmelidir.',
    'err.INVALID_FILE_TYPE': 'Bu dosya türü desteklenmiyor.',
    'err.INVALID_FORMAT': 'Dosya biçimi geçersiz veya okunamadı.',
    'err.LIMIT_FILE_SIZE': 'Dosya izin verilen boyutu aşıyor.',
    'err.EXTRACT_LIMIT': 'Dosyadan çıkarılabilecek en büyük madde sayısı aşıldı.',
    'err.CITATIONS_EXPOSED': 'Bu kayıt, erişiminiz olmayan kayıtlara atıf içeriyor.',
    'err.SNAPSHOT_RESTORE_FAILED': 'Baseline geri yüklenemedi; hiçbir değişiklik uygulanmadı.',
    'err.REQUIREMENT_CLEARANCE_DENIED': 'Gereksinim için geçerli bir gizlilik derecesi seçin.',
    'err.SOURCE_CLEARANCE_REQUIRED':
      'Gereksinimin gizlilik derecesi kaynak dosyanın seviyesinden düşük olamaz.',
    'err.APPROVAL_MEMBERSHIP_REQUIRED': 'Yorum eklemek için önce onay listesinde olmalısınız.',
    'err.APPROVAL_INVITEE_INELIGIBLE': 'Bu kullanıcının bu bileşende onay yetkisi yok.',
    'err.BUILTIN_ATTRIBUTE_DELETE_DENIED': 'Yerleşik öznitelikler silinemez.',
    'err.INVALID_JSON': 'Geçersiz JSON gövdesi.',
    'err.REQUEST_BODY_TOO_LARGE': 'İstek gövdesi çok büyük.',
    'err.IMMUTABLE_TEXT_ID': 'text_id değiştirilemez.',
    'err.EVIDENCE_DOCUMENT_NOT_FOUND': 'Kanıt dosyası bulunamadı.',
    'err.SERVER_ERROR': 'Beklenmeyen bir sunucu hatası oluştu. Biraz sonra yeniden deneyin.',
    'err.NETWORK_ERROR': 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.',
    'err.PDF_LIB_FAILED':
      'PDF okuma bileşeni yüklenemedi. Dosyanın metnini kopyalayıp aşağıdaki alana yapıştırın ya da .txt / .md dosyası kullanın.',
    'err.FILE_READ_FAILED': 'Dosya okunamadı.',
    'err.NO_ACTIVE_PROJECT': 'Etkin proje yok.',
    'err.ROLE_NOT_HELD': 'Bu kişide seçilen rol yok. Rolü Admin verir.',
    'err.ROLE_USED_IN_PROJECTS': 'Bu rol kişinin projelerinde kullanılıyor.',
    'err.ROLE_CLOSE_CONFIRM': 'Bu rol kullanılıyor. Kapatmak için onay gerekir.',
    'err.ROLE_GRANT_REQUIRED':
      'Kişide başka rol kalmıyor. Yeni proje açma yetkisini verin ya da başka bir rol seçin.',
    'err.ADMIN_ROLE_EXCLUSIVE': 'Admin rolü başka rolle birlikte verilemez.',
    'err.LEGACY_ROLE': 'Bu eski rol yeni kişilere verilmiyor.',
    'err.ASSIGNEE_CANNOT_EDIT':
      'Seçtiğiniz kişi bu maddeye atanamaz. Projedeki rolü bu maddeyi yalnız okumaya izin veriyor.',
    'err.EXPORT_TOO_LARGE': 'Dışa aktarılacak kayıt çok fazla. Süzgeci daraltıp yeniden deneyin.',
    'view.loadError': 'Görünümler yüklenemedi.',

    // --- Yapay zekâ kapalı (normal durum) ---------------------------------
    'doc.ai.disabledNote': 'AI yardımcısı bu kurulumda kapalı; kural tabanlı çıkarım kullanılacak.',

    // --- Dosya seçici ------------------------------------------------------
    'file.choose': 'Dosya seç',
    'file.chooseMany': 'Dosya seç',
    'file.none': 'Dosya seçilmedi',
    'file.many': '{n} dosya seçildi',
    'file.corrupt.word':
      "{name} açılamadı. Dosya bozuk olabilir. Word'de açıp yeniden kaydedin veya başka bir kopya seçin.",
    'file.corrupt.excel':
      "{name} açılamadı. Dosya bozuk olabilir. Excel'de açıp yeniden kaydedin veya başka bir kopya seçin.",
    'file.corrupt.other': '{name} açılamadı. Dosya bozuk olabilir. Başka bir kopya seçin.',
    'file.corrupt.stored':
      '{name} kütüphaneye kaydedildi ama içeriği okunamadı. Dosya bozuk olabilir.',
    'file.details': 'Ayrıntı',
    'file.rejected.link':
      'Kaydedilmedi. Excel hücrelerinde web ve e-posta bağlantısı kullanılamaz: {cells}. Hücreye sağ tıklayıp bağlantıyı kaldırın, yazı hücrede kalır. Sonra yeniden kaydedin.',
    'file.rejected.formula':
      'Kaydedilmedi. Bu formül kullanılamaz: {cells}. Formülü silin ya da sonucunu yazın, sonra yeniden kaydedin.',
    'file.rejected.more': ' ve {n} hücre daha',

    // --- Çevrimdışı belge çıkarımı önerileri ------------------------------
    'doc.rec.none':
      'Dokümanda “olmalıdır / zorunludur / shall” gibi zorunluluk dili taşıyan net bir gereksinim cümlesi bulunamadı. Cümleleri DO-178C shall diliyle yeniden yazmanız önerilir.',
    'doc.rec.measurable':
      'Gereksinimlerin yalnızca %{pct}’i ölçülebilir bir kriter içeriyor. Süre, eşik veya yüzde gibi sayısal değerler ekleyin (ör. “200 ms içinde”).',
    'doc.rec.vague':
      '{n} gereksinimde muğlak ifade (ör. “hızlı”, “kullanıcı dostu”) tespit edildi. Bunlar test edilebilir değildir; netleştirilmelidir.',
    'doc.rec.weak':
      '{n} gereksinim “test edilemez” olarak işaretlendi. İçe aktarmadan önce gözden geçirin.',
    'doc.rec.ok':
      'Doküman genel olarak iyi yapılandırılmış; çıkarılan gereksinimler içe aktarmaya hazır.',

    // --- Değişiklik geçmişi: ham eylem kodu yerine okunur ad ---------------
    'audit.action.CREATE': 'Oluşturuldu',
    'audit.action.UPDATE': 'Güncellendi',
    'audit.action.LINK': 'Bağlantı kuruldu',
    'audit.action.DELETE': 'Silindi',
    'audit.action.UNLINK': 'Bağlantı kaldırıldı',
    'audit.action.ATTRIBUTE_DELETE': 'Öznitelik silindi',
    'audit.action.ROLE_DELETE': 'Rol silindi',
    'audit.action.FIELD_DELETE': 'Konu alanı silindi',
    'audit.action.PERSONNEL_DELETE': 'Kişi silindi',
    'audit.action.SNAPSHOT_DELETE': 'Baseline silindi',
    'audit.action.UNLOCK': 'Kilit açıldı',
    'audit.action.SUSPECT_CLEAR': 'Şüpheli işareti temizlendi',
    'audit.action.SNAPSHOT_CREATE': 'Baseline alındı',
    'audit.action.SNAPSHOT_UPDATE': 'Baseline güncellendi',
    'audit.action.SNAPSHOT_RESTORE': 'Baseline geri yüklendi',
    'audit.action.SNAPSHOT_RESTORE_FAILED': 'Geri yükleme başarısız',
    'audit.action.BASELINE_CREATE': 'Kilitli baseline alındı',
    'audit.action.BASELINE_UPDATE': 'Baseline bilgisi değişti',
    'audit.action.APPROVAL_VOTE': 'Onay oyu',
    'audit.action.APPROVAL_REJECT_VOTE': 'Ret oyu',
    'audit.action.APPROVAL_CHANGES_VOTE': 'Düzenleme isteği',
    'audit.action.APPROVAL_REQUEST': 'Onaya gönderildi',
    'audit.action.APPROVAL_INVITE': 'Onaya davet',
    'audit.action.APPROVAL_WITHDRAW': 'Oy geri çekildi',
    'audit.action.APPROVAL_COMMENT': 'Oy yorumu',
    'audit.action.APPROVAL_RESET': 'Onay sıfırlandı',
    'audit.action.TEST_REJECT': 'Test tanımı reddedildi',
    'audit.action.MOVE': 'Taşındı',
    'audit.action.MERGE': 'Birleştirildi',
    'audit.action.SPLIT': 'Bölündü',
    'audit.action.RENAME': 'Yeniden adlandırıldı',
    'audit.action.IMPORT': 'İçe aktarıldı',
    'audit.action.RESTORE': 'Çöp kutusundan geri yüklendi',
    'audit.action.PURGE': 'Kalıcı silindi',
    'audit.action.ASSIGN': 'Atandı',
    'audit.action.AUTO_STATUS': 'Otomatik durum',
    'audit.action.PARTNO_ASSIGN': 'Parça no atandı',
    'audit.action.PARTNO_CHANGE': 'Parça no değişti',
    'audit.action.COMMENT_CREATE': 'Yorum eklendi',
    'audit.action.COMMENT_DELETE': 'Yorum silindi',
    'audit.action.DOCUMENT_UPLOAD': 'Dosya yüklendi',
    'audit.action.DOCUMENT_UPDATE': 'Doküman güncellendi',
    'audit.action.MEMBER_ADD': 'Üye eklendi',
    'audit.action.MEMBER_REMOVE': 'Üye çıkarıldı',
    'audit.action.MEMBER_ROLE_CHANGE': 'Üye rolü değişti',
    'audit.action.PROJECT_CREATE': 'Proje oluşturuldu',
    'audit.action.SEED': 'Başlangıç verisi',
    'audit.action.RESET': 'Sıfırlandı',
    'navmgr.groupLabel': 'Grup',
    'attr.builtin.priority': 'Öncelik',
    'attr.builtin.dal_level': 'DAL seviyesi',
  },
  en: {
    'vote.approve.title': 'Cast approval vote',
    'vote.approve.confirm': 'Approve',
    'vote.approve.meaning':
      'You are casting an approval vote for this record. Your vote is recorded under your name; once every authorized member has approved, the record becomes Approved and is locked. You can withdraw your vote later.',
    'vote.reject.title': 'Cast rejection vote',
    'vote.reject.confirm': 'Reject',
    'vote.reject.meaning':
      'You are casting a rejection vote for this record. A rejection blocks approval: the record cannot be approved until the rejection is withdrawn. A reason is required and is recorded.',
    'vote.rejectDef.title': 'Reject test definition',
    'vote.rejectDef.confirm': 'Reject definition',
    'vote.rejectDef.meaning':
      'The DEFINITION of this test will be rejected and unlocked for correction. It does not affect the test result (Passed/Failed). A reason is required and is recorded.',
    'vote.withdraw.title': 'Withdraw vote',
    'vote.withdraw.confirm': 'Withdraw vote',
    'vote.withdraw.meaning':
      'You are withdrawing the vote you cast earlier for this record. Your vote returns to pending and the record waits for your vote again.',
    'vote.commentLabel': 'Reason',
    'vote.commentPlaceholder': 'Briefly state why you are rejecting…',
    'vote.commentRequired': 'You must give a reason for a rejection.',

    'val.status.Draft': 'Draft',
    'val.status.In Review': 'Pending approval',
    'val.status.Approved': 'Approved',
    'val.status.Rejected': 'Rejected',
    'val.approval.Pending': 'Pending approval',
    'val.approval.Approved': 'Approved',
    'val.approval.Rejected': 'Rejected',
    'val.approval.In Review': 'In review',
    'val.approval.Draft': 'Draft',
    'val.priority.High': 'High',
    'val.priority.Medium': 'Medium',
    'val.priority.Low': 'Low',
    'val.type.Requirement': 'Requirement',
    'val.type.Test': 'Test',
    'val.type.Glossary Term': 'Glossary term',
    'val.link.Satisfies': 'Satisfies',
    'val.link.Verifies': 'Verifies',
    'val.link.Assigned To': 'Uses term',
    'dal.title': 'DO-178C Design Assurance Level (DAL)',

    'role.pm': 'Project Manager',
    'role.pm.desc': 'Creates projects and adds people.',
    'role.system_engineer': 'System Engineer',
    'role.developer': 'Developer',
    'role.admin': 'Admin',
    'role.yonetici': 'Manager (all projects)',
    'topbar.projects': 'Projects',
    'topbar.projectsTitle': 'Back to project selection',
    'topbar.roleInProject': 'Your role in this project',

    'proj.myRole': 'Your role',
    'proj.prefixRequired': 'The code prefix is required.',
    'proj.prefixWarn':
      'The prefix becomes part of every requirement, test and glossary id, and ids never change; later it can only be changed deliberately from project settings. Please enter it correctly now.',
    'proj.prefixSuggested': 'Suggested from the project name: {value}',
    'proj.prefixPh': 'E.g.: PRJ-01',
    'proj.details': 'Record numbers (optional)',
    'proj.createDenied': 'You are not allowed to create projects.',
    'proj.emptyNoCreate':
      'You have not been assigned to a project yet. Ask a project manager to add you to one.',

    'member.addRole': 'Role',
    'member.pickRole': 'Select a role',
    'member.changeRole': 'Change role',
    'member.roleChanged': 'Role updated for {name}.',
    'member.inactive': 'inactive',
    'member.rolesLoadError': 'Could not load roles.',

    'err.LOCKED_DESCENDANT':
      'There is an approved, locked record beneath this one; it must be unlocked first.',
    'err.HAS_CHILDREN': 'This record has child records; move or delete them first.',
    'err.HIERARCHY_CYCLE': 'This move would create a cycle in the hierarchy.',
    'err.INVALID_PARENT_TYPE': 'The level of the selected parent is not valid for this record.',
    'err.REPARENT_INVALID': 'The selected parent does not fit the level of the child records.',
    'err.INVALID_CHILD_POLICY': 'An invalid action was chosen for the child records.',
    'err.PRIMARY_LINK_REQUIRED':
      'This link defines the record’s only parent in the tree, so it cannot be removed. Move the record under another parent first.',
    'err.DANGLING_RELATION': 'The linked record was not found; the link is invalid.',
    'err.PARENT_MISSING': 'The parent record was not found.',
    'err.MAX_DEPTH': 'The maximum allowed hierarchy depth has been reached.',
    'err.NO_LINKS_CREATED': 'No links could be created; check the selection and the link rules.',
    'err.VERSION_CONFLICT':
      'The record was changed by someone else while you were editing. Load the latest version and try again.',
    'err.DUPLICATE_IDENTIFIER': 'This identifier (code) is already in use.',
    'err.DUPLICATE_SIBLING_NAME': 'A record with this name already exists under the same parent.',
    'err.DUPLICATE_PART_NO': 'This part number is already in use.',
    'err.MISSING_PART_NO': 'The part number is missing.',
    'err.BLOCK_MISMATCH': 'The part number does not match the record’s branch block.',
    'err.EMPTY_OBJECT': 'No changes were submitted.',
    'err.INVALID_PAGINATION': 'Invalid pagination value.',
    'err.TEST_RUN_IMMUTABLE': 'Test runs are on record and cannot be changed.',
    'err.VERDICT_REQUIRES_RUN': 'A test result can only be given by a test run.',
    'err.FOUR_EYES':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'err.SIGNATURE_REQUIRED': 'An electronic signature (password) is required for this vote.',
    'err.SIGNATURE_INVALID': 'The signature could not be verified; check your password.',
    'err.SIGNATURE_UNAVAILABLE': 'Electronic signatures are not available for this account.',
    'err.PURGE_EVIDENCE_REQUIRED': 'A justification for the evidence is required for this action.',
    'err.PERMISSION_DENIED': 'You are not authorized to perform this action.',
    'err.PROJECT_ACCESS_DENIED': 'You do not have access to this project.',
    'err.PROJECT_LEAD_REQUIRED': 'Only a project manager can perform this action.',
    'err.CREATE_PROJECT_DENIED': 'You are not allowed to create projects.',
    'err.CODE_PREFIX_REQUIRED':
      'The code prefix is required. Because ids never change, the prefix must be confirmed when the project is created.',
    'err.LAST_PROJECT_LEAD':
      'The last project manager cannot be removed or have their role changed. Make another member project manager first.',
    'err.INVALID_PROJECT_ROLE': 'The selected role is not valid.',
    'err.ADMIN_CREATE_PROJECT_FORBIDDEN':
      'The administrator role cannot create projects. It can only use the admin console.',
    'err.SYSTEM_ROLE_DEACTIVATION_DENIED': 'The PM and administrator roles cannot be deactivated.',
    'err.SYSTEM_ROLE_DELETION_DENIED': 'Built-in roles cannot be deleted. You can disable them.',
    'err.ROLE_IN_USE':
      'This role cannot be deleted while assigned. Change the role assignments first.',
    'err.PROJECT_MEMBER_INELIGIBLE':
      'Disabled accounts and people with the Admin role cannot be added to a project.',
    'err.PROJECT_LEAD_INELIGIBLE':
      'Disabled accounts and people with the Admin role cannot be project managers.',
    'err.ROLE_REQUIRED': 'You must select a role.',
    'err.SESSION_REVOKED': 'Your session was ended. Please sign in again.',
    'err.PASSWORD_CHANGE_REQUIRED': 'You must change your password before continuing.',
    'err.PASSWORD_UNCHANGED': 'The new password cannot be the same as the old one.',
    'err.CURRENT_PASSWORD_INVALID': 'The current password is wrong.',
    'err.DIRECTORY_FIELDS_MANAGED':
      'The directory manages this account’s password. You can change the roles here.',
    'err.SELF_DEACTIVATION_DENIED': 'You cannot deactivate your own account.',
    'err.SELF_DELETION_DENIED': 'You cannot delete your own account.',
    'err.ADMIN_DELETION_DENIED': 'An administrator account cannot be deleted.',
    'err.SELF_PASSWORD_VERIFICATION_REQUIRED':
      'Change your password in My account and verify your current password there.',
    'err.REGISTRATION_DISABLED': 'Registration is disabled.',
    'err.ACCOUNT_CHANGED': 'The account changed. Sign in again.',
    'err.DIRECTORY_ACCOUNT': 'A directory account’s password must be changed in the directory.',
    'err.LDAP_SETTINGS_UNREADABLE':
      'The saved directory settings could not be read; an administrator must re-enter them.',
    'err.INVALID_FILE_TYPE': 'This file type is not supported.',
    'err.INVALID_FORMAT': 'The file format is invalid or could not be read.',
    'err.LIMIT_FILE_SIZE': 'The file exceeds the allowed size.',
    'err.EXTRACT_LIMIT':
      'The maximum number of items that can be extracted from a document was exceeded.',
    'err.CITATIONS_EXPOSED': 'This record cites records you do not have access to.',
    'err.SNAPSHOT_RESTORE_FAILED': 'The baseline could not be restored; no changes were applied.',
    'err.REQUIREMENT_CLEARANCE_DENIED': 'Select a valid classification for the requirement.',
    'err.SOURCE_CLEARANCE_REQUIRED':
      'The requirement cannot have a lower classification than its source file.',
    'err.APPROVAL_MEMBERSHIP_REQUIRED': 'Join the approval list before adding a comment.',
    'err.APPROVAL_INVITEE_INELIGIBLE': 'This user cannot approve items in this component.',
    'err.BUILTIN_ATTRIBUTE_DELETE_DENIED': 'Built-in attributes cannot be deleted.',
    'err.INVALID_JSON': 'Invalid JSON request body.',
    'err.REQUEST_BODY_TOO_LARGE': 'The request body is too large.',
    'err.IMMUTABLE_TEXT_ID': 'The record’s text_id cannot be changed.',
    'err.EVIDENCE_DOCUMENT_NOT_FOUND': 'The evidence document was not found.',
    'err.SERVER_ERROR': 'An unexpected server error occurred. Please try again shortly.',
    'err.NETWORK_ERROR': 'The server could not be reached. Check your connection and try again.',
    'err.PDF_LIB_FAILED':
      'The PDF reader could not be loaded. Copy the document text into the field below, or use a .txt / .md file.',
    'err.FILE_READ_FAILED': 'The file could not be read.',
    'err.NO_ACTIVE_PROJECT': 'There is no active project.',
    'err.ROLE_NOT_HELD': 'This person does not have the selected role. An Admin assigns it.',
    'err.ROLE_USED_IN_PROJECTS': "This role is used in the person's projects.",
    'err.ROLE_CLOSE_CONFIRM': 'This role is in use. Confirm to disable it.',
    'err.ROLE_GRANT_REQUIRED':
      'No other role is left. Allow creating projects or choose another role.',
    'err.ADMIN_ROLE_EXCLUSIVE': 'The Admin role cannot be combined with other roles.',
    'err.LEGACY_ROLE': 'This older role is no longer assigned to people.',
    'err.ASSIGNEE_CANNOT_EDIT':
      'The person you selected cannot be assigned to this item. Their role in the project only allows reading it.',
    'err.EXPORT_TOO_LARGE':
      'There are too many records to export. Narrow the filter and try again.',
    'view.loadError': 'Views could not be loaded.',

    'doc.ai.disabledNote':
      'The AI assistant is turned off in this installation; rule-based extraction will be used.',

    'file.choose': 'Choose file',
    'file.chooseMany': 'Choose files',
    'file.none': 'No file chosen',
    'file.many': '{n} files chosen',
    'file.corrupt.word':
      '{name} could not be opened. The file may be damaged. Open it in Word and save it again, or choose another copy.',
    'file.corrupt.excel':
      '{name} could not be opened. The file may be damaged. Open it in Excel and save it again, or choose another copy.',
    'file.corrupt.other':
      '{name} could not be opened. The file may be damaged. Choose another copy.',
    'file.corrupt.stored':
      '{name} was saved to the library, but its content could not be read. The file may be damaged.',
    'file.details': 'Details',
    'file.rejected.link':
      'Not saved. Web and email links cannot be used in spreadsheet cells: {cells}. Right-click the cell and remove the link. The text stays in the cell. Then save again.',
    'file.rejected.formula':
      'Not saved. This formula cannot be used: {cells}. Delete it or type its result, then save again.',
    'file.rejected.more': ' and {n} more',

    'doc.rec.none':
      'No clear requirement sentence using obligation language such as “shall” was found in the document. Rewriting the sentences in DO-178C “shall” language is recommended.',
    'doc.rec.measurable':
      'Only {pct}% of the requirements contain a measurable criterion. Add numeric values such as time, threshold or percentage (e.g. “within 200 ms”).',
    'doc.rec.vague':
      '{n} requirement(s) contain vague wording (e.g. “fast”, “user friendly”). These are not testable and should be made precise.',
    'doc.rec.weak':
      '{n} requirement(s) were flagged as “not testable”. Review them before importing.',
    'doc.rec.ok':
      'The document is generally well structured; the extracted requirements are ready to import.',

    // --- Change history: readable action names instead of raw codes -------
    'audit.action.CREATE': 'Created',
    'audit.action.UPDATE': 'Updated',
    'audit.action.LINK': 'Link added',
    'audit.action.DELETE': 'Deleted',
    'audit.action.UNLINK': 'Link removed',
    'audit.action.ATTRIBUTE_DELETE': 'Attribute deleted',
    'audit.action.ROLE_DELETE': 'Role deleted',
    'audit.action.FIELD_DELETE': 'Subject area deleted',
    'audit.action.PERSONNEL_DELETE': 'Person deleted',
    'audit.action.SNAPSHOT_DELETE': 'Baseline deleted',
    'audit.action.UNLOCK': 'Unlocked',
    'audit.action.SUSPECT_CLEAR': 'Suspect flag cleared',
    'audit.action.SNAPSHOT_CREATE': 'Baseline taken',
    'audit.action.SNAPSHOT_UPDATE': 'Baseline updated',
    'audit.action.SNAPSHOT_RESTORE': 'Baseline restored',
    'audit.action.SNAPSHOT_RESTORE_FAILED': 'Restore failed',
    'audit.action.BASELINE_CREATE': 'Locked baseline taken',
    'audit.action.BASELINE_UPDATE': 'Baseline info changed',
    'audit.action.APPROVAL_VOTE': 'Approval vote',
    'audit.action.APPROVAL_REJECT_VOTE': 'Rejection vote',
    'audit.action.APPROVAL_CHANGES_VOTE': 'Change request',
    'audit.action.APPROVAL_REQUEST': 'Sent for approval',
    'audit.action.APPROVAL_INVITE': 'Invited to approve',
    'audit.action.APPROVAL_WITHDRAW': 'Vote withdrawn',
    'audit.action.APPROVAL_COMMENT': 'Vote comment',
    'audit.action.APPROVAL_RESET': 'Approval reset',
    'audit.action.TEST_REJECT': 'Test definition rejected',
    'audit.action.MOVE': 'Moved',
    'audit.action.MERGE': 'Merged',
    'audit.action.SPLIT': 'Split',
    'audit.action.RENAME': 'Renamed',
    'audit.action.IMPORT': 'Imported',
    'audit.action.RESTORE': 'Restored from trash',
    'audit.action.PURGE': 'Permanently deleted',
    'audit.action.ASSIGN': 'Assigned',
    'audit.action.AUTO_STATUS': 'Automatic status',
    'audit.action.PARTNO_ASSIGN': 'Part no assigned',
    'audit.action.PARTNO_CHANGE': 'Part no changed',
    'audit.action.COMMENT_CREATE': 'Comment added',
    'audit.action.COMMENT_DELETE': 'Comment deleted',
    'audit.action.DOCUMENT_UPLOAD': 'Document uploaded',
    'audit.action.DOCUMENT_UPDATE': 'Document updated',
    'audit.action.MEMBER_ADD': 'Member added',
    'audit.action.MEMBER_REMOVE': 'Member removed',
    'audit.action.MEMBER_ROLE_CHANGE': 'Member role changed',
    'audit.action.PROJECT_CREATE': 'Project created',
    'audit.action.SEED': 'Seed data',
    'audit.action.RESET': 'Reset',
    'navmgr.groupLabel': 'Group',
    'attr.builtin.priority': 'Priority',
    'attr.builtin.dal_level': 'DAL level',
  },
}
