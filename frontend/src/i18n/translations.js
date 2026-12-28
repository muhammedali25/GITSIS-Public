import { prepareUiHeadings } from '../utils/uiHeading.js'
import { UX262_A, UX262_B, UX262_C, UX262_D, UX262_E, UX262_F } from './ux262.js'
import { RUN_MOTION_KEYS } from './runMotionKeys.js'
import { OVERVIEW_RELATIONS_STRINGS } from './overviewRelationsKeys.js'
import { OVERVIEW_INSIGHTS_STRINGS } from './overviewInsightsKeys.js'
import { OVERVIEW_CONTROLS_STRINGS } from './overviewControlsKeys.js'
import { OVERVIEW_50_STRINGS } from './overview50Keys.js'
import { OVERVIEW_WORKSPACE_STRINGS } from './overviewWorkspaceKeys.js'
import { VERIFICATION_ACTIVITY_STRINGS } from './verificationActivityKeys.js'
import { TEST_RESULT_IMPORT_STRINGS } from './testResultImportKeys.js'
import { qualityCandidateKeys } from './qualityCandidateKeys.js'
import { localAiWorkflowKeys } from './localAiWorkflowKeys.js'
import { reportRetentionKeys } from './reportRetentionKeys.js'
import { WHAT_IF_STRINGS } from './whatIfKeys.js'
import { MATRIX_STRINGS } from './matrixKeys.js'
import { TRACE_VISUAL_STRINGS } from './traceVisualKeys.js'
import { DOC_PAGE_STRINGS } from './docPageKeys.js'
import { LINK_MATRIX_PAGE_STRINGS } from './linkMatrixPageKeys.js'
import { DOC_TYPE_STRINGS } from './docTypeKeys.js'
// ============================================================================
//  translations.js  —  TR / EN çeviri sözlüğü.
//  t(key, vars) ile kullanılır; {x} yer tutucuları vars ile değiştirilir.
//  Yeni dize eklerken her iki dile de eklenmelidir; eksikse TR'ye düşülür.
// ============================================================================
import { UX_STRINGS } from './uxKeys.js'
import { FLOW_STRINGS } from './flowKeys.js'
import { PANEL_STRINGS } from './panelKeys.js'
import { COMPONENT_TREE_ERROR_STRINGS } from './componentTreeErrorKeys.js'
import { BASELINE_DOCUMENT_HIERARCHY_ERROR_STRINGS } from './baselineDocumentHierarchyErrorKeys.js'
import { LEGACY_IMPORT_TREE_ERROR_STRINGS } from './legacyImportTreeErrorKeys.js'
import { DOCUMENT_BASELINE_SHARED_ERROR_STRINGS } from './documentBaselineSharedErrorKeys.js'
import { ATTRIBUTE_ERROR_STRINGS } from './attributeErrorKeys.js'
import { BULK_REQUIREMENT_ERROR_STRINGS } from './bulkRequirementErrorKeys.js'
import { NAVIGATION_VIEW_ERROR_STRINGS } from './navigationViewErrorKeys.js'
import { AUTH_SESSION_ERROR_STRINGS, AUTH_SESSION_UI_STRINGS } from './authSessionErrorKeys.js'
import { PHASE0_STRINGS } from './phase0Keys.js'
import { SHELL_STRINGS } from './shellKeys.js'
import { SPEC_STRINGS } from './specKeys.js'
import { CMS_STRINGS } from './cms.js'
import { TRANSFER_STRINGS } from './transferKeys.js'
import { IMPORT_UX_STRINGS } from './importUxKeys.js'
import { EXPORT_UX_STRINGS } from './exportUxKeys.js'
import { MAP_EXCHANGE_STRINGS } from './mapExchangeKeys.js'
import { CHAIN_STRINGS } from './chainKeys.js'
import { REVIEW_STRINGS } from './reviewKeys.js'
import { QUICK_STRINGS } from './quickKeys.js'
import { TABLE_STRINGS } from './tableKeys.js'
import { NAV_STRINGS } from './navKeys.js'
import { MODEL_STRINGS } from './modelKeys.js'
import { LINK_ADD_STRINGS } from './linkAddKeys.js'
import { BASELINE_STRINGS } from './baselineKeys.js'
import { CHANGE_STRINGS } from './changeKeys.js'
import { LEFTOVER_STRINGS } from './leftoverKeys.js'
import { TEMPLATE_STRINGS } from './templateKeys.js'
import { QUALITY_STRINGS } from './qualityKeys.js'
import { WORKFLOW_STRINGS } from './workflowKeys.js'
import { STEP10_STRINGS } from './step10Keys.js'
import { HAZARD_STRINGS } from './hazardKeys.js'
import { AUDIT_ACTION_STRINGS } from './auditActionKeys.js'
import { QUERY_STRINGS } from './queryKeys.js'
import { CELL_STRINGS } from './cellKeys.js'
import { WRITING_STRINGS } from './writingKeys.js'
import { LINK_WORKBENCH_STRINGS } from './linkWorkbenchKeys.js'
import { INTEGRATION_STRINGS } from './integrationKeys.js'
import { K2_QUERY_STRINGS } from './k2QueryKeys.js'
import { K2_INTEGRATION_STRINGS } from './k2IntegrationKeys.js'
import { IMPACT_WAVE_STRINGS } from './impactWaveKeys.js'
import { VERIFICATION_FOLLOW_STRINGS } from './verificationFollowKeys.js'
import { documentHistoryKeys } from './documentHistoryKeys.js'
import { SOURCE_COMPARISON_STRINGS } from './sourceComparisonKeys.js'
import { DOCUMENT_INSIGHT_STRINGS } from './documentInsightsKeys.js'
import { ITEM_TIMELINE_STRINGS } from './itemTimelineKeys.js'
import { VISIT_SUMMARY_STRINGS } from './visitSummaryKeys.js'
import { focusReviewKeys } from './focusReviewKeys.js'
import { roundTripReduceKeys } from './roundTripReduceKeys.js'
import { roundTripSelectKeys } from './roundTripSelectKeys.js'
import { AUDIT_PACKAGE_STRINGS } from './auditPackageKeys.js'
import { COMMAND_ACTION_STRINGS } from './commandActionKeys.js'
import { V_MODEL_STRINGS } from './vModelKeys.js'
import { RETEST_STRINGS } from './retestKeys.js'
import { LIST_MOTION_STRINGS } from './listMotionKeys.js'
import { V_MODEL_NAME_STRINGS } from './vModelNameKeys.js'
import { V_MODEL_REVISION_STRINGS } from './vModelRevisionKeys.js'
import { SIMPLE_NAV_STRINGS } from './simpleNavKeys.js'
import { OVERVIEW_VISUAL_STRINGS } from './overviewVisualKeys.js'
import { APPROVAL_SIMPLE_STRINGS } from './approvalSimpleKeys.js'
import { APPROVAL_VISUAL_STRINGS } from './approvalVisualKeys.js'
import { TEST_FLOW_STRINGS } from './testFlowKeys.js'

export const STRINGS = {
  tr: {
    'multi.selected': '{count} seçim',
    'multi.remove': '{value} seçimini kaldır',
    'multi.choose': 'Seçiniz',
    'attr.multiple': 'Çoklu seçim',
    'imp.title': 'Gereksinim içe aktar',
    'imp.subtitle': 'Tablodaki satırları kontrol edip seçtiklerinizi aktarın.',
    'imp.document': 'Hedef gereksinim dokümanı',
    'imp.noDocument': 'Hiçbir dokümana ekleme',
    'imp.page': 'Gereksinim sayfası',
    'imp.willPlace': 'Yeni maddeler {code} dokümanının sonuna eklenir.',
    'imp.willNotPlace': 'Yeni maddeler dokümansız oluşturulur ve doküman görünümünde yer almaz.',
    'imp.typeMismatch':
      'Seçili {n} yeni satırın türü {code} dokümanına uymuyor. Bu satırlar dokümansız kalır.',
    'imp.placed': '{n} yeni madde {code} dokümanına eklendi.',
    'imp.placeSkipped':
      'Türü {code} dokümanına uymayan {n} maddeyi Dokümanlar sayfasından başka bir dokümana yerleştirebilirsiniz.',
    'imp.unplaced':
      'Dokümansız oluşturulan {n} maddeyi Dokümanlar sayfasından yerleştirebilirsiniz.',
    'imp.noPlacePermission': 'Dokümana ekleme yetkiniz yok; yeni maddeler dokümansız oluşturulur.',
    'imp.file': 'Dosya',
    'imp.type': 'Oluşturulacak madde türü',
    'imp.typeHint':
      'Dosyada tür sütunu yoksa satırlar bu madde türüyle oluşturulur. Kimlik öneki de buna göre verilir. Dosyada tür sütunu varsa o geçerlidir.',
    'imp.docHint': 'Excel (.xlsx, .xls) veya CSV dosyası seçin.',
    'imp.docFound':
      '“{name}” bir tablo değil. Maddeleri içe aktarma sihirbazında çıkarın. Taramalar için OCR kullanılır.',
    'imp.docOpen': 'İçe aktarma sihirbazını aç',
    'imp.docDenied': 'Doküman içe aktarma izniniz yok. Proje Yürütücüsüne başvurun.',
    'imp.sheet': 'Çalışma sayfası',
    'imp.noTargets': 'İçe alma yetkiniz olan bir gereksinim sayfası bulunamadı.',
    'imp.rules':
      'Dosyayı seçince başlık satırı (üstte başlık veya açıklama satırları olsa da) ve her sütunun anlamı kendiliğinden bulunur. Eşleştirmeleri düzeltebilirsiniz. Yalnız METİN (gereksinim metni) sütunu zorunludur. Çekirdek alana eşlenmeyen sütunlar öznitelik olarak alınır. Çoklu seçim değerlerini | ile ayırın. En fazla 5 MB, 2000 satır, 64 sütun.',
    'imp.preview': 'Önizlemeyi yenile',
    'imp.working': 'İşleniyor…',
    'imp.mapping': 'Sütun eşleştirmeleri',
    'imp.mapColumn': '{column} sütununu eşleştir',
    'imp.newLabel': '{column} için yeni öznitelik adı',
    'imp.newType': '{column} için veri türü',
    'imp.target.ignore': 'Bu sütunu atla',
    'imp.target.code': 'KOD',
    'imp.identity': 'Kaynak Kimliği · Doküman · Öncelik',
    'imp.sourceIdentity':
      'Dosyadaki numara "Harici No" alanında saklanır. Aynı numaralı gereksinim zaten varsa satır onu günceller.',
    'imp.target.title': 'BAŞLIK',
    'imp.target.description': 'Metin (zorunlu)',
    'imp.target.field': 'KONU ALANI',
    'imp.target.new': 'Yeni öznitelik oluştur',
    'imp.stale': 'Eşleştirmeler değişti, önizleme yenileniyor. Bitince aktarabilirsiniz.',
    'imp.summary':
      'Yeni: {new} · Güncelleme: {update} · Hatalı: {error} · Başlık: {heading} · Uyarılı: {warning} · Seçili: {selected}',
    'imp.commit': 'Seçili satırları içe aktar',
    'imp.selectAll': 'Geçerli satırların tümünü seç',
    'imp.selectRow': '{row}. satırı seç',
    'imp.row': 'Satır',
    'imp.status': 'İşlem',
    'imp.errors': 'Hata nedenleri',
    'imp.new': 'Yeni gereksinim',
    'imp.update': 'Güncelleme',
    'imp.error': 'Hatalı',
    'imp.completed': 'İçe alma tamamlandı: {created} yeni gereksinim, {updated} güncelleme.',
    'imp.target.type': 'TİP / Seviye',
    'imp.target.parent': 'ÜST GEREKSİNİM',
    'imp.target.method': 'PLANLANAN DOĞRULAMA YÖNTEMİ',
    'imp.filter.all': 'Tümü',
    'imp.filter.new': 'Yeni',
    'imp.filter.update': 'Güncelleme',
    'imp.filter.error': 'Hatalı',
    'imp.filter.warning': 'Uyarılı',
    'imp.filter.heading': 'Başlık satırları',
    'imp.headerRow': 'Başlık satırı',
    'imp.headerAuto': '(otomatik bulundu)',
    'imp.headerManual': '(elle; otomatik tahmin: {n})',
    'imp.sectionAttr': 'Başlık satırlarını "Bölüm" özniteliği olarak sakla',
    'imp.columnsSummary':
      '{core} sütun gereksinimin kendi alanlarına, {attributes} sütun ek alanlara yazılacak ({created} yeni alan açılacak). {ignored} sütun alınmayacak, {empty} sütun boş.',
    'imp.ignoredList':
      'Atlanacak ve verisi içe alınmayacak sütunlar: {list}. İçe almak için sütunun yanındaki “İçe al” kutusunu işaretleyin.',
    'imp.noPermissionNote':
      'Yeni öznitelik tanımlama yetkiniz yok. Var olan öznitelikle eşleşmeyen sütunlar atlanır. Proje Yürütücüsünden öznitelikleri tanımlamasını isteyin.',
    'imp.noDescription':
      'METİN sütunu eşleştirilmedi. Gereksinim metnini içeren sütunu “METİN” olarak seçin.',
    'imp.hideMap': 'Eşleştirmeleri gizle',
    'imp.showMap': 'Eşleştirmeleri göster',
    'imp.include': '{column} sütununu içe al',
    'imp.includeLabel': 'İçe al',
    'imp.conf.high': 'Yüksek güven',
    'imp.conf.medium': 'Orta güven',
    'imp.conf.low': 'Öneri',
    'imp.why.alias': 'başlık tanındı',
    'imp.why.alias+content': 'başlık ve değerler uyuyor',
    'imp.why.alias+format': 'başlık ve kod biçimi uyuyor',
    'imp.why.fuzzy': 'başlığa benziyor',
    'imp.why.content': 'içeriğe bakılarak tahmin edildi',
    'imp.why.alias-title': 'tek metin sütunu',
    'imp.why.attribute-match': 'mevcut öznitelikle eşleşti',
    'imp.why.auto-attribute': 'otomatik öznitelik önerisi',
    'imp.why.manual': 'elle seçildi',
    'imp.why.empty-column': 'sütun boş',
    'imp.why.no-permission': 'öznitelik oluşturma yetkisi yok',
    'imp.why.empty': 'sütun boş',
    'imp.fate.noPermission': 'Atlanacak: yeni öznitelik tanımlama yetkiniz yok.',
    'imp.fate.empty': 'Sütun boş, içe alınacak veri yok.',
    'imp.fate.ignore': 'Atlanacak, bu sütunun verisi içe alınmayacak.',
    'imp.fate.core': 'Yazılacak alan: {field}',
    'imp.fate.new': 'Yeni öznitelik oluşturulacak: «{label}» ({type})',
    'imp.fate.existing': 'Mevcut özniteliğe yazılacak: «{label}»',
    'imp.clearSel': 'Seçimi temizle',
    'imp.defaultSel': 'Varsayılan seçim',
    'imp.rawCells': 'Ham hücreleri göster',
    'imp.col.type': 'Seviye',
    'imp.col.content': 'Başlık / Metin',
    'imp.col.parent': 'Üst',
    'imp.heading': 'Başlık satırı',
    'imp.parentsLinked':
      '{n} gereksinim için üst gereksinim (ağaç ve Karşılama bağlantısı) kuruldu.',
    'imp.batch': 'Toplu işlem kimliği: {id}',
    'admin.ldap.connection': 'LDAP bağlantı bilgileri',
    'admin.ldap.enable': 'LDAP ile girişi etkinleştir',
    'admin.ldap.bindDn': 'Servis hesabı (Bind DN)',
    'admin.ldap.bindPassword': 'Servis hesabı parolası',
    'admin.ldap.passwordSaved': 'Parola kayıtlı; değiştirmek için yeni parola girin',
    'admin.ldap.passwordHint':
      'Parola şifreli saklanır ve geri gösterilmez. Kayıtlı parolayı korumak için bu alanı boş bırakın.',
    'admin.ldap.caPem': 'CA sertifikası (PEM, isteğe bağlı)',
    'admin.ldap.caHint':
      'Kurumunuzun CA sertifikasını yapıştırın. Boşsa sunucunun güvenilir sertifika deposu kullanılır; sertifika doğrulaması her zaman açıktır.',
    'admin.ldap.advanced': 'Dizin ayarları ve grup eşleştirmeleri',
    'admin.ldap.nameAttribute': 'Ad soyad alanı',
    'admin.ldap.groupAttribute': 'Grup üyeliği alanı',
    'admin.ldap.clearanceAttribute': 'Gizlilik derecesi alanı (isteğe bağlı)',
    'admin.ldap.searchFilter': 'Kullanıcı arama filtresi ({{username}} içermeli)',
    'admin.ldap.timeout': 'İşlem zaman aşımı (ms)',
    'admin.ldap.connectTimeout': 'Bağlantı zaman aşımı (ms)',
    'admin.ldap.localUsers': 'Yerel kurtarma hesapları (virgülle ayırın)',
    'admin.ldap.recoveryHint':
      'LDAP etkinleştirilirken giriş yaptığınız yerel admin hesabı kurtarma erişimi için korunur. En az bir aktif yerel admin hesabı bulunmalıdır.',
    'admin.ldap.groupDn': 'Grup DN',
    'admin.ldap.groupRole': 'Rol',
    'admin.ldap.groupClearance': 'Gizlilik derecesi',
    'admin.ldap.addRole': 'Rol eşleştirmesi ekle',
    'admin.ldap.addClearance': 'Gizlilik eşleştirmesi ekle',
    'admin.ldap.removeMapping': 'Eşleştirmeyi kaldır',
    'admin.ldap.mappingRequired': 'Her eşleştirmede grup DN ve değer alanlarını doldurun.',
    'admin.ldap.duplicateMapping': 'Aynı grup DN bir tabloda yalnızca bir kez kullanılabilir.',
    'admin.ldap.required': 'Sunucu, Base DN, servis hesabı ve parola zorunludur.',
    'admin.ldap.reload': 'Sunucudan yenile',
    'admin.ldap.unsaved': 'Kaydedilmemiş değişiklikler var.',
    'admin.ldap.save': 'Ayarları kaydet',
    'admin.ldap.saving': 'Doğrulanıyor ve kaydediliyor…',
    'admin.ldap.saved': 'LDAP ayarları kaydedildi ve uygulandı. Yeniden başlatma gerekmez.',
    'admin.ldap.reset': 'Değişiklikleri geri al',
    // Admin directory and account management
    'admin.ldap.title': 'LDAP yönetimi',
    'admin.ldap.enabled': 'Kurumsal giriş etkin',
    'admin.ldap.disabled': 'Kurumsal giriş kapalı; yerel hesaplar kullanılıyor.',
    'admin.ldap.directoryUsers': 'Senkronize kurumsal hesap: {count}',
    'admin.ldap.configHint':
      'LDAP bağlantı bilgilerini girin, bağlantıyı test edin ve ayarları kaydedin.',
    'admin.ldap.url': 'Sunucu',
    'admin.ldap.baseDn': 'Arama kökü (Base DN)',
    'admin.ldap.transport': 'Bağlantı güvenliği',
    'admin.ldap.usernameAttribute': 'Kullanıcı adı alanı',
    'admin.ldap.idAttribute': 'Kalıcı kimlik alanı',
    'admin.ldap.defaultRole': 'Varsayılan rol',
    'admin.ldap.roleMap': 'Grup ve rol',
    'admin.ldap.clearanceMap': 'Grup → gizlilik derecesi eşleştirmesi',
    'admin.ldap.testHint':
      'Bağlantı testi girilen bilgileri kaydetmeden servis hesabını ve arama köküne erişimi doğrular. Etkinleştirirken kaydetme işlemi de bağlantıyı doğrular. Kullanıcı girişi ve grup yetkileri ayrıca sınanmalıdır.',
    'admin.ldap.test': 'Bağlantıyı test et',
    'admin.ldap.testing': 'Test ediliyor…',
    'admin.ldap.success': 'Servis hesabı bağlantısı ve arama köküne erişim doğrulandı.',
    'admin.account.title': 'Hesabım',
    'admin.account.password': 'Admin parolasını değiştir',
    'admin.account.currentPassword': 'Mevcut parola',
    'admin.account.newPassword': 'Yeni parola',
    'admin.account.confirmPassword': 'Yeni parola (tekrar)',
    'admin.account.policy': 'Yeni parola en az 12 karakter olmalıdır.',
    'admin.account.sessions':
      'Parola değişince bütün oturumlar kapanır. Yeni parolanızla yeniden giriş yapın.',
    'admin.account.directory':
      'Bu kurumsal hesabın parolasını kurumunuzun parola hizmetinden değiştirin.',
    'admin.account.save': 'Parolayı değiştir',
    'admin.account.saving': 'Değiştiriliyor…',
    'admin.account.success': 'Parolanız değiştirildi. Yeni parolanızla yeniden giriş yapın.',
    'admin.account.selfHint': 'Kendi parolanızı Hesabım bölümünden değiştirebilirsiniz.',

    // --- Marka / genel ---
    'app.name': 'GITSIS',
    'app.subtitle': 'Gereksinim & İzlenebilirlik',
    'common.guest': 'Misafir',
    'common.close': 'Kapat',
    'common.unknown': 'Bilinmiyor',
    'common.create': 'Kaydet',
    'common.cancel': 'İptal',
    'common.undo': 'Geri al',

    // --- Dil seçimi ---
    'lang.label': 'Dil / Language',
    'lang.tr': 'Türkçe',
    'lang.en': 'English',

    // --- Login ---
    // Issue #97: passcode tab'i KALDIRILDI — tek giris: kullanici adi + sifre.
    'login.username': 'Kullanıcı adı',
    'login.password': 'Parola',
    'login.signIn': 'Giriş yap',
    'login.sessionExpired': 'Oturum süreniz doldu. Lütfen yeniden giriş yapın.',
    'toast.forbidden': 'Bu işlem için yetkiniz yok.',
    'app.loadFailed': 'Veriler yüklenemedi —',
    'app.retry': 'Yeniden dene',
    'app.projectAccessFailed': 'Proje erişim bilgileri alınamadı.',
    'apm.unlockConfirm': 'Kilidi aç',
    'access.noRead': 'Bu sayfayı görüntüleme yetkiniz yok.',
    'merge.reason': 'Birleştirme gerekçesi (zorunlu)',
    'merge.reasonPh': 'Örn. Mükerrer kayıtlar tek gereksinimde toplandı…',
    'apm.unlockReasonTitle': 'Kilit açma gerekçesi',
    'apm.unlockReasonPh': 'Örn. Onaylı kayıtta düzeltme gerekti…',
    'tbl.lockedAction': 'Onaylı ve kilitli',
    'approval.rejectConfirmTitle': 'Reddetmeyi onayla',
    'approval.rejectConfirm': 'Reddet',
    'approval.rejectReqMsg':
      'Bu gereksinim için ret oyu verilecek; tüm yetkili üyelerin onayı gerektiğinden onay engellenir. Devam edilsin mi?',
    'approval.rejectTestMsg':
      'Bu testin TANIMI reddedilecek ve düzeltme için kilidi açılacak. Test sonucunu (Geçti/Kaldı) etkilemez. Devam edilsin mi?',
    'snapshot.restoreReasonHint':
      'Geri yükleme gerekçesi Değişiklik Geçmişi’ne yazılır. Mevcut durum önce otomatik yedeğe alınır.',
    'snapshot.restoreReasonPh': 'Örn. Hatalı toplu değişiklik geri alınıyor…',
    'snapshot.restoreConfirm': 'Geri yükle',
    'form.createTest': 'Test oluştur',
    'form.createTerm': 'Terim oluştur',
    'toast.linkCopied': 'Bağlantı panoya kopyalandı.',
    'toast.linkCopyFailed': 'Bağlantı kopyalanamadı.',
    'tbl.copyLink': 'Bağlantıyı kopyala',
    'form.versionConflict': 'Kayıt başka biri tarafından değiştirildi; yenileyip tekrar deneyin.',
    'login.signingIn': 'Giriş yapılıyor…',
    'login.mismatch': 'Parolalar eşleşmiyor.',
    'login.ph.username': 'kullanıcı_adı',

    // --- Sidebar / nav ---
    'nav.dashboard': 'Genel bakış',
    'nav.requirements': 'Gereksinimler',
    'nav.traceability': 'Seviye matrisi',
    'nav.requirementMap': 'Gereksinim haritası',
    'nav.traceabilityExport': 'İzlenebilirlik dışa aktarımı',
    'nav.traceabilityImport': 'İzlenebilirlik içe aktarımı',
    'nav.coverage': 'Kapsam raporu',
    'nav.documents': 'Yapay zekâ ile doküman analizi',
    'nav.documentLibrary': 'Dosya kütüphanesi',
    'nav.audit': 'Değişiklik geçmişi',
    'nav.trash': 'Çöp kutusu',
    // --- Belge Görünümü ----------------------------------------------------
    'nav.documentView': 'Şartname görünümü',
    'page.documentView.title': 'Şartname görünümü',
    'page.documentView.sub': 'Gereksinim hiyerarşisini okunabilir bir şartname olarak görüntüleyin',
    'docView.outline': 'İçindekiler',
    'docView.outlineFilter': 'Başlıklarda ara…',
    'docView.filterType': 'Gereksinim seviyesi',
    'docView.allTypes': 'Tüm türler',
    'docView.subtree': 'Alt ağaç',
    'docView.wholeProject': 'Tüm proje',
    'docView.count': '{n} gereksinim',
    'docView.empty': 'Bu süzgeçlerle gösterilecek gereksinim yok.',
    'docView.noDescription': 'Metin girilmemiş.',
    'docView.verifiedBy': 'Doğrulayan testler',
    'docView.noTests': 'Doğrulayan test yok',
    'docView.clearance': 'Gizlilik',
    'docView.approval.Approved': 'Onaylandı',
    'docView.approval.Pending': 'Onay bekliyor',
    'docView.locked': 'Kilitli',
    'docView.open': 'Ayrıntıyı aç',
    'docView.loadMore': 'Daha fazla göster ({n} kaldı)',
    'docView.print': 'Yazdır',
    'docView.printHeader': 'Doküman — {project}',
    'docView.export': 'Dışa aktar',
    'docView.export.format': 'Biçim',
    'docView.export.docx': 'Word (.docx)',
    'docView.export.html': 'Yazdırılabilir HTML (yeni sekme)',
    'docView.export.include': 'İçerik',
    'docView.export.include.tests': 'Doğrulayan testler',
    'docView.export.include.links': 'İzlenebilirlik bağlantıları',
    'docView.export.include.attributes': 'Öznitelikler',
    'docView.export.include.history': 'Değişiklik geçmişi',
    'docView.export.scope': 'Kapsam: {scope}',
    'docView.export.run': 'Dışa aktar',
    'docView.export.busy': 'Hazırlanıyor…',
    'docView.export.tooLarge':
      'Doküman dışa aktarma için çok büyük. Tür ya da alt ağaç süzgeciyle kapsamı daraltıp yeniden deneyin.',
    'docView.export.forbidden': 'Bu dokümanı dışa aktarma yetkiniz yok.',
    'docView.export.failed': 'Dışa aktarma başarısız oldu. Lütfen yeniden deneyin.',
    'docView.export.popupBlocked':
      'Yeni sekme engellendi; dosya indirildi. Tarayıcınızda açılır pencerelere izin verin.',
    // --- Zorunlu parola değişimi / giriş kilidi -----------------------------
    'pwChange.title': 'Parolanızı değiştirin',
    'pwChange.intro': 'Devam etmeden önce yeni bir parola belirlemeniz gerekiyor.',
    'pwChange.current': 'Mevcut parola',
    'pwChange.new': 'Yeni parola',
    'pwChange.confirm': 'Yeni parola (tekrar)',
    'pwChange.policy': 'En az {n} karakter; mevcut parolanızdan farklı olmalı.',
    'pwChange.submit': 'Parolayı değiştir',
    'pwChange.saving': 'Kaydediliyor…',
    'pwChange.logout': 'Çıkış yap',
    'pwChange.err.currentRequired': 'Mevcut parolanızı girin.',
    'pwChange.err.tooShort': 'Yeni parola en az {n} karakter olmalı.',
    'pwChange.err.tooLong': 'Parola çok uzun. Daha kısa bir parola yazın.',
    'pwChange.err.same': 'Yeni parola mevcut parolayla aynı olamaz.',
    'pwChange.err.mismatch': 'Yeni parola ve tekrarı eşleşmiyor.',
    'pwChange.err.failed': 'Parola değiştirilemedi.',
    'pwChange.done': 'Parolanız değiştirildi.',
    'login.invalidCredentials': 'Kullanıcı adı veya parola yanlış.',
    'login.lockout': 'Çok fazla başarısız deneme. Lütfen bekleyin:',
    'login.lockedButton': 'Bekleyin ({time})',
    'nav.snapshots': 'Baseline’lar',
    'nav.suspect': 'Şüpheli bağlantılar',
    'nav.admin': 'Admin paneli',
    'page.admin.title': 'Admin paneli',
    'page.admin.sub': 'Kullanıcı yönetimi ve denetim kayıtları',
    'admin.console': 'Yönetim konsolu',
    'admin.consoleSub': 'Sistem yönetimi — projelerden bağımsız',
    'admin.navUsers': 'Kullanıcı Yönetimi',
    'admin.navLogs': 'Denetim Kayıtları',
    'rolesAdmin.nav': 'Roller',
    'rolesAdmin.title': 'Roller',
    'rolesAdmin.subtitle':
      'Çekirdek roller ve 12 kademeli izin matrisi — değişiklikler oturum açan tüm kullanıcıları etkiler.',
    'rolesAdmin.newRole': 'Yeni Rol',
    'rolesAdmin.createTitle': 'Yeni rol',
    'rolesAdmin.key': 'Rol Anahtarı',
    'rolesAdmin.keyHint': 'Küçük harf, rakam, _ ve - (2-32 karakter); sonradan değiştirilemez.',
    'rolesAdmin.name': 'Rol Adı',
    'rolesAdmin.permCount': 'İzin',
    'rolesAdmin.system': 'Sistem',
    'rolesAdmin.editPerms': 'İzinleri Yönet',
    'rolesAdmin.deleteConfirm': '"{name}" rolünü silmek istediğinize emin misiniz?',
    'admin.users': 'Kullanıcılar',
    'admin.auditLogs': 'Denetim kayıtları',
    'admin.newUser': 'Yeni kullanıcı',
    'admin.username': 'Kullanıcı adı',
    'admin.password': 'Parola',
    'admin.passwordHint': 'Düzenlemede boş bırakılırsa değişmez',
    'admin.rolePlaceholder': 'Rol seçin',
    'admin.roleRequired': 'Lütfen bir rol seçin.',
    'admin.passwordTooShort': 'Parola en az {min} karakter olmalıdır.',
    'error.title': 'Bir şeyler ters gitti',
    'error.message':
      'Uygulamada beklenmeyen bir hata oluştu. Sayfayı yeniden yükleyerek devam edebilirsiniz.',
    'error.reload': 'Yeniden yükle',
    'admin.directoryAccount': 'Kurumsal hesap',
    'admin.directoryManaged': 'Rolü uygulamada, adı ve parolayı kurum dizininde yönetin.',
    'admin.name': 'Ad Soyad',
    'admin.role': 'Rol',
    'admin.clearance': 'Gizlilik derecesi',
    'clearance.l1': 'Tasnif Dışı',
    'clearance.l2': 'Hizmete Özel',
    'clearance.l3': 'Gizli',
    'clearance.l4': 'Çok Gizli',
    'clearance.l5': 'Çok Gizli',
    'admin.systemRole': 'Sistem Rolü',
    'admin.project': 'Proje',
    'admin.status': 'Durum',
    'admin.active': 'Aktif',
    'admin.inactive': 'Pasif',
    'admin.locked': 'Kilitli',
    'admin.unlock': 'Kilidi aç',
    'admin.edit': 'Düzenle',
    'admin.deactivate': 'Devre dışı bırak',
    'admin.activate': 'Aktif et',
    'admin.delete': 'Sil',
    'admin.deleteConfirm': '"{username}" hesabı kalıcı olarak silinsin mi?',
    'admin.create': 'Oluştur',
    'admin.save': 'Kaydet',
    'admin.cancel': 'İptal',
    'admin.actions': 'İşlemler',
    'admin.noLogs': 'Kayıt yok',
    'admin.unauthorized': 'Bu ekranı yalnız Admin rolündeki kişi açabilir.',
    'admin.loading': 'Yükleniyor…',
    'admin.createTitle': 'Kullanıcı oluştur',
    'admin.editTitle': 'Kullanıcı düzenle',
    'admin.date': 'Tarih',
    'admin.action': 'Olay',
    'admin.user': 'Kullanıcı',
    'admin.user.resetPassword': 'Parolayı sıfırla',
    'admin.user.resetTitle': 'Parolayı sıfırla',
    'admin.user.resetEffect': 'Kişi ilk girişte yeni parola belirler. Açık oturumları kapanır.',
    'admin.user.createEffect': 'Kişi ilk girişte yeni parola belirler.',
    'admin.user.passwordReset':
      '{name} için geçici parola belirlendi. Parolayı kişiye güvenli bir yolla iletin.',
    'admin.user.roles': 'Roller',
    'admin.user.rolesRequired': 'En az bir rol seçin.',
    'admin.user.rolesSelected': 'Seçilen: {roles}',
    'admin.user.managerNote':
      'Bütün projeleri görür ve düzenler. Kişi bir projeye ayrıca eklenirse orada eklendiği rol geçerlidir.',
    'admin.user.adminAlone': 'Admin proje içeriğini açamaz, bu yüzden başka rol alamaz.',
    'admin.user.projectNote':
      'Proje Yürütücüsü kişiyi projeye yalnız buradaki rollerden biriyle ekleyebilir.',
    'admin.user.roleCarried': 'Yalnız bulunduğu projelerden geliyor. Yeni proje açamaz.',
    'admin.user.roleGrant': 'Yeni proje açma yetkisini ver',
    'admin.user.roleGrantPending': 'Kaydedince yeni proje açabilir.',
    'admin.user.roleFilter': 'Rol',
    'admin.user.allRoles': 'Tüm roller',
    'admin.user.moreRoles': 've {n} rol daha',
    'admin.user.roleUsedTitle': 'Rol projelerde kullanılıyor',
    'admin.user.roleUsedBody':
      '{name} şu projelerde alınan rolle çalışıyor: {projects}. Devam ederseniz kişi bu projelerden çıkar. Yazdıkları silinmez.',
    'admin.user.roleUsedKeep':
      'Projede kalması için vazgeçin. Önce yeni rolü verip kaydedin. Proje Yürütücüsü projedeki rolü değiştirsin. Sonra eski rolü alın.',
    'admin.user.roleUnsetTitle': 'Kişinin projedeki rolü yazılı değil',
    'admin.user.roleUnsetBody':
      '{name} şu projelerde üye, ama orada hangi rolde olduğu yazılı değil: {projects}. Devam ederseniz kişi bu projelerden çıkar. Proje Yürütücüsü onu yeni rolüyle yeniden ekler. Yazdıkları silinmez.',
    'admin.user.roleUnsetConfirm': 'Rolü Ver ve Projelerden Çıkar',
    'admin.user.roleClosed': 'Devre dışı',
    'admin.user.roleUsedConfirm': 'Rolü Al ve Projelerden Çıkar',
    'admin.user.created':
      '{name} için hesap açıldı. Bu kişi henüz hiçbir projede değil. Proje Yürütücüsü onu Proje Ayarları > Üyeler ve Roller bölümünden ekler.',
    'admin.user.createdLead': '{name} giriş yapınca yeni proje açabilir.',
    'admin.user.createdPlain': '{name} için hesap açıldı.',
    'admin.user.noProject': 'Projesi yok',
    'admin.user.usernameTaken': 'Bu kullanıcı adı kullanılıyor.',
    'sidebar.locked': 'Bu bölüm yalnızca Sistem Mühendisi rolüne açıktır',
    'sidebar.dataNote':
      '{b} izlenebilirlik faaliyetlerini destekler · araç nitelendirmesi yapılmamıştır',

    // --- Topbar başlıkları ---
    'page.dashboard.title': 'Genel bakış',
    'page.dashboard.sub': 'Proje genel durumu ve izlenebilirlik metrikleri',
    'page.requirements.title': 'Gereksinim yönetimi',
    'page.requirements.sub': 'Gereksinimleri oluştur, düzenle, süz ve bağla',
    'page.traceability.title': 'Seviye matrisi',
    'page.traceability.sub': 'Karşılama / Doğrulama ilişkilerinin kuş bakışı görünümü',
    'page.requirementMap.title': 'Gereksinim haritası',
    'page.requirementMap.sub': 'İzlenebilirlik zinciri — dallar açıldıkça yüklenir',
    'page.traceabilityExport.title': 'İzlenebilirlik dışa aktarımı',
    'page.traceabilityExport.sub': 'İzlenebilirlik verilerini dışa aktar',
    'page.traceabilityImport.title': 'İzlenebilirlik içe aktarımı',
    'page.traceabilityImport.sub': 'İzlenebilirlik verilerini içe aktar',
    'page.coverage.title': 'Test kapsamı raporu',
    'page.coverage.sub': 'Teste bağlı olmayan gereksinimler (DAL A/B öne çıkarılır)',
    'page.documents.title': 'Yapay zekâ ile doküman analizi',
    'page.documents.sub': 'Metinden gereksinim çıkarma ve çevrimdışı kalite analizi',
    'page.documentLibrary.title': 'Dosya kütüphanesi',
    'page.documentLibrary.sub': 'PDF, Word, Excel ve metin dosyalarınızı yükleyip saklayın.',
    'page.audit.title': 'Değişiklik geçmişi',
    'page.audit.sub': 'Projedeki tüm değişikliklerin kaydı',
    'page.trash.title': 'Çöp kutusu',
    'page.trash.sub': 'Silinen kayıtlar — geri yüklenebilir',
    'page.suspect.title': 'Şüpheli bağlantılar',
    'page.suspect.sub':
      'İçerik değişiminden etkilenen Karşılama / Doğrulama bağlantılarını doğrulayın',

    'page.snapshots.title': 'Baseline’lar',
    'page.snapshots.sub':
      'Projenin bugünkü halini adıyla kaydedin, sonra güncel durumla karşılaştırın.',
    'page.snapshots.subMember':
      'Projenin kaydedilmiş hallerini görün ve güncel durumla karşılaştırın.',

    // --- Doküman Kütüphanesi (Dökümanlar sekmesi) ---
    'docs.uploadBtn': 'Dosya seçin veya buraya sürükleyin',
    'docs.uploadHint': 'PDF · DOCX · XLSX · XLS · TXT · MD · dosya başına en fazla 20 MB',
    'docs.uploading': 'Yükleniyor… %{p}',
    'docs.uploaded': '{count} dosya kütüphaneye eklendi.',
    'docs.uploadError': 'Dosya yüklenemedi.',
    'docs.loadError': 'Dosya listesi yüklenemedi.',
    'docs.downloadError': 'Dosya indirilemedi.',
    'docs.deleteError': 'Dosya silinemedi.',
    'docs.deleted': '"{name}" silindi.',
    'docs.errType':
      'Yalnızca PDF, Word (.docx), Excel (.xlsx, .xls) ve metin (.txt, .md) yüklenebilir: {name}',
    'docs.errSize': 'Dosya 20 MB sınırını aşıyor: {name}',
    'docs.confirmDelete': '"{name}" dosyası kalıcı olarak silinsin mi?',
    'docs.loading': 'Dosyalar yükleniyor…',
    'docs.summary': '{count} dosya · toplam {size}',
    'docs.searchPh': 'Dosya adına veya yükleyene göre ara…',
    'docs.emptyTitle': 'Henüz dosya yok',
    'docs.emptyDesc': 'PDF veya Excel dosyası yükleyin. Dosyalar proje kütüphanesinde saklanır.',
    'docs.noMatch': 'Eşleşen dosya yok',
    'docs.noMatchDesc': 'Arama kriterlerinizi değiştirip tekrar deneyin.',
    'docs.thName': 'Dosya',
    'docs.thType': 'Tür',
    'docs.thSize': 'Boyut',
    'docs.thUploadedBy': 'Yükleyen',
    'docs.thUploadedAt': 'Yüklenme',
    'docs.thActions': 'İşlemler',
    'docs.download': 'İndir',
    'docs.delete': 'Sil',
    'docs.modeOriginal': 'Orijinal',
    'docs.modeText': 'Metin',
    'ditems.none':
      'Madde adayı bulunamadı. Metin sekmesinde bir bölüm seçerek gereksinim oluşturabilirsiniz.',
    'ditems.summary':
      '{total} madde bulundu · {likely} tanesi gereksinim gibi görünüyor · {selected} seçili',
    'ditems.search': 'Maddelerde ara',
    'ditems.likelyOnly': 'Yalnız gereksinim gibi görünenler',
    'ditems.selectAll': 'Görünenlerin tümünü seç ({n})',
    'ditems.selectNone': 'Seçimi temizle',
    'ditems.selectLikely': 'Yalnız gereksinim gibi görünenleri seç',
    'ditems.defaultType': 'Varsayılan tür',
    'ditems.auto': 'Otomatik (metne göre tahmin)',
    'ditems.bulkEdit': 'Seçili {n} maddeye uygula:',
    'ditems.bulkType': 'Tür ata…',
    'ditems.bulkField': 'Konu alanı ata…',
    'ditems.apply': 'Uygula',
    'ditems.create': 'Seçilenleri gereksinim olarak oluştur ({n})',
    'ditems.creating': '{n} gereksinim oluşturuluyor…',
    'ditems.noPermission': 'Gereksinim oluşturma yetkiniz yok.',
    'ditems.failed': 'Gereksinimler oluşturulamadı.',
    'ditems.outcome': '{created} gereksinim oluşturuldu, {failed} hatalı, {skipped} atlandı.',
    'ditems.batch': 'Toplu işlem: {id}',
    'ditems.selectSection': '{name} bölümünün tüm maddelerini seç',
    'ditems.noSection': 'Bölüm yok',
    'ditems.selectItem': '{n}. maddeyi seç',
    'ditems.typeOf': '{n}. maddenin türü',
    'ditems.title': 'Başlık',
    'ditems.text': 'Gereksinim metni',
    'ditems.edit': 'Düzenle',
    'ditems.editDone': 'Tamam',
    'ditems.unlikely': 'gereksinim gibi görünmüyor',
    'ditems.duplicate': 'Zaten var: {id}',
    'ditems.emptyFilter': 'Bu süzgeçle eşleşen madde yok.',
    'ditems.more': '{n} madde daha göster (toplam {total})',
    'ditems.kind.clause': 'numaralı madde',
    'ditems.kind.id-clause': 'kimlikli madde',
    'ditems.kind.row': 'tablo satırı',
    'ditems.kind.sentence': 'cümle',
    'docs.extractItems': 'Metni maddelere böl ve gereksinim oluştur',
    'docs.modeItems': 'Maddeler',
    'docs.itemsHint':
      'Metin maddelere ayrıldı. Birden fazla madde seçip topluca gereksinim oluşturabilirsiniz.',
    'docsel.hint': 'Metni seçin, çıkan + düğmesiyle (veya Alt+Enter) gereksinim oluşturun',
    'docsel.addShort': 'Gereksinim',
    'docsel.addAria': 'Seçili metinden yeni gereksinim oluştur',
    'docsel.addTitle': 'Seçili metinden gereksinim oluştur (Alt+Enter)',
    'docsel.alreadyUsed': 'Bu pasaj şu gereksinimlere kaynak: {list}',
    'docsel.duplicateWarn':
      'Bu pasaj zaten şu gereksinimlere kaynak: {list}. Yine de yeni bir gereksinim oluşturabilirsiniz.',
    'docsel.sourceLabel': 'Kaynak: {name}',
    'docsel.formTitle': 'Seçimden gereksinim oluştur',
    'view.source': 'Kaynak',
    'view.sourceDocument': 'Kaynak dosya',
    'view.sourceDeleted': 'Kaynak dosya silinmiş ({name})',
    'docs.preview': 'Sayfada görüntüle',
    'docs.previewSub': 'İndirmek için aşağıdaki düğmeyi kullanın.',
    'docs.previewLoading': 'Dosya açılıyor…',
    'docs.previewError': 'Dosya görüntülenemedi.',
    'docs.previewEmpty': 'Bu dosyada gösterilecek sayfa bulunamadı.',
    'docs.previewTruncated':
      'Büyük tablo: {total} satırın ilk {rows} satırı gösteriliyor. Tamamı için dosyayı indirin.',

    // --- Topbar aksiyonlar ---
    'topbar.reset': 'Demo sıfırla',
    'topbar.resetConfirm':
      'Tüm veriler silinip demo veri seti yeniden yüklenecek. Onaylıyor musunuz?',
    'topbar.logout': 'Çıkış yap',
    'topbar.logoutConfirm': 'Çıkış yapmak istiyor musunuz?',
    'topbar.theme': 'Tema değiştir',
    'topbar.resetTitle': 'Demo veriyi sıfırla',

    // --- App kabuğu ---
    'app.loading': 'Veri katmanı yükleniyor…',

    // --- AI Asistan ---
    'ai.title': 'AI asistan',
    'ai.online': 'Çevrimiçi · Yerel motor',
    'ai.placeholder': 'Komut yazın: süz, düzenle, git…',
    'ai.welcome': 'Merhaba{name}! 👋',
    'ai.welcomeHint':
      'Yazmanız yeterli. Sayfalarda gezdirir, gereksinimleri süzer ve düzenlerim. Örn: “DAL B”, “test senaryosu olanlar”, “REQ-SW-001 önceliğini Düşük yap”.',

    // --- Dashboard ---
    'dash.totalReq': 'Toplam gereksinim',
    'dash.totalReq.sub': '{list}',
    'dash.links': 'İzlenebilirlik bağlantısı',
    'dash.links.sub': '{tc} test senaryosu tanımlı',
    'dash.coverage': 'Test kapsamı',
    'dash.coverage.sub': '{covered} / {total} gereksinim en az bir teste bağlı',
    'dash.uncovered': 'Kapsam dışı',
    'dash.uncovered.sub': 'Test senaryosuna bağlı olmayan',
    'dash.satisfy': 'Üst maddesi olmayan maddeler',
    'dash.satisfy.sub': 'Haritada üst dokümanı olan dokümanlarda',
    'dash.satisfyTitle': 'Üst maddesi olmayan maddeler',
    'dash.satisfyDesc':
      'Haritada üst dokümanı olan dokümanların, üst dokümandaki bir maddeye bağlı olmayan maddeleri.',
    'dash.allSatisfied': 'Üst maddesi eksik madde yok.',
    'dash.moreSat': '+ {n} madde daha…',
    'dash.scoreTitle': 'Test kapsamı',
    'dash.scoreDesc':
      'Test kapsamı = en az bir test senaryosuna bağlı gereksinim ÷ tüm gereksinimler. Bağlı olmak doğrulanmış olmak demek değildir; doğrulama durumu ayrı kartta gösterilir.',
    'dash.critTitle': 'Testi eksik gereksinimler',
    'dash.fullReport': 'Tam rapor',
    'dash.allCovered': 'Testi eksik madde yok.',
    'dash.moreCrit': '+ {n} gereksinim daha…',
    'dash.byType': 'Türe göre dağılım',
    'dash.byStatus': 'Duruma göre dağılım',
    'dash.byTestStatus': 'Test doğrulama sonucuna göre dağılım',
    'dash.byDal': 'DAL seviyesine göre dağılım',
    'dash.byCategory': 'Konu alanına göre dağılım',
    'dash.recent': 'Son aktiviteler',
    'dash.noActivity': 'Henüz aktivite yok.',

    // --- Gereksinimler sayfası ---
    'req.shownSuffix': 'gereksinim gösteriliyor',
    'req.new': 'Yeni gereksinim',
    'req.deleteConfirm':
      '"{id} — {title}" çöp kutusuna taşınacak; oradan geri yüklenebilir. Bağlantıları da birlikte taşınır. Onaylıyor musunuz?',

    // --- Gereksinim filtreleri ---
    'filt.allOf': '{label}: Tümü',
    'filt.type': 'Seviye',
    'filt.category': 'Konu alanı',
    'filt.field': 'Konu alanı',
    'filt.status': 'Durum',
    'filt.priority': 'Öncelik',
    'filt.dal': 'DAL',
    'filt.searchPh': 'Kod, başlık veya metinde ara…',
    'filt.uncoveredBadge': 'Testi eksik (kapsam dışı)',
    'filt.clear': 'Temizle',
    'filt.active': '{n} süzgeç aktif',
    'filt.assignee': 'Atanan Kişi',
    'filt.unassigned': '(atanmamış)',
    'filt.button': 'Süzgeçler',
    'filt.done': 'Kapat',
    'filt.yes': 'Evet',
    'filt.no': 'Hayır',
    'filt.textPh': 'İçinde geçen…',
    'filt.numberPh': 'Değer',
    'filt.treeFlat':
      'Süzgeç açıkken bütün projeden sonuçlar düz liste olarak gösterilir. Süzgeçleri temizleyince ağaç görünümü geri gelir.',

    // --- Gereksinim tablosu ---
    'tbl.noResult': 'Sonuç bulunamadı',
    'tbl.noResultSub': 'Süzgeç varsa değiştirin ya da yeni kayıt ekleyin.',
    'tbl.th.code': 'Kod',
    'tbl.th.title': 'Başlık / Metin',
    'tbl.th.type': 'Seviye',
    'tbl.th.category': 'Konu alanı',
    'tbl.th.priority': 'Öncelik',
    'tbl.th.status': 'Durum',
    'tbl.th.verification': 'Doğrulama Durumu',
    'tbl.unverifiable': 'Testi yok',
    'tbl.unverifiableHint': 'Bu gereksinimi doğrulayan bir test senaryosu bağlı değil.',

    // --- Issue #105: Gereksinim doğrulama durumu ---------------------------
    'ver.unverifiable': 'Testi yok',
    'ver.unverifiable.hint':
      'Bu gereksinimi doğrulayan hiçbir test senaryosu bağlı değil — doğrulanabilir hale gelmesi için en az bir test bağlanmalıdır.',
    'ver.pending': 'Doğrulanmayı Bekliyor',
    'ver.pending.hint':
      'Doğrulayan test senaryoları bağlı, ancak hepsi henüz geçmedi (sonuç bekleniyor).',
    'ver.suspect.hint':
      '{n} testin “Geçti” sonucu sayılmıyor: bağlantı şüpheli (gereksinim ya da test sonradan değişti). Bağlantıyı inceleyip şüpheyi temizleyin.',
    'ver.suspect.test':
      'Bu bağlantı şüpheli: gereksinim ya da test sonradan değişti. Şüphe temizlenene kadar sonuç sayılmaz.',
    'ver.verified': 'Doğrulandı',
    'ver.verified.hint':
      'Bu gereksinimi doğrulayan tüm test senaryoları geçti (geçerli koşum sonucu Geçti).',
    'ver.failed': 'Doğrulama Başarısız',
    'ver.failed.hint':
      'Bu gereksinimi doğrulayan en az bir test senaryosu kaldı (geçerli koşum sonucu Kaldı).',
    'ver.counterHint': '{ok}/{n} test geçti',
    'ver.title': 'Doğrulama',
    'ver.desc':
      'Doğrulama durumu bağlı test senaryolarının sonucundan türetilir; planlanan yöntemi analiz, muayene, gösterim ya da uygunluk belgesi içeren gereksinimlerde doğrulama faaliyetleri de hesaba katılır.',
    'ver.noTests': 'Bağlı doğrulayan test senaryosu yok.',
    'ver.summaryTitle': 'Doğrulama durumu dağılımı',
    'ver.unknownTest': 'Bilinmeyen test',
    'ver.resultPending': 'Sonuç bekleniyor',
    'dash.byVerification': 'Doğrulama durumu (gereksinim)',
    'dash.verified': 'Doğrulanmış gereksinim',
    'dash.verified.sub': '{n} gereksinimin {v} tanesi doğrulandı',
    'tbl.th.dal': 'DAL',
    'tbl.th.links': 'Bağlantı',
    'tbl.th.linksUp': 'Üst Bağlantılar',
    'tbl.th.linksDown': 'Alt Bağlantılar',
    'tbl.th.actions': 'İşlemler',
    // --- Issue #123: satir genisletme ile bag okumasi ---
    'links.expand': 'Bağlantıları göster',
    'links.collapse': 'Bağlantıları gizle',
    'links.panelTitle': 'İzlenebilirlik bağlantıları',
    'links.up': 'Üst bağlantılar',
    'links.down': 'Alt bağlantılar',
    'links.tests': 'Bağlı test senaryoları',
    'links.terms': 'Atanan sözlük terimleri',
    'links.none': 'Bağlantı yok',
    'links.openTarget': 'Bağlı kaydı aç',
    'links.orphan': 'Bağlantısız',
    'links.orphanTitle': 'Bu kaydın hiçbir izlenebilirlik bağlantısı yok (yetim kayıt).',
    'links.missingChild': 'Alt bağlantı yok',
    'links.missingChildTitle':
      'Bu türde en az bir alt bağlantı (bunu karşılayan alt gereksinim) kurulması beklenir.',
    'tbl.uncoveredBadge': 'KAPSAM DIŞI',
    'tbl.uncoveredTitle': 'Hiçbir test senaryosuna bağlı değil',
    'tbl.manageLinks': 'Bağlantıları yönet',
    'tbl.impact': 'Etki analizi',
    'tbl.edit': 'Düzenle',
    'tbl.delete': 'Sil',
    'tbl.th.testStatus': 'Test Durumu',
    'tbl.th.testResult': 'Doğrulama Sonucu',
    'tbl.th.approval': 'Onay',
    'tbl.th.approvalStatus': 'Onay Durumu',
    'tbl.view': 'Görüntüle',
    'tbl.locked': 'Onaylandı — kilitli',
    'tbl.suspectTitle': 'Şüpheli bağlantılar ({n}) — yönetmek için tıkla',
    'tbl.approved': 'Onaylandı',
    'tbl.pending': 'Onay bekliyor',
    'tbl.approvalDetail': 'Onay detayı',
    'tbl.approveTitle': 'Onayla',
    'tbl.rejectTitle': 'Reddet (Kaldı olarak işaretle) — tek yetkili yeterli',
    'tbl.rejectApprovalTitle': 'Reddet — onayı engeller (tüm yetkili üyelerin onayı gerekir)',
    'tbl.approvedTitle': 'Tüm onaylar tamamlandı',

    // --- Kayıtlı Görünümler (Saved Views, Issue #105) ---
    'sv.label': 'Görünüm',
    'sv.none': '(Görünüm yok)',
    'sv.mine': 'Görünümlerim',
    'sv.shared': 'Proje geneli',
    'sv.unsaved': 'kaydedilmedi',
    'sv.layout': 'Düzen',
    'sv.columns': 'Sütunlar',
    'sv.moveUp': 'Yukarı taşı',
    'sv.moveDown': 'Aşağı taşı',
    'sv.rows': 'Satır düzeni',
    'sv.pageSize': 'Sayfa başına kayıt',
    'sv.allRows': 'Tümü',
    'sv.sortBy': 'Sıralama ölçütü',
    'sv.sortDir': 'Sıralama yönü',
    'sv.sortCreatedAt': 'Oluşturma tarihi',
    'sv.sortUpdatedAt': 'Güncelleme tarihi',
    'sv.asc': 'Artan (A→Z, 1→9)',
    'sv.desc': 'Azalan (Z→A, 9→1)',
    'sv.save': 'Değişiklikleri kaydet',
    'sv.saveAs': 'Yeni görünüm olarak kaydet…',
    'sv.saveTitle': 'Görünümü kaydet',
    'sv.saveSub': 'Ekrandaki seçimleriniz bu adla saklanır.',
    'sv.name': 'Görünüm adı',
    'sv.namePh': 'Örn: Bekleyen maddeler',
    'sv.scope': 'Kapsam',
    'sv.scopeUser': 'Yalnızca ben',
    'sv.scopeProject': 'Proje geneli (paylaşılan)',
    'sv.makeDefault': 'Varsayılan yap',
    'sv.delete': 'Görünümü sil…',
    'sv.error': 'Görünüm işlemi başarısız oldu.',
    'sv.pageOf': 'Sayfa {page}/{pageCount} · {total} kayıt',
    'sv.prev': 'Önceki',
    'sv.next': 'Sonraki',
    'sv.menu': 'Görünümler',
    'sv.rename': 'Adını değiştir…',
    'sv.renameAsk': 'Görünümün adını değiştir',
    'sv.deleteWindow': 'Görünümü sil',
    'sv.deleteAsk': '“{name}” görünümü silinsin mi?',
    'sv.deleteConfirm': 'Sil',
    'sv.confirm': 'Kaydet',
    'sv.nameEmpty': 'Görünüm adını yazın.',
    'sv.nameTaken': 'Bu adda bir görünüm var.',
    'sv.share': 'Projeyle paylaş',
    'sv.browserOnly': 'Bu görünüm yalnız bu tarayıcıda saklanır.',
    // --- Zengin metin editörü (RTE) ---
    'rte.bold': 'Kalın',
    'rte.italic': 'İtalik',
    'rte.underline': 'Altı çizili',
    'rte.font': 'Yazı tipi',
    'rte.size': 'Boyut',
    'rte.color': 'Renk',
    'rte.ul': 'Madde işaretli liste',
    'rte.ol': 'Numaralı liste',

    'rte.image.label': 'Görsel',
    'rte.img.pasteHint':
      'Ekran görüntüsünü Ctrl+V ile yapıştırın veya metne PNG ya da JPEG sürükleyin.',
    'rte.img.uploading': 'Görsel yükleniyor…',
    'rte.img.uploadFailed': 'Görsel eklenemedi: {reason}',
    'rte.img.onlyImages':
      'Metne yalnızca PNG veya JPEG ekleyebilirsiniz. Diğer dosyaları dosya kütüphanesine yükleyin.',
    'rte.img.pastedName': 'Yapıştırılan görsel {stamp}',
    'rte.empty': 'Metin girilmemiş.',
    // --- Görüntüle / detay modalı ---
    'view.title': 'Kayıt detayı',
    'view.description': 'Metin',
    'view.readonly': 'Salt okunur (düzenleme yetkiniz yok veya kayıt kilitli).',
    'view.save': 'Metni kaydet',
    'view.saving': 'Kaydediliyor…',
    'view.close': 'Kapat',
    'view.meta.type': 'Seviye',
    'view.meta.field': 'Konu alanı',
    'view.meta.priority': 'Öncelik',
    'view.meta.status': 'Durum',
    'view.meta.dal': 'DAL',
    // --- Issue #57: versiyon geçmişi sekmesi ---
    'view.assignees': 'Atanan kişiler',
    'view.tab.detail': 'Detay',
    'view.tab.history': 'Geçmiş',
    'view.tab.comments': 'Yorumlar',
    'view.tab.commentsCount': 'Yorumlar ({n})',
    'comments.loading': 'Yorumlar yükleniyor…',
    'comments.loadError': 'Yorumlar yüklenemedi.',
    'comments.emptyTitle': 'Henüz yorum yok.',
    'comments.emptyHint': 'Bu kayıt hakkında ilk yorumu siz yapın.',
    'comments.placeholder': 'Yorumunuzu yazın…',
    'comments.add': 'Yorum ekle',
    'comments.adding': 'Ekleniyor…',
    'comments.addError': 'Yorum eklenemedi.',
    'comments.delete': 'Yorumu sil',
    'comments.deleteAria': '{name} adlı kullanıcının yorumunu sil',
    'comments.deleteTitle': 'Yorumu silme gerekçesi',
    'view.history.loading': 'Geçmiş yükleniyor…',
    'view.history.error': 'Sürüm geçmişi yüklenemedi.',
    'view.history.empty': 'Henüz sürüm kaydı yok.',
    'view.history.version': 'Sürüm',
    'view.history.changedAt': 'Değişim Tarihi',
    'view.history.changedBy': 'Değiştiren',
    'view.history.changedFields': 'Değişen Alanlar',
    'view.history.toggle': 'Sürümü görüntüle',
    'view.history.attributes': 'Öznitelikler',
    'view.history.yes': 'Evet',
    'view.history.no': 'Hayır',
    // --- Issue #57: şüpheli bağlar sayfası ---
    'suspect.subtitle':
      'İçerik değişen gereksinimlerin Karşılama / Doğrulama bağlantıları şüpheli işaretlenir; onay yetkisi olanlar temizleyebilir.',
    'suspect.totalSuffix': 'şüpheli kayıt',
    'suspect.empty': 'Şüpheli bağlantı yok.',
    'suspect.emptySub':
      'Tüm bağlantılar doğrulanmış durumda. İçerik değişince bağlantılar burada listelenir.',
    'suspect.reqsTitle': 'Şüpheli gereksinimler',
    'suspect.testsTitle': 'Şüpheli testler',
    'suspect.clearAll': 'Tümünü temizle',
    'suspect.clear': 'Temizle',
    'suspect.clearing': 'Temizleniyor…',
    'suspect.error': 'Temizleme başarısız.',
    // --- Onay matrisi modalı ---
    'apm.title': 'Onay detayı',
    'apm.subtitle': 'Consensus (uzlaşı) oy durumu. Tüm yetkililer onaylayınca kayıt kilitlenir.',
    'apm.voter': 'Onaylayan',
    'apm.role': 'Rol',
    'apm.state': 'Durum',
    'apm.voted': 'Onayladı',
    'apm.notVoted': 'Bekliyor',
    'apm.locked': 'Bu kayıt onaylandı ve kilitli.',
    'apm.pending': 'Henüz tüm onaylar tamamlanmadı — durum “Beklemede”.',
    'apm.unlock': 'Kilidi aç (Proje Yürütücüsü onayını geri çek)',
    'apm.unlocking': 'Açılıyor…',
    'apm.noVoters': 'Bu bileşen için onay yetkisi tanımlı personel yok; yalnızca PM onayı gerekir.',

    // Issue #126: kayit detayindaki kalici "Onaylar" paneli (ApprovalPanel).
    'approval.fourEyes':
      'Bu kaydı siz oluşturdunuz veya son değiştirdiniz, bu yüzden onaylayamazsınız. Başka bir yetkili onaylamalı.',
    'signature.title': 'Elektronik imza',
    'signature.intro': 'Bu işlem elektronik imza gerektiriyor. Devam etmek için parolanızı girin.',
    'signature.signer': 'İmzalayan',
    'signature.record': 'Kayıt',
    'signature.meaning': 'Anlamı',
    'signature.meaning.approve': 'Onay',
    'signature.meaning.reject': 'Red',
    'signature.meaning.withdraw': 'Oyu geri çekme',
    'signature.meaning.unlock': 'Kilit açma',
    'signature.password': 'Parola',
    'signature.sign': 'İmzala',
    'signature.invalid': 'Parola hatalı. Tekrar deneyin.',
    'signature.cancelled': 'İmza iptal edildi; işlem yapılmadı.',
    'apnl.signedAt': 'imzalandı {date}',
    'policy.title': 'Onay politikası',
    'policy.desc':
      'Bu projedeki onay ve red oylarının uyması gereken kurallar. Değişiklikler denetim kaydına yazılır.',
    'policy.readOnly': 'Onay politikasını yalnızca Proje Yürütücüsü değiştirebilir.',
    'policy.fourEyes': 'Hazırlayan kendi dokümanını onaylayamaz',
    'policy.fourEyesHint': 'Kaydı oluşturan veya son değiştiren kişi onaylayamaz.',
    'policy.signature': 'Elektronik imza',
    'policy.signatureHint': 'Her onay/red oyu parola ile imzalanır.',
    'policy.minApprovers': 'Asgari onaylayan sayısı',
    'policy.minApproversHint': 'Kayıt onaylanmadan önce gereken en az onay sayısı.',
    'policy.reason': 'Değişiklik gerekçesi',
    'policy.reasonPh': 'Politika neden değiştiriliyor?',
    'policy.save': 'Politikayı kaydet',
    'policy.saved': 'Onay politikası kaydedildi.',
    'policy.loadError': 'Onay politikası yüklenemedi.',
    'docs.uploadClearance': 'Gizlilik derecesi',
    'docs.thClearance': 'Gizlilik',
    'docs.changeClearance': 'Gizlilik derecesini değiştir',
    'docs.clearanceChanged': '"{name}" dosyasının gizlilik derecesi güncellendi.',
    'docs.clearanceScrubbed':
      '"{name}" dosyasının gizlilik derecesi güncellendi; {n} gereksinimin kaynak alıntısı gizlendi.',
    'docs.clearanceError': 'Gizlilik derecesi değiştirilemedi.',
    'docs.scrubTitle': 'Kaynak alıntıları gizlenecek',
    'docs.scrubBody':
      '“{name}” dosyasının gizlilik derecesi {level} olarak değiştirilirse aşağıdaki gereksinimlerde kaynak alıntıları gizlenecek. Devam edilsin mi?',
    'docs.scrubConfirm': 'Yükselt ve alıntıları gizle',
    'apnl.title': 'Onaylar',
    'apnl.approvers': 'Onaylayan',
    'apnl.rejecters': 'Reddeden',
    'apnl.waiting': 'Bekleniyor',
    'apnl.approvedCount': 'Onaylandı',
    'apnl.rejectedCount': 'Reddedildi',
    'apnl.showAll': 'Tümünü göster',
    'apnl.andMore': '… ve {n} kişi daha',
    'apnl.withdraw': 'Oyu geri çek',
    'apnl.addComment': 'Yorum ekle',
    'apnl.commentPlaceholder': 'Onay yorumu…',
    'apnl.commentSave': 'Kaydet',
    'apnl.invite': 'Onaya davet et',
    'apnl.inviteNone': 'Davet edilebilecek yetkili yok',
    'apnl.invitePick': 'Yetkili seçin…',
    'apnl.inviteSubmit': 'Davet et',
    'apnl.invited': 'Davetli',
    'apnl.departed': 'Ayrıldı',

    // --- StatCard / BreakdownBar / ScoreRing ---
    'stat.noData': 'Veri yok.',
    'stat.coverage': 'Test kapsamı',

    // --- Kapsam raporu ---
    'cov.scoreLabel': 'İzlenebilirlik kapsamı (%)',
    'cov.coverable': 'Kapsanabilir gereksinim',
    'cov.covered': 'Kapsanan',
    'cov.uncovered': 'Kapsam dışı',
    'cov.criticalWarn':
      '{n} adet DAL A/B seviyesinde gereksinim test edilmemiş — acil aksiyon gerektirir.',
    'cov.reportTitle': 'Test kapsamı raporu — teste bağlı olmayan gereksinimler',
    'cov.allCoveredTitle': 'Testi eksik gereksinim yok.',
    'cov.allCoveredSub':
      'Tüm gereksinimler en az bir teste bağlı; bu, testlerin geçtiği veya yeterli olduğu anlamına gelmez.',
    'cov.th.code': 'Kod',
    'cov.th.title': 'Başlık / Metin',
    'cov.th.type': 'Seviye',
    'cov.th.status': 'Durum',
    'cov.th.dal': 'DAL',
    'cov.th.risk': 'Risk',
    'cov.riskHigh': 'YÜKSEK',
    'cov.riskMed': 'ORTA',
    'cov.coveredList': 'Kapsanan gereksinimler',

    // --- Değişiklik tarihçesi (Audit) ---
    'audit.recordsSuffix': 'kayıt',
    'audit.searchPh': 'Kayıtlarda ara…',
    'audit.allActions': 'Tüm işlemler',
    'audit.noMatch': 'Eşleşen kayıt yok.',
    'audit.th.datetime': 'Tarih / Saat',
    'audit.th.user': 'Kullanıcı',
    'audit.th.action': 'İşlem',
    'audit.th.object': 'Nesne',
    'audit.th.detail': 'Detay',
    'audit.reason': 'Gerekçe',
    'trash.tab.requirement': 'Gereksinimler',
    'trash.tab.testcase': 'Testler',
    'trash.tab.glossary': 'Sözlük',
    'trash.th.code': 'Kod',
    'trash.th.title': 'Başlık',
    'trash.th.type': 'Seviye',
    'trash.th.deletedBy': 'Silen',
    'trash.th.deletedAt': 'Tarih',
    'trash.th.reason': 'Gerekçe',
    'trash.restore': 'Geri yükle',
    'trash.purge': 'Kalıcı sil',
    'trash.purgeTitle': 'Kalıcı sil',
    'trash.purgeWarn': 'Bu işlem geri alınamaz. Kayıt Çöp Kutusu’ndan da silinir.',
    'trash.empty': 'Çöp Kutusu boş.',
    'trash.loading': 'Yükleniyor…',
    'trash.unavailable': 'Bu özellik sunucuda etkin değil.',

    // --- Snapshotlar (Issue #8) ---
    'snapshot.new': 'Projenin bugünkü halini kaydet',
    'snapshot.createLocked': 'Kilitli Baseline oluştur',
    // --- Baseline: etiket / geri yukleme / fark (Issue #128) ---------------
    'snapshot.thLabel': 'Sürüm Etiketi',
    'snapshot.labelLabel': 'Sürüm Etiketi',
    'snapshot.labelPlaceholder': 'v1.0 · SRR · PDR · CDR',
    'snapshot.labelHint': 'Teslim/gözden geçirme noktasının kısa kodu. Zorunlu değildir.',
    'snapshot.descLabel': 'Açıklama',
    'snapshot.markBaseline': 'Kilitli baseline olarak işaretle',
    'snapshot.markBaselineHint':
      'Baseline dondurulur: içeriği değişmez ve normal yoldan silinemez.',
    'snapshot.reasonLabel': 'Gerekçe',
    'snapshot.reasonPlaceholder': 'Bu nokta neden donduruluyor?',
    'snapshot.reasonPrefix': 'Gerekçe',
    'snapshot.baselineBadge': 'Baseline',
    'snapshot.safetyBadge': 'Otomatik yedek',
    'snapshot.createFailed': 'Baseline oluşturulamadı.',
    'snapshot.updateFailed': 'Baseline güncellenemedi.',
    'snapshot.previewFailed': 'Önizleme alınamadı.',
    'snapshot.save': 'Kaydet',
    'snapshot.editMeta': 'Etiketi düzenle',
    'snapshot.editMetaTitle': 'Baseline bilgilerini düzenle',
    'snapshot.editMetaSub': 'Yalnızca etiket bilgileri değişir; baseline içeriği aynı kalır.',
    'snapshot.deleteBaseline': 'Baseline’ı sil (özel izin)',
    'snapshot.deleteBaselineWarning':
      'Bu bir BASELINE. Silmek dondurulmuş bir teslim noktasını kaldırır ve geri alınamaz.',
    'snapshot.restore': 'Bu kaydı geri yükle',
    'snapshot.restorePreviewTitle': 'Geri yükleme önizlemesi',
    'snapshot.restoreExplain':
      'Aşağıdaki değişiklikler uygulanacak. Onaylamadan hiçbir şey yazılmaz.',
    'snapshot.restoreContinue': 'Devam et',
    'snapshot.restoreReasonTitle': 'Geri yükleme gerekçesi',
    'snapshot.restoreWarning':
      'Proje verisi bu sürüme döner. Bu sürümden sonra oluşturulan kayıtlar Çöp Kutusu’na taşınır.',
    'snapshot.restoreLockNote':
      'Onay durumu ve kilitler de bu sürümdeki haline döner — kilitli kayıtlar işlemi engellemez.',
    'snapshot.restoreDoneTitle': 'Geri yükleme tamamlandı',
    'snapshot.restoreDoneBody': '"{name}" sürümüne geri dönüldü.',
    'snapshot.restoreSafetyNote':
      'İşlemi geri almak için "{name}" otomatik yedeğine dönebilirsiniz.',
    'snapshot.willAdd': 'Eklenecek',
    'snapshot.willTrash': 'Çöp kutusuna taşınacak',
    'snapshot.restoreTrashNote':
      'Bu Baseline’dan sonra oluşturulan kayıtlar silinmez, Çöp Kutusu’na taşınır. Oradan geri yüklenebilir.',
    'snapshot.notRestoredTitle': 'Geri yüklenemeyen {n} kayıt',
    'snapshot.notRestored.reason.unknown': 'Neden belirtilmedi',
    'snapshot.notRestored.reason.clearance': 'Bu kayda erişim izniniz yok',
    'snapshot.notRestored.reason.permission': 'Bu kayıt için yetkiniz yok',
    'snapshot.notRestored.reason.conflict':
      'Çakışma: kayıt kodu başka bir kayıt tarafından kullanılıyor',
    'snapshot.notRestored.reason.missingParent': 'Üst kaydı bulunamadı',
    'snapshot.willUpdate': 'Güncellenecek',
    'snapshot.willDelete': 'Silinecek',
    'snapshot.compare': 'Karşılaştır',
    'diff.title': 'Sürüm farkı',
    'diff.sub': 'İki baseline ya da baseline ↔ canlı durum karşılaştırması',
    'diff.from': 'Kaynak',
    'diff.to': 'Hedef',
    'diff.live': 'Canlı durum',
    'diff.run': 'Karşılaştır',
    'diff.failed': 'Fark alınamadı.',
    'diff.popupBlocked': 'Yazdırma penceresi engellendi; açılır pencerelere izin verin.',
    'diff.reportTitle': 'Sürüm farkı raporu',
    'diff.summary': '+{added} eklendi · -{removed} silindi · ~{changed} değişti',
    'diff.allStatuses': 'Tüm durumlar',
    'diff.allEntities': 'Tüm kayıt türleri',
    'diff.search': 'Kod, ad, terim veya alan ara…',
    'diff.noChanges': 'Bu süzgeçle fark yok.',
    'diff.empty': '—',
    'diff.thEntity': 'Tür',
    'diff.thRecord': 'Kayıt',
    'diff.thStatus': 'Durum',
    'diff.thChanges': 'Değişiklikler',
    'diff.status.added': 'Eklendi',
    'diff.status.removed': 'Silindi',
    'diff.status.changed': 'Değişti',
    'diff.entity.requirement': 'Gereksinim',
    'diff.entity.testcase': 'Test',
    'diff.entity.link': 'Bağlantı',
    'diff.entity.glossary': 'Sözlük',
    'diff.entity.attributeDef': 'Öznitelik',
    'diff.entity.externalLink': 'Kapsam dışı bağlantı',
    'diff.entity.captureMeta': 'Kayıt bilgileri',
    'diff.entity.thread': 'Yorum dizisi',

    // --- Baseline kapsamı: modül / set / kısmi restore (Issue #128) --------
    // Modül = sol menü sayfası; backend src/modules.js ile aynı anahtarlar.
    'module.req-system': 'Gereksinimler',
    'module.test-system': 'Testler',
    'module.glossary': 'Sözlük',
    'snapshot.scopeLabel': 'Kapsam',
    'snapshot.scopeProject': 'Tüm proje',
    'snapshot.scopeProjectHint':
      'Projedeki bütün modüller tek bir sürüm noktası olarak dondurulur.',
    'snapshot.scopeModule': 'Seçili modüller',
    'snapshot.scopeModuleHint':
      'Yalnızca seçtiğiniz modüller dondurulur. Her modülün sürüm numarası kendi başına ilerler.',
    'snapshot.scopeSetNote':
      '{n} modül seçildi: her modül için ayrı bir baseline alınır ve hepsi tek bir baseline seti altında toplanır.',
    'snapshot.scopeProjectBadge': 'Tüm proje',
    'snapshot.versionBadge': 'v{n}',
    'snapshot.restoreScopeProject': 'Kapsam: tüm proje.',
    'snapshot.restoreScopeModule': 'Kapsam: {modules}. Diğer modüllere dokunulmaz.',
    'snapshot.restoreExternalLinks':
      'Kapsam dışına giden {n} bağlantı referans olarak saklandı; geri yüklenmez.',
    'snapshot.restorePartial': 'Yalnızca seçili kayıtları geri yükle',
    'snapshot.restorePartialHint':
      'Kısmi geri yüklemede hiçbir kayıt silinmez; yalnızca seçtikleriniz bu sürümdeki haline döner.',
    'snapshot.restorePartialWarning':
      'Seçilen {n} kayıt bu sürümdeki haline döner. Başka hiçbir kayda dokunulmaz.',
    'snapshot.restoreNothingToPick': 'Geri yüklenecek kayıt yok.',
    'snapshot.action.add': 'Eklenecek',
    'snapshot.action.update': 'Güncellenecek',
    'snapshot.action.delete': 'Silinecek',

    // --- Kayıt üzerinde baseline görünürlüğü (Issue #128, madde 5) ---------
    'view.tab.baselines': 'Baseline’lar',
    'baselines.loading': 'Baseline’lar yükleniyor…',
    'baselines.error': 'Baseline listesi yüklenemedi.',
    'baselines.detailError': 'Bu baseline’daki hal yüklenemedi.',
    'baselines.intro':
      'Bu kayıt {n} sürüm noktasında yer alıyor. Detayı görmek için birine tıklayın.',
    'baselines.emptyTitle': 'Bu kayıt hiçbir baseline’da yer almıyor',
    'baselines.emptyDesc':
      'Henüz hiçbir sürüme girmemiş yeni bir kayıt. Modülü dondurulduğunda burada listelenecek.',
    'baselines.diffTitle': 'Bu sürümden bu yana değişenler',
    'baselines.unchanged': 'Bu sürümden bu yana değişmedi.',
    'baselines.liveDeleted': 'Bu kayıt canlı projede silinmiş; aşağıda dondurulmuş hali görünüyor.',
    'baselines.empty': '—',
    'snapshot.newTitle': 'Projenin bugünkü halini kaydet',
    'snapshot.newSub':
      'Kayıt “Elle alındı” sekmesine eklenir. “Baseline” sekmesine eklemek için kilitli Baseline seçeneğini işaretleyip gerekçe girin.',
    'snapshot.nameLabel': 'Kayıt Adı',
    'snapshot.namePlaceholder': 'Örn: Beta teslimi, 1. kilometre taşı',
    'snapshot.nameHint': 'Kısa, anlamlı bir isim girin (max 100 karakter).',
    'snapshot.confirmDelete':
      '"{name}" baseline’ını silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.',
    'snapshot.emptyTitle': 'Henüz proje kaydı yok',
    'snapshot.emptyDesc':
      'Kayıt aldığınızda burada görünür. Kaydı kilitlemek için pencerede Baseline seçeneğini işaretleyin.',
    'snapshot.totalItems': 'Toplam {count} öğe',
    'snapshot.createdAt': 'Oluşturulma: {date}',
    'snapshot.snapshotId': 'ID: {id}',
    'snapshot.tabRequirements': 'Gereksinimler',
    'snapshot.tabTestCases': 'Test senaryoları',
    'snapshot.tabGlossary': 'Sözlük terimleri',
    'snapshot.tabLinks': 'İzlenebilirlik bağlantıları',
    'snapshot.notOnAnyPage': 'Hiçbir menü sayfasına ait değil',
    'snapshot.sectionEmpty': 'Bu sayfada hiç kayıt yok.',
    'snapshot.noItems': 'Bu kayıtta {type} yok.',
    'snapshot.thName': 'Ad',
    'snapshot.thCreatedBy': 'Oluşturan',
    'snapshot.thCreatedAt': 'Tarih',
    'snapshot.thItems': 'Öğeler',
    'snapshot.thActions': 'İşlemler',
    'snapshot.thTextId': 'ID',
    'snapshot.thTitle': 'Başlık',
    'snapshot.thType': 'Tür',
    'snapshot.thStatus': 'Durum',
    'snapshot.thTerm': 'Terim',
    'snapshot.thDefinition': 'Tanım',
    'snapshot.thLinkId': 'Bağlantı ID',
    'snapshot.thLinkType': 'Bağlantı türü',
    'snapshot.thLinkDetail': 'Kaynak → Hedef',
    'snapshot.view': 'Görüntüle',
    'snapshot.delete': 'Sil',
    'snapshot.modalTitle': 'Baseline detayı',
    'snapshot.modalSub': 'Bu baseline, proje durumunun o anki salt-okunur kopyasıdır.',
    'snapshot.onlyLead': 'Bu kaydı Proje Yürütücüsü alabilir: {names}',
    'snapshot.onlyLeadNone':
      'Bu kaydı Proje Yürütücüsü alabilir. Bu projeye henüz Proje Yürütücüsü atanmamış.',
    'snapshot.onlyLeadAny': 'Bu kaydı Proje Yürütücüsü alabilir.',
    'snapshot.emptyDescMember': 'Alınan kayıtlar burada görünür.',
    'snapshot.compareNeedsOne': 'Karşılaştırmak için en az bir proje kaydı gerekir.',
    'snapshot.scopeNote':
      'Proje kaydı gereksinim ve test gibi maddeleri saklar. Doküman başlıklarını ve madde dışındaki metinleri içermez, karşılaştırmaz ve geri yüklemez.',
    'snapshot.scopeNoteHistory':
      'Doküman metinlerinin geçmişi her dokümanın Geçmiş bölümünde ayrıca saklanır.',
    'snapshot.kind.document': 'Doküman sürümleri',
    'snapshot.docSearch': 'Doküman adı, kodu veya sürümü ara',
    'snapshot.docCount': '{n} doküman sürümü',
    'snapshot.openVersion': 'Kayıtlı sürümü aç',
    'snapshot.recordScope': 'Kayıt kapsamı',
    'snapshot.showScope': 'Kapsamı göster',
    'snapshot.conflict.all':
      'Çakışma olduğu için geri yüklenemiyor. Aşağıdakileri giderip önizlemeyi yeniden açın.',
    'snapshot.conflict.picked':
      'Seçtiğiniz kayıtlarda çakışma var. Giderip önizlemeyi yeniden açın ya da bu kayıtların işaretini kaldırın.',
    'snapshot.conflict.skip':
      'Bu kayıtları dışarıda bırakmak için “{option}” seçeneğini işaretleyin.',
    'snapshot.conflict.other': 'başka bir {type}',
    'snapshot.conflict.code':
      '“{value}” kodu artık {holder} kaydında kullanılıyor. Önce o kaydın kodunu değiştirin.',
    'snapshot.conflict.codeInTrash':
      '“{value}” kodu çöp kutusundaki {holder} kaydında duruyor. O kaydı kalıcı silin ya da geri yükleyip kodunu değiştirin.',
    'snapshot.conflict.part':
      '{record} kaydının “{value}” parça numarası artık {holder} kaydında kullanılıyor. Önce orada numarayı değiştirin.',
    'snapshot.conflict.partInTrash':
      '{record} kaydının “{value}” parça numarası çöp kutusundaki {holder} kaydında duruyor. O kaydı kalıcı silin ya da geri yükleyip numarasını değiştirin.',

    // --- İzlenebilirlik matrisi ---
    'mtx.insufficient': 'Bu matris için yeterli gereksinim bulunmuyor.',
    'mtx.sourceTarget': 'Kaynak \\ Hedef',
    'trace.presets': 'Bağlantı türü',
    'trace.preset.req-req': 'Üst gereksinim → Alt gereksinim',
    'trace.preset.req-test': 'Gereksinim ↔ Test',
    'trace.presetStat': '{c}/{n} satır bağlı · %{pct}',
    'trace.rowLevel': 'Satır seviyesi',
    'trace.colLevel': 'Sütun seviyesi',
    'trace.level.allreq': 'Tüm Gereksinimler',
    'trace.level.test': 'Test Senaryoları',
    'trace.desc.satisfies':
      'Karşılama: satırdaki (üst) gereksinimi hangi sütundaki gereksinimin karşıladığını gösterir. Kırmızı satır/sütun hiçbir bağlantısı olmayan (boşluk) kayıttır.',
    'trace.desc.verifies':
      'Doğrulama: satırdaki gereksinimi hangi testin doğruladığını gösterir. Kırmızı satır doğrulanmamış gereksinim, kırmızı sütun hiçbir gereksinime bağlı olmayan testtir.',
    'trace.editMode': 'Bağlantı düzenleme modu (hücreye tıkla)',
    'trace.editHint':
      'Boş hücreye tıklayınca bağlantı kurulur; dolu hücreye tıklayınca gerekçeyle kaldırılır. Şüpheli bağlantılar sarı ⚠ ile işaretlidir.',
    'trace.created': 'Bağlantı kuruldu: {a} ↔ {b}',
    'trace.removed': 'Bağlantı kaldırıldı: {a} ↔ {b}',
    'trace.removeTitle': 'Bağlantıyı kaldır',
    'trace.removeConfirm': 'Bağlantıyı kaldır',
    'mtx.exportCsv': 'Matrisi CSV olarak indir',
    'mtx.stat.rows': 'Bağlı satır',
    'mtx.stat.cols': 'Bağlı sütun',
    'mtx.stat.links': 'Bağlantı sayısı',
    'mtx.stat.suspect': 'Şüpheli bağlantı',
    'mtx.search': 'Satır/sütunlarda ara',
    'mtx.onlyGaps': 'Yalnız bağlantısız (boş) satırlar',
    'mtx.noMatch': 'Süzgece uyan satır/sütun yok.',
    'mtx.empty': 'Boş',
    'mtx.rowSum': 'Satırdaki bağlantı sayısı',
    'mtx.clickAdd': 'bağlantı kur',
    'mtx.clickRemove': 'bağlantıyı kaldır',
    'mtx.suspect': 'şüpheli',
    'trace.intro':
      'Çift yönlü izlenebilirlik matrisi. Karşılaştırmak istediğiniz iki seviyeyi seçin; dolu hücreler kurulmuş bağlantıları, kırmızı satır/sütunlar bağlantısız kayıtları gösterir. Bağlantıları buradan (düzenleme modu) veya {req} sayfasından kurabilirsiniz.',
    'trace.openMap': 'Gereksinim haritası',

    // --- Gereksinim Haritası (Issue #122) ---
    //  Anahtarlar `mindmap.*` olarak kalır: aynı çizim motorunu Bileşenler
    //  sayfası (#129) da kullanır. Kullanıcıya görünen ad "Gereksinim
    //  Haritası"dır.
    'mindmap.intro':
      'İzlenebilirlik zincirini yukarıdan aşağıya dallanan bir harita olarak gösterir. Dal ucundaki noktaya tıklayarak dalı açın/kapatın; düğüme tıklayınca kaydın detayı açılır.',
    'mindmap.searchLabel': 'Haritada ara',
    'mindmap.searchPlaceholder': 'Kod veya başlık ara…',
    'mindmap.searchFind': 'Bul',
    'mindmap.searchNext': 'Sonraki',
    'mindmap.searchMiss': 'Eşleşen kayıt bulunamadı.',
    'mindmap.searchHits': '{n} eşleşme bulundu — "Sonraki" ile aralarında gezinebilirsiniz.',
    'mindmap.level.requirement': 'Gereksinim',
    'mindmap.level.system': 'Sistem',
    'mindmap.level.subsystem': 'Alt Sistem',
    'mindmap.level.test': 'Test',
    'mindmap.expandAll': 'Tümünü aç',
    'mindmap.collapseAll': 'Tümünü kapat',
    'mindmap.counts': '{visible} / {total} düğüm · {links} bağlantı',
    'mindmap.empty': 'Bu projede henüz haritalanacak bir kayıt yok.',
    'mindmap.truncated':
      'Harita {n} düğümde kesildi. Okunabilirlik ve performans için bazı dalları kapatın.',
    'mindmap.exportError': 'Harita dışa aktarılamadı.',
    'mindmap.canvasLabel': 'Gereksinim haritası',
    'mindmap.expandBranch': '{id} dalını aç ({n} alt kayıt)',
    // Issue #140: haritada kutunun ÜRÜN mü GEREKSİNİM mi olduğunu söyleyen
    // etiketler (kutu üstü kimlik satırı + ekran okuyucu).
    'mindmap.componentTag': 'BİLEŞEN',
    'mindmap.kindComponent': 'Bileşen (ürün)',
    'mindmap.kindRequirement': 'Gereksinim',
    'mindmap.collapseBranch': '{id} dalını kapat',
    // Issue #155: kutunun sag ust kosesindeki "+" — alt kayit ekler.
    'mindmap.addChild': '{name} altına alt bileşen ekle',
    'mindmap.zoomIn': 'Yakınlaştır',
    'mindmap.zoomOut': 'Uzaklaştır',
    'mindmap.fit': 'Ekrana sığdır',
    'mindmap.resetZoom': 'Yakınlaştırmayı sıfırla',

    // --- Bileşenler (Issue #129: bileşen bazlı görünüm) ---
    'comp.view': 'Görünüm',
    'comp.view.map': 'Harita',
    'comp.canvasLabel': 'Bileşen haritası',
    'comp.view.list': 'Liste',
    'comp.layout': 'Düzen',
    'comp.layout.tree': 'Ağaç',
    'comp.layout.treeHint':
      'Klasik şema: üst kutunun altında kardeşler yan yana dallanır (yukarıdan aşağı).',
    'comp.layout.compact': 'Sıkışık',
    'comp.layout.compactHint':
      'Alt kırılımı olmayan kardeşler üst kutunun altında zincir olur; harita daralır, aşağı uzar.',
    'comp.mapHint':
      'Kutuya tıkla: kayıt detayı (ID + açıklama) · dal ucundaki noktaya tıkla: aç / kapat · tekerlek veya sürükle: kaydır · Ctrl + tekerlek: yakınlaştır',
    'comp.mapHintAdd': 'Kutunun üzerine gel, köşedeki + ile alt bileşen ekle',
    'comp.mapCounts': '{visible} / {total} düğüm',
    'comp.projectRoot': 'Proje',
    'comp.search': 'Bileşen ara…',
    'comp.summary': '{n} gereksinim · {v} doğrulandı',
    'comp.componentCount': '{n} bileşen',
    'comp.reqCount': '{n} gereksinim',
    'comp.noMatch': 'Aramayla eşleşen bileşen yok.',
    'comp.noRows': 'Bu bileşende gereksinim yok.',
    'comp.selectHint': 'Soldaki listeden bir bileşen seçin.',
    'comp.th.outline': 'TİD No',
    'comp.th.textId': 'Text ID',
    'comp.th.title': 'Başlık',
    'comp.th.text': 'Gereksinim Metni',
    'comp.th.linked': 'Bağlı SGD',
    'comp.th.method': 'Doğrulama Yöntemi',
    'comp.linkedUp': 'Karşıladığı üst kayıt',
    'comp.linkedDown': 'Bunu karşılayan alt kayıt',
    'comp.method.T': 'T — Test',
    'comp.method.M': 'M — Muayene',
    'comp.method.D': 'D — Demonstrasyon',
    'comp.method.A': 'A — Analiz',
    'comp.method.CoC': 'CoC — Uygunluk Beyanı',
    'comp.method.none': '—',
    'comp.method.derived': 'Bağlı test senaryolarından türetildi',
    'comp.method.missing':
      'Doğrulama yöntemi belirtilmemiş (projeye "Doğrulama Yöntemi" özniteliği eklenebilir).',
    'comp.rowOpen': 'Detayı aç',
    'comp.exportCsv': 'CSV',
    'comp.exportPdf': 'PDF',
    'comp.exportError': 'Dışa aktarılamadı. Tarayıcı açılır pencereyi engellemiş olabilir.',
    'comp.printTitle': 'Bileşen bazlı gereksinim listesi',

    // --- Elle tanımlanan bileşenler (Issue #138) ---
    'comp.manualTitle': 'Bileşenler',
    'comp.manualEmpty':
      'Henüz bileşen yok. Yukarıdaki “Yeni bileşen ekle” ile ürün bileşenlerinizi tanımlayın.',
    'comp.emptyManual':
      'Henüz bileşen tanımlanmadı. Yukarıdaki “Yeni bileşen ekle” ile başlayın; gereksinimleri sonradan bağlayabilirsiniz.',
    'comp.addComponent': 'Yeni bileşen ekle',
    'comp.addChild': 'Alt bileşen ekle',
    'comp.addTitle': 'Yeni bileşen',
    'comp.editTitle': 'Bileşeni düzenle',
    'comp.edit': 'Bileşeni düzenle',
    'comp.delete': 'Bileşeni sil',
    'comp.deleteTitle': 'Bileşeni sil',
    'comp.deleteWarning':
      'Bu bileşenin {children} alt bileşeni ve {requirements} bağlı gereksinimi var. Alt bileşenler de silinir; gereksinimler SİLİNMEZ, yalnızca bağlantıları kaldırılır.',
    'comp.moveUp': 'Yukarı taşı',
    'comp.moveDown': 'Aşağı taşı',
    'comp.nameLabel': 'Bileşen adı',
    'comp.nameRequired': 'Bileşen adı zorunludur.',
    'comp.partNoLabel': 'Parça No (isteğe bağlı)',
    'comp.partNoOptional': 'Boş bırakılabilir; numarayı sonradan da verebilirsiniz.',
    'comp.partNoSuggested': 'Önerilen numara: {partNo} — değiştirebilir veya silebilirsiniz.',
    'comp.parentHint': 'Üst bileşen: {name}',
    'comp.save': 'Kaydet',
    'comp.saveError': 'Kaydedilemedi.',
    'comp.linkRequirements': 'Gereksinim bağla',
    'comp.linkTitle': '“{name}” bileşenine gereksinim bağla',
    'comp.linkSearch': 'Gereksinim ara…',
    'comp.linkNoRows': 'Bağlanabilecek gereksinim bulunamadı.',
    'comp.linkedElsewhere': 'başka bileşende',
    'comp.linkSelectAll': 'Listedekilerin tümünü seç',
    // Issue #140: bileşen bir ÜRÜNDÜR; gereksinim ona bağlanan ayrı bir kayıt.
    'comp.kindComponent': 'Bileşen',
    'comp.kindRequirement': 'Gereksinim',
    'comp.requirementsOf': 'Bu bileşene bağlı gereksinimler',
    'comp.legendComponent': 'Köşeli kutu: bileşen (ürün)',
    'comp.linkSelectedCount': '{n} gereksinim seçili',
    'comp.importFromPbs': 'Ürün ağacından içe aktar',

    // --- Etki Analizi (Impact Analysis) ---
    'impact.title': 'Etki analizi',
    'impact.subtitle':
      '{id} değiştiğinde etkilenen testler, üst gereksinimler ve dokümanlar (Karşılama / Doğrulama bağlantılarından hesaplanır).',
    'impact.changed': 'Değişti',
    'impact.reviewNeeded': 'Gözden geçirilmeli',
    'impact.testsRerun': '{n} bağlı test tekrar çalıştırılmalı',
    'impact.testsReview': '{n} bağlı test etkilenebilir, gözden geçirin',
    'impact.docsUpdate': '{n} ilgili doküman güncellenmeli',
    'impact.topOfChain': 'İzlenebilirlik zincirinin en üstü — başka üst gereksinim yok.',
    'impact.empty': 'Bu gereksinime bağlı test, üst gereksinim veya ilişkili doküman bulunamadı.',
    'impact.downstream.title': 'Etkilenenler (alt gereksinimler ve testler) ({n})',
    'impact.downstream.none': 'Alt gereksinim veya test etkilenmiyor.',
    'impact.downstream.verifies': '{id} doğrular',
    'impact.upstream.title': 'Dayanak (üst gereksinimler) ({n})',
    'impact.summary.tests': 'Etkilenen test',
    'impact.summary.parents': 'Üst gereksinim',
    'impact.summary.docs': 'Doküman',

    // --- AI Belge Analizi ---
    'doc.title': 'Yapay zekâ ile doküman analizi',
    'doc.intro1': 'Bir gereksinim dosyası yükleyin (',
    'doc.intro2':
      ') veya metni yapıştırın. Bulunan gereksinimler için seviye ve konu alanı önerilir, DO-178C kalite puanı hesaplanır. Seçtiklerinizi içe aktarabilirsiniz.',
    'doc.uploadBtn': 'Dosya yükle',
    'doc.pastePh': '…veya gereksinim metnini buraya yapıştırın.',
    'doc.analyzing': 'Analiz ediliyor…',
    'doc.analyze': 'Analiz et',
    'doc.tryExample': 'Örnek metinle dene',
    'doc.clear': 'Temizle',
    'doc.fileError': 'Dosya okunamadı.',
    'doc.emptyError': 'Önce bir dosya yükleyin ya da metin yapıştırın.',
    'doc.importError': 'İçeri aktarma sırasında hata oluştu.',
    'doc.imported': '{n} gereksinim Gereksinimler sayfasına (Taslak olarak) aktarıldı.',
    'doc.stat.extracted': 'Çıkarılan gereksinim',
    'doc.stat.scanned': '{n} cümle tarandı',
    'doc.stat.avgQuality': 'Ortalama kalite',
    'doc.stat.qualityScore': 'Gereksinim kalite skoru (sezgisel)',
    'doc.stat.measurable': 'Ölçülebilir',
    'doc.stat.measurableSub': '{m} / {e} sayısal kriterli',
    'doc.stat.vague': 'Muğlak / zayıf',
    'doc.stat.vagueSub': '{v} muğlak · {w} test edilemez',
    'doc.recommendations': 'AI önerileri',
    'doc.byType': 'Türe göre dağılım',
    'doc.byCat': 'Konu alanına göre dağılım',
    'doc.extractedTitle': 'Çıkarılan gereksinimler',
    'doc.selectedCount': '{n} seçili',
    'doc.importSelected': 'Seçilenleri içe aktar',
    'doc.noneFound': 'Metinde gereksinim bulunamadı.',
    'doc.allImported': 'Tüm gereksinimler aktarıldı.',
    'doc.th.candidate': 'Aday Gereksinim',
    'doc.th.type': 'Seviye',
    'doc.th.domain': 'Konu alanı',
    'doc.th.quality': 'Kalite',
    'doc.quality.ok': 'Uygun',
    'doc.quality.warning': 'İyileştir',
    'doc.quality.error': 'Zayıf',
    // --- Online AI motoru (LM Studio + Gemma köprüsü) ---
    'doc.engine.label': 'Analiz Motoru',
    'doc.engine.online': 'Yapay Zeka (Gemma · LM Studio)',
    'doc.engine.offline': 'Yerel motor (offline)',
    'doc.engine.online.badge': 'CANLI AI',
    'doc.engine.connected': 'Motor bağlı · {model}',
    'doc.engine.disconnected': 'AI motoruna ulaşılamadı. Servis ve LM Studio açık mı?',
    'doc.ai.err.disabled':
      'AI servisi bu kurulumda etkin değil (yönetici AI_BRIDGE_URL tanımlamalı). Yerel motoru kullanabilirsiniz.',
    'doc.ai.err.clearance':
      'Dosyanın gizlilik derecesi analiz sınırını aşıyor. Dosya yapay zekâ servisine gönderilmedi.',
    'doc.ai.err.tooLarge': 'Dosya veya metin analiz için çok büyük. Daha kısa bir bölüm seçin.',
    'doc.ai.err.busy':
      'AI servisi meşgul veya istek sınırına ulaşıldı; biraz sonra tekrar deneyin.',
    'doc.ai.err.timeout':
      'AI servisi zamanında yanıt vermedi. Daha az madde isteyip tekrar deneyin.',
    'doc.ai.err.unavailable':
      'AI servisine ulaşılamadı veya geçerli bir yanıt vermedi. Servis ve LM Studio açık mı?',
    'doc.ai.err.forbidden': 'AI ile gereksinim üretmek için gereksinim ekleme yetkisi gerekir.',
    'doc.ai.truncated': 'Modele yalnızca ilk {n} karakter gönderildi.',
    'doc.engine.checking': 'Motor kontrol ediliyor…',
    'doc.engine.lmOffline': 'Servis açık ama LM Studio erişilemiyor.',
    'doc.counts.title': 'Kaç gereksinim üretilsin?',
    'doc.counts.user': 'Müşteri',
    'doc.counts.system': 'Sistem',
    'doc.counts.subsystem': 'Alt Sistem',
    'doc.generate': 'Yapay Zeka ile Üret',
    'doc.generating': 'Model üretiyor… (birkaç dakika sürebilir)',
    'doc.row.regenerate': 'Yeniden üret',
    'doc.row.delete': 'Sil',
    'doc.regenerating': 'Yeniden üretiliyor…',
    'doc.needDocFirst': 'Önce bir dosya yükleyin ya da metin yapıştırın.',
    'doc.engine.hint':
      'Yapay zekâ, metinden istediğiniz sayıda müşteri, sistem veya alt sistem gereksinimi üretir. Seçtiklerinizi içe aktarın ve testlerle eşleştirin.',
    'doc.aiReviewNote':
      'Bunlar yapay zeka üretimi taslaklardır; içe aktarmadan önce gözden geçirin. Beğenmediklerinizi "Sil" veya "Yeniden Üret" ile düzenleyin.',
    'doc.online.total': 'Üretilen gereksinim',
    'doc.th.actions': 'İşlem',

    // --- Gereksinim formu ---
    'form.codeRequired': 'Kod (text_id) zorunludur.',
    'form.saveError': 'Kayıt sırasında hata oluştu.',
    'form.editTitle': 'Gereksinimi düzenle',
    'form.newTitle': 'Yeni gereksinim',
    'form.fillAll': 'Metin veya başlık girin',
    'form.cancel': 'İptal',
    'form.saving': 'Kaydediliyor…',
    'form.saveChanges': 'Değişiklikleri kaydet',
    'form.create': 'Gereksinim oluştur',
    'form.code': 'Kod (text_id)',
    'form.titleLabel': 'Başlık (isteğe bağlı)',
    'form.titlePh': 'Kısa başlık — boş bırakılırsa metin gösterilir',
    'form.desc': 'Metin',
    'form.descPh': 'Örn: Sistem arama yapılırken 50 ms içinde tepki vermelidir.',
    'form.aiTitle':
      'Gereksinim kalite analizi yap (yerel sezgisel denetim — internet bağlantısı gerektirmez)',
    'form.aiAnalyze': 'AI Analiz',
    'form.aiResult': 'Kalite analizi:',
    'form.aiScore': 'Skor:',
    'form.ai.ok': 'Uygun',
    'form.ai.warning': 'Dikkat Gerekli',
    'form.ai.error': 'Test Edilemez',
    'form.type': 'Seviye',
    'form.domain': 'Konu alanı',
    'form.priority': 'Öncelik',
    'form.status': 'Durum',
    'form.dal': 'DAL',
    'form.auto': '(otomatik)',
    'form.statusAutoTitle': 'Durum, bağlı test senaryolarından otomatik hesaplanır.',
    'form.statusAutoNote': 'Otomatik · bağlı test senaryolarından hesaplanır',

    // --- Bağ yöneticisi (LinkManager) ---
    'link.title': 'İzlenebilirlik bağlantıları',
    'link.close': 'Kapat',
    'link.targetLabel': 'Hedef',
    'link.select': 'Seçiniz…',
    'link.linkBtn': 'Bağla',
    'link.noCandidates': 'Bu tür için uygun (ve henüz bağlı olmayan) hedef bulunmuyor.',
    'link.sec.satisfiedBy': 'Karşılayan alt gereksinimler',
    'link.sec.verifiedBy': 'Doğrulayan test senaryoları',
    'link.sec.verifies': 'Doğruladığı gereksinimler',
    'link.unlinkTitle': 'Bağlantıyı kopar',

    // --- Yeni navigasyon (hiyerarşi + projeler) ---
    'nav.hierarchy': 'Hiyerarşi',
    'nav.reqSystem': 'Gereksinimler',
    'nav.testSystem': 'Testler',
    'nav.glossary': 'Sözlük',
    'nav.projects': 'Projeler',
    'nav.pbsTree': 'Gereksinim hiyerarşisi',
    // --- Parca No (Issue #135) — Bilesenler sayfasinda ---------------------
    'partno.label': 'Parça No',
    'partno.column': 'Parça No',
    'partno.none': '—',
    'partno.edit': 'Parça No düzenle',
    'partno.save': 'Kaydet',
    'partno.cancel': 'İptal',
    'partno.hint': 'Biçim: {format}',
    'partno.blockLabel': 'Alt parça bloğu',
    'partno.blockHint':
      'Bu dalın çocuklarına vereceği önek (örn. 320). Boşsa kendi bloğu kullanılır.',
    'partno.settings': 'Ürün ağacı ayarları',
    'partno.formatLabel': 'Parça No Biçimi',
    'partno.formatHint': "'N' rakam, diğer karakterler ayıraçtır (örn. NNN.NN.NNN).",
    'partno.blockStepLabel': 'Kök Blok Adımı',
    'partno.blockStepHint':
      'Yeni kök dallara blok atanırken kullanılan adım (örn. 10 → 010, 020…).',
    'partno.assigned': '{n} bileşene Parça No atandı.',
    'partno.issues': '{n} Parça No bulgusu',
    'partno.issue.severity': 'Seviye',
    'partno.issue.code': 'Tür',
    'partno.issue.message': 'Açıklama',
    'partno.severity.error': 'Hata',
    'partno.severity.warn': 'Uyarı',
    'partno.severity.info': 'Bilgi',
    'partno.code.DUPLICATE_PART_NO': 'Parça No çakışması',
    'partno.code.DUPLICATE_SIBLING_NAME': 'Aynı adlı kardeş',
    'partno.code.INVALID_FORMAT': 'Biçime uymayan Parça No',
    'partno.code.BLOCK_MISMATCH': 'Blok aralığı dışında',
    'partno.code.ORPHAN': 'Üstsüz düğüm',
    'partno.code.CYCLE': 'Döngü',
    'partno.code.MAX_DEPTH': 'Derinlik aşımı',
    'partno.code.MISSING_PART_NO': 'Parça No yok',
    'nav.components': 'Bileşenler',
    // Issue #140: bilesene bagli gereksinimler menude otomatik gorunur.
    'nav.componentRequirements': '{name} gereksinimleri',
    'nav.myWork': 'Bana atananlar',
    'myWork.records': 'atanmış kayıt',
    'myWork.requirements': 'Gereksinimler',
    'myWork.tests': 'Test senaryoları',
    'myWork.empty': 'Size atanmış kayıt yok.',
    'myWork.pmNote':
      'Bu sayfa personel oturumuna özeldir: atamalar personele yapılır, Proje Yürütücüsüne değil.',
    'nav.groupRequirements': 'Gereksinimler',
    'nav.groupTests': 'Testler',
    'nav.manageMenu': 'Menüyü düzenle',

    // --- Menü düzeni yönetimi (NavManager) ---
    'navmgr.title': 'Menü düzeni',
    'navmgr.hint':
      'Grup ekleyip silebilir, sayfaları gruplar arasında taşıyabilirsiniz. Sayfaların kendisi (gereksinim/test türleri) sabittir. Bir grubu silerseniz içindeki sayfalar kaybolmaz, grupsuz seviyeye taşınır.',
    'navmgr.newGroupPlaceholder': 'Yeni grup adı',
    'navmgr.addGroup': 'Grup ekle',
    'navmgr.groups': 'Gruplar',
    'navmgr.noGroups': 'Henüz grup yok.',
    'navmgr.pages': 'Sayfalar',
    'navmgr.ungrouped': '— Grupsuz —',
    'navmgr.rename': 'Yeniden adlandır',
    'navmgr.moveUp': 'Yukarı taşı',
    'navmgr.moveDown': 'Aşağı taşı',
    'navmgr.delete': 'Sil',
    'navmgr.save': 'Kaydet',
    'navmgr.addPage': 'Sayfa ekle',
    'navmgr.removePage': 'Sayfayı menüden kaldır',
    'navmgr.addPageHint':
      'Yeni sayfa, var olan bir gereksinim veya test türünü temel alır. Konu alanı süzgeci seçerseniz sayfa yalnızca o alanın kayıtlarını gösterir.',
    'navmgr.pageType': 'Temel tür',
    'navmgr.pageName': 'Sayfa adı',
    'navmgr.pageNamePlaceholder': 'Örn. Haberleşme Gereksinimleri',
    'navmgr.pageFilter': 'Konu alanı süzgeci (isteğe bağlı)',
    'navmgr.noFilter': '— Süzgeç yok (tümü) —',
    'navmgr.deleteConfirm':
      '"{name}" grubu silinecek. İçindeki sayfalar silinmez, grupsuz seviyeye taşınır.',
    'navmgr.pageCount': '{n} sayfa',

    // --- Silme gerekçesi (izlenebilirlik) ---
    'delreason.title': 'Silme gerekçesi',
    'delreason.hint':
      'Bu işlem kaydı kalıcı olarak siler. Nedenini kısaca yazın. Yazdığınız metin Değişiklik Geçmişi’nde saklanır.',
    'delreason.tooShort': 'Gerekçe en az {n} karakter olmalı.',
    'delreason.confirm': 'Sil',

    // --- Ürün Ağacı (PBS) ---
    'page.pbsTree.title': 'Gereksinim hiyerarşisi',
    'page.pbsTree.sub':
      'Karşılama bağlantılarıyla kurulan gereksinim kırılımı — alt kırılımlar açtıkça yüklenir',
    'page.components.title': 'Bileşenler',
    'page.components.sub': 'Bileşen bazlı görünüm — seçilen bileşenin tüm gereksinimleri',
    'page.myWork.title': 'Bana atananlar',
    'page.myWork.sub': 'Sorumlusu olduğunuz gereksinimler ve test senaryoları',
    'tree.search': 'Gereksinim ara (kod veya başlık) — sonuca tıkla, ağaçta aç',
    'tree.expand': 'Alt kırılımları aç',
    'tree.collapse': 'Alt kırılımları kapat',
    'tree.empty': 'Bu projede henüz gereksinim yok.',
    'tree.error': 'Ağaç yüklenemedi.',
    'tree.locked': 'Onaylandı ve kilitli — taşınamaz',
    'tree.dropToRoot': 'Köke taşımak için buraya bırak',
    'pbs.addRequirement': 'Gereksinim ekle',
    'prefix.button': 'Kod öneki',
    'prefix.title': 'Kod öneki (text_id)',
    'prefix.hint':
      'Kodların yapısı: <önek>-<TÜR>-<NUMARA>. Tür (USR/SYS/SW/HW/TC-*/GLO) ve numara otomatiktir. Burada yalnızca baştaki proje önekini değiştirirsiniz.',
    'prefix.label': 'Yeni önek',
    'prefix.preview': 'Önizleme',
    'prefix.migrate': 'Mevcut kayıtları da yeni öneke taşı',
    'prefix.migrateHint':
      'Tüm gereksinim, test ve sözlük kodları yeni önekle güncellenir. Numaralar korunur; eski kodlar değişiklik geçmişinde saklanır ve bir daha kullanılmaz. İşaretlemezsen yalnızca bundan sonra oluşturulanlar yeni öneki alır.',
    'prefix.submit': 'Öneki güncelle',
    'proj.codePrefix': 'Kod öneki (text_id)',
    'proj.prefix.change': 'Kod önekini değiştir',
    'proj.typePrefix.title': 'Kayıt türlerinin kısaltmaları',
    'proj.typePrefix.hint':
      'Her madde türünün kimliğinde kullanılacak kısa kod (örnek: {ornek}). Verilen kimlikler sonradan değişmez. Önek daha sonra yalnız yeni kayıtlar için değiştirilebilir.',
    'proj.typePrefix.invalid':
      'Madde türü önekleri 1–12 karakter olmalı, yalnız büyük harf, rakam ve tire içermeli ve birbirinden farklı olmalıdır.',
    'proj.codePrefixHint': 'Gereksinim ve test kodları bu önekle üretilir. Örnek: {ornek}',
    'tbl.th.section': 'Bölüm',
    'tree.split': 'Bu gereksinimi böl',
    'tree.merge': 'Birleştir',
    'tree.selected': '{n} seçili',
    'tree.clearSelection': 'Seçimi temizle',
    'tree.selectRow': '{id} seç',

    // --- Bölme (split) ---
    'split.title': 'Gereksinimi böl',
    'split.info':
      'Orijinal gereksinim ve tüm bağlantıları/testleri olduğu gibi korunur. Yeni parçalar aynı üst gereksinime bağlanır, ancak test ve sözlük bağlantıları olmadan başlar.',
    'split.newParts': 'Yeni parçalar',
    'split.partPlaceholder': 'Yeni gereksinim başlığı',
    'split.addPart': 'Parça ekle',
    'split.removePart': 'Parçayı kaldır',
    'split.needTitle': 'En az bir parça başlığı girin.',
    'split.submit': 'Böl',

    // --- Birleştirme (merge) ---
    'merge.title': 'Gereksinimleri birleştir',
    'merge.warning':
      'Bu işlem geri alınamaz: {n} gereksinim SİLİNECEK. Tüm bağlantıları ve alt gereksinimleri hayatta kalan gereksinime aktarılır. Silinen kodlar (text_id) bir daha kullanılamaz.',
    'merge.survivor': 'Hayatta kalan',
    'merge.toDelete': 'Silinecekler',
    'merge.submit': 'Birleştir',
    'merge.notSiblings':
      'Yalnızca aynı üst gereksinime bağlı (kardeş) gereksinimler birleştirilebilir.',
    'merge.notSameType': 'Yalnızca aynı türdeki gereksinimler birleştirilebilir.',

    // --- Yeni sayfa başlıkları (Topbar) ---
    'page.reqComponent.title': 'Bileşen gereksinimleri',
    'page.reqComponent.sub':
      'Bu bileşene ve alt bileşenlerine bağlı tüm gereksinimler (seviye farkı gözetmeksizin)',
    'page.reqSystem.title': 'Gereksinimler',
    'page.reqSystem.sub': 'Gereksinimleri oluştur, düzenle ve bağla',
    'page.testSystem.title': 'Testler',
    'page.testSystem.sub': 'Gereksinimleri doğrulayan test senaryoları',
    'page.glossary.title': 'Sözlük',
    'page.glossary.sub': 'Proje terimleri ve gereksinimlere atamaları',

    // --- Proje seçimi ---
    'proj.savedTitle': 'Kayıtlı projeler',
    'proj.savedSub': 'Çalışmak istediğiniz projeyi seçin ya da yeni bir proje oluşturun.',
    'proj.pickToStart': 'Başlamak için bir proje seçin',
    'proj.new': 'Yeni proje',
    'proj.newSub': 'Proje boş başlar. Dokümanları oluşturup birbirine bağlayabilirsiniz.',
    'proj.name': 'Proje Adı',
    'proj.namePh': 'Örnek: Ofis Dokümanları',
    'proj.desc': 'Açıklama',
    'proj.descPh': 'Projenin kısa açıklaması (opsiyonel)',
    'proj.create': 'Oluştur',
    'proj.nameRequired': 'Proje adı zorunludur.',
    'proj.empty': 'Henüz proje yok',
    'proj.emptySub': 'İlk projenizi oluşturarak başlayın.',
    'proj.noDesc': 'Açıklama yok.',
    'proj.open': 'Aç',
    'proj.loadError': 'Projeler yüklenemedi',
    'proj.deleteConfirm': '"{name}" projesi ve tüm verileri silinecek. Onaylıyor musunuz?',
    'proj.deleteWarning':
      'Bu proje içindeki tüm gereksinimler, testler, bağlantılar ve geçmiş kalıcı olarak silinecek. Bu işlem geri alınamaz.',
    'proj.deletedLog': 'Silinen projeler',
    'proj.deletedEmpty': 'Henüz silinen proje yok.',
    'proj.stat.reqs': 'gereksinim',
    'proj.stat.tests': 'test',
    'proj.stat.links': 'bağlantı',
    'proj.numberExample': 'Kayıtlar {code} gibi numaralanır.',
    'proj.documents': '{n} doküman',
    'proj.stat.items': '{n} madde',
    'proj.engineering': 'Mühendislik ekranları görünsün',
    'proj.engineering.help':
      'Ürün ağacı, arayüz yönetimi, V-Model rehberi ve test sayıları. Yalnız ofis dokümanı hazırlanacaksa kapatın. Sonradan Proje Ayarları, Uzman Modüller sekmesinden açılır.',
    'proj.documents.one': '1 doküman',

    // --- Proje uyeligi (Issue #103) ---
    'member.title': 'Erişim yönetimi',
    'member.subtitle': 'Proje üyelerini yönetin',
    'member.members': 'Mevcut üyeler',
    'member.addUser': 'Kişi ekle',
    'member.searchPh': 'Kullanıcı ara...',
    'member.user': 'Kullanıcı',
    'member.role': 'Rol',
    'member.clearance': 'Gizlilik derecesi',
    'member.joined': 'Katılım',
    'member.add': 'Ekle',
    'member.remove': 'Çıkar',
    'member.noMembers': 'Henüz üye yok.',
    'member.noCandidates': 'Eklenebilecek kullanıcı bulunamadı.',
    'member.loadError': 'Üyeler yüklenemedi',
    'member.removeConfirm': '"{name}" üyeliğini sonlandırmak istediğinize emin misiniz?',

    // --- Alan (Field) yöneticisi ---
    'form.field': 'Konu alanı',
    'form.fieldNone': '(konu alanı yok)',
    'form.assignee': 'Atanan kişiler',
    'form.assigneeNone': '(atanmamış)',
    'form.assigneeAdd': '+ Kişi ekle',
    'form.assigneeRemove': 'Atamayı kaldır',
    'form.assigneeMoveUp': 'Sırada yukarı taşı',
    'form.assigneeUnknown': '(silinmiş personel)',
    'form.relatedDocs': 'İlgili dokümanlar',
    'form.relatedDocsPh': 'Örn: SRS v2.1, ICD-014',
    'form.relatedDocsHint':
      'Virgülle ayırın. Etki analizinde güncellenecek dokümanlar arasında listelenir.',
    'field.title': 'Konu alanlarını yönet',
    'field.subtitle': 'Gereksinim alanlarını (disiplin) ekleyin veya silin.',
    'field.manage': 'Konu alanı yönet',
    'field.add': 'Konu alanı ekle',
    'field.newLabel': 'Yeni Konu Alanı Adı',
    'field.newPh': 'Örn: Katalog',
    'field.addPrompt': 'Yeni konu alanı adı:',
    'field.deleteConfirm': '"{name}" konu alanı silinecek. Onaylıyor musunuz?',
    'field.empty': 'Henüz konu alanı tanımlanmamış.',

    'attr.title': 'Öznitelikleri yönet',
    'attr.subtitle':
      'Öncelik ve DAL seviyesi dahil, gereksinim/test için ek öznitelikler tanımlayın. Yeni bir öznitelik eklemek şema değişikliği gerektirmez.',
    'attr.manage': 'Öznitelik yönet',
    'attr.add': 'Öznitelik ekle',
    'attr.newLabel': 'Etiket',
    'attr.newPh': 'Örn: Müşteri madde no',
    'attr.entityType': 'Uygulanacağı Kayıt',
    'attr.entityType.both': 'Gereksinim + Test',
    'attr.entityType.requirement': 'Yalnızca Gereksinim',
    'attr.entityType.testcase': 'Yalnızca Test',
    'attr.dataType': 'Veri Türü',
    'attr.dataType.text': 'Metin',
    'attr.dataType.number': 'Sayı',
    'attr.dataType.boolean': 'Evet/Hayır',
    'attr.dataType.date': 'Tarih',
    'attr.dataType.select': 'Seçim Listesi',
    'attr.options': 'Seçenekler (virgülle ayırın)',
    'attr.optionsPh': 'Örn: Düşük, Orta, Yüksek',
    'attr.required': 'Zorunlu',
    'attr.system': 'Gömülü',
    'attr.deleteConfirm': '"{name}" özniteliği silinecek. Onaylıyor musunuz?',
    'attr.deleteSystemBlocked': 'Gömülü öznitelikler (Öncelik, DAL seviyesi) silinemez.',
    'attr.empty': 'Henüz özel öznitelik tanımlanmamış.',

    // --- Gereksinim sayfası (yeni) ---
    'req.records': 'gereksinim',

    // --- Test senaryoları ---
    'test.records': 'test senaryosu',
    'test.newTitle': 'Yeni test senaryosu',
    'test.editTitle': 'Test senaryosunu düzenle',
    'test.fill': 'Metin, başlık ya da en az bir adım girin',
    'test.titlePh': 'Kısa test başlığı (isteğe bağlı) — boş bırakılırsa metin gösterilir',
    'test.descPh': 'Test adımları / beklenen sonuç',
    'test.autoNote':
      'Konu alanı, öncelik, DAL ve durum bir gereksinime bağlandığında otomatik atanır.',
    'test.deleteConfirm': '"{id} — {title}" test senaryosu silinecek. Onaylıyor musunuz?',

    // --- Sözlük ---
    'glo.records': 'terim',
    'glo.add': 'Terim ekle',
    'glo.emptySub': 'Yeni bir terim ekleyerek başlayın.',
    'glo.assignedCount': 'Atanan gereksinim sayısı',
    'glo.assigned': 'atama',
    'glo.manageAssign': 'Atamaları yönet',
    'glo.termRequired': 'Terim zorunludur.',
    'glo.editTitle': 'Terimi düzenle',
    'glo.newTitle': 'Yeni terim',
    'glo.fill': 'Terim ve tanımını girin',
    'glo.term': 'Terim',
    'glo.termPh': 'Örn: Katalog',
    'glo.definition': 'Tanım',
    'glo.definitionPh': 'Terimin kısa açıklaması',
    'glo.deleteConfirm': '"{term}" terimi silinecek. Onaylıyor musunuz?',
    'glo.empty': 'Henüz terim yok',
    'glo.emptyReadOnly': 'Terimleri, projede yazma yetkisi olan kişiler ekler.',

    // --- Bağ yöneticisi (yeni taksonomi) ---
    'link.testStatus': 'Test Durumu',
    'link.selectStatus': 'Durum seçiniz…',
    'link.statusRequired': 'Test durumu seçilmelidir.',
    'link.sec.satisfiesUp': 'Karşıladığı üst gereksinim',
    'link.sec.assignedGlossary': 'Atanan sözlük terimleri',
    'link.sec.assignedTo': 'Atandığı gereksinimler',

    // --- Toplu işlemler ---
    'bulk.title': 'Toplu işlemler',
    'bulk.selected': '{count} kayıt seçildi',
    'bulk.selectAll': 'Tümünü seç',
    'bulk.deleteBtn': 'Seçilenleri toplu sil',
    'bulk.linkBtn': 'Seçilenlere toplu bağlantı ekle',

    // --- Issue #120: Toplu kisi atama --------------------------------------
    'bulk.assignBtn': 'Toplu ata',
    'bulk.assign.title': 'Toplu kişi atama',
    'bulk.assign.subtitle': '{count} kayıt seçildi',
    'bulk.assign.confirm': 'Atamayı uygula',
    'bulk.assign.modeLabel': 'Mevcut atamalara ne olsun?',
    'bulk.assign.mode.add': 'Ekle',
    'bulk.assign.mode.replace': 'Değiştir',
    'bulk.assign.mode.remove': 'Kaldır',
    'bulk.assign.mode.add.hint':
      'Seçilen kişiler mevcut atananların sonuna eklenir; zaten atanmışsa yinelenmez ve birincil sorumlu değişmez.',
    'bulk.assign.mode.replace.hint':
      'Mevcut atamalar silinir, yalnızca burada seçilen kişiler kalır (listedeki ilk kişi birincil sorumlu olur).',
    'bulk.assign.mode.remove.hint':
      'Seçilen kişiler atamadan çıkarılır; kalan atananların sırası korunur.',
    'bulk.assign.peopleLabel': 'Kişiler (sıra önemlidir — ilk kişi birincil sorumludur)',
    'bulk.assign.clearHint':
      'Kimse seçilmedi: "Değiştir" modu seçili kayıtların TÜM atamalarını kaldırır.',
    'bulk.assign.lockedWarn':
      '{locked} kayıt onaylanmış ve kilitli olduğu için atlanacak; işlem {n} kayda uygulanacak.',
    'bulk.assign.result.updated': '{n} kayıt güncellendi.',
    'bulk.assign.result.locked': '{n} kilitli (atlandı)',
    'bulk.assign.result.hidden': '{n} erişim dışı (atlandı)',
    'bulk.assign.result.unchanged': '{n} zaten aynıydı',
    'bulk.clear': 'Seçimi temizle',
    'bulk.undo.deleted': '{count} kayıt silindi.',
    'bulk.undo.hint': 'Geri almak için {s} saniyeniz var…',
    'bulk.undo.btn': 'Geri al',
    'bulk.undo.error': 'Silme başarısız: {msg}',
    'bulk.undo.skipped': '{count} kayıt atlandı (kilitli)',
    'bulk.link.title': 'Toplu bağlantı',
    'bulk.link.subtitle': '{count} kayıt tek bir hedefe bağlanacak',
    'bulk.link.confirm': 'Bağla',
    'bulk.link.satisfies': 'Karşılanacak gereksinim',
    'bulk.link.verifies': 'Doğrulanacak gereksinim',
    'bulk.link.assignedTo': 'Terimin Kullanıldığı Gereksinim (Terim Kullanımı)',
    'bulk.link.topLevel': 'Bu seviye en üst hiyerarşidir; yukarı doğru toplu bağlantı kurulamaz.',
    'bulk.link.skipNote': 'Zaten bir gereksinimi doğrulayan {count} test atlanacak.',

    // --- Test koşumları / iki eksen (tanım onayı + doğrulama sonucu) ---
    'tv.notRun': 'Koşulmadı',
    'tv.notRun.hint': 'Bu test için henüz geçerli bir koşum kaydedilmedi.',
    'tv.passed': 'Geçti',
    'tv.passed.hint': 'En son geçerli koşum Geçti.',
    'tv.failed': 'Kaldı',
    'tv.failed.hint': 'En son geçerli koşum Kaldı.',
    'tv.blocked': 'Engellendi',
    'tv.blocked.hint': 'En son geçerli koşum engellendi (çalıştırılamadı).',
    'tv.stale': 'Güncel değil (yeniden koşulmalı)',
    'tv.stale.hint': 'Test içeriği son koşumdan sonra değişti; önceki koşum artık geçerli değil.',
    'tv.label.verification': 'Doğrulama sonucu',
    'tv.label.definition': 'Tanım onayı',
    'tv.def.approved': 'Tanım onaylı',
    'tv.def.approved.hint': 'Test tanımı (başlık, adımlar, ön koşullar) onaylandı ve kilitlendi.',
    'tv.def.pending': 'Tanım onayı bekliyor',
    'tv.def.pending.hint': 'Test tanımı henüz tüm onayları almadı. Bu, test sonucunu etkilemez.',
    'tv.def.rejected': 'Tanım reddedildi',
    'tv.def.rejected.hint': 'Test tanımı reddedildi; düzeltme için kilidi açıldı.',
    'tv.method': 'Doğrulama yöntemi',
    'tv.method.Inspection': 'M — Muayene',
    'tv.method.Analysis': 'A — Analiz',
    'tv.method.Demonstration': 'G — Gösterim',
    'tv.method.Test': 'T — Test',
    'tv.preconditions': 'Ön koşullar',
    'tv.preconditionsPh': 'Teste başlamadan önce sağlanması gerekenler',
    'tv.steps': 'Test adımları',
    'tv.editResetNote':
      'Başlık, metin, adımlar, ön koşullar veya yöntem değişince onay oyları sıfırlanır ve önceki koşumlar güncelliğini yitirir.',
    'tv.step.n': 'Adım {n}',
    'tv.step.action': 'Eylem',
    'tv.step.expected': 'Beklenen sonuç',
    'tv.step.add': 'Adım ekle',
    'tv.step.empty': 'Henüz adım yok.',
    'tv.step.none': 'Tanımlı adım yok.',
    'tv.step.up': 'Adım {n} yukarı taşı',
    'tv.step.down': 'Adım {n} aşağı taşı',
    'tv.step.remove': 'Adım {n} sil',
    'tv.step.incomplete': 'Adım {n}: eylem ve beklenen sonuç birlikte doldurulmalıdır.',
    'tv.step.tooLong': 'Adım {n}: metin en fazla 4000 karakter olabilir.',
    'tv.step.tooMany': 'En fazla 200 adım eklenebilir.',
    'tv.step.res.Passed': 'Geçti',
    'tv.step.res.Failed': 'Kaldı',
    'tv.step.res.Blocked': 'Engellendi',
    'tv.step.res.Not Run': 'Koşulmadı',
    'tv.tab.runs': 'Koşumlar',
    'tv.runs.record': 'Koştur',
    'tv.runs.loading': 'Koşumlar yükleniyor…',
    'tv.runs.error': 'Koşumlar yüklenemedi.',
    'tv.runs.none': 'Henüz koşum kaydedilmedi.',
    'tv.runs.stale': 'Güncel değil',
    'tv.runs.staleHint': 'Test bu koşumdan sonra değişti. Yeniden koşulması gerekir.',
    'tv.runs.latestValid': 'Geçerli son koşum',
    'tv.runs.latestValidHint': 'Doğrulama sonucunu belirleyen koşum.',
    'tv.runs.version': 'Test sürümü {n}',
    'tv.runs.defApproved': 'Tanım onaylıydı',
    'tv.runs.defNotApproved': 'Tanım onaysızdı',
    'tv.provisional': 'Ön koşum',
    'tv.provisional.hint':
      'Doğrulama için onaylı tanım, beklenen sonucu olan adımlar, tüm adımların sonucu, ortam, yapı sürümü ve kanıt gerekir.',
    'tv.provisional.notice': 'Bu sonuç ön koşum olarak saklanır. Doğrulama oranını artırmaz.',
    'tv.run.legacy': 'Önceki koşum kuralı',
    'tv.runs.document': 'Dosya',
    'tv.run.title': 'Koştur',
    'tv.run.result': 'Genel sonuç',
    'tv.run.resultPick': 'Seçiniz',
    'tv.run.res.Passed': 'Geçti',
    'tv.run.res.Failed': 'Kaldı',
    'tv.run.res.Blocked': 'Engellendi',
    'tv.run.stepsTitle': 'Adım sonuçları',
    'tv.run.stepResult': 'Adım sonucu',
    'tv.run.allPassed': 'Tümünü Geçti yap',
    'tv.run.actual': 'Gerçekleşen (opsiyonel)',
    'tv.run.env': 'Ortam',
    'tv.run.envPh': 'Örn. HIL test düzeneği',
    'tv.run.build': 'Yapı sürümü',
    'tv.run.buildPh': 'Örn. v1.4.2-rc1',
    'tv.run.notes': 'Not',
    'tv.run.notesRequired': 'Kaldı veya Engellendi için not zorunludur.',
    'tv.run.evidence': 'Kanıt',
    'tv.run.evidencePh': 'Kanıt açıklaması veya referansı (metin)',
    'tv.run.save': 'Koşumu kaydet',
    'tv.run.saving': 'Kaydediliyor…',
    'tv.run.err.result': 'Genel sonucu seçin.',
    'tv.run.err.notes': 'Kaldı veya Engellendi koşumu için not zorunludur.',
    'tv.run.err.stepsPassed': 'Geçti koşumunda girilen tüm adım sonuçları Geçti olmalıdır.',
    'tbl.th.defApproval': 'Tanım Onayı',
    'tbl.rejectDefTitle':
      'Tanımı reddet (düzeltme için kilidi aç) — test sonucunu etkilemez; tek yetkili yeterli',
    'approval.rejectDefConfirmTitle': 'Test tanımını reddet',
    'approval.rejectDefConfirm': 'Tanımı reddet',
    'docs.thExtraction': 'Metin',
    'docs.extract.ready': 'Metin hazır',
    'docs.extract.ready.hint':
      'Metin yükleme sırasında çıkarıldı; pasaj seçip gereksinim oluşturabilirsiniz.',
    'docs.extract.pending': 'Çıkarılacak',
    'docs.extract.pending.hint': 'Metin ilk açılışta çıkarılacak.',
    'docs.extract.unsupported': 'Desteklenmiyor',
    'docs.extract.unsupported.hint':
      'Eski ikili .xls biçiminden metin çıkarılamaz; dosyayı indirip .xlsx olarak kaydedin.',
    'docs.extract.failed': 'Çıkarılamadı',
    'docs.extract.failed.hint':
      'Metin çıkarılamadı: dosya boyut/süre sınırını aştı (en fazla 15 sn, 2000 PDF sayfası, 5 milyon karakter) veya bozuk. Dosya indirilebilir; metin seçimi kullanılamaz.',
    'docs.extractFailedNotice':
      'Uyarı: {name} için metin çıkarılamadı (boyut/süre sınırı veya bozuk dosya).',
    'docs.errServerSize': 'Dosya sunucunun boyut sınırını (20 MB) aşıyor.',
    'docs.errServerTimeout': 'İşlem sunucuda zaman aşımına uğradı; daha küçük bir dosya deneyin.',
    'docs.errServerType':
      'Desteklenmeyen dosya türü; yalnızca PDF, Word, Excel ve metin yüklenebilir.',
    'docs.errClientTimeout': 'Yükleme zaman aşımına uğradı (bağlantı yavaş veya dosya çok büyük).',
    'docs.errNetwork': 'Sunucuya ulaşılamadı; bağlantınızı kontrol edin.',
    'docs.derived.show': 'Dokümanlardaki resimleri göster ({n})',
    'docs.derived.name': '{name} · resim {n}',
    'docs.derived.unnamed': 'Dokümandan gelen resim {n}',
    'docs.derived.noDelete': 'Bir dokümandan geldiği için silinemez.',
    'docs.noPublished': 'Yayımlanan dokümanlar burada değil.',
    'docs.openVersions': 'Doküman sürümlerini aç',
    'policy.loading': 'Onay politikası yükleniyor…',
    'docView.outlineToggle': 'İçindekiler',
    'docView.outlineClose': 'İçindekileri gizle',
    'docView.loading': 'Doküman yükleniyor…',
    'docView.loadError': 'Doküman verisi yüklenemedi.',
    'perm.comp.req-system': 'Gereksinimler',
    'perm.comp.test-system': 'Testler',
    'perm.read.label': 'Dokümanları okur',
    'perm.read.desc': 'Dokümanları okur, yoruma açık olanlara yorum yazar.',
    'perm.write.label': 'İçeriği düzenler',
    'perm.write.desc': 'Var olan maddelerin metnini ve bilgilerini değiştirir.',
    'perm.add_requirement.label': 'Gereksinim ekler',
    'perm.add_requirement.desc': 'Dokümanlara yeni gereksinim ekler.',
    'perm.add_test.label': 'Test ekler',
    'perm.add_test.desc': 'Dokümanlara yeni test ekler.',
    'perm.delete.label': 'Siler',
    'perm.delete.desc': 'Gereksinim ve testleri çöp kutusuna taşır.',
    'perm.link_satisfies.label': 'Gereksinimleri birbirine bağlar',
    'perm.link_satisfies.desc':
      'Gereksinimler arasında bağlantı kurar ve bu bağlantıları kaldırır.',
    'perm.link_verifies.label': 'Testleri gereksinimlere bağlar',
    'perm.link_verifies.desc':
      'Test ile gereksinim arasında bağlantı kurar ve bu bağlantıları kaldırır.',
    'perm.link_assigned.label': 'Sözlük terimi bağlar',
    'perm.link_assigned.desc': 'Gereksinimlere sözlük terimi bağlar ve bu bağlantıları kaldırır.',
    'perm.manage_roles.label': 'Üyeleri ve rolleri yönetir',
    'perm.manage_roles.desc':
      'Projeye kişi eklemeyi ve rol değiştirmeyi yalnız Proje Yürütücüsü yapar. Bu yetki başka bir rolde tek başına yetmez.',
    'perm.manage_projects.label': 'Proje ayarlarını yönetir',
    'perm.manage_projects.desc': 'Projenin ortak ayarlarını değiştirir.',
    'perm.manage_fields.label': 'Konu alanlarını yönetir',
    'perm.manage_fields.desc': 'Gereksinimlerin konu alanlarını ekler, değiştirir ve kaldırır.',
    'perm.approve.label': 'Etkilenen bağlantıları ve doğrulamayı onaylar',
    'perm.approve.desc':
      'Bir kayıt değişince etkilenen bağlantıları inceleyip onaylar. Doküman onayı bu yetkiye bağlı değildir, onaylayanları dokümanı gönderen kişi seçer.',
    'perm.execute_test.label': 'Test sonucu kaydeder',
    'perm.execute_test.desc': 'Testleri yürütür ve sonucunu yazar. Düzenleme yetkisi gerekmez.',
    'perm.editor.title': 'Rolü düzenle: {name}',
    'perm.editor.subtitle': '16 izin ve her izin için kapsam bileşenlerini seçin.',
    'perm.editor.scope': 'Kapsam bileşenleri',
    'perm.editor.all': 'Tümü',
    'perm.editor.none': 'Hiçbiri',
    'perm.editor.saving': 'Kaydediliyor…',
    'perm.editor.saveError': 'İzinler kaydedilemedi.',
    'timp.title': 'Gereksinim & izlenebilirlik içe aktar',
    'timp.intro':
      'Bağlantıları Excel matrisinden (.xlsx), gereksinimleri ve bağlantılarını ReqIF dosyasından (.reqif, .reqifz, .xml) aktarabilirsiniz.',
    'timp.saveXlsx': 'Excel matrisini açıp .xlsx biçiminde kaydedin ve yeniden yükleyin.',
    'timp.noLinks':
      'Aktarılacak bağlantı bulunamadı. Gereksinim kodu (A), test kodu (F) ve bağlantı türü (H) sütunlarını kontrol edin.',
    'timp.unlinked': '{imported} bağlantı eklendi. Test bağlantısı olmayan {n} satır atlandı.',
    'timp.missingCodes':
      '{n} satırda kod eksik. Hiçbir bağlantı eklenmedi. İlk {shown} hata aşağıda gösteriliyor.',
    'timp.missingRow': 'Satır {row} — Eksik alanları doldurun ({columns}).',
    'timp.reqColumn': 'A — gereksinim kodu',
    'timp.testColumn': 'F — test kodu',
    'timp.fileLabel': 'İçe aktarılacak dosya',
    'timp.levelLabel': 'Dosyadaki gereksinimler hangi seviyede?',
    'timp.levelHint':
      'Çoğu DOORS/ReqIF modülü tek bir hiyerarşi seviyesini temsil eder. Aynı projeye önce Müşteri, sonra Sistem, sonra Yazılım/Donanım modüllerini sırayla aktarırsanız aralarındaki karşılama bağlantıları otomatik kurulur.',
    'timp.run': 'Dosyayı içe aktar',
    'timp.processing': 'İşleniyor...',
    'timp.errNoFile': 'Lütfen bir dosya seçin!',
    'timp.errNoProject': 'Aktif proje bulunamadı!',
    'timp.errType':
      'Desteklenmeyen dosya türü! Lütfen .reqif, .reqifz, .xml veya .xlsx formatında bir dosya yükleyin.',
    'timp.errSize': 'Dosya sunucunun boyut sınırını aşıyor; daha küçük parçalara bölün.',
    'timp.errTimeout': 'İçe aktarma zaman aşımına uğradı; dosyayı küçültün veya yeniden deneyin.',
    'timp.errNetwork': 'Sunucu ile iletişim kurulamadı.',
    'timp.partNew': '{n} yeni gereksinim',
    'timp.partUpdated': '{n} güncellendi',
    'timp.partRetired': '{n} numara emekliye ayrıldı (kaynakta silinmiş)',
    'timp.partLinks': '{n} izlenebilirlik bağlantısı eklendi',
    'timp.partSkipped': '{n} bağlantı atlandı',
    'timp.reqifOk': 'ReqIF başarıyla içe aktarıldı! ({parts})',
    'timp.excelOk': 'Excel matrisi içe aktarma başarılı!',
    'timp.warnings': 'Uyarılar ({n}):',
    'mtx.window': '{rows}/{totalRows} satır · {cols}/{totalCols} sütun gösteriliyor',
    'mtx.moreRows': 'Daha fazla satır',
    'mtx.moreCols': 'Daha fazla sütun',
    'tbl.showMore': '{n} satır daha göster (toplam {total})',
    'tbl.ownerOnly': 'Bu madde {code} dokümanında. Bu işlemi yalnız doküman sahibi yapar.',
    'tbl.ownerOnlyBulk':
      'Seçtiklerinizden bazıları başkasının dokümanında. Bu seçim toplu silinemez.',
    'bulk.selectRow': '{code} satırını seç',
    'form.needContent': 'Metin veya başlıktan en az biri girilmelidir.',
    'topbar.menu': 'Menüyü aç/kapat',
    'audit.truncated':
      'Yalnızca en yeni {n} kayıt yüklendi; daha eski kayıtlar bu listede yer almaz.',
    'audit.showMore': '{n} kayıt daha göster (toplam {total})',
    'exp.title': 'Dışa aktar',
    'exp.format': 'Dışa aktarım biçimi',
    'exp.fmt.matrix': 'Standart Matris',
    'exp.fmt.matrixDesc':
      'Gereksinim↔test tablosu + Müşteri↔Sistem, Sistem↔Yazılım/Donanım ve Müşteri↔Alt Sistem karşılama matrisleri (ayrı sayfalar)',
    'exp.fmt.detailed': 'Detaylı Rapor',
    'exp.fmt.detailedDesc': 'İleri ve geri izlenebilirlik bilgileriyle özet rapor',
    'exp.fmt.reqif': 'ReqIF (DOORS)',
    'exp.fmt.reqifDesc':
      "Gereksinim + test senaryolarını DOORS'a aktarılabilir biçimde, kayıpsız geri aktarılabilir şekilde dışa aktarır",
    'exp.scope': 'Kapsam',
    'exp.scopeAll': 'Tüm katmanlar + testler (tek dosya)',
    'exp.onlyType': 'Yalnızca: {type}',
    'exp.fileFormat': 'Dosya biçimi',
    'exp.fileReqif': '.reqif (düz XML)',
    'exp.fileReqifz': '.reqifz (sıkıştırılmış)',
    'exp.tip': 'İpucu:',
    'exp.tipReqif':
      "Dosya DOORS'a aktarıldıktan sonra tekrar Gitsis'e yüklenirse başlık, açıklama, konu alanı, yazar, öznitelikler ve karşılama/doğrulama bağlantıları kayıpsız geri gelir.",
    'exp.tipExcel':
      'Dosya tüm gereksinimleri ve test bağlantılarını içerecektir. Özet sayfası kapsama oranını gösterir.',
    'exp.run': 'Aktar',
    'exp.running': 'Aktarılıyor...',
    'exp.success': 'Dışa aktarım başarıyla tamamlandı!',
    'exp.errTooLarge': 'Dışa aktarım çok büyük; kapsamı daraltın (ör. tek katman).',
    'exp.errTimeout': 'Dışa aktarım zaman aşımına uğradı; kapsamı daraltıp yeniden deneyin.',
    'exp.errFailed': 'Dışa aktarım başarısız oldu.',
    'exp.errUnknown': 'Bilinmeyen bir hata oluştu.',
    'mx.pageTitle': 'Seviye matrisi',
    'mx.noProject': 'Geçerli bir proje seçilmedi.',
    'mx.loadError': 'Veriler yüklenirken bir hata oluştu.',
    'mx.loading': 'Matris yükleniyor...',
    'mx.error': 'Hata: {msg}',
    'mx.retry': 'Tekrar dene',
    'mx.search': 'Gereksinim ara...',
    'mx.refresh': 'Yenile',
    'mx.export': 'Dışa aktar',
    'mx.th.id': 'Gereksinim No',
    'mx.th.title': 'Başlık',
    'mx.th.type': 'Seviye',
    'mx.th.status': 'Durum',
    'mx.th.tests': 'Testler',
    'mx.th.coverage': 'Test Kapsamı',
    'mx.noResult': 'Sonuç bulunamadı',
    'mx.noData': 'Veri bulunamadı',
    'mx.noLink': 'Bağlantı Yok',
    'mx.moreTests': '+{n} daha...',
    'mx.stat.total': 'Toplam gereksinim',
    'mx.stat.traced': 'Test bağlı gereksinim',
    'mx.stat.links': 'Toplam test bağlantısı',
    'mx.stat.ratio': 'Test Kapsamı (test bağlı gereksinim oranı)',
    'mx.showMore': '{n} satır daha göster (toplam {total})',
    'toast.created': 'Kayıt oluşturuldu.',
    'toast.saved': 'Değişiklikler kaydedildi.',
    'doc.importPartial':
      '{done}/{total} madde aktarıldı; hata: {msg}. Aktarılanlar listeden çıkarıldı, kalanları yeniden deneyebilirsiniz.',
    'doc.updateFromFile': 'Yeni dosyayla güncelle',
    'doc.updateFromFile.locked': 'Bu doküman değiştirilemez. Önce yeni sürüm açın.',
    'doc.updateFromFile.busy': 'Bu doküman süreçte. Süreç bitince güncelleyebilirsiniz.',
    'doc.updateFromFile.owner': 'Bu dokümanı yalnız sahibi güncelleyebilir.',
    'admin.usernameInvalid': 'Kullanıcı adı boş olamaz ve boşluk içeremez.',
    'admin.leads.createLead': 'Proje Yürütücüsü hesabı aç',
    'admin.saved.item': '{name} kaydedildi.',
    'admin.saved.unlocked': '{name} hesabının kilidi açıldı.',
    'admin.saved.enabled': '{name} etkinleştirildi.',
    'admin.saved.disabled': '{name} devre dışı bırakıldı.',
    'admin.saved.deleted': '{name} silindi.',
    'admin.saved.lead': '{name}, Proje Yürütücüsü yapıldı.',
    'admin.saved.archived': '{name} arşivlendi.',
    'admin.saved.unarchived': '{name} arşivden çıkarıldı.',
    'admin.saved.resetRejected': '{name} için parola sıfırlama isteği reddedildi.',
    'admin.leads.step1': 'Proje Yürütücüsü rolünde bir hesap açın.',
    'admin.leads.step2': 'O kişi kendi hesabıyla giriş yapıp “Yeni proje” düğmesine basar.',
    'admin.leads.step3':
      'Çalışanları projeye, Proje Ayarları içindeki Üyeler ve Roller bölümünden ekler.',
    'admin.setup.firstProject': 'İlk projeyi Proje Yürütücüsü kendi hesabıyla açar',
    'admin.setup.team': 'Çalışan hesaplarını açın, Proje Yürütücüsü onları projeye eklesin',
    'admin.setup.hide': 'Listeyi gizle',
    'admin.nav.groupSettings': 'Ayarlar',
    'admin.nav.groupIt': 'Bilgi İşlem Ayarları',
    'admin.help.users': 'Hesap açın, rol verin, parola sıfırlayın veya hesabı devre dışı bırakın.',
    'admin.help.roles': 'Rollerin neleri yapabileceğini belirleyin.',
    'admin.help.account': 'Kendi parolanızı değiştirin.',
    'admin.help.projects': 'Her projenin Proje Yürütücüsünü görün ve atayın.',
    'admin.help.documentPermissions': 'Bir dokümanın sahibini ve katılımcılarını düzenleyin.',
    'admin.help.deletions': 'Silinen projeleri ve gerekçelerini görün.',
    'admin.help.policy': 'Parolaların uzunluk ve karakter kurallarını belirleyin.',
    'admin.help.ldap': 'Kurumsal hesaplarla girişi ayarlayın.',
    'admin.help.smtp': 'Uygulamanın e-posta göndereceği sunucuyu ayarlayın.',
    'admin.help.integrations': 'Bağlanılabilecek dış sistemleri tanımlayın.',
    'admin.help.retention': 'Oluşturulan raporların ne kadar saklanacağını belirleyin.',
    'admin.help.status': 'Sistemin çalışmasını ve uyarıları denetleyin.',
    'admin.help.logs': 'Kimin ne zaman ne yaptığını görün.',
    'admin.help.backup': 'Son yedekleri görün ve yeni yedek alın.',
    'parent.label': 'Üst gereksinim',
    'parent.hint': 'Ağaçta bu gereksinimin bağlı olacağı üst kayıt. Boş bırakılırsa üst atanmaz.',
    'parent.search': 'Üst gereksinim ara (kod veya başlık)',
    'parent.none': '— Üst yok —',
    'parent.choose': '— Üst seçin —',
    'parent.more': 'İlk {shown} sonuç gösteriliyor (toplam {total}); aramayı daraltın.',
    'parent.noCandidates': 'Seçilebilecek uygun bir üst gereksinim yok.',
    'parent.err.INVALID_PARENT_TYPE':
      'Seçilen üst gereksinimin türü bu gereksinim için geçerli değil.',
    'parent.err.HIERARCHY_CYCLE':
      'Bu üst seçimi hiyerarşide döngü oluşturur; kendisi veya alt kayıtlarından biri üst olamaz.',
    'move.title': 'Gereksinimi taşı',
    'move.confirm': 'Taşı',
    'move.hint': 'Yeni üst gereksinimi seçin (tür: {type}).',
    'move.rootType': 'Bu türün geçerli bir üst türü olmadığı için taşınamaz.',
    'delchildren.title': 'Alt gereksinimleri var',
    'delchildren.body':
      'Silmek istediğiniz kayıtların {count} alt gereksinimi var. Nasıl devam edilsin?',
    'delchildren.optMove': 'Alt gereksinimleri başka bir üstün altına taşı, sonra sil',
    'delchildren.optCascade': 'Tüm alt ağacı sil',
    'delchildren.optCascadeHint':
      'Alt gereksinimler de Çöp Kutusu’na gider. “Geri Al” ile ya da Çöp Kutusu’ndan birlikte geri yüklenebilir.',
    'delchildren.confirmMove': 'Taşı ve sil',
    'delchildren.confirmCascade': 'Alt ağacı sil',
    'delchildren.noCommonType':
      'Alt gereksinimler farklı üst türleri gerektiriyor. Toplu taşıma yapılamaz.',
    'delchildren.err.HAS_CHILDREN': 'Kaydın alt gereksinimleri var; bir seçenek belirleyin.',
    'delchildren.err.REPARENT_INVALID':
      'Seçilen üst, alt gereksinimlerin türüne uygun değil. Başka bir üst seçin.',
    'delchildren.err.LOCKED_DESCENDANT':
      'Alt ağaçta kilitli (onaylı) gereksinimler var; önce kilitleri açın veya taşıyın.',
    'delchildren.err.HIDDEN_DESCENDANTS':
      'Alt ağaçta erişim yetkinizin dışında gereksinimler var; silme yapılamaz.',
    'link.treeParentMoved': 'Alt maddenin üst maddesi artık {code}.',
    'link.treeParentSet': 'Ayrıca ağaçta {code} altına yerleştirildi.',
    'link.primaryTitle': 'Bu bağlantı ağaçtaki üst bağlantısıdır',
    'link.primaryBody':
      'Bu Karşılama bağlantısı {child} gereksiniminin ağaçtaki tek üstünü belirliyor; gereksinim köke inemez. Önce gereksinimi başka bir üstün altına taşıyın.',
    'link.primaryMove': 'Taşıma penceresini aç',
    'link.treeParentRemoved': '{code} maddesinin artık üst maddesi yok.',
    'trash.withChildren': 'Alt kayıtlarıyla birlikte geri yükle',
    'trash.withChildrenHint': '(Gereksinim silinirken birlikte silinen alt ağaç da gelir.)',
    'trash.restoredChildren': 'Geri yüklendi; {count} alt kayıt da geri getirildi.',
    'trash.restoredPlaced': '{code} geri yüklendi, {doc} dokümanındaki yerine döndü.',
    'trash.restoredPlacedHidden': '{code} geri yüklendi, dokümandaki yerine döndü.',
    'trash.restoredUnfiled': '{code} geri yüklendi, dokümanda değil.',
    'trash.restoredApproved': '{code} geri yüklendi. {doc} onaylı olduğu için dokümana eklenmedi.',
    'trash.placeLink': 'Dokümana yerleştir',
    'trash.openDocument': 'Dokümanı aç',
    'trash.bulkUnfiled': '{n} madde dokümanda değil.',
    'trash.openUnfiled': 'Dokümansız maddeleri aç',
    'trash.tabCount': '{label} ({n})',
    'trash.restoreReason': 'Çöp kutusundan geri yüklendi',
    'trash.block.owner': 'Bu maddeyi yalnız bulunduğu dokümanın sahibi geri yükleyebilir.',
    'trash.block.stage':
      'Madde şu an düzenlemeye kapalı bir dokümanda. Doküman taslağa dönünce geri yüklenebilir.',
    'comments.edited': 'düzenlendi',
    'comments.edit': 'Yorumu düzenle',
    'comments.editAria': 'Yorum metnini düzenle',
    'comments.editAriaFor': '{name} yorumunu düzenle',
    'comments.editSave': 'Kaydet',
    'comments.editError': 'Yorum güncellenemedi.',
    'comments.editForbidden': 'Yalnızca yorumun yazarı düzenleyebilir.',
    'comments.forbidden': 'Bu kaydın yorumlarına erişim yetkiniz yok.',
    'comments.notFound': 'Kayıt bulunamadı; silinmiş olabilir.',
    'hcheck.title': 'Hiyerarşi tutarlılığı',
    'hcheck.ok': 'Tutarlı',
    'hcheck.issues': 'Sorun var',
    'hcheck.okBody': 'Gereksinim ağacı ile Karşılama bağlantıları tutarlı.',
    'hcheck.loading': 'Kontrol ediliyor…',
    'hcheck.loadError': 'Hiyerarşi kontrolü alınamadı.',
    'hcheck.retry': 'Yeniden dene',
    'hcheck.affected': 'Etkilenen gereksinimler',
    'hcheck.more': '+ {n} daha…',
    'hcheck.repair': 'Belirsiz olmayanları onar',
    'hcheck.repairHint':
      'Yalnızca tek seçenekli durumlar onarılır; belirsiz olanlar elle çözülmelidir.',
    'hcheck.repairTitle': 'Hiyerarşiyi onar',
    'hcheck.repairBody':
      'Eksik Karşılama bağlantıları ve ağaç üstleri, yalnızca tek seçenek olduğu yerlerde otomatik oluşturulacak. Belirsiz kayıtlara dokunulmaz. Devam edilsin mi?',
    'hcheck.repairConfirm': 'Onar',
    'hcheck.repairError': 'Onarım başarısız oldu.',
    'hcheck.repaired':
      'Onarıldı: {links} bağlantı oluşturuldu, {parents} üst atandı, {remaining} sorun kaldı.',
    'hcheck.code.ORPHAN_NO_CANDIDATE': 'Üstsüz, uygun aday yok',
    'hcheck.code.ORPHAN_DERIVABLE': 'Üstsüz, bağlantıdan türetilebilir',
    'hcheck.code.ORPHAN_AMBIGUOUS': 'Üstsüz, birden fazla aday (belirsiz)',
    'hcheck.code.ORPHAN_CLEARANCE': 'Üst kayıt gizlilik etiketi nedeniyle atanamıyor',
    'hcheck.code.MISSING_PRIMARY_LINK': 'Ağaç üstü için Karşılama bağlantısı eksik',
    'hcheck.code.INVALID_PARENT_TYPE': 'Geçersiz üst türü',
    'hcheck.code.CYCLE': 'Hiyerarşide döngü',
    'changeReason.title': 'Değişikliğin nedeni',
    'changeReason.hint':
      'Bu doküman gözden geçirmeye gönderildi. Değişikliğin nedenini kısaca yazın. Yazdığınız neden dokümanın geçmişinde görünür.',
    'changeReason.confirm': 'Kaydet',
    'ps.openWork': '{name}: benden bekleyen {n} işi aç',
    'ps.accessRemoved':
      '“{name}” artık proje listenizde değil. Erişiminiz kaldırılmış ya da proje silinmiş olabilir. Bilgi için Proje Yürütücüsüne başvurun.',
    'ps.openWork.one': '{name}: benden bekleyen 1 işi aç',
  },

  en: {
    'multi.selected': '{count} selected',
    'multi.remove': 'Remove {value}',
    'multi.choose': 'Choose values',
    'attr.multiple': 'Multiple selection',
    'imp.title': 'Import Requirements',
    'imp.subtitle': 'Check the rows of the table and import the ones you select.',
    'imp.document': 'Target requirement document',
    'imp.noDocument': 'Do not add to a document',
    'imp.page': 'Requirement page',
    'imp.willPlace': 'New items are added to the end of document {code}.',
    'imp.willNotPlace':
      'New items are not added to any document; they will not appear in a document view.',
    'imp.typeMismatch':
      '{n} selected new rows have a type document {code} does not take. They stay outside documents.',
    'imp.placed': '{n} new items added to document {code}.',
    'imp.placeSkipped':
      '{n} new items stayed outside documents because document {code} does not take their type. You can place them from the Documents page.',
    'imp.unplaced':
      '{n} new items are in no document. You can place them in a document from the Documents page.',
    'imp.noPlacePermission':
      'You may not add items to documents; new items are created outside documents.',
    'imp.file': 'File',
    'imp.type': 'Item type to create',
    'imp.typeHint':
      'When the file has no type column, rows are created with this item type and get its identifier prefix. A type column in the file takes precedence.',
    'imp.docHint': 'Choose an Excel (.xlsx, .xls) or CSV file.',
    'imp.docFound':
      '“{name}” is not a spreadsheet. Clauses in a document are extracted in the document ingestion wizard (with OCR for scans).',
    'imp.docOpen': 'Open document ingestion',
    'imp.docDenied': 'You are not allowed to ingest documents. Ask your project manager.',
    'imp.sheet': 'Worksheet',
    'imp.noTargets': 'No requirement document is available for import with your permissions.',
    'imp.rules':
      'Choosing a file detects the header row (even below title or note rows) and the meaning of every column automatically. You can correct the mapping. Only the TEXT (requirement text) column is required. Columns not mapped to a core field are imported as attributes. Separate multiple choices with |. Limits: 5 MB, 2000 rows, 64 columns.',
    'imp.preview': 'Refresh preview',
    'imp.working': 'Processing…',
    'imp.mapping': 'Column mappings',
    'imp.mapColumn': 'Map column {column}',
    'imp.newLabel': 'New attribute label for {column}',
    'imp.newType': 'Data type for {column}',
    'imp.target.ignore': 'Skip this column',
    'imp.target.code': 'CODE',
    'imp.identity': 'Source ID · Document · Priority',
    'imp.sourceIdentity':
      'The number in the file is kept in the "External No" field. If a requirement with the same number exists, the row updates it.',
    'imp.target.title': 'TITLE',
    'imp.target.description': 'Text (required)',
    'imp.target.field': 'FIELD',
    'imp.target.new': 'Create new attribute',
    'imp.stale':
      'The mapping changed and the preview is being refreshed. You can import when it is done.',
    'imp.summary':
      'New: {new} · Updates: {update} · Errors: {error} · Headings: {heading} · With warnings: {warning} · Selected: {selected}',
    'imp.commit': 'Import selected rows',
    'imp.selectAll': 'Select all valid rows',
    'imp.selectRow': 'Select row {row}',
    'imp.row': 'Row',
    'imp.status': 'Action',
    'imp.errors': 'Validation errors',
    'imp.new': 'New requirement',
    'imp.update': 'Update',
    'imp.error': 'Invalid',
    'imp.completed': 'Import completed: {created} new requirements, {updated} updates.',
    'imp.target.type': 'TYPE / Level',
    'imp.target.parent': 'PARENT REQUIREMENT',
    'imp.target.method': 'PLANNED VERIFICATION METHOD',
    'imp.filter.all': 'All',
    'imp.filter.new': 'New',
    'imp.filter.update': 'Updates',
    'imp.filter.error': 'Invalid',
    'imp.filter.warning': 'With warnings',
    'imp.filter.heading': 'Heading rows',
    'imp.headerRow': 'Header row',
    'imp.headerAuto': '(detected automatically)',
    'imp.headerManual': '(manual; auto guess: {n})',
    'imp.sectionAttr': 'Keep heading rows as a "Section" attribute',
    'imp.columnsSummary':
      '{core} columns go to the requirement’s own fields and {attributes} to extra fields ({created} new fields will be created). {ignored} columns are left out and {empty} are empty.',
    'imp.ignoredList':
      'Skipped columns whose data will NOT be imported: {list}. Tick "Import" next to a column to keep it.',
    'imp.noPermissionNote':
      'You may not define new attributes. Columns that do not match an existing attribute are skipped. Ask the project manager to define them.',
    'imp.noDescription':
      'No TEXT column mapped: choose the column holding the requirement text as "TEXT".',
    'imp.hideMap': 'Hide mappings',
    'imp.showMap': 'Show mappings',
    'imp.include': 'Import column {column}',
    'imp.includeLabel': 'Import',
    'imp.conf.high': 'High confidence',
    'imp.conf.medium': 'Medium confidence',
    'imp.conf.low': 'Suggestion',
    'imp.why.alias': 'header recognised',
    'imp.why.alias+content': 'header and values agree',
    'imp.why.alias+format': 'header and code format agree',
    'imp.why.fuzzy': 'resembles a known header',
    'imp.why.content': 'guessed from the content',
    'imp.why.alias-title': 'only text column',
    'imp.why.attribute-match': 'matched an existing attribute',
    'imp.why.auto-attribute': 'automatic attribute suggestion',
    'imp.why.manual': 'chosen manually',
    'imp.why.empty-column': 'column is empty',
    'imp.why.no-permission': 'no permission to create attributes',
    'imp.why.empty': 'column is empty',
    'imp.fate.noPermission': 'Skipped: you may not define new attributes.',
    'imp.fate.empty': 'The column is empty. There is nothing to import.',
    'imp.fate.ignore': "Skipped: this column's data will not be imported.",
    'imp.fate.core': 'Written to: {field}',
    'imp.fate.new': 'New attribute will be created: «{label}» ({type})',
    'imp.fate.existing': 'Written to existing attribute: «{label}»',
    'imp.clearSel': 'Clear selection',
    'imp.defaultSel': 'Default selection',
    'imp.rawCells': 'Show raw cells',
    'imp.col.type': 'Type',
    'imp.col.content': 'Title / Text',
    'imp.col.parent': 'Parent',
    'imp.heading': 'Heading row',
    'imp.parentsLinked': 'Parent requirement (tree and Satisfies link) set for {n} requirements.',
    'imp.batch': 'Batch id: {id}',
    'admin.ldap.connection': 'LDAP connection details',
    'admin.ldap.enable': 'Enable LDAP sign-in',
    'admin.ldap.bindDn': 'Service account (Bind DN)',
    'admin.ldap.bindPassword': 'Service account password',
    'admin.ldap.passwordSaved': 'Password saved; enter a new password to replace it',
    'admin.ldap.passwordHint':
      'The password is stored encrypted and is never returned. Leave this field empty to keep the saved password.',
    'admin.ldap.caPem': 'CA certificate (PEM, optional)',
    'admin.ldap.caHint':
      'Paste your organization’s CA certificate. If empty, the server trust store is used; certificate verification is always enabled.',
    'admin.ldap.advanced': 'Directory settings and group mappings',
    'admin.ldap.nameAttribute': 'Display name attribute',
    'admin.ldap.groupAttribute': 'Group membership attribute',
    'admin.ldap.clearanceAttribute': 'Clearance attribute (optional)',
    'admin.ldap.searchFilter': 'User search filter (must contain {{username}})',
    'admin.ldap.timeout': 'Operation timeout (ms)',
    'admin.ldap.connectTimeout': 'Connection timeout (ms)',
    'admin.ldap.localUsers': 'Local recovery accounts (comma-separated)',
    'admin.ldap.recoveryHint':
      'When enabling LDAP, your signed-in local admin account is preserved for recovery. At least one active local admin must remain available.',
    'admin.ldap.groupDn': 'Group DN',
    'admin.ldap.groupRole': 'Role',
    'admin.ldap.groupClearance': 'Clearance level',
    'admin.ldap.addRole': 'Add role mapping',
    'admin.ldap.addClearance': 'Add clearance mapping',
    'admin.ldap.removeMapping': 'Remove mapping',
    'admin.ldap.mappingRequired': 'Complete the group DN and value in each mapping.',
    'admin.ldap.duplicateMapping': 'A group DN can only appear once in each mapping table.',
    'admin.ldap.required': 'Server, Base DN, service account and password are required.',
    'admin.ldap.reload': 'Reload from server',
    'admin.ldap.unsaved': 'You have unsaved changes.',
    'admin.ldap.save': 'Save settings',
    'admin.ldap.saving': 'Verifying and saving…',
    'admin.ldap.saved': 'LDAP settings were saved and applied. No restart is needed.',
    'admin.ldap.reset': 'Discard changes',
    // Admin directory and account management
    'admin.ldap.title': 'LDAP Administration',
    'admin.ldap.enabled': 'Directory sign-in enabled',
    'admin.ldap.disabled': 'Directory sign-in disabled; local accounts are in use.',
    'admin.ldap.directoryUsers': 'Synchronized directory accounts: {count}',
    'admin.ldap.configHint':
      'Enter LDAP connection details, test the connection, and save your settings.',
    'admin.ldap.url': 'Server',
    'admin.ldap.baseDn': 'Search base (Base DN)',
    'admin.ldap.transport': 'Connection security',
    'admin.ldap.usernameAttribute': 'Username attribute',
    'admin.ldap.idAttribute': 'Immutable identity attribute',
    'admin.ldap.defaultRole': 'Default role',
    'admin.ldap.roleMap': 'Group and role',
    'admin.ldap.clearanceMap': 'Group → clearance mapping',
    'admin.ldap.testHint':
      'Test checks the entered service credentials and search-base access without saving. Saving enabled LDAP settings also verifies the connection. User sign-in and group permissions require separate validation.',
    'admin.ldap.test': 'Test connection',
    'admin.ldap.testing': 'Testing…',
    'admin.ldap.success': 'Service account connection and search-base access verified.',
    'admin.account.title': 'My Account',
    'admin.account.password': 'Change the Admin password',
    'admin.account.currentPassword': 'Current password',
    'admin.account.newPassword': 'New password',
    'admin.account.confirmPassword': 'New password (again)',
    'admin.account.policy': 'The new password must be at least 12 characters.',
    'admin.account.sessions':
      'All sessions end when the password changes. Sign in again with your new password.',
    'admin.account.directory':
      'Change the password of this corporate account in your organization’s password service.',
    'admin.account.save': 'Change password',
    'admin.account.saving': 'Changing…',
    'admin.account.success': 'Your password was changed. Sign in again with your new password.',
    'admin.account.selfHint': 'You can change your own password in My Account.',

    // --- Brand / general ---
    'app.name': 'GITSIS',
    'app.subtitle': 'Requirements & Traceability',
    'common.guest': 'Guest',
    'common.close': 'Close',
    'common.unknown': 'Unknown',
    'common.create': 'Save',
    'common.cancel': 'Cancel',
    'common.undo': 'Undo',

    // --- Language ---
    'lang.label': 'Language / Dil',
    'lang.tr': 'Türkçe',
    'lang.en': 'English',

    // --- Login ---
    // Issue #97: passcode tab removed — single entry: username + password.
    'login.username': 'Username',
    'login.password': 'Password',
    'login.signIn': 'Sign In',
    'login.sessionExpired': 'Your session has expired. Please sign in again.',
    'toast.forbidden': 'You do not have permission for this action.',
    'app.loadFailed': 'Data could not be loaded —',
    'app.retry': 'Retry',
    'app.projectAccessFailed': 'Project access information could not be loaded.',
    'apm.unlockConfirm': 'Unlock',
    'access.noRead': 'You do not have permission to view this page.',
    'merge.reason': 'Merge reason (required)',
    'merge.reasonPh': 'e.g. Duplicate records consolidated into one requirement…',
    'apm.unlockReasonTitle': 'Reason for unlocking',
    'apm.unlockReasonPh': 'e.g. A correction was needed on the approved record…',
    'tbl.lockedAction': 'Approved and locked',
    'approval.rejectConfirmTitle': 'Confirm rejection',
    'approval.rejectConfirm': 'Reject',
    'approval.rejectReqMsg':
      'A reject vote will be cast for this requirement; consensus will be blocked. Continue?',
    'approval.rejectTestMsg':
      'The test DEFINITION will be rejected and unlocked for correction. This does not affect the test result (Passed/Failed). Continue?',
    'snapshot.restoreReasonHint':
      'The restore reason is written to the Change History. The current state is first saved as an automatic backup.',
    'snapshot.restoreReasonPh': 'e.g. Reverting a faulty bulk change…',
    'snapshot.restoreConfirm': 'Restore',
    'form.createTest': 'Create test',
    'form.createTerm': 'Create term',
    'toast.linkCopied': 'Link copied to clipboard.',
    'toast.linkCopyFailed': 'Could not copy the link.',
    'tbl.copyLink': 'Copy link',
    'form.versionConflict': 'The record was changed by someone else; refresh and try again.',
    'login.signingIn': 'Signing in…',
    'login.mismatch': 'Passwords do not match.',
    'login.ph.username': 'username',

    // --- Sidebar / nav ---
    'nav.dashboard': 'Overview',
    'nav.requirements': 'Requirements',
    'nav.traceability': 'Level Matrix',
    'nav.requirementMap': 'Requirement Map',
    'nav.traceabilityExport': 'Traceability Export',
    'nav.traceabilityImport': 'Traceability Import',
    'nav.coverage': 'Coverage Report',
    'nav.documents': 'AI Document Analysis',
    'nav.documentLibrary': 'File library',
    'nav.audit': 'Change History',
    'nav.trash': 'Trash',
    // --- Document view ------------------------------------------------------
    'nav.documentView': 'Specification View',
    'page.documentView.title': 'Specification View',
    'page.documentView.sub': 'Read the requirement hierarchy as a specification document',
    'docView.outline': 'Contents',
    'docView.outlineFilter': 'Search headings…',
    'docView.filterType': 'Requirement type',
    'docView.allTypes': 'All types',
    'docView.subtree': 'Subtree',
    'docView.wholeProject': 'Whole project',
    'docView.count': '{n} requirements',
    'docView.empty': 'No requirements to show with these filters.',
    'docView.noDescription': 'No text.',
    'docView.verifiedBy': 'Verifying tests',
    'docView.noTests': 'No verifying test',
    'docView.clearance': 'Clearance',
    'docView.approval.Approved': 'Approved',
    'docView.approval.Pending': 'Pending approval',
    'docView.locked': 'Locked',
    'docView.open': 'Open details',
    'docView.loadMore': 'Show more ({n} left)',
    'docView.print': 'Print',
    'docView.printHeader': 'Document — {project}',
    'docView.export': 'Export',
    'docView.export.format': 'Format',
    'docView.export.docx': 'Word (.docx)',
    'docView.export.html': 'Printable HTML (new tab)',
    'docView.export.include': 'Content',
    'docView.export.include.tests': 'Verifying tests',
    'docView.export.include.links': 'Traceability links',
    'docView.export.include.attributes': 'Attributes',
    'docView.export.include.history': 'Change history',
    'docView.export.scope': 'Scope: {scope}',
    'docView.export.run': 'Export',
    'docView.export.busy': 'Preparing…',
    'docView.export.tooLarge':
      'The document is too large to export. Narrow the scope with the type or subtree filter and try again.',
    'docView.export.forbidden': 'You do not have permission to export this document.',
    'docView.export.failed': 'Export failed. Please try again.',
    'docView.export.popupBlocked':
      'The new tab was blocked; the file was downloaded instead. Allow pop-ups in your browser.',
    // --- Forced password change / login lockout -----------------------------
    'pwChange.title': 'Change your password',
    'pwChange.intro': 'You must set a new password before you can continue.',
    'pwChange.current': 'Current password',
    'pwChange.new': 'New password',
    'pwChange.confirm': 'New password (again)',
    'pwChange.policy': 'At least {n} characters; must differ from your current password.',
    'pwChange.submit': 'Change password',
    'pwChange.saving': 'Saving…',
    'pwChange.logout': 'Sign out',
    'pwChange.err.currentRequired': 'Enter your current password.',
    'pwChange.err.tooShort': 'The new password must be at least {n} characters.',
    'pwChange.err.tooLong': 'The password is too long. Use a shorter one.',
    'pwChange.err.same': 'The new password cannot be the same as the current one.',
    'pwChange.err.mismatch': 'The new password and its confirmation do not match.',
    'pwChange.err.failed': 'The password could not be changed.',
    'pwChange.done': 'Your password was changed.',
    'login.invalidCredentials': 'Incorrect username or password.',
    'login.lockout': 'Too many failed attempts. Please wait:',
    'login.lockedButton': 'Wait ({time})',
    'nav.admin': 'Admin Panel',
    'page.admin.title': 'Admin Panel',
    'page.admin.sub': 'User management and audit logs',
    'admin.console': 'Admin Console',
    'admin.consoleSub': 'System administration — independent of projects',
    'admin.navUsers': 'User Management',
    'admin.navLogs': 'Audit Logs',
    'rolesAdmin.nav': 'Roles',
    'rolesAdmin.title': 'Roles',
    'rolesAdmin.subtitle':
      'Core roles and the 12-tier permission matrix — changes affect all logged-in users.',
    'rolesAdmin.newRole': 'New Role',
    'rolesAdmin.createTitle': 'New role',
    'rolesAdmin.key': 'Role Key',
    'rolesAdmin.keyHint':
      'Lowercase letters, digits, _ and - (2-32 chars); cannot be changed later.',
    'rolesAdmin.name': 'Role Name',
    'rolesAdmin.permCount': 'Permissions',
    'rolesAdmin.system': 'System',
    'rolesAdmin.editPerms': 'Edit Permissions',
    'rolesAdmin.deleteConfirm': 'Are you sure you want to delete the "{name}" role?',
    'admin.users': 'Users',
    'admin.auditLogs': 'Audit Logs',
    'admin.newUser': 'New user',
    'admin.username': 'Username',
    'admin.password': 'Password',
    'admin.passwordHint': 'Leave blank when editing to keep unchanged',
    'admin.rolePlaceholder': 'Select a role',
    'admin.roleRequired': 'Please select a role.',
    'admin.passwordTooShort': 'Password must be at least {min} characters.',
    'error.title': 'Something went wrong',
    'error.message':
      'An unexpected error occurred in the application. Reload the page to continue.',
    'error.reload': 'Reload',
    'admin.directoryAccount': 'Directory account',
    'admin.directoryManaged':
      'Manage roles here. Names and passwords are managed in the organization directory.',
    'admin.name': 'Full Name',
    'admin.role': 'Role',
    'admin.clearance': 'Clearance',
    'clearance.l1': 'Unclassified',
    'clearance.l2': 'Restricted',
    'clearance.l3': 'Secret',
    'clearance.l4': 'Top Secret',
    'clearance.l5': 'Top Secret',
    'admin.systemRole': 'System Role',
    'admin.project': 'Project',
    'admin.status': 'Status',
    'admin.active': 'Active',
    'admin.inactive': 'Inactive',
    'admin.locked': 'Locked',
    'admin.unlock': 'Unlock',
    'admin.edit': 'Edit',
    'admin.deactivate': 'Deactivate',
    'admin.activate': 'Activate',
    'admin.delete': 'Delete',
    'admin.deleteConfirm': 'Permanently delete the account "{username}"?',
    'admin.create': 'Create',
    'admin.save': 'Save',
    'admin.cancel': 'Cancel',
    'admin.actions': 'Actions',
    'admin.noLogs': 'No records',
    'admin.unauthorized': 'Only a person with the Admin role can open this page.',
    'admin.loading': 'Loading…',
    'admin.createTitle': 'Create User',
    'admin.editTitle': 'Edit User',
    'admin.date': 'Date',
    'admin.action': 'Event',
    'admin.user': 'User',
    'admin.user.resetPassword': 'Reset password',
    'admin.user.resetTitle': 'Reset password',
    'admin.user.resetEffect':
      'They must set a new password at the next sign-in. Their open sessions end.',
    'admin.user.createEffect': 'They must set a new password at the first sign-in.',
    'admin.user.passwordReset':
      'A temporary password was set for {name}. Share it with them securely.',
    'admin.user.roles': 'Roles',
    'admin.user.rolesRequired': 'Select at least one role.',
    'admin.user.rolesSelected': 'Selected: {roles}',
    'admin.user.managerNote':
      'Sees and edits all projects. If the person is also added to a project, the role chosen there applies.',
    'admin.user.adminAlone': 'An admin cannot open project content, so no other role can be added.',
    'admin.user.projectNote':
      'The project manager can add this person to a project only with one of these roles.',
    'admin.user.roleCarried': 'Comes only from current projects. Cannot create projects.',
    'admin.user.roleGrant': 'Allow creating projects',
    'admin.user.roleGrantPending': 'Can create projects after you save.',
    'admin.user.roleFilter': 'Role',
    'admin.user.allRoles': 'All roles',
    'admin.user.moreRoles': 'and {n} more',
    'admin.user.roleUsedTitle': 'The role is used in projects',
    'admin.user.roleUsedBody':
      '{name} works with the removed role in: {projects}. If you continue, they leave these projects. Their work is kept.',
    'admin.user.roleUsedKeep':
      'To keep them in the project, cancel. First add the new role and save. The project manager then changes the role in the project. After that, remove the old role.',
    'admin.user.roleUnsetTitle': 'No role is recorded in the project',
    'admin.user.roleUnsetBody':
      '{name} is a member of these projects without a recorded role: {projects}. If you continue, they leave these projects. The project manager then adds them again with the new role. Their work is kept.',
    'admin.user.roleUnsetConfirm': 'Give Role and Leave Projects',
    'admin.user.roleClosed': 'Disabled',
    'admin.user.roleUsedConfirm': 'Remove Role and Leave Projects',
    'admin.user.created':
      'The account for {name} was created. They are not in a project yet. The project manager adds them under Project Settings > Members and Roles.',
    'admin.user.createdLead': '{name} can create a project after signing in.',
    'admin.user.createdPlain': 'The account for {name} was created.',
    'admin.user.noProject': 'No project',
    'admin.user.usernameTaken': 'This username is already in use.',
    'sidebar.locked': 'This section is available to the System Engineer role only',
    'sidebar.dataNote': 'Supports {b} traceability activities · tool not qualified',

    // --- Topbar titles ---
    'page.dashboard.title': 'Overview',
    'page.dashboard.sub': 'Project overview and traceability metrics',
    'page.requirements.title': 'Requirements Management',
    'page.requirements.sub': 'Create, edit, filter and link requirements',
    'page.traceability.title': 'Level Matrix',
    'page.traceability.sub': "Bird's-eye view of Satisfies / Verifies relations",
    'page.requirementMap.title': 'Requirement Map',
    'page.requirementMap.sub': 'Traceability chain — branches load as you expand',
    'page.traceabilityExport.title': 'Traceability Export',
    'page.traceabilityExport.sub': 'Export traceability data',
    'page.traceabilityImport.title': 'Traceability Import',
    'page.traceabilityImport.sub': 'Import traceability data',
    'page.coverage.title': 'Test Coverage Report',
    'page.coverage.sub': 'Requirements without a linked test (DAL A/B highlighted)',
    'page.documents.title': 'AI Document Analysis',
    'page.documents.sub': 'Requirement extraction from documents · offline quality analysis',
    'page.documentLibrary.title': 'File library',
    'page.documentLibrary.sub': 'Upload and keep PDF, Word, Excel and text files.',
    'page.audit.title': 'Change History',
    'page.audit.sub': 'Audit log of all mutations',
    'page.trash.title': 'Trash',
    'page.trash.sub': 'Deleted records — can be restored',
    'page.suspect.title': 'Suspect Links',
    'page.suspect.sub': 'Review Satisfies/Verifies links affected by content changes',

    // --- Document Library (Documents tab) ---
    'docs.uploadBtn': 'Choose a file or drop it here',
    'docs.uploadHint': 'PDF · DOCX · XLSX · XLS · TXT · MD · up to 20 MB per file',
    'docs.uploading': 'Uploading… {p}%',
    'docs.uploaded': '{count} file(s) added to the library.',
    'docs.uploadError': 'File could not be uploaded.',
    'docs.loadError': 'File list could not be loaded.',
    'docs.downloadError': 'File could not be downloaded.',
    'docs.deleteError': 'File could not be deleted.',
    'docs.deleted': '"{name}" deleted.',
    'docs.errType':
      'Only PDF, Word (.docx), Excel (.xlsx, .xls) and text (.txt, .md) files are allowed: {name}',
    'docs.errSize': 'File exceeds the 20 MB limit: {name}',
    'docs.confirmDelete': 'Permanently delete "{name}"?',
    'docs.loading': 'Loading files…',
    'docs.summary': '{count} file(s) · {size} total',
    'docs.searchPh': 'Search by file name or uploader…',
    'docs.emptyTitle': 'No files yet',
    'docs.emptyDesc': 'Upload a PDF or Excel file. Files stay in the project library.',
    'docs.noMatch': 'No matching files',
    'docs.noMatchDesc': 'Try changing your search criteria.',
    'docs.thName': 'File',
    'docs.thType': 'Type',
    'docs.thSize': 'Size',
    'docs.thUploadedBy': 'Uploaded by',
    'docs.thUploadedAt': 'Uploaded',
    'docs.thActions': 'Actions',
    'docs.download': 'Download',
    'docs.delete': 'Delete',
    'docs.modeOriginal': 'Original',
    'docs.modeText': 'Text',
    'ditems.none':
      'No candidate items were found in this document. Use the Text tab to select a passage and create a single requirement.',
    'ditems.summary': '{total} items found · {likely} look like requirements · {selected} selected',
    'ditems.search': 'Search items',
    'ditems.likelyOnly': 'Only items that look like requirements',
    'ditems.selectAll': 'Select all visible ({n})',
    'ditems.selectNone': 'Clear selection',
    'ditems.selectLikely': 'Select only requirement-like items',
    'ditems.defaultType': 'Default type',
    'ditems.auto': 'Automatic (guess from text)',
    'ditems.bulkEdit': 'Apply to the {n} selected items:',
    'ditems.bulkType': 'Set type…',
    'ditems.bulkField': 'Set field…',
    'ditems.apply': 'Apply',
    'ditems.create': 'Create selected as requirements ({n})',
    'ditems.creating': 'Creating {n} requirements…',
    'ditems.noPermission': 'You may not create requirements.',
    'ditems.failed': 'Requirements could not be created.',
    'ditems.outcome': '{created} requirements created, {failed} failed, {skipped} skipped.',
    'ditems.batch': 'Batch: {id}',
    'ditems.selectSection': 'Select all items of section {name}',
    'ditems.noSection': 'No section',
    'ditems.selectItem': 'Select item {n}',
    'ditems.typeOf': 'Type of item {n}',
    'ditems.title': 'Title',
    'ditems.text': 'Requirement text',
    'ditems.edit': 'Edit',
    'ditems.editDone': 'Done',
    'ditems.unlikely': 'does not look like a requirement',
    'ditems.duplicate': 'Already exists: {id}',
    'ditems.emptyFilter': 'No item matches this filter.',
    'ditems.more': 'Show {n} more (total {total})',
    'ditems.kind.clause': 'numbered clause',
    'ditems.kind.id-clause': 'identified clause',
    'ditems.kind.row': 'table row',
    'ditems.kind.sentence': 'sentence',
    'docs.extractItems': 'Split into items and create requirements',
    'docs.modeItems': 'Items',
    'docs.itemsHint':
      'The document was split into items; select many and create requirements in one action.',
    'docsel.hint': 'Select text, then use the + button (or Alt+Enter) to create a requirement',
    'docsel.addShort': 'Requirement',
    'docsel.addAria': 'Create a new requirement from the selected text',
    'docsel.addTitle': 'Create requirement from selection (Alt+Enter)',
    'docsel.alreadyUsed': 'This passage is the source of: {list}',
    'docsel.duplicateWarn':
      'This passage is already the source of: {list}. You can still create another requirement.',
    'docsel.sourceLabel': 'Source: {name}',
    'docsel.formTitle': 'Create Requirement from Selection',
    'view.source': 'Source',
    'view.sourceDocument': 'Source file',
    'view.sourceDeleted': 'Source file deleted ({name})',
    'docs.preview': 'View in page',
    'docs.previewSub': 'Use the button below to download the file.',
    'docs.previewLoading': 'Opening file…',
    'docs.previewError': 'The file could not be displayed.',
    'docs.previewEmpty': 'No sheet to display in this file.',
    'docs.previewTruncated':
      'Large table: showing the first {rows} of {total} rows. Download the file for the full content.',

    // --- Topbar actions ---
    'topbar.reset': 'Reset demo',
    'topbar.resetConfirm': 'All data will be deleted and the demo dataset reloaded. Are you sure?',
    'topbar.logout': 'Log out',
    'topbar.logoutConfirm': 'Do you want to log out?',
    'topbar.theme': 'Toggle theme',
    'topbar.resetTitle': 'Reset demo data',

    // --- App shell ---
    'app.loading': 'Loading data layer…',

    // --- AI Assistant ---
    'ai.title': 'AI Assistant',
    'ai.online': 'Online · Local engine',
    'ai.placeholder': 'Type a command: filter, edit, go…',
    'ai.welcome': 'Hello{name}! 👋',
    'ai.welcomeHint':
      'Just type. I navigate pages, filter and edit requirements. E.g. “DAL B”, “test cases”, “set REQ-SW-001 priority to Low”.',

    // --- Dashboard ---
    'dash.totalReq': 'Total Requirements',
    'dash.totalReq.sub': '{list}',
    'dash.links': 'Traceability Links',
    'dash.links.sub': '{tc} test cases defined',
    'dash.coverage': 'Test Coverage',
    'dash.coverage.sub': '{covered} / {total} requirements linked to at least one test',
    'dash.uncovered': 'Uncovered',
    'dash.uncovered.sub': 'Not linked to any test case',
    'dash.satisfy': 'Items without a parent item',
    'dash.satisfy.sub': 'In documents with a parent document on the map',
    'dash.satisfyTitle': 'Items without a parent item',
    'dash.satisfyDesc':
      'Items that are not linked to an item in the parent document, in documents with a parent on the map.',
    'dash.allSatisfied': 'No item is missing a parent item.',
    'dash.moreSat': '+ {n} more items…',
    'dash.scoreTitle': 'Test Coverage',
    'dash.scoreDesc':
      'Test coverage = requirements linked to at least one test case ÷ all requirements. Being linked does not mean being verified; verification status is shown in its own card.',
    'dash.critTitle': 'Requirements Without Tests',
    'dash.fullReport': 'Full report',
    'dash.allCovered': 'No item is missing a test.',
    'dash.moreCrit': '+ {n} more requirements…',
    'dash.byType': 'Distribution by Type',
    'dash.byStatus': 'Distribution by Status',
    'dash.byTestStatus': 'Distribution by Test Verification Result',
    'dash.byDal': 'Distribution by DAL Level',
    'dash.byCategory': 'Distribution by Domain',
    'dash.recent': 'Recent Activity',
    'dash.noActivity': 'No activity yet.',

    // --- Requirements page ---
    'req.shownSuffix': 'requirements shown',
    'req.new': 'New Requirement',
    'req.deleteConfirm':
      '"{id} — {title}" will be moved to the trash; it can be restored from there. Its links move with it. Are you sure?',

    // --- Requirement filters ---
    'filt.allOf': '{label}: All',
    'filt.type': 'Type',
    'filt.category': 'Domain',
    'filt.field': 'Field',
    'filt.status': 'Status',
    'filt.priority': 'Priority',
    'filt.dal': 'DAL',
    'filt.searchPh': 'Search code, title or text…',
    'filt.uncoveredBadge': 'Missing test (uncovered)',
    'filt.clear': 'Clear',
    'filt.active': '{n} filters active',
    'filt.assignee': 'Assignee',
    'filt.unassigned': '(unassigned)',
    'filt.button': 'Filters',
    'filt.done': 'Close',
    'filt.yes': 'Yes',
    'filt.no': 'No',
    'filt.textPh': 'Contains…',
    'filt.numberPh': 'Value',
    'filt.treeFlat':
      'While a filter is on, results from the whole project are shown as a flat list. The tree view returns when you clear the filters.',

    // --- Requirements table ---
    'tbl.noResult': 'No results found',
    'tbl.noResultSub': 'Change any filters or add a new record.',
    'tbl.th.code': 'Code',
    'tbl.th.title': 'Title / Text',
    'tbl.th.type': 'Type',
    'tbl.th.category': 'Domain',
    'tbl.th.priority': 'Priority',
    'tbl.th.status': 'Status',
    'tbl.th.verification': 'Verification Status',
    'tbl.unverifiable': 'No test',
    'tbl.unverifiableHint': 'No test case verifying (Verifies) this requirement is linked.',

    // --- Issue #105: Requirement verification status ------------------------
    'ver.unverifiable': 'No test',
    'ver.unverifiable.hint':
      'No test case verifying (Verifies) this requirement is linked — link at least one test to make it verifiable.',
    'ver.pending': 'Awaiting Verification',
    'ver.pending.hint':
      'Verifying test cases are linked, but not all of them have passed yet (results pending).',
    'ver.suspect.hint':
      '{n} “Passed” test result(s) do not count: the link is suspect (the requirement or the test changed afterwards). Review the link and clear the suspicion.',
    'ver.suspect.test':
      'This link is suspect: the requirement or the test changed afterwards. The result does not count until the suspicion is cleared.',
    'ver.verified': 'Verified',
    'ver.verified.hint':
      'All test cases verifying this requirement passed (latest valid run Passed).',
    'ver.failed': 'Verification Failed',
    'ver.failed.hint':
      'At least one test case verifying this requirement failed (latest valid run Failed).',
    'ver.counterHint': '{ok}/{n} tests passed',
    'ver.title': 'Verification',
    'ver.desc':
      'Verification status is derived from the results of the linked test cases; for requirements whose planned method includes analysis, inspection, demonstration or certificate of conformance, verification activities count as well.',
    'ver.noTests': 'No verifying test case is linked.',
    'ver.summaryTitle': 'Verification Status Breakdown',
    'ver.unknownTest': 'Unknown test',
    'ver.resultPending': 'Result pending',
    'dash.byVerification': 'Verification Status (Requirements)',
    'dash.verified': 'Verified Requirements',
    'dash.verified.sub': '{v} of {n} requirements verified',
    'tbl.th.dal': 'DAL',
    'tbl.th.links': 'Links',
    'tbl.th.linksUp': 'Upstream Links',
    'tbl.th.linksDown': 'Downstream Links',
    'tbl.th.actions': 'Actions',
    // --- Issue #123: read links by expanding the row ---
    'links.expand': 'Show links',
    'links.collapse': 'Hide links',
    'links.panelTitle': 'Traceability Links',
    'links.up': 'Upstream Links',
    'links.down': 'Downstream Links',
    'links.tests': 'Linked Test Cases',
    'links.terms': 'Assigned Glossary Terms',
    'links.none': 'No links',
    'links.openTarget': 'Open linked record',
    'links.orphan': 'Orphan',
    'links.orphanTitle': 'This record has no traceability links at all (orphan record).',
    'links.missingChild': 'No child link',
    'links.missingChildTitle':
      'At least one downstream link (a child requirement satisfying this one) is expected for this type.',
    'tbl.uncoveredBadge': 'UNCOVERED',
    'tbl.uncoveredTitle': 'Not linked to any test case',
    'tbl.manageLinks': 'Manage links',
    'tbl.impact': 'Impact Analysis',
    'tbl.edit': 'Edit',
    'tbl.delete': 'Delete',
    'tbl.th.testStatus': 'Test Status',
    'tbl.th.testResult': 'Verification Result',
    'tbl.th.approval': 'Approval',
    'tbl.th.approvalStatus': 'Approval Status',
    'tbl.view': 'View',
    'tbl.locked': 'Approved — locked',
    'tbl.suspectTitle': 'Suspect links ({n}) — click to manage',
    'tbl.approved': 'Approved',
    'tbl.pending': 'Pending approval',
    'tbl.approvalDetail': 'Approval Detail',
    'tbl.approveTitle': 'Approve',
    'tbl.rejectTitle': 'Reject (mark as Failed) — a single authorized approver is enough',
    'tbl.rejectApprovalTitle': 'Reject — blocks approval (consensus)',
    'tbl.approvedTitle': 'All approvals complete',

    // --- Saved Views (Issue #105) ---
    'sv.label': 'View',
    'sv.none': '(No view)',
    'sv.mine': 'My views',
    'sv.shared': 'Project-wide',
    'sv.unsaved': 'unsaved',
    'sv.layout': 'Layout',
    'sv.columns': 'Columns',
    'sv.moveUp': 'Move up',
    'sv.moveDown': 'Move down',
    'sv.rows': 'Row layout',
    'sv.pageSize': 'Rows per page',
    'sv.allRows': 'All',
    'sv.sortBy': 'Sort by',
    'sv.sortDir': 'Sort direction',
    'sv.sortCreatedAt': 'Created at',
    'sv.sortUpdatedAt': 'Updated at',
    'sv.asc': 'Ascending (A→Z, 1→9)',
    'sv.desc': 'Descending (Z→A, 9→1)',
    'sv.save': 'Save changes',
    'sv.saveAs': 'Save as new view…',
    'sv.saveTitle': 'Save view',
    'sv.saveSub': 'Your current choices on this screen are stored under this name.',
    'sv.name': 'View name',
    'sv.namePh': 'E.g. Pending items',
    'sv.scope': 'Scope',
    'sv.scopeUser': 'Only me',
    'sv.scopeProject': 'Project-wide (shared)',
    'sv.makeDefault': 'Make default',
    'sv.delete': 'Delete view…',
    'sv.error': 'View operation failed.',
    'sv.pageOf': 'Page {page}/{pageCount} · {total} records',
    'sv.prev': 'Previous',
    'sv.next': 'Next',
    'sv.menu': 'Views',
    'sv.rename': 'Rename…',
    'sv.renameAsk': 'Rename view',
    'sv.deleteWindow': 'Delete view',
    'sv.deleteAsk': 'Delete the view “{name}”?',
    'sv.deleteConfirm': 'Delete',
    'sv.confirm': 'Save',
    'sv.nameEmpty': 'Enter a view name.',
    'sv.nameTaken': 'A view with this name exists.',
    'sv.share': 'Share with the project',
    'sv.browserOnly': 'This view is stored only in this browser.',
    // --- Rich text editor (RTE) ---
    'rte.bold': 'Bold',
    'rte.italic': 'Italic',
    'rte.underline': 'Underline',
    'rte.font': 'Font',
    'rte.size': 'Size',
    'rte.color': 'Color',
    'rte.ul': 'Bulleted list',
    'rte.ol': 'Numbered list',

    'rte.image.label': 'Image',
    'rte.img.pasteHint': 'Paste a screenshot with Ctrl+V or drag a PNG or JPEG into the text.',
    'rte.img.uploading': 'Uploading image…',
    'rte.img.uploadFailed': 'The image could not be added: {reason}',
    'rte.img.onlyImages':
      'Only PNG or JPEG images can be added to the text; upload other files to the file library.',
    'rte.img.pastedName': 'Pasted image {stamp}',
    'rte.empty': 'No text provided.',
    // --- View / detail modal ---
    'view.title': 'Record Detail',
    'view.description': 'Text',
    'view.readonly': 'Read-only (no write permission or record is locked).',
    'view.save': 'Save text',
    'view.saving': 'Saving…',
    'view.close': 'Close',
    'view.meta.type': 'Type',
    'view.meta.field': 'Field',
    'view.meta.priority': 'Priority',
    'view.meta.status': 'Status',
    'view.meta.dal': 'DAL',
    // --- Issue #57: version history tab ---
    'view.assignees': 'Assignees',
    'view.tab.detail': 'Detail',
    'view.tab.history': 'History',
    'view.tab.comments': 'Comments',
    'view.tab.commentsCount': 'Comments ({n})',
    'comments.loading': 'Loading comments…',
    'comments.loadError': 'Comments could not be loaded.',
    'comments.emptyTitle': 'No comments yet.',
    'comments.emptyHint': 'Be the first to comment on this record.',
    'comments.placeholder': 'Write your comment…',
    'comments.add': 'Add comment',
    'comments.adding': 'Adding…',
    'comments.addError': 'Comment could not be added.',
    'comments.delete': 'Delete comment',
    'comments.deleteAria': "Delete {name}'s comment",
    'comments.deleteTitle': 'Reason for deleting the comment',
    'view.history.loading': 'Loading history…',
    'view.history.error': 'Could not load version history.',
    'view.history.empty': 'No version history yet.',
    'view.history.version': 'Version',
    'view.history.changedAt': 'Changed At',
    'view.history.changedBy': 'Changed By',
    'view.history.changedFields': 'Changed Fields',
    'view.history.toggle': 'View version',
    'view.history.attributes': 'Attributes',
    'view.history.yes': 'Yes',
    'view.history.no': 'No',
    // --- Issue #57: suspect links page ---
    'suspect.subtitle':
      'Satisfies/Verifies links of requirements whose content changed are flagged suspect; users with approve permission can clear them.',
    'suspect.totalSuffix': 'suspect records',
    'suspect.empty': 'No suspect links.',
    'suspect.emptySub': 'All links are verified. Links appear here when content changes.',
    'suspect.reqsTitle': 'Suspect Requirements',
    'suspect.testsTitle': 'Suspect Tests',
    'suspect.clearAll': 'Clear all',
    'suspect.clear': 'Clear',
    'suspect.clearing': 'Clearing…',
    'suspect.error': 'Failed to clear.',
    // --- Approval matrix modal ---
    'apm.title': 'Approval Detail',
    'apm.subtitle': 'Consensus voting status. The record locks once all authorized voters approve.',
    'apm.voter': 'Voter',
    'apm.role': 'Role',
    'apm.state': 'State',
    'apm.voted': 'Approved',
    'apm.notVoted': 'Pending',
    'apm.locked': 'This record is approved and locked.',
    'apm.pending': 'Not all approvals are complete yet — status is “Pending”.',
    'apm.unlock': 'Unlock (withdraw PM approval)',
    'apm.unlocking': 'Unlocking…',
    'apm.noVoters':
      'No personnel have approval rights for this component; only PM approval is required.',

    // Issue #126: persistent "Approvals" panel inside the record detail.
    'approval.fourEyes':
      'You created or last changed this record, so you cannot approve it. Another authorized person must approve it.',
    'signature.title': 'Electronic signature',
    'signature.intro':
      'This action requires an electronic signature. Enter your password to continue.',
    'signature.signer': 'Signer',
    'signature.record': 'Record',
    'signature.meaning': 'Meaning',
    'signature.meaning.approve': 'Approval',
    'signature.meaning.reject': 'Rejection',
    'signature.meaning.withdraw': 'Vote withdrawal',
    'signature.meaning.unlock': 'Unlock',
    'signature.password': 'Password',
    'signature.sign': 'Sign',
    'signature.invalid': 'Wrong password. Try again.',
    'signature.cancelled': 'Signature cancelled; no action was taken.',
    'apnl.signedAt': 'signed {date}',
    'policy.title': 'Approval Policy',
    'policy.desc':
      'Rules that approval and rejection votes in this project must follow. Changes are written to the audit log.',
    'policy.readOnly': 'Only the project manager can change the approval policy.',
    'policy.fourEyes': 'Authors cannot approve their own documents',
    'policy.fourEyesHint': 'The person who created or last changed a record cannot approve it.',
    'policy.signature': 'Electronic signature',
    'policy.signatureHint': 'Every approve/reject vote is signed with a password.',
    'policy.minApprovers': 'Minimum approvers',
    'policy.minApproversHint': 'Minimum number of approvals before a record is approved.',
    'policy.reason': 'Reason for change',
    'policy.reasonPh': 'Why is the policy being changed?',
    'policy.save': 'Save policy',
    'policy.saved': 'Approval policy saved.',
    'policy.loadError': 'Could not load the approval policy.',
    'docs.uploadClearance': 'Clearance level',
    'docs.thClearance': 'Clearance',
    'docs.changeClearance': 'Change clearance level',
    'docs.clearanceChanged': 'Clearance of "{name}" updated.',
    'docs.clearanceScrubbed':
      'Clearance of "{name}" updated; the source quote of {n} requirement(s) was hidden.',
    'docs.clearanceError': 'Could not change the clearance level.',
    'docs.scrubTitle': 'Source quotes will be hidden',
    'docs.scrubBody':
      'Raising the classification of “{name}” to {level} will hide source quotes in the requirements below. Continue?',
    'docs.scrubConfirm': 'Raise and hide quotes',
    'apnl.title': 'Approvals',
    'apnl.approvers': 'Approved by',
    'apnl.rejecters': 'Rejected by',
    'apnl.waiting': 'Waiting on',
    'apnl.approvedCount': 'Approved',
    'apnl.rejectedCount': 'Rejected',
    'apnl.showAll': 'Show all',
    'apnl.andMore': '… and {n} more',
    'apnl.withdraw': 'Withdraw vote',
    'apnl.addComment': 'Add comment',
    'apnl.commentPlaceholder': 'Approval comment…',
    'apnl.commentSave': 'Save',
    'apnl.invite': 'Invite to approve',
    'apnl.inviteNone': 'No eligible approver to invite',
    'apnl.invitePick': 'Pick an approver…',
    'apnl.inviteSubmit': 'Invite',
    'apnl.invited': 'Invited',
    'apnl.departed': 'Departed',

    // --- StatCard / BreakdownBar / ScoreRing ---
    'stat.noData': 'No data.',
    'stat.coverage': 'Test Coverage',

    // --- Coverage report ---
    'cov.scoreLabel': 'Traceability coverage (%)',
    'cov.coverable': 'Coverable Requirements',
    'cov.covered': 'Covered',
    'cov.uncovered': 'Uncovered',
    'cov.criticalWarn':
      '{n} requirement(s) at DAL A/B level are untested — immediate action required.',
    'cov.reportTitle': 'Test Coverage Report — Requirements Without a Linked Test',
    'cov.allCoveredTitle': 'No requirement lacks a test.',
    'cov.allCoveredSub':
      'Every requirement is linked to at least one test; this does not mean the tests passed or are sufficient.',
    'cov.th.code': 'Code',
    'cov.th.title': 'Title / Text',
    'cov.th.type': 'Type',
    'cov.th.status': 'Status',
    'cov.th.dal': 'DAL',
    'cov.th.risk': 'Risk',
    'cov.riskHigh': 'HIGH',
    'cov.riskMed': 'MEDIUM',
    'cov.coveredList': 'Covered Requirements',

    // --- Change history (Audit) ---
    'audit.recordsSuffix': 'records',
    'audit.searchPh': 'Search records…',
    'audit.allActions': 'All actions',
    'audit.noMatch': 'No matching records.',
    'audit.th.datetime': 'Date / Time',
    'audit.th.user': 'User',
    'audit.th.action': 'Action',
    'audit.th.object': 'Object',
    'audit.th.detail': 'Detail',
    'audit.reason': 'Reason',
    'trash.tab.requirement': 'Requirements',
    'trash.tab.testcase': 'Tests',
    'trash.tab.glossary': 'Glossary',
    'trash.th.code': 'Code',
    'trash.th.title': 'Title',
    'trash.th.type': 'Type',
    'trash.th.deletedBy': 'Deleted by',
    'trash.th.deletedAt': 'Date',
    'trash.th.reason': 'Reason',
    'trash.restore': 'Restore',
    'trash.purge': 'Delete permanently',
    'trash.purgeTitle': 'Delete permanently',
    'trash.purgeWarn': 'This cannot be undone. The record is also removed from the trash.',
    'trash.empty': 'The trash is empty.',
    'trash.loading': 'Loading…',
    'trash.unavailable': 'This feature is not enabled on the server.',

    // --- Traceability matrix ---
    'mtx.insufficient': 'Not enough requirements for this matrix.',
    'mtx.sourceTarget': 'Source \\ Target',
    'trace.presets': 'Link type',
    'trace.preset.req-req': 'Parent requirement → Child requirement',
    'trace.preset.req-test': 'Requirement ↔ Test',
    'trace.presetStat': '{c}/{n} rows linked · {pct}%',
    'trace.rowLevel': 'Row level',
    'trace.colLevel': 'Column level',
    'trace.level.allreq': 'All Requirements',
    'trace.level.test': 'Test Cases',
    'trace.desc.satisfies':
      'Satisfies: shows which column requirement satisfies the (parent) requirement in the row. A red row/column has no link at all (a gap).',
    'trace.desc.verifies':
      'Verifies: shows which test verifies the requirement in the row. A red row is an unverified requirement; a red column is a test not linked to any requirement.',
    'trace.editMode': 'Link edit mode (click a cell)',
    'trace.editHint':
      'Click an empty cell to create a link; click a filled cell to remove it (a reason is required). Suspect links show a yellow ⚠.',
    'trace.created': 'Link created: {a} ↔ {b}',
    'trace.removed': 'Link removed: {a} ↔ {b}',
    'trace.removeTitle': 'Remove link',
    'trace.removeConfirm': 'Remove link',
    'mtx.exportCsv': 'Download matrix as CSV',
    'mtx.stat.rows': 'Linked rows',
    'mtx.stat.cols': 'Linked columns',
    'mtx.stat.links': 'Links',
    'mtx.stat.suspect': 'Suspect links',
    'mtx.search': 'Search rows/columns',
    'mtx.onlyGaps': 'Only unlinked (empty) rows',
    'mtx.noMatch': 'No row/column matches the filter.',
    'mtx.empty': 'Empty',
    'mtx.rowSum': 'Links in this row',
    'mtx.clickAdd': 'create link',
    'mtx.clickRemove': 'remove link',
    'mtx.suspect': 'suspect',
    'trace.intro':
      'Bidirectional traceability matrix. Pick the two levels to compare; filled cells show established links, red rows/columns have no link. Create links here (edit mode) or from the {req} page.',
    'trace.openMap': 'Requirement Map',

    // --- Requirement Map (Issue #122) ---
    //  Keys stay `mindmap.*`: the Components page (#129) shares the same
    //  drawing engine. The user-facing name is "Requirement Map".
    'mindmap.intro':
      'Shows the traceability chain as a top-down branching map. Click the dot at the end of a branch to expand/collapse it; click a node to open the record detail.',
    'mindmap.searchLabel': 'Search the map',
    'mindmap.searchPlaceholder': 'Search code or title…',
    'mindmap.searchFind': 'Find',
    'mindmap.searchNext': 'Next',
    'mindmap.searchMiss': 'No matching record found.',
    'mindmap.searchHits': '{n} matches found — use "Next" to cycle through them.',
    'mindmap.level.requirement': 'Requirement',
    'mindmap.level.system': 'System',
    'mindmap.level.subsystem': 'Sub-system',
    'mindmap.level.test': 'Test',
    'mindmap.expandAll': 'Expand all',
    'mindmap.collapseAll': 'Collapse all',
    'mindmap.counts': '{visible} / {total} nodes · {links} links',
    'mindmap.empty': 'There is nothing to map in this project yet.',
    'mindmap.truncated':
      'The map was cut off at {n} nodes. Collapse some branches for readability and performance.',
    'mindmap.exportError': 'The map could not be exported.',
    'mindmap.canvasLabel': 'Requirement map',
    'mindmap.expandBranch': 'Expand branch {id} ({n} children)',
    'mindmap.componentTag': 'COMPONENT',
    'mindmap.kindComponent': 'Component (product)',
    'mindmap.kindRequirement': 'Requirement',
    'mindmap.collapseBranch': 'Collapse branch {id}',
    'mindmap.addChild': 'Add sub-component under {name}',
    'mindmap.zoomIn': 'Zoom in',
    'mindmap.zoomOut': 'Zoom out',
    'mindmap.fit': 'Fit to screen',
    'mindmap.resetZoom': 'Reset zoom',

    // --- Components (Issue #129: component-based view) ---
    'comp.view': 'View',
    'comp.view.map': 'Map',
    'comp.canvasLabel': 'Component map',
    'comp.view.list': 'List',
    'comp.layout': 'Layout',
    'comp.layout.tree': 'Tree',
    'comp.layout.treeHint':
      'Classic layout: siblings branch side by side beneath their parent (top-down).',
    'comp.layout.compact': 'Compact',
    'comp.layout.compactHint':
      'Siblings with no breakdown chain below the parent box; the map narrows and grows downward.',
    'comp.mapHint':
      'Click a box: record details (ID + description) · click the dot at the branch end: expand / collapse · wheel or drag: pan · Ctrl + wheel: zoom',
    'comp.mapHintAdd': 'Hover a box and use the + in its corner to add a sub-component',
    'comp.mapCounts': '{visible} / {total} nodes',
    'comp.projectRoot': 'Project',
    'comp.search': 'Search components…',
    'comp.summary': '{n} requirements · {v} verified',
    'comp.componentCount': '{n} components',
    'comp.reqCount': '{n} requirements',
    'comp.noMatch': 'No component matches the search.',
    'comp.noRows': 'This component has no requirements.',
    'comp.selectHint': 'Pick a component from the list on the left.',
    'comp.th.outline': 'Outline No',
    'comp.th.textId': 'Text ID',
    'comp.th.title': 'Title',
    'comp.th.text': 'Requirement text',
    'comp.th.linked': 'Linked records',
    'comp.th.method': 'Verification method',
    'comp.linkedUp': 'Parent record it satisfies',
    'comp.linkedDown': 'Child record satisfying this',
    'comp.method.T': 'T — Test',
    'comp.method.M': 'M — Inspection',
    'comp.method.D': 'D — Demonstration',
    'comp.method.A': 'A — Analysis',
    'comp.method.CoC': 'CoC — Certificate of conformance',
    'comp.method.none': '—',
    'comp.method.derived': 'Derived from the linked test cases',
    'comp.method.missing':
      'No verification method set (add a "Verification Method" attribute to the project).',
    'comp.rowOpen': 'Open details',
    'comp.exportCsv': 'CSV',
    'comp.exportPdf': 'PDF',
    'comp.exportError': 'Export failed. Your browser may have blocked the pop-up window.',
    'comp.printTitle': 'Component-based requirement list',

    // --- User-defined components (Issue #138) ---
    'comp.manualTitle': 'Components',
    'comp.manualEmpty':
      'No components yet. Use “Add new component” above to define your product components.',
    'comp.emptyManual':
      'No components defined yet. Start with “Add new component” above; requirements can be linked later.',
    'comp.addComponent': 'Add new component',
    'comp.addChild': 'Add sub-component',
    'comp.addTitle': 'New component',
    'comp.editTitle': 'Edit component',
    'comp.edit': 'Edit component',
    'comp.delete': 'Delete component',
    'comp.deleteTitle': 'Delete component',
    'comp.deleteWarning':
      'This component has {children} sub-component(s) and {requirements} linked requirement(s). Sub-components are deleted too; requirements are NOT deleted, only unlinked.',
    'comp.moveUp': 'Move up',
    'comp.moveDown': 'Move down',
    'comp.nameLabel': 'Component name',
    'comp.nameRequired': 'Component name is required.',
    'comp.partNoLabel': 'Part No (optional)',
    'comp.partNoOptional': 'May be left blank; you can assign a number later.',
    'comp.partNoSuggested': 'Suggested number: {partNo} — you may change or clear it.',
    'comp.parentHint': 'Parent component: {name}',
    'comp.save': 'Save',
    'comp.saveError': 'Could not be saved.',
    'comp.linkRequirements': 'Link requirements',
    'comp.linkTitle': 'Link requirements to “{name}”',
    'comp.linkSearch': 'Search requirements…',
    'comp.linkNoRows': 'No requirements available to link.',
    'comp.linkedElsewhere': 'in another component',
    'comp.linkSelectAll': 'Select all listed',
    'comp.kindComponent': 'Component',
    'comp.kindRequirement': 'Requirement',
    'comp.requirementsOf': 'Requirements linked to this component',
    'comp.legendComponent': 'Square box: component (product)',
    'comp.linkSelectedCount': '{n} requirement(s) selected',
    'comp.importFromPbs': 'Import from product tree',

    // --- Impact Analysis ---
    'impact.title': 'Impact Analysis',
    'impact.subtitle':
      'Tests, parent requirements and documents affected when {id} changes (computed from Satisfies / Verifies links).',
    'impact.changed': 'Changed',
    'impact.reviewNeeded': 'Review needed',
    'impact.testsRerun': '{n} linked test(s) must be rerun',
    'impact.testsReview': '{n} linked test(s) may be affected, review them',
    'impact.docsUpdate': '{n} related document(s) must be updated',
    'impact.topOfChain': 'Top of the traceability chain — no further parent requirement.',
    'impact.empty':
      'No linked tests, parent requirements, or related documents found for this requirement.',
    'impact.downstream.title': 'Affected (child requirements and tests) ({n})',
    'impact.downstream.none': 'No child requirement or test is affected.',
    'impact.downstream.verifies': 'verifies {id}',
    'impact.upstream.title': 'Basis (parent requirements) ({n})',
    'impact.summary.tests': 'Affected Tests',
    'impact.summary.parents': 'Parent Requirements',
    'impact.summary.docs': 'Documents',

    // --- AI Document Analysis ---
    'doc.title': 'AI Document Analysis',
    'doc.intro1': 'Upload a requirements document (',
    'doc.intro2':
      ') or paste text. The engine reads the document, finds requirement sentences, predicts type and domain, scores each against DO-178C quality rules, and imports your selection.',
    'doc.uploadBtn': 'Upload Document',
    'doc.pastePh': '…or paste the requirement text here.',
    'doc.analyzing': 'Analyzing…',
    'doc.analyze': 'Analyze Document',
    'doc.tryExample': 'Try with example document',
    'doc.clear': 'Clear',
    'doc.fileError': 'Could not read file.',
    'doc.emptyError': 'Upload a document or paste text first.',
    'doc.importError': 'An error occurred during import.',
    'doc.imported': '{n} requirement(s) imported to the Requirements page (as Draft).',
    'doc.stat.extracted': 'Extracted Requirements',
    'doc.stat.scanned': '{n} sentences scanned',
    'doc.stat.avgQuality': 'Average Quality',
    'doc.stat.qualityScore': 'Requirement quality score (heuristic)',
    'doc.stat.measurable': 'Measurable',
    'doc.stat.measurableSub': '{m} / {e} with numeric criteria',
    'doc.stat.vague': 'Vague / Weak',
    'doc.stat.vagueSub': '{v} vague · {w} untestable',
    'doc.recommendations': 'AI Recommendations',
    'doc.byType': 'Distribution by Type',
    'doc.byCat': 'Distribution by Domain',
    'doc.extractedTitle': 'Extracted Requirements',
    'doc.selectedCount': '{n} selected',
    'doc.importSelected': 'Import selected',
    'doc.noneFound': 'No requirement-like sentences found in the document.',
    'doc.allImported': 'All requirements imported.',
    'doc.th.candidate': 'Candidate Requirement',
    'doc.th.type': 'Type',
    'doc.th.domain': 'Domain',
    'doc.th.quality': 'Quality',
    'doc.quality.ok': 'Good',
    'doc.quality.warning': 'Improve',
    'doc.quality.error': 'Weak',
    // --- Online AI engine (LM Studio + Gemma bridge) ---
    'doc.engine.label': 'Analysis Engine',
    'doc.engine.online': 'AI (Gemma · LM Studio)',
    'doc.engine.offline': 'Local engine (offline)',
    'doc.engine.online.badge': 'LIVE AI',
    'doc.engine.connected': 'Engine connected · {model}',
    'doc.engine.disconnected': 'Cannot reach the AI engine. Are the service and LM Studio running?',
    'doc.ai.err.disabled':
      'The AI service is not enabled on this installation (an administrator must set AI_BRIDGE_URL). You can use the local engine.',
    'doc.ai.err.clearance':
      "This document's classification exceeds the level allowed for AI analysis; it was not sent to the AI service.",
    'doc.ai.err.tooLarge':
      'The document or text is too large for AI analysis. Pick a shorter section.',
    'doc.ai.err.busy':
      'The AI service is busy or the request limit was reached; try again shortly.',
    'doc.ai.err.timeout': 'The AI service did not respond in time. Request fewer items and retry.',
    'doc.ai.err.unavailable':
      'The AI service is unreachable or returned an invalid response. Are the service and LM Studio running?',
    'doc.ai.err.forbidden':
      'Generating requirements with AI requires the add-requirement permission.',
    'doc.ai.truncated':
      'Only the first {n} characters of the document were used; the rest was not sent to the model.',
    'doc.engine.checking': 'Checking engine…',
    'doc.engine.lmOffline': 'Service is up but LM Studio is unreachable.',
    'doc.counts.title': 'How many requirements to generate?',
    'doc.counts.user': 'User',
    'doc.counts.system': 'System',
    'doc.counts.subsystem': 'Sub-system',
    'doc.generate': 'Generate with AI',
    'doc.generating': 'Model is generating… (may take a few minutes)',
    'doc.row.regenerate': 'Regenerate',
    'doc.row.delete': 'Delete',
    'doc.regenerating': 'Regenerating…',
    'doc.needDocFirst': 'Upload a document or paste text first.',
    'doc.engine.hint':
      'The AI engine reads the document and generates the requested number of User/System/Sub-system requirements. Pick the ones you like and add them to the system; you still create test links yourself as usual.',
    'doc.aiReviewNote':
      'These are AI-generated drafts; review them before importing. Use "Delete" or "Regenerate" for the ones you do not like.',
    'doc.online.total': 'Generated Requirements',
    'doc.th.actions': 'Action',

    // --- Requirement form ---
    'form.codeRequired': 'Code (text_id) is required.',
    'form.saveError': 'An error occurred while saving.',
    'form.editTitle': 'Edit Requirement',
    'form.newTitle': 'New Requirement',
    'form.fillAll': 'Enter text or a title',
    'form.cancel': 'Cancel',
    'form.saving': 'Saving…',
    'form.saveChanges': 'Save changes',
    'form.create': 'Create requirement',
    'form.code': 'Code (text_id)',
    'form.titleLabel': 'Title (optional)',
    'form.titlePh': 'Short title — the text is shown if left blank',
    'form.desc': 'Text',
    'form.descPh': 'E.g.: The system shall respond to a search request within 50 ms.',
    'form.aiTitle':
      'Run requirement quality analysis (local heuristic check — no internet required)',
    'form.aiAnalyze': 'AI Analysis',
    'form.aiResult': 'Quality analysis:',
    'form.aiScore': 'Score:',
    'form.ai.ok': 'Good',
    'form.ai.warning': 'Needs Attention',
    'form.ai.error': 'Not Testable',
    'form.type': 'Type',
    'form.domain': 'Domain',
    'form.priority': 'Priority',
    'form.status': 'Status',
    'form.dal': 'DAL',
    'form.auto': '(automatic)',
    'form.statusAutoTitle': 'Status is computed automatically from linked test cases.',
    'form.statusAutoNote': 'Automatic · computed from linked test cases',

    // --- Link manager ---
    'link.title': 'Traceability Links',
    'link.close': 'Close',
    'link.targetLabel': 'Target',
    'link.select': 'Select…',
    'link.linkBtn': 'Link',
    'link.noCandidates': 'No suitable (and not yet linked) target for this type.',
    'link.sec.satisfiedBy': 'Satisfying Child Requirements (Satisfies)',
    'link.sec.verifiedBy': 'Verifying Test Cases (Verifies)',
    'link.sec.verifies': 'Requirements It Verifies',
    'link.unlinkTitle': 'Remove link',

    // --- New navigation (hierarchy + projects) ---
    'nav.hierarchy': 'Hierarchy',
    'nav.reqSystem': 'Requirements',
    'nav.testSystem': 'Tests',
    'nav.glossary': 'Glossary',
    'nav.projects': 'Projects',
    'nav.pbsTree': 'Requirement hierarchy',
    // --- Part No (Issue #135) — on the Components page ---------------------
    'partno.label': 'Part No',
    'partno.column': 'Part No',
    'partno.none': '—',
    'partno.edit': 'Edit Part No',
    'partno.save': 'Save',
    'partno.cancel': 'Cancel',
    'partno.hint': 'Format: {format}',
    'partno.blockLabel': 'Child block',
    'partno.blockHint': 'Prefix this branch gives its children (e.g. 320). Blank: its own block.',
    'partno.settings': 'Product Tree Settings',
    'partno.formatLabel': 'Part No Format',
    'partno.formatHint': "'N' is a digit, any other character is a separator (e.g. NNN.NN.NNN).",
    'partno.blockStepLabel': 'Root Block Step',
    'partno.blockStepHint':
      'Step used when assigning blocks to new root branches (10 → 010, 020…).',
    'partno.assigned': 'Part No assigned to {n} component(s).',
    'partno.issues': '{n} Part No finding(s)',
    'partno.issue.severity': 'Severity',
    'partno.issue.code': 'Type',
    'partno.issue.message': 'Message',
    'partno.severity.error': 'Error',
    'partno.severity.warn': 'Warning',
    'partno.severity.info': 'Info',
    'partno.code.DUPLICATE_PART_NO': 'Duplicate Part No',
    'partno.code.DUPLICATE_SIBLING_NAME': 'Duplicate sibling name',
    'partno.code.INVALID_FORMAT': 'Part No does not match format',
    'partno.code.BLOCK_MISMATCH': 'Outside parent block',
    'partno.code.ORPHAN': 'Orphan node',
    'partno.code.CYCLE': 'Cycle',
    'partno.code.MAX_DEPTH': 'Max depth exceeded',
    'partno.code.MISSING_PART_NO': 'Missing Part No',
    'nav.components': 'Components',
    'nav.componentRequirements': '{name} Requirements',
    'nav.myWork': 'My Assignments',
    'myWork.records': 'assigned records',
    'myWork.requirements': 'Requirements',
    'myWork.tests': 'Test Cases',
    'myWork.empty': 'Nothing is assigned to you.',
    'myWork.pmNote':
      'This page is for personnel sessions: assignments go to personnel, not to the project manager.',
    'nav.groupRequirements': 'Requirements',
    'nav.groupTests': 'Tests',
    'nav.manageMenu': 'Edit menu',

    // --- Menu layout management (NavManager) ---
    'navmgr.title': 'Menu Layout',
    'navmgr.hint':
      'You can add and delete groups and move pages between them. The pages themselves (requirement/test types) are fixed. Deleting a group does not delete its pages. They move to the ungrouped level.',
    'navmgr.newGroupPlaceholder': 'New group name',
    'navmgr.addGroup': 'Add group',
    'navmgr.groups': 'Groups',
    'navmgr.noGroups': 'No groups yet.',
    'navmgr.pages': 'Pages',
    'navmgr.ungrouped': '— Ungrouped —',
    'navmgr.rename': 'Rename',
    'navmgr.moveUp': 'Move up',
    'navmgr.moveDown': 'Move down',
    'navmgr.delete': 'Delete',
    'navmgr.save': 'Save',
    'navmgr.addPage': 'Add page',
    'navmgr.removePage': 'Remove page from menu',
    'navmgr.addPageHint':
      'A new page is based on an existing requirement or test type. If you choose a subject field filter, the page shows only the records of that field.',
    'navmgr.pageType': 'Base type',
    'navmgr.pageName': 'Page name',
    'navmgr.pageNamePlaceholder': 'e.g. Communication Requirements',
    'navmgr.pageFilter': 'Subject field filter (optional)',
    'navmgr.noFilter': '— No filter (all) —',
    'navmgr.deleteConfirm':
      'The group "{name}" will be deleted. Its pages are not deleted — they move to the ungrouped level.',
    'navmgr.pageCount': '{n} pages',

    // --- Deletion reason (traceability) ---
    'delreason.title': 'Reason for deletion',
    'delreason.hint':
      'This permanently deletes the record. Briefly explain why. Your text is stored in the Change History.',
    'delreason.tooShort': 'Reason must be at least {n} characters.',
    'delreason.confirm': 'Delete',

    // --- Product Tree (PBS) ---
    'page.pbsTree.title': 'Requirement hierarchy',
    'page.pbsTree.sub':
      'Requirement breakdown built from Satisfies links — children load as you expand',
    'page.components.title': 'Components',
    'page.components.sub': 'Component-based view — every requirement of the selected component',
    'page.myWork.title': 'My Assignments',
    'page.myWork.sub': 'Requirements and test cases you are responsible for',
    'tree.search': 'Search requirements (id or title) — click a result to reveal it',
    'tree.expand': 'Expand children',
    'tree.collapse': 'Collapse children',
    'tree.empty': 'No requirements in this project yet.',
    'tree.error': 'Failed to load the tree.',
    'tree.locked': 'Approved and locked — cannot be moved',
    'tree.dropToRoot': 'Drop here to move to root',
    'pbs.addRequirement': 'Add requirement',
    'prefix.button': 'Code prefix',
    'prefix.title': 'Code Prefix (text_id)',
    'prefix.hint':
      'Id structure: <prefix>-<TYPE>-<NUMBER>. The type (USR/SYS/SW/HW/TC-*/GLO) and number are automatic. Here you only change the leading project prefix.',
    'prefix.label': 'New prefix',
    'prefix.preview': 'Preview',
    'prefix.migrate': 'Also migrate existing records',
    'prefix.migrateHint':
      'All requirement, test and glossary ids are updated with the new prefix. Numbers are preserved; old ids are kept in the change history and never reused. If unchecked, only newly created records get the new prefix.',
    'prefix.submit': 'Update prefix',
    'proj.codePrefix': 'Code prefix (text_id)',
    'proj.prefix.change': 'Change code prefix',
    'proj.typePrefix.title': 'Record type abbreviations',
    'proj.typePrefix.hint':
      'Short code used in the identifier of each item type (example: {ornek}). Identifiers never change afterwards. A prefix can later be changed for new records only.',
    'proj.typePrefix.invalid':
      'Item type prefixes must be 1–12 characters, use only capital letters, digits and hyphens, and be distinct.',
    'proj.codePrefixHint':
      'Requirement and test ids are generated with this prefix. Example: {ornek}',
    'tbl.th.section': 'Section',
    'tree.split': 'Split this requirement',
    'tree.merge': 'Merge',
    'tree.selected': '{n} selected',
    'tree.clearSelection': 'Clear selection',
    'tree.selectRow': 'Select {id}',

    // --- Split ---
    'split.title': 'Split Requirement',
    'split.info':
      'The original requirement and all of its links/tests are preserved. New parts attach to the same parent requirement but start without test or glossary links.',
    'split.newParts': 'New parts',
    'split.partPlaceholder': 'New requirement title',
    'split.addPart': 'Add part',
    'split.removePart': 'Remove part',
    'split.needTitle': 'Enter at least one part title.',
    'split.submit': 'Split',

    // --- Merge ---
    'merge.title': 'Merge Requirements',
    'merge.warning':
      'This cannot be undone: {n} requirement(s) will be DELETED. All their links and child requirements move to the surviving requirement. Deleted ids (text_id) can never be reused.',
    'merge.survivor': 'Survivor',
    'merge.toDelete': 'Will be deleted',
    'merge.submit': 'Merge',
    'merge.notSiblings': 'Only requirements under the same parent (siblings) can be merged.',
    'merge.notSameType': 'Only requirements of the same type can be merged.',

    // --- New page titles (Topbar) ---
    'page.reqComponent.title': 'Component Requirements',
    'page.reqComponent.sub':
      'All requirements linked to this component and its sub-components (across levels)',
    'page.reqSystem.title': 'Requirements',
    'page.reqSystem.sub': 'Create, edit and link requirements',
    'page.testSystem.title': 'Tests',
    'page.testSystem.sub': 'Test cases verifying requirements',
    'page.glossary.title': 'Glossary',
    'page.glossary.sub': 'Project terms and their requirement assignments',

    // --- Project selection ---
    'proj.savedTitle': 'Saved Projects',
    'proj.savedSub': 'Select a project to work on or create a new one.',
    'proj.pickToStart': 'Select a project to start',
    'proj.new': 'New project',
    'proj.newSub': 'Start with an empty project. Create and connect documents inside the project.',
    'proj.name': 'Project Name',
    'proj.namePh': 'Example: Office Documents',
    'proj.desc': 'Description',
    'proj.descPh': 'Short description of the project (optional)',
    'proj.create': 'Create',
    'proj.nameRequired': 'Project name is required.',
    'proj.empty': 'No projects yet',
    'proj.emptySub': 'Get started by creating your first project.',
    'proj.noDesc': 'No description.',
    'proj.open': 'Open',
    'proj.loadError': 'Could not load projects',
    'proj.deleteConfirm': 'Project "{name}" and all its data will be deleted. Are you sure?',
    'proj.deleteWarning':
      'ALL requirements, tests, links and history inside this project will be permanently deleted. This cannot be undone.',
    'proj.deletedLog': 'Deleted Projects',
    'proj.deletedEmpty': 'No deleted projects yet.',
    'proj.stat.reqs': 'requirements',
    'proj.stat.tests': 'tests',
    'proj.stat.links': 'links',
    'proj.numberExample': 'Records are numbered like {code}.',
    'proj.documents': '{n} documents',
    'proj.stat.items': '{n} items',
    'proj.engineering': 'Show engineering screens',
    'proj.engineering.help':
      'Product tree, interface management, V-Model guide and test counts. Turn this off for office documents only. You can turn it on later in Project Settings, Expert Modules.',
    'proj.documents.one': '1 document',

    // --- Project membership (Issue #103) ---
    'member.title': 'Access Management',
    'member.subtitle': 'Manage project members',
    'member.members': 'Current Members',
    'member.addUser': 'Add person',
    'member.searchPh': 'Search users...',
    'member.user': 'User',
    'member.role': 'Role',
    'member.clearance': 'Clearance',
    'member.joined': 'Joined',
    'member.add': 'Add',
    'member.remove': 'Remove',
    'member.noMembers': 'No members yet.',
    'member.noCandidates': 'No users available to add.',
    'member.loadError': 'Could not load members',
    'member.removeConfirm': 'End membership for "{name}"?',

    // --- Field manager ---
    'form.field': 'Field',
    'form.fieldNone': '(no field)',
    'form.assignee': 'Assignees',
    'form.assigneeNone': '(unassigned)',
    'form.assigneeAdd': '+ Add person',
    'form.assigneeRemove': 'Remove assignment',
    'form.assigneeMoveUp': 'Move up in order',
    'form.assigneeUnknown': '(deleted personnel)',
    'form.relatedDocs': 'Related Document(s)',
    'form.relatedDocsPh': 'E.g.: SRS v2.1, ICD-014',
    'form.relatedDocsHint': 'Comma-separated. Listed as "documents to update" in impact analysis.',
    'field.title': 'Manage Fields',
    'field.subtitle': 'Add or remove requirement fields (disciplines).',
    'field.manage': 'Manage fields',
    'field.add': 'Add field',
    'field.newLabel': 'New Field Name',
    'field.newPh': 'E.g.: Catalog',
    'field.addPrompt': 'New field name:',
    'field.deleteConfirm': 'Field "{name}" will be deleted. Are you sure?',
    'field.empty': 'No fields defined yet.',

    'attr.title': 'Manage Attributes',
    'attr.subtitle':
      'Define extra fields for requirements/tests, including Priority and DAL Level. Adding a new one needs no schema change.',
    'attr.manage': 'Manage attributes',
    'attr.add': 'Add attribute',
    'attr.newLabel': 'Label',
    'attr.newPh': 'E.g. Customer item no.',
    'attr.entityType': 'Applies To',
    'attr.entityType.both': 'Requirements + Tests',
    'attr.entityType.requirement': 'Requirements only',
    'attr.entityType.testcase': 'Tests only',
    'attr.dataType': 'Data Type',
    'attr.dataType.text': 'Text',
    'attr.dataType.number': 'Number',
    'attr.dataType.boolean': 'Yes/No',
    'attr.dataType.date': 'Date',
    'attr.dataType.select': 'Select list',
    'attr.options': 'Options (comma-separated)',
    'attr.optionsPh': 'E.g.: Low, Medium, High',
    'attr.required': 'Required',
    'attr.system': 'Built-in',
    'attr.deleteConfirm': 'Attribute "{name}" will be deleted. Are you sure?',
    'attr.deleteSystemBlocked': 'Built-in attributes (Priority, DAL Level) cannot be deleted.',
    'attr.empty': 'No custom attributes defined yet.',

    // --- Requirements page (new) ---
    'req.records': 'requirements',

    // --- Test cases ---
    'test.records': 'test cases',
    'test.newTitle': 'New Test Case',
    'test.editTitle': 'Edit Test Case',
    'test.fill': 'Enter text, a title or at least one step',
    'test.titlePh': 'Short test title (optional) — the text is shown if left blank',
    'test.descPh': 'Test steps / expected result',
    'test.autoNote':
      'Field, priority, DAL and status are auto-assigned when linked to a requirement.',
    'test.deleteConfirm': 'Test case "{id} — {title}" will be deleted. Are you sure?',

    // --- Glossary ---
    'glo.records': 'terms',
    'glo.add': 'Add term',
    'glo.emptySub': 'Get started by adding a new term.',
    'glo.assignedCount': 'Assigned requirement count',
    'glo.assigned': 'assigned',
    'glo.manageAssign': 'Manage assignments',
    'glo.termRequired': 'Term is required.',
    'glo.editTitle': 'Edit Term',
    'glo.newTitle': 'New Term',
    'glo.fill': 'Enter the term and its definition',
    'glo.term': 'Term',
    'glo.termPh': 'E.g.: Catalog',
    'glo.definition': 'Definition',
    'glo.definitionPh': 'Short definition of the term',
    'glo.deleteConfirm': 'Term "{term}" will be deleted. Are you sure?',
    'glo.empty': 'No terms yet',
    'glo.emptyReadOnly': 'People with write access in the project add terms.',

    // --- Link manager (new taxonomy) ---
    'link.testStatus': 'Test Status',
    'link.selectStatus': 'Select status…',
    'link.statusRequired': 'A test status must be selected.',
    'link.sec.satisfiesUp': 'Parent Requirement It Satisfies',
    'link.sec.assignedGlossary': 'Assigned Glossary Terms',
    'link.sec.assignedTo': 'Requirements It Is Assigned To',

    // --- Bulk actions ---
    'bulk.title': 'Bulk Actions',
    'bulk.selected': '{count} records selected',
    'bulk.selectAll': 'Select all',
    'bulk.deleteBtn': 'Delete selected',
    'bulk.linkBtn': 'Link selected',

    // --- Issue #120: Bulk assignment ---------------------------------------
    'bulk.assignBtn': 'Bulk assign',
    'bulk.assign.title': 'Bulk Assign People',
    'bulk.assign.subtitle': '{count} records selected',
    'bulk.assign.confirm': 'Apply assignment',
    'bulk.assign.modeLabel': 'What happens to existing assignments?',
    'bulk.assign.mode.add': 'Add',
    'bulk.assign.mode.replace': 'Replace',
    'bulk.assign.mode.remove': 'Remove',
    'bulk.assign.mode.add.hint':
      'Selected people are appended to the current assignees; duplicates are skipped and the primary owner stays the same.',
    'bulk.assign.mode.replace.hint':
      'Current assignments are cleared and only the people selected here remain (the first one becomes the primary owner).',
    'bulk.assign.mode.remove.hint':
      'Selected people are removed from the assignment; the order of the remaining assignees is kept.',
    'bulk.assign.peopleLabel': 'People (order matters — the first is the primary owner)',
    'bulk.assign.clearHint':
      'Nobody selected: "Replace" mode removes ALL assignments from the selected records.',
    'bulk.assign.lockedWarn':
      '{locked} records are approved and locked, so they will be skipped; the change applies to {n} records.',
    'bulk.assign.result.updated': '{n} records updated.',
    'bulk.assign.result.locked': '{n} locked (skipped)',
    'bulk.assign.result.hidden': '{n} not accessible (skipped)',
    'bulk.assign.result.unchanged': '{n} already matched',
    'bulk.clear': 'Clear selection',
    'bulk.undo.deleted': '{count} records deleted.',
    'bulk.undo.hint': 'You have {s} seconds to undo…',
    'bulk.undo.btn': 'Undo',
    'bulk.undo.error': 'Delete failed: {msg}',
    'bulk.undo.skipped': '{count} record(s) skipped (locked)',
    'bulk.link.title': 'Bulk Link',
    'bulk.link.subtitle': '{count} records will be linked to a single target',
    'bulk.link.confirm': 'Link',
    'bulk.link.satisfies': 'Requirement to satisfy',
    'bulk.link.verifies': 'Requirement to verify',
    'bulk.link.assignedTo': 'Requirement using the term (Uses Term)',
    'bulk.link.topLevel': 'This is the top hierarchy level; no upward bulk link can be created.',
    'bulk.link.skipNote': '{count} tests that already verify a requirement will be skipped.',

    // --- Snapshots ---
    'nav.snapshots': 'Baselines',
    'nav.suspect': 'Suspect Links',
    'page.snapshots.title': 'Baselines',
    'page.snapshots.sub':
      "Save the project's current state under a name and compare it with the live project later.",
    'page.snapshots.subMember': 'View saved project states and compare them with the live project.',
    'snapshot.new': 'Save the project’s current state',
    'snapshot.createLocked': 'Create locked baseline',
    // --- Baseline: tag / restore / diff (Issue #128) -----------------------
    'snapshot.thLabel': 'Version Tag',
    'snapshot.labelLabel': 'Version Tag',
    'snapshot.labelPlaceholder': 'v1.0 · SRR · PDR · CDR',
    'snapshot.labelHint': 'Short code for the delivery/review point. Optional.',
    'snapshot.descLabel': 'Description',
    'snapshot.markBaseline': 'Mark as locked baseline',
    'snapshot.markBaselineHint':
      'A baseline is frozen: its content never changes and it cannot be deleted normally.',
    'snapshot.reasonLabel': 'Reason',
    'snapshot.reasonPlaceholder': 'Why is this point being frozen?',
    'snapshot.reasonPrefix': 'Reason',
    'snapshot.baselineBadge': 'Baseline',
    'snapshot.safetyBadge': 'Automatic backup',
    'snapshot.createFailed': 'Could not create baseline.',
    'snapshot.updateFailed': 'Could not update baseline.',
    'snapshot.previewFailed': 'Could not load preview.',
    'snapshot.save': 'Save',
    'snapshot.editMeta': 'Edit tag',
    'snapshot.editMetaTitle': 'Edit Baseline Details',
    'snapshot.editMetaSub': 'Only the tag details change; the baseline content stays the same.',
    'snapshot.deleteBaseline': 'Delete baseline (special permission)',
    'snapshot.deleteBaselineWarning':
      'This is a BASELINE. Deleting removes a frozen delivery point and cannot be undone.',
    'snapshot.restore': 'Restore this record',
    'snapshot.restorePreviewTitle': 'Restore Preview',
    'snapshot.restoreExplain':
      'The changes below will be applied. Nothing is written until you confirm.',
    'snapshot.restoreContinue': 'Continue',
    'snapshot.restoreReasonTitle': 'Restore Reason',
    'snapshot.restoreWarning':
      'Project data returns to this version. Records created after this version move to the Trash.',
    'snapshot.restoreLockNote':
      'Approval state and locks also return to this version — locked records do not block the restore.',
    'snapshot.restoreDoneTitle': 'Restore Complete',
    'snapshot.restoreDoneBody': 'Restored to "{name}".',
    'snapshot.restoreSafetyNote': 'To undo, restore the automatic backup "{name}".',
    'snapshot.willAdd': 'To add',
    'snapshot.willTrash': 'To move to the trash',
    'snapshot.restoreTrashNote':
      'Records created after this baseline are not deleted. They move to the Trash and can be restored from there.',
    'snapshot.notRestoredTitle': '{n} records could not be restored',
    'snapshot.notRestored.reason.unknown': 'No reason given',
    'snapshot.notRestored.reason.clearance': 'You do not have permission to access this record',
    'snapshot.notRestored.reason.permission': 'You do not have permission for this record',
    'snapshot.notRestored.reason.conflict': 'Conflict: the record code is used by another record',
    'snapshot.notRestored.reason.missingParent': 'Parent record not found',
    'snapshot.willUpdate': 'To update',
    'snapshot.willDelete': 'To delete',
    'snapshot.compare': 'Compare',
    'diff.title': 'Version Diff',
    'diff.sub': 'Compare two baselines, or a baseline against the live state',
    'diff.from': 'From',
    'diff.to': 'To',
    'diff.live': 'Live state',
    'diff.run': 'Compare',
    'diff.failed': 'Could not compute the diff.',
    'diff.popupBlocked': 'The print window was blocked; please allow pop-ups.',
    'diff.reportTitle': 'Version Diff Report',
    'diff.summary': '+{added} added · -{removed} removed · ~{changed} changed',
    'diff.allStatuses': 'All statuses',
    'diff.allEntities': 'All record types',
    'diff.search': 'Search by code, name, term or field…',
    'diff.noChanges': 'No differences with this filter.',
    'diff.empty': '—',
    'diff.thEntity': 'Type',
    'diff.thRecord': 'Record',
    'diff.thStatus': 'Status',
    'diff.thChanges': 'Changes',
    'diff.status.added': 'Added',
    'diff.status.removed': 'Removed',
    'diff.status.changed': 'Changed',
    'diff.entity.requirement': 'Requirement',
    'diff.entity.testcase': 'Test',
    'diff.entity.link': 'Link',
    'diff.entity.glossary': 'Glossary',
    'diff.entity.attributeDef': 'Attribute',
    'diff.entity.externalLink': 'Out-of-scope link',
    'diff.entity.captureMeta': 'Record details',
    'diff.entity.thread': 'Comment thread',

    // --- Baseline scope: module / set / partial restore (Issue #128) -------
    'module.req-system': 'Requirements',
    'module.test-system': 'Tests',
    'module.glossary': 'Glossary',
    'snapshot.scopeLabel': 'Scope',
    'snapshot.scopeProject': 'Whole project',
    'snapshot.scopeProjectHint': 'Every module in the project is frozen as a single version point.',
    'snapshot.scopeModule': 'Selected modules',
    'snapshot.scopeModuleHint':
      'Only the modules you select are frozen. Each module has its own version counter.',
    'snapshot.scopeSetNote':
      '{n} modules selected: one baseline per module, all grouped under a single baseline set.',
    'snapshot.scopeProjectBadge': 'Whole project',
    'snapshot.versionBadge': 'v{n}',
    'snapshot.restoreScopeProject': 'Scope: whole project.',
    'snapshot.restoreScopeModule': 'Scope: {modules}. Other modules are left untouched.',
    'snapshot.restoreExternalLinks':
      '{n} out-of-scope links were stored as references; they are not restored.',
    'snapshot.restorePartial': 'Restore only the selected records',
    'snapshot.restorePartialHint':
      'A partial restore deletes nothing; only the records you pick revert to this version.',
    'snapshot.restorePartialWarning':
      'The {n} selected records revert to this version. Nothing else is touched.',
    'snapshot.restoreNothingToPick': 'Nothing to restore.',
    'snapshot.action.add': 'Will add',
    'snapshot.action.update': 'Will update',
    'snapshot.action.delete': 'Will delete',

    // --- Baseline visibility on a record (Issue #128, item 5) -------------
    'view.tab.baselines': 'Baselines',
    'baselines.loading': 'Loading baselines…',
    'baselines.error': 'Could not load the baseline list.',
    'baselines.detailError': 'Could not load this record’s state in that baseline.',
    'baselines.intro': 'This record appears in {n} version points. Click one for details.',
    'baselines.emptyTitle': 'This record is not in any baseline',
    'baselines.emptyDesc':
      'A new record that has not entered any version yet. It will appear here once its module is frozen.',
    'baselines.diffTitle': 'Changed since this version',
    'baselines.unchanged': 'Unchanged since this version.',
    'baselines.liveDeleted':
      'This record was deleted from the live project; its frozen state is shown below.',
    'baselines.empty': '—',
    'snapshot.newTitle': 'Save the project’s current state',
    'snapshot.newSub':
      'The record appears under “Taken manually”. To list it under “Baselines”, select the locked baseline option and provide a reason.',
    'snapshot.nameLabel': 'Record Name',
    'snapshot.namePlaceholder': 'E.g.: Beta Release, Milestone 1, End of Sprint 5',
    'snapshot.nameHint': 'Enter a short, meaningful name (max 100 chars).',
    'snapshot.confirmDelete':
      'Are you sure you want to delete baseline "{name}"? This action cannot be undone.',
    'snapshot.emptyTitle': 'No project records yet',
    'snapshot.emptyDesc':
      'Saved records appear here. To lock a record, select Baseline in the dialog.',
    'snapshot.totalItems': 'Total {count} items',
    'snapshot.createdAt': 'Created: {date}',
    'snapshot.snapshotId': 'ID: {id}',
    'snapshot.tabRequirements': 'Requirements',
    'snapshot.tabTestCases': 'Test Cases',
    'snapshot.tabGlossary': 'Glossary Terms',
    'snapshot.tabLinks': 'Traceability Links',
    'snapshot.notOnAnyPage': 'Not on any menu page',
    'snapshot.sectionEmpty': 'No records on this page.',
    'snapshot.noItems': 'There is no {type} in this record.',
    'snapshot.thName': 'Name',
    'snapshot.thCreatedBy': 'Created By',
    'snapshot.thCreatedAt': 'Date',
    'snapshot.thItems': 'Items',
    'snapshot.thActions': 'Actions',
    'snapshot.thTextId': 'ID',
    'snapshot.thTitle': 'Title',
    'snapshot.thType': 'Type',
    'snapshot.thStatus': 'Status',
    'snapshot.thTerm': 'Term',
    'snapshot.thDefinition': 'Definition',
    'snapshot.thLinkId': 'Link ID',
    'snapshot.thLinkType': 'Link type',
    'snapshot.thLinkDetail': 'Source → Target',
    'snapshot.view': 'View',
    'snapshot.delete': 'Delete',
    'snapshot.modalTitle': 'Baseline Detail',
    'snapshot.modalSub': 'This baseline is a read-only copy of the project state at that moment.',
    'snapshot.onlyLead': 'The project manager can save this record: {names}',
    'snapshot.onlyLeadNone':
      'The project manager can save this record. No project manager is assigned yet.',
    'snapshot.onlyLeadAny': 'The project manager can save this record.',
    'snapshot.emptyDescMember': 'Saved records appear here.',
    'snapshot.compareNeedsOne': 'At least one project record is needed to compare.',
    'snapshot.scopeNote':
      'A project record keeps items such as requirements and tests. It does not include, compare or restore document headings or text outside items.',
    'snapshot.scopeNoteHistory':
      "The history of document text is kept separately in each document's History.",
    'snapshot.kind.document': 'Document versions',
    'snapshot.docSearch': 'Search by document name, code or version',
    'snapshot.docCount': 'Document versions: {n}',
    'snapshot.openVersion': 'Open saved version',
    'snapshot.recordScope': 'Record scope',
    'snapshot.showScope': 'Show scope',
    'snapshot.conflict.all':
      'Cannot restore because of conflicts. Resolve these and open the preview again.',
    'snapshot.conflict.picked':
      'The selected records have conflicts. Resolve them and open the preview again, or clear those records.',
    'snapshot.conflict.skip': 'To leave these records out, select “{option}”.',
    'snapshot.conflict.other': 'another {type}',
    'snapshot.conflict.code':
      'Code “{value}” is now used by {holder}. Change the code of that record first.',
    'snapshot.conflict.codeInTrash':
      'Code “{value}” is held by {holder} in the trash. Delete that record permanently, or restore it and change its code.',
    'snapshot.conflict.part':
      'Part number “{value}” of {record} is now used by {holder}. Change the number there first.',
    'snapshot.conflict.partInTrash':
      'Part number “{value}” of {record} is held by {holder} in the trash. Delete that record permanently, or restore it and change its number.',

    // --- Test runs / two axes (definition approval + verification result) ---
    'tv.notRun': 'Not Run',
    'tv.notRun.hint': 'No valid run has been recorded for this test yet.',
    'tv.passed': 'Passed',
    'tv.passed.hint': 'The latest valid run Passed.',
    'tv.failed': 'Failed',
    'tv.failed.hint': 'The latest valid run Failed.',
    'tv.blocked': 'Blocked',
    'tv.blocked.hint': 'The latest valid run was Blocked (could not be executed).',
    'tv.stale': 'Out of date (run it again)',
    'tv.stale.hint':
      'The test content changed after the last run; earlier runs are no longer valid.',
    'tv.label.verification': 'Verification result',
    'tv.label.definition': 'Definition approval',
    'tv.def.approved': 'Definition approved',
    'tv.def.approved.hint':
      'The test definition (title, steps, preconditions) is approved and locked.',
    'tv.def.pending': 'Definition approval pending',
    'tv.def.pending.hint':
      'The test definition has not received all approvals yet. This does not affect the test result.',
    'tv.def.rejected': 'Definition rejected',
    'tv.def.rejected.hint': 'The test definition was rejected and unlocked for correction.',
    'tv.method': 'Verification method',
    'tv.method.Inspection': 'I — Inspection',
    'tv.method.Analysis': 'A — Analysis',
    'tv.method.Demonstration': 'D — Demonstration',
    'tv.method.Test': 'T — Test',
    'tv.preconditions': 'Preconditions',
    'tv.preconditionsPh': 'What must hold before the test starts',
    'tv.steps': 'Test steps',
    'tv.editResetNote':
      'Changing the title, text, steps, preconditions or method resets approval votes and marks earlier runs as out of date.',
    'tv.step.n': 'Step {n}',
    'tv.step.action': 'Action',
    'tv.step.expected': 'Expected result',
    'tv.step.add': 'Add step',
    'tv.step.empty': 'No steps yet.',
    'tv.step.none': 'No steps defined.',
    'tv.step.up': 'Move step {n} up',
    'tv.step.down': 'Move step {n} down',
    'tv.step.remove': 'Remove step {n}',
    'tv.step.incomplete': 'Step {n}: action and expected result must both be filled in.',
    'tv.step.tooLong': 'Step {n}: text may be at most 4000 characters.',
    'tv.step.tooMany': 'At most 200 steps can be added.',
    'tv.step.res.Passed': 'Passed',
    'tv.step.res.Failed': 'Failed',
    'tv.step.res.Blocked': 'Blocked',
    'tv.step.res.Not Run': 'Not Run',
    'tv.tab.runs': 'Runs',
    'tv.runs.record': 'Run',
    'tv.runs.loading': 'Loading runs…',
    'tv.runs.error': 'Could not load runs.',
    'tv.runs.none': 'No run has been recorded yet.',
    'tv.runs.stale': 'Out of date',
    'tv.runs.staleHint': 'The test changed after this run. Run it again.',
    'tv.runs.latestValid': 'Latest valid run',
    'tv.runs.latestValidHint': 'The run that determines the verification result.',
    'tv.runs.version': 'Test version {n}',
    'tv.runs.defApproved': 'Definition was approved',
    'tv.runs.defNotApproved': 'Definition was not approved',
    'tv.provisional': 'Preliminary run',
    'tv.provisional.hint':
      'Verification requires an approved definition, steps with expected results, all step outcomes, an environment, build and evidence.',
    'tv.provisional.notice':
      'This result will be saved as preliminary. It does not increase verified coverage.',
    'tv.run.legacy': 'Previous run policy',
    'tv.runs.document': 'Document',
    'tv.run.title': 'Run',
    'tv.run.result': 'Overall result',
    'tv.run.resultPick': 'Select',
    'tv.run.res.Passed': 'Passed',
    'tv.run.res.Failed': 'Failed',
    'tv.run.res.Blocked': 'Blocked',
    'tv.run.stepsTitle': 'Step results',
    'tv.run.stepResult': 'Step result',
    'tv.run.allPassed': 'Mark all Passed',
    'tv.run.actual': 'Actual (optional)',
    'tv.run.env': 'Environment',
    'tv.run.envPh': 'e.g. HIL test bench',
    'tv.run.build': 'Build',
    'tv.run.buildPh': 'e.g. v1.4.2-rc1',
    'tv.run.notes': 'Notes',
    'tv.run.notesRequired': 'Notes are required for Failed or Blocked.',
    'tv.run.evidence': 'Evidence',
    'tv.run.evidencePh': 'Evidence description or reference (text)',
    'tv.run.save': 'Save run',
    'tv.run.saving': 'Saving…',
    'tv.run.err.result': 'Select the overall result.',
    'tv.run.err.notes': 'Notes are required for a Failed or Blocked run.',
    'tv.run.err.stepsPassed': 'In a Passed run every entered step result must be Passed.',
    'tbl.th.defApproval': 'Definition Approval',
    'tbl.rejectDefTitle':
      'Reject the definition (unlock for correction) — does not affect the test result; a single authorized approver is enough',
    'approval.rejectDefConfirmTitle': 'Reject test definition',
    'approval.rejectDefConfirm': 'Reject definition',
    'docs.thExtraction': 'Text',
    'docs.extract.ready': 'Text ready',
    'docs.extract.ready.hint':
      'Text was extracted at upload; you can select passages to create requirements.',
    'docs.extract.pending': 'Pending',
    'docs.extract.pending.hint': 'Text will be extracted the first time the document is opened.',
    'docs.extract.unsupported': 'Not supported',
    'docs.extract.unsupported.hint':
      'Text cannot be extracted from the legacy binary .xls format; download it and save as .xlsx.',
    'docs.extract.failed': 'Extraction failed',
    'docs.extract.failed.hint':
      'Text could not be extracted: the file exceeded the size/time limit (max 15 s, 2000 PDF pages, 5 million characters) or is corrupt. The document can still be downloaded; text selection is unavailable.',
    'docs.extractFailedNotice':
      'Warning: text could not be extracted for {name} (size/time limit or corrupt file).',
    'docs.errServerSize': 'The file exceeds the server size limit (20 MB).',
    'docs.errServerTimeout': 'The server timed out; try a smaller file.',
    'docs.errServerType': 'Unsupported file type; only PDF, Word, Excel and text can be uploaded.',
    'docs.errClientTimeout': 'The upload timed out (slow connection or file too large).',
    'docs.errNetwork': 'Could not reach the server; check your connection.',
    'docs.derived.show': 'Show images from documents ({n})',
    'docs.derived.name': '{name} · image {n}',
    'docs.derived.unnamed': 'Image {n} from a document',
    'docs.derived.noDelete': 'It comes from a document, so it cannot be deleted.',
    'docs.noPublished': 'Published documents are not here.',
    'docs.openVersions': 'Open document versions',
    'policy.loading': 'Loading approval policy…',
    'docView.outlineToggle': 'Contents',
    'docView.outlineClose': 'Hide contents',
    'docView.loading': 'Loading document…',
    'docView.loadError': 'The document data could not be loaded.',
    'perm.comp.req-system': 'Requirements',
    'perm.comp.test-system': 'Tests',
    'perm.read.label': 'Reads documents',
    'perm.read.desc': 'Can read documents and comment where comments are open.',
    'perm.write.label': 'Edits content',
    'perm.write.desc': 'Can change the text and details of existing items.',
    'perm.add_requirement.label': 'Adds requirements',
    'perm.add_requirement.desc': 'Can add new requirements to documents.',
    'perm.add_test.label': 'Adds tests',
    'perm.add_test.desc': 'Can add new tests to documents.',
    'perm.delete.label': 'Deletes',
    'perm.delete.desc': 'Can move requirements and tests to the trash.',
    'perm.link_satisfies.label': 'Links requirements',
    'perm.link_satisfies.desc': 'Can add and remove links between requirements.',
    'perm.link_verifies.label': 'Links tests to requirements',
    'perm.link_verifies.desc': 'Can add and remove links between tests and requirements.',
    'perm.link_assigned.label': 'Links glossary terms',
    'perm.link_assigned.desc': 'Can add and remove glossary terms on requirements.',
    'perm.manage_roles.label': 'Manages members and roles',
    'perm.manage_roles.desc':
      'Only the project manager adds people and changes their roles. In another role, this permission is not enough on its own.',
    'perm.manage_projects.label': 'Manages project settings',
    'perm.manage_projects.desc': 'Can change the shared settings of the project.',
    'perm.manage_fields.label': 'Manages subject fields',
    'perm.manage_fields.desc': 'Can add, change and remove the subject fields of requirements.',
    'perm.approve.label': 'Approves affected links and verification',
    'perm.approve.desc':
      'Reviews and approves links affected by a change. Document approval does not depend on this permission. The sender chooses the approvers.',
    'perm.execute_test.label': 'Records test results',
    'perm.execute_test.desc': 'Can run tests and record the result. Edit permission is not needed.',
    'perm.editor.title': 'Edit role: {name}',
    'perm.editor.subtitle': 'Choose the 16 permissions and, for each, the components in scope.',
    'perm.editor.scope': 'Scope components',
    'perm.editor.all': 'All',
    'perm.editor.none': 'None',
    'perm.editor.saving': 'Saving…',
    'perm.editor.saveError': 'Permissions could not be saved.',
    'timp.title': 'Import Requirements & Traceability',
    'timp.intro':
      'Import links from an Excel matrix (.xlsx) or requirements and links from a ReqIF file (.reqif, .reqifz, .xml).',
    'timp.saveXlsx': 'Open the matrix in Excel, save it as an .xlsx workbook and upload it again.',
    'timp.noLinks':
      'No links found. Check the requirement ID (A), test ID (F) and link type (H) columns.',
    'timp.unlinked': 'Links added: {imported}. Rows skipped because they had no test link: {n}.',
    'timp.missingCodes':
      '{n} rows have missing IDs. No links were added. Showing the first {shown} errors.',
    'timp.missingRow': 'Row {row} — Fill in the missing fields ({columns}).',
    'timp.reqColumn': 'A — requirement ID',
    'timp.testColumn': 'F — test ID',
    'timp.fileLabel': 'File to import',
    'timp.levelLabel': 'At which level are the requirements in the file?',
    'timp.levelHint':
      'Most DOORS/ReqIF modules represent a single hierarchy level. If you import User, then System, then Software/Hardware modules into the same project in that order, the Satisfies links between them are created automatically.',
    'timp.run': 'Import file',
    'timp.processing': 'Processing...',
    'timp.errNoFile': 'Please choose a file!',
    'timp.errNoProject': 'No active project found!',
    'timp.errType': 'Unsupported file type! Please upload a .reqif, .reqifz, .xml or .xlsx file.',
    'timp.errSize': 'The file exceeds the server size limit; split it into smaller parts.',
    'timp.errTimeout': 'The import timed out; reduce the file size or try again.',
    'timp.errNetwork': 'Could not communicate with the server.',
    'timp.partNew': '{n} new requirements',
    'timp.partUpdated': '{n} updated',
    'timp.partRetired': '{n} numbers retired (deleted in the source)',
    'timp.partLinks': '{n} traceability links added',
    'timp.partSkipped': '{n} links skipped',
    'timp.reqifOk': 'ReqIF imported successfully! ({parts})',
    'timp.excelOk': 'Excel matrix imported successfully!',
    'timp.warnings': 'Warnings ({n}):',
    'mtx.window': 'Showing {rows}/{totalRows} rows · {cols}/{totalCols} columns',
    'mtx.moreRows': 'More rows',
    'mtx.moreCols': 'More columns',
    'tbl.showMore': 'Show {n} more rows (total {total})',
    'tbl.ownerOnly': 'This item is in document {code}. Only the document owner can do this.',
    'tbl.ownerOnlyBulk':
      "Some selected items are in another person's document. This selection cannot be deleted in bulk.",
    'bulk.selectRow': 'Select row {code}',
    'form.needContent': 'Enter at least text or a title.',
    'topbar.menu': 'Toggle menu',
    'audit.truncated':
      'Only the newest {n} records were loaded; older records are not shown in this list.',
    'audit.showMore': 'Show {n} more records (total {total})',
    'exp.title': 'Export',
    'exp.format': 'Export format',
    'exp.fmt.matrix': 'Standard Matrix',
    'exp.fmt.matrixDesc':
      'Requirement↔test (Verifies) table plus User↔System, System↔Software/Hardware and User↔Sub-system Satisfies matrices (separate sheets)',
    'exp.fmt.detailed': 'Detailed Report',
    'exp.fmt.detailedDesc': 'Summary report with forward and backward traceability',
    'exp.fmt.reqif': 'ReqIF (DOORS)',
    'exp.fmt.reqifDesc':
      'Exports requirements + test cases in a DOORS-importable form that can be re-imported without loss',
    'exp.scope': 'Scope',
    'exp.scopeAll': 'All layers + tests (single file)',
    'exp.onlyType': 'Only: {type}',
    'exp.fileFormat': 'File format',
    'exp.fileReqif': '.reqif (plain XML)',
    'exp.fileReqifz': '.reqifz (compressed)',
    'exp.tip': 'Tip:',
    'exp.tipReqif':
      'If the file is imported into DOORS and uploaded back to Gitsis, title, description, field, author, attributes and Satisfies/Verifies links come back without loss.',
    'exp.tipExcel':
      'The file will contain all requirements and test links. The summary sheet shows the coverage ratio.',
    'exp.run': 'Export',
    'exp.running': 'Exporting...',
    'exp.success': 'Export completed successfully!',
    'exp.errTooLarge': 'The export is too large; narrow the scope (e.g. a single layer).',
    'exp.errTimeout': 'The export timed out; narrow the scope and try again.',
    'exp.errFailed': 'The export failed.',
    'exp.errUnknown': 'An unknown error occurred.',
    'mx.pageTitle': 'Level Matrix',
    'mx.noProject': 'No valid project selected.',
    'mx.loadError': 'An error occurred while loading the data.',
    'mx.loading': 'Loading matrix...',
    'mx.error': 'Error: {msg}',
    'mx.retry': 'Retry',
    'mx.search': 'Search requirements...',
    'mx.refresh': 'Refresh',
    'mx.export': 'Export',
    'mx.th.id': 'Requirement ID',
    'mx.th.title': 'Title',
    'mx.th.type': 'Type',
    'mx.th.status': 'Status',
    'mx.th.tests': 'Tests',
    'mx.th.coverage': 'Test Coverage',
    'mx.noResult': 'No results found',
    'mx.noData': 'No data found',
    'mx.noLink': 'No link',
    'mx.moreTests': '+{n} more...',
    'mx.stat.total': 'Total Requirements',
    'mx.stat.traced': 'Requirements with Tests',
    'mx.stat.links': 'Total Test Links',
    'mx.stat.ratio': 'Test Coverage (share of requirements with tests)',
    'mx.showMore': 'Show {n} more rows (total {total})',
    'toast.created': 'Record created.',
    'toast.saved': 'Changes saved.',
    'doc.importPartial':
      '{done}/{total} items imported; error: {msg}. Imported items were removed from the list; you can retry the rest.',
    'doc.updateFromFile': 'Update from a new file',
    'doc.updateFromFile.locked': 'This document cannot be changed. Open a new version first.',
    'doc.updateFromFile.busy':
      'This document is in progress. You can update it when the process ends.',
    'doc.updateFromFile.owner': 'Only the owner can update this document.',
    'admin.usernameInvalid': 'The username must not be empty or contain spaces.',
    'admin.leads.createLead': 'Create a Project Manager account',
    'admin.saved.item': '{name} was saved.',
    'admin.saved.unlocked': 'The account of {name} was unlocked.',
    'admin.saved.enabled': '{name} was enabled.',
    'admin.saved.disabled': '{name} was disabled.',
    'admin.saved.deleted': '{name} was deleted.',
    'admin.saved.lead': '{name} is now the project manager.',
    'admin.saved.archived': '{name} was archived.',
    'admin.saved.unarchived': '{name} was restored from the archive.',
    'admin.saved.resetRejected': 'The password reset request for {name} was rejected.',
    'admin.leads.step1': 'Create an account with the Project Manager role.',
    'admin.leads.step2': 'That person signs in and selects “New project”.',
    'admin.leads.step3': 'They add the team under Members and Roles in Project Settings.',
    'admin.setup.firstProject': 'The project manager creates the first project from their account',
    'admin.setup.team': 'Create staff accounts and have the project manager add them',
    'admin.setup.hide': 'Hide list',
    'admin.nav.groupSettings': 'Settings',
    'admin.nav.groupIt': 'IT Settings',
    'admin.help.users': 'Create accounts, assign roles, reset passwords or disable accounts.',
    'admin.help.roles': 'Decide what each role can do.',
    'admin.help.account': 'Change your own password.',
    'admin.help.projects': 'See and assign the project manager of each project.',
    'admin.help.documentPermissions': 'Change the owner and participants of a document.',
    'admin.help.deletions': 'See deleted projects and the reasons given.',
    'admin.help.policy': 'Set the length and character rules for passwords.',
    'admin.help.ldap': 'Set up sign-in with corporate accounts.',
    'admin.help.smtp': 'Set the server used to send email.',
    'admin.help.integrations': 'Define the external systems that can be connected.',
    'admin.help.retention': 'Set how long generated reports are kept.',
    'admin.help.status': 'Check system health and warnings.',
    'admin.help.logs': 'See who did what and when.',
    'admin.help.backup': 'See recent backups and take a new one.',
    'parent.label': 'Parent requirement',
    'parent.hint':
      'The record this requirement hangs under in the tree. Leave empty for no parent.',
    'parent.search': 'Search parent requirement (code or title)',
    'parent.none': '— No parent —',
    'parent.choose': '— Choose a parent —',
    'parent.more': 'Showing the first {shown} results (of {total}); narrow the search.',
    'parent.noCandidates': 'There is no suitable parent requirement to choose.',
    'parent.err.INVALID_PARENT_TYPE': 'The selected parent type is not valid for this requirement.',
    'parent.err.HIERARCHY_CYCLE':
      'This parent would create a cycle; the record itself or one of its descendants cannot be its parent.',
    'move.title': 'Move requirement',
    'move.confirm': 'Move',
    'move.hint': 'Choose the new parent requirement (type: {type}).',
    'move.rootType': 'This type has no valid parent type, so it cannot be moved.',
    'delchildren.title': 'Has child requirements',
    'delchildren.body':
      'The record(s) you want to delete have {count} child requirement(s). How should we proceed?',
    'delchildren.optMove': 'Move the children under another parent, then delete',
    'delchildren.optCascade': 'Delete the whole subtree',
    'delchildren.optCascadeHint':
      'Children go to the Trash too. They can be restored together with “Undo” or from the Trash.',
    'delchildren.confirmMove': 'Move and delete',
    'delchildren.confirmCascade': 'Delete subtree',
    'delchildren.noCommonType':
      'The children need different parent types. They cannot be moved together.',
    'delchildren.err.HAS_CHILDREN': 'The record has child requirements; choose an option.',
    'delchildren.err.REPARENT_INVALID':
      'The selected parent does not fit the children’s type. Choose another parent.',
    'delchildren.err.LOCKED_DESCENDANT':
      'The subtree contains locked (approved) requirements; unlock or move them first.',
    'delchildren.err.HIDDEN_DESCENDANTS':
      'The subtree contains requirements outside your access; deletion is not possible.',
    'link.treeParentMoved': 'The child item now has {code} as its parent.',
    'link.treeParentSet': 'Also placed in the tree under {code}.',
    'link.primaryTitle': 'This link is the tree parent link',
    'link.primaryBody':
      'This Satisfies link defines the only tree parent of {child}; the requirement cannot become a root. Move the requirement under another parent first.',
    'link.primaryMove': 'Open the move dialog',
    'link.treeParentRemoved': '{code} no longer has a parent.',
    'trash.withChildren': 'Restore together with children',
    'trash.withChildrenHint': '(Also brings back the subtree deleted along with the requirement.)',
    'trash.restoredChildren': 'Restored; {count} child record(s) were restored too.',
    'trash.restoredPlaced': '{code} was restored to its place in {doc}.',
    'trash.restoredPlacedHidden': '{code} was restored to its place in the document.',
    'trash.restoredUnfiled': '{code} was restored but is not in a document.',
    'trash.restoredApproved':
      '{code} was restored. It was not added to {doc} because that document is approved.',
    'trash.placeLink': 'Place in a document',
    'trash.openDocument': 'Open document',
    'trash.bulkUnfiled': '{n} items are not in a document.',
    'trash.openUnfiled': 'Open unfiled items',
    'trash.tabCount': '{label} ({n})',
    'trash.restoreReason': 'Restored from trash',
    'trash.block.owner': 'Only the owner of the document it belongs to can restore this item.',
    'trash.block.stage':
      'The item is in a document that is closed for editing. It can be restored once the document is a draft again.',
    'comments.edited': 'edited',
    'comments.edit': 'Edit comment',
    'comments.editAria': 'Edit comment text',
    'comments.editAriaFor': 'Edit comment by {name}',
    'comments.editSave': 'Save',
    'comments.editError': 'The comment could not be updated.',
    'comments.editForbidden': 'Only the comment’s author can edit it.',
    'comments.forbidden': 'You do not have access to this record’s comments.',
    'comments.notFound': 'Record not found; it may have been deleted.',
    'hcheck.title': 'Hierarchy consistency',
    'hcheck.ok': 'Consistent',
    'hcheck.issues': 'Issues found',
    'hcheck.okBody': 'The requirement tree and Satisfies links are consistent.',
    'hcheck.loading': 'Checking…',
    'hcheck.loadError': 'The hierarchy check could not be loaded.',
    'hcheck.retry': 'Retry',
    'hcheck.affected': 'Affected requirements',
    'hcheck.more': '+ {n} more…',
    'hcheck.repair': 'Repair what is unambiguous',
    'hcheck.repairHint':
      'Only single-option cases are repaired; ambiguous ones must be resolved by hand.',
    'hcheck.repairTitle': 'Repair hierarchy',
    'hcheck.repairBody':
      'Missing Satisfies links and tree parents will be created automatically, only where there is a single option. Ambiguous records are left untouched. Continue?',
    'hcheck.repairConfirm': 'Repair',
    'hcheck.repairError': 'The repair failed.',
    'hcheck.repaired':
      'Repaired: {links} link(s) created, {parents} parent(s) set, {remaining} issue(s) remaining.',
    'hcheck.code.ORPHAN_NO_CANDIDATE': 'No parent, no suitable candidate',
    'hcheck.code.ORPHAN_DERIVABLE': 'No parent, derivable from links',
    'hcheck.code.ORPHAN_AMBIGUOUS': 'No parent, several candidates (ambiguous)',
    'hcheck.code.ORPHAN_CLEARANCE': 'No parent, blocked by clearance label',
    'hcheck.code.MISSING_PRIMARY_LINK': 'Satisfies link missing for tree parent',
    'hcheck.code.INVALID_PARENT_TYPE': 'Invalid parent type',
    'hcheck.code.CYCLE': 'Cycle in hierarchy',
    'changeReason.title': 'Reason for the change',
    'changeReason.hint':
      'This document was sent for review. Briefly state why you are making the change. The reason appears in the document history.',
    'changeReason.confirm': 'Save',
    'ps.openWork': '{name}: open {n} items waiting for me',
    'ps.accessRemoved':
      '“{name}” is no longer in your project list. Your access may have been removed or the project deleted. Contact the project manager for details.',
    'ps.openWork.one': '{name}: open 1 item waiting for me',
  },
}

// Denetim turu (FE-09/FE-28/UI-05...) ek anahtarlari: uxKeys.js.
Object.assign(STRINGS.tr, UX_STRINGS.tr)
Object.assign(STRINGS.en, UX_STRINGS.en)
Object.assign(STRINGS.tr, FLOW_STRINGS.tr)
Object.assign(STRINGS.en, FLOW_STRINGS.en)
Object.assign(STRINGS.tr, PANEL_STRINGS.tr)
Object.assign(STRINGS.en, PANEL_STRINGS.en)
// Faz 0 (oy onayı, hata kodu mesajları, değer etiketleri, proje bazlı roller): phase0Keys.js.
Object.assign(STRINGS.tr, PHASE0_STRINGS.tr)
Object.assign(STRINGS.en, PHASE0_STRINGS.en)
// Yeni kabuk + Faz 0 kalan ekranları: shellKeys.js.
Object.assign(STRINGS.tr, SHELL_STRINGS.tr)
Object.assign(STRINGS.en, SHELL_STRINGS.en)
// Belge zinciri (Aşama 1): specKeys.js.
Object.assign(STRINGS.tr, SPEC_STRINGS.tr)
Object.assign(STRINGS.en, SPEC_STRINGS.en)
Object.assign(STRINGS.tr, CMS_STRINGS.tr)
Object.assign(STRINGS.en, CMS_STRINGS.en)
Object.assign(STRINGS.tr, TRANSFER_STRINGS.tr)
Object.assign(STRINGS.en, TRANSFER_STRINGS.en)
Object.assign(STRINGS.tr, IMPORT_UX_STRINGS.tr)
Object.assign(STRINGS.en, IMPORT_UX_STRINGS.en)
Object.assign(STRINGS.tr, EXPORT_UX_STRINGS.tr)
Object.assign(STRINGS.en, EXPORT_UX_STRINGS.en)
Object.assign(STRINGS.tr, MAP_EXCHANGE_STRINGS.tr)
Object.assign(STRINGS.en, MAP_EXCHANGE_STRINGS.en)
// Belge zinciri (müşteri belgesi, uyum, matrisler, belge tipleri, izinler): chainKeys.js.
Object.assign(STRINGS.tr, CHAIN_STRINGS.tr)
Object.assign(STRINGS.en, CHAIN_STRINGS.en)
// Çok rollü gözden geçirme (Aşama 2): tartışmalar, öneriler, kampanyalar, bildirimler, SMTP: reviewKeys.js.
Object.assign(STRINGS.tr, REVIEW_STRINGS.tr)
Object.assign(STRINGS.en, REVIEW_STRINGS.en)
// Aşama 2b-1 hızlı kazanımlar (Hesabım, proje ayarları, rozet grupları, değişiklik notu, hızlı ekleme, hedef kuralları): quickKeys.js.
Object.assign(STRINGS.tr, QUICK_STRINGS.tr)
Object.assign(STRINGS.en, QUICK_STRINGS.en)
// Aşama 2b-2 toplu ve tablo işleri (hücre düzenleme, toplu değiştirme, çoğaltma, doğrulayan test, Excel): tableKeys.js.
Object.assign(STRINGS.tr, TABLE_STRINGS.tr)
Object.assign(STRINGS.en, TABLE_STRINGS.en)
// Aşama 2b-3 arama, tek içe aktarma girişi, Belge | Tablo geçişi, proje ayarları sekmeleri, belge değiştirici: navKeys.js.
Object.assign(STRINGS.tr, NAV_STRINGS.tr)
Object.assign(STRINGS.en, NAV_STRINGS.en)
// Yapılandırılabilir veri modeli (1b): veri modeli sekmesi, model destekli bağ penceresi, izin etiketi: modelKeys.js.
Object.assign(STRINGS.tr, MODEL_STRINGS.tr)
Object.assign(STRINGS.en, MODEL_STRINGS.en)
// Aşama 5a belge baseline'ı, imza, sürüm farkı, eski sürüme dönme: baselineKeys.js.
Object.assign(STRINGS.tr, BASELINE_STRINGS.tr)
Object.assign(STRINGS.en, BASELINE_STRINGS.en)
// Aşama 3 uçtan uca etki, şüpheli motoru, değişiklik talebi: changeKeys.js.
Object.assign(STRINGS.tr, CHANGE_STRINGS.tr)
Object.assign(STRINGS.en, CHANGE_STRINGS.en)
// Aşama 3 arayüz kalanları + tutarlılık süpürmesi: leftoverKeys.js.
Object.assign(STRINGS.tr, LEFTOVER_STRINGS.tr)
Object.assign(STRINGS.en, LEFTOVER_STRINGS.en)

Object.assign(STRINGS.tr, COMPONENT_TREE_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, COMPONENT_TREE_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, BASELINE_DOCUMENT_HIERARCHY_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, BASELINE_DOCUMENT_HIERARCHY_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, LEGACY_IMPORT_TREE_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, LEGACY_IMPORT_TREE_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, DOCUMENT_BASELINE_SHARED_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, DOCUMENT_BASELINE_SHARED_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, ATTRIBUTE_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, ATTRIBUTE_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, BULK_REQUIREMENT_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, BULK_REQUIREMENT_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, NAVIGATION_VIEW_ERROR_STRINGS.tr)
Object.assign(STRINGS.en, NAVIGATION_VIEW_ERROR_STRINGS.en)
Object.assign(STRINGS.tr, AUTH_SESSION_ERROR_STRINGS.tr, AUTH_SESSION_UI_STRINGS.tr)
Object.assign(STRINGS.en, AUTH_SESSION_ERROR_STRINGS.en, AUTH_SESSION_UI_STRINGS.en)
// Adım 7a Word şablonu, çıktı profili, yakalama kuralları, yeniden içe aktarma, Word gidiş-dönüş: templateKeys.js.
Object.assign(STRINGS.tr, TEMPLATE_STRINGS.tr)
Object.assign(STRINGS.en, TEMPLATE_STRINGS.en)
// Aşama 6 yazım kalitesi: zengin metin, kalite denetimi, sözlük kullanımı, yerel model önerisi, kalanlar: qualityKeys.js.
Object.assign(STRINGS.tr, QUALITY_STRINGS.tr)
Object.assign(STRINGS.en, QUALITY_STRINGS.en)
// Kalite kadranı, doğrulama yöntemi halkası, test sonucu yığın çubuğu (qv.*): qualityVisualKeys.js.
import { QUALITY_VISUAL_STRINGS } from './qualityVisualKeys.js'
Object.assign(STRINGS.tr, QUALITY_VISUAL_STRINGS.tr)
Object.assign(STRINGS.en, QUALITY_VISUAL_STRINGS.en)
// Adım 10 / 5b yaşam döngüsü arayüzü (wf.*) ve 7a / Aşama 6 arayüz kalanları (p7.*): workflowKeys.js.
Object.assign(STRINGS.tr, WORKFLOW_STRINGS.tr)
Object.assign(STRINGS.en, WORKFLOW_STRINGS.en)
// Adım 10 ikinci dilim (test planı / döngü / kusur / ekler, parola politikası, proje şablonu, ölçümler, pano, raporlar): step10Keys.js.
Object.assign(STRINGS.tr, STEP10_STRINGS.tr)
Object.assign(STRINGS.en, STEP10_STRINGS.en)
Object.assign(STRINGS.tr, reportRetentionKeys.tr)
Object.assign(STRINGS.en, reportRetentionKeys.en)

Object.assign(STRINGS.tr, HAZARD_STRINGS.tr)
Object.assign(STRINGS.en, HAZARD_STRINGS.en)
// Değişiklik Geçmişi işlem rozetlerinin adları: auditActionKeys.js.
Object.assign(STRINGS.tr, AUDIT_ACTION_STRINGS.tr)
Object.assign(STRINGS.en, AUDIT_ACTION_STRINGS.en)
Object.assign(STRINGS.tr, QUERY_STRINGS.tr)
Object.assign(STRINGS.en, QUERY_STRINGS.en)
Object.assign(STRINGS.tr, CELL_STRINGS.tr)
Object.assign(STRINGS.en, CELL_STRINGS.en)
Object.assign(STRINGS.tr, WRITING_STRINGS.tr)
Object.assign(STRINGS.en, WRITING_STRINGS.en)
Object.assign(STRINGS.tr, LINK_WORKBENCH_STRINGS.tr)
Object.assign(STRINGS.en, LINK_WORKBENCH_STRINGS.en)
// Adım 11 dış sistem bağlantıları (OpenProject) ve klasik DOORS: integrationKeys.js.
Object.assign(STRINGS.tr, INTEGRATION_STRINGS.tr)
Object.assign(STRINGS.en, INTEGRATION_STRINGS.en)

Object.assign(STRINGS.tr, K2_QUERY_STRINGS.tr)
Object.assign(STRINGS.en, K2_QUERY_STRINGS.en)
Object.assign(STRINGS.tr, K2_INTEGRATION_STRINGS.tr)
Object.assign(STRINGS.en, K2_INTEGRATION_STRINGS.en)
Object.assign(
  STRINGS.tr,
  IMPACT_WAVE_STRINGS.tr,
  documentHistoryKeys.tr,
  SOURCE_COMPARISON_STRINGS.tr,
)
Object.assign(
  STRINGS.en,
  IMPACT_WAVE_STRINGS.en,
  documentHistoryKeys.en,
  SOURCE_COMPARISON_STRINGS.en,
)
Object.assign(
  STRINGS.tr,
  DOCUMENT_INSIGHT_STRINGS.tr,
  ITEM_TIMELINE_STRINGS.tr,
  VISIT_SUMMARY_STRINGS.tr,
  focusReviewKeys.tr,
  AUDIT_PACKAGE_STRINGS.tr,
)
Object.assign(
  STRINGS.en,
  DOCUMENT_INSIGHT_STRINGS.en,
  ITEM_TIMELINE_STRINGS.en,
  VISIT_SUMMARY_STRINGS.en,
  focusReviewKeys.en,
  AUDIT_PACKAGE_STRINGS.en,
)
Object.assign(STRINGS.tr, roundTripReduceKeys.tr)
Object.assign(STRINGS.en, roundTripReduceKeys.en)
Object.assign(STRINGS.tr, roundTripSelectKeys.tr)
Object.assign(STRINGS.en, roundTripSelectKeys.en)
// Belge zinciri V diyagramı ve açılış sayfası tercihi (görev tanımı 26, V1): vModelKeys.js.
Object.assign(STRINGS.tr, V_MODEL_STRINGS.tr)
Object.assign(STRINGS.en, V_MODEL_STRINGS.en)
Object.assign(STRINGS.tr, COMMAND_ACTION_STRINGS.tr)
Object.assign(STRINGS.tr, V_MODEL_NAME_STRINGS.tr)
Object.assign(STRINGS.en, V_MODEL_NAME_STRINGS.en)
// V4 (ikinci tur kararları 5 / 7 / 8 / 9): sürüm, görevler, ana test planı, müşteri belgeleri.
Object.assign(STRINGS.tr, V_MODEL_REVISION_STRINGS.tr)
Object.assign(STRINGS.en, V_MODEL_REVISION_STRINGS.en)
// Menü sadeleştirme (görev tanımı 26 §13, V3): üç yerli menü, Çıktılar, Uzman modüller — simpleNavKeys.js.
Object.assign(STRINGS.tr, SIMPLE_NAV_STRINGS.tr)
Object.assign(STRINGS.en, SIMPLE_NAV_STRINGS.en)
Object.assign(STRINGS.en, COMMAND_ACTION_STRINGS.en)
Object.assign(STRINGS.tr, VERIFICATION_FOLLOW_STRINGS.tr)
Object.assign(STRINGS.en, VERIFICATION_FOLLOW_STRINGS.en)

Object.assign(STRINGS.tr, WHAT_IF_STRINGS.tr)
Object.assign(STRINGS.en, WHAT_IF_STRINGS.en)

Object.assign(STRINGS.tr, localAiWorkflowKeys.tr)
Object.assign(STRINGS.en, localAiWorkflowKeys.en)

Object.assign(STRINGS.tr, qualityCandidateKeys.tr)
Object.assign(STRINGS.en, qualityCandidateKeys.en)

Object.assign(STRINGS.tr, VERIFICATION_ACTIVITY_STRINGS.tr)
Object.assign(STRINGS.en, VERIFICATION_ACTIVITY_STRINGS.en)
Object.assign(STRINGS.tr, TEST_RESULT_IMPORT_STRINGS.tr)
Object.assign(STRINGS.en, TEST_RESULT_IMPORT_STRINGS.en)

// V6: Bağ matrisi (hazır görünümler, sütun aileleri, kapsam, eksikler, hatalar).
Object.assign(STRINGS.tr, MATRIX_STRINGS.tr)
Object.assign(STRINGS.en, MATRIX_STRINGS.en)
// İzlenebilirlik görselleri (bağ grafiği, ısı haritası, zincir şeridi, Sankey).
Object.assign(STRINGS.tr, TRACE_VISUAL_STRINGS.tr)
Object.assign(STRINGS.en, TRACE_VISUAL_STRINGS.en)
import { TRACE_MOTION_STRINGS } from './traceMotionKeys.js'
Object.assign(STRINGS.tr, TRACE_MOTION_STRINGS.tr)
Object.assign(STRINGS.en, TRACE_MOTION_STRINGS.en)
// V6 S10: tek belge sayfası (Yaz / Tablo / Geçmiş) ve ekleme kuralı hataları.
Object.assign(STRINGS.tr, DOC_PAGE_STRINGS.tr)
Object.assign(STRINGS.en, DOC_PAGE_STRINGS.en)

// V6 S11: Bağ matrisi sayfası, Çıktılar kartı, palet eylemleri, içe alma -> Tablo, bağ tezgâhı.
Object.assign(STRINGS.tr, LINK_MATRIX_PAGE_STRINGS.tr)
Object.assign(STRINGS.en, LINK_MATRIX_PAGE_STRINGS.en)

// V6 (S13): belge tipi ayarları sade sözcüklerle (V'deki yeri, içerebileceği maddeler, davranış).
Object.assign(STRINGS.tr, DOC_TYPE_STRINGS.tr)
Object.assign(STRINGS.en, DOC_TYPE_STRINGS.en)

// Görev tanımı 27: sade onay ekranı, İşlerim onay kuyruğu, "Düzenleme iste" kararı.
Object.assign(STRINGS.tr, APPROVAL_SIMPLE_STRINGS.tr)
Object.assign(STRINGS.en, APPROVAL_SIMPLE_STRINGS.en)
Object.assign(STRINGS.tr, APPROVAL_VISUAL_STRINGS.tr)
Object.assign(STRINGS.en, APPROVAL_VISUAL_STRINGS.en)
import { APPROVAL_MOTION_STRINGS } from './approvalMotionKeys.js'
Object.assign(STRINGS.tr, APPROVAL_MOTION_STRINGS.tr)
Object.assign(STRINGS.en, APPROVAL_MOTION_STRINGS.en)
Object.assign(STRINGS.tr, TEST_FLOW_STRINGS.tr)
Object.assign(STRINGS.en, TEST_FLOW_STRINGS.en)

// Tek "Bağ ekle" formu: linkAddKeys.js.
Object.assign(STRINGS.tr, LINK_ADD_STRINGS.tr)
Object.assign(STRINGS.en, LINK_ADD_STRINGS.en)

// İşlerim: yeniden test edilecekler (eskiyen test kanıtı): retestKeys.js.
Object.assign(STRINGS.tr, RETEST_STRINGS.tr)
Object.assign(STRINGS.en, RETEST_STRINGS.en)
Object.assign(STRINGS.tr, LIST_MOTION_STRINGS.tr)
Object.assign(STRINGS.en, LIST_MOTION_STRINGS.en)

// Genel Bakış görselleri (proje sağlığı halkası, V görünümü, menü rozeti): overviewVisualKeys.js.
Object.assign(STRINGS.tr, OVERVIEW_VISUAL_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_VISUAL_STRINGS.en)

// Gizlilik derecesi değişikliği gerekçesi: classificationKeys.js.
import { CLASSIFICATION_STRINGS } from './classificationKeys.js'
Object.assign(STRINGS.tr, CLASSIFICATION_STRINGS.tr)
Object.assign(STRINGS.en, CLASSIFICATION_STRINGS.en)

// Belge haritası (serbest blok diyagramı, V diyagramının yerine): docMapKeys.js.
import { DOC_MAP_STRINGS } from './docMapKeys.js'
Object.assign(STRINGS.tr, DOC_MAP_STRINGS.tr)
Object.assign(STRINGS.en, DOC_MAP_STRINGS.en)

// Belge düzenleyicisi eklentileri (otomatik kayıt, bul-değiştir, kalıp, odak, yazdırma): editorPlusKeys.js.
import { EDITOR_PLUS_STRINGS } from './editorPlusKeys.js'
Object.assign(STRINGS.tr, EDITOR_PLUS_STRINGS.tr)
Object.assign(STRINGS.en, EDITOR_PLUS_STRINGS.en)

// Kabuk+ (sık kullanılanlar, ilk adımlar, bağlantı, oturum, yardım, yazı boyutu): shellPlusKeys.js.
import { SHELL_PLUS_STRINGS } from './shellPlusKeys.js'
Object.assign(STRINGS.tr, SHELL_PLUS_STRINGS.tr)
Object.assign(STRINGS.en, SHELL_PLUS_STRINGS.en)

// 50 madde (31–37): onay son tarihi, devir, imza özeti, bağsız maddeler, kapsama eğilimi, öneriler: approvalTraceKeys.js.
import { APPROVAL_TRACE_STRINGS } from './approvalTraceKeys.js'
Object.assign(STRINGS.tr, APPROVAL_TRACE_STRINGS.tr)
Object.assign(STRINGS.en, APPROVAL_TRACE_STRINGS.en)

// 50 madde (38–44): şifremi unuttum, sistem denetimi, sistem durumu, yedek, arşiv, kopya, çöp kutusu toplu: adminPlusKeys.js.
import { ADMIN_PLUS_STRINGS } from './adminPlusKeys.js'
Object.assign(STRINGS.tr, ADMIN_PLUS_STRINGS.tr)
Object.assign(STRINGS.en, ADMIN_PLUS_STRINGS.en)

// Arayüz cilası: proje kartı "Diğer işlemler" menüsü, "İlk adımlar" ince satırı: uiPolishKeys.js.
import { UI_POLISH_STRINGS } from './uiPolishKeys.js'
Object.assign(STRINGS.tr, UI_POLISH_STRINGS.tr)
Object.assign(STRINGS.en, UI_POLISH_STRINGS.en)

// Önyüz düzeltmeleri, ikinci tur: tur2Keys.js.
import { TUR2_STRINGS } from './tur2Keys.js'
Object.assign(STRINGS.tr, TUR2_STRINGS.tr)
Object.assign(STRINGS.en, TUR2_STRINGS.en)

// Eksik listesi, paket A: eksikAKeys.js.
import { EKSIK_A_STRINGS } from './eksikAKeys.js'
Object.assign(STRINGS.tr, EKSIK_A_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_A_STRINGS.en)

// Eksik listesi, paket B: eksikBKeys.js.
import { EKSIK_B_STRINGS } from './eksikBKeys.js'
Object.assign(STRINGS.tr, EKSIK_B_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_B_STRINGS.en)

// Eksik listesi, paket C: eksikCKeys.js.
import { EKSIK_C_STRINGS } from './eksikCKeys.js'
Object.assign(STRINGS.tr, EKSIK_C_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_C_STRINGS.en)

// Eksik listesi, paket D: eksikDKeys.js.
import { EKSIK_D_STRINGS } from './eksikDKeys.js'
Object.assign(STRINGS.tr, EKSIK_D_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_D_STRINGS.en)

// Eksik listesi, paket E: eksikEKeys.js.
import { EKSIK_E_STRINGS } from './eksikEKeys.js'
Object.assign(STRINGS.tr, EKSIK_E_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_E_STRINGS.en)

// Eksik listesi, paket F: eksikFKeys.js.
import { EKSIK_F_STRINGS } from './eksikFKeys.js'
Object.assign(STRINGS.tr, EKSIK_F_STRINGS.tr)
Object.assign(STRINGS.en, EKSIK_F_STRINGS.en)

// Ürün ağacı sayfası: tuval, araç çubuğu, kısayollar (pt.*).
import { PRODUCT_TREE_STRINGS } from './productTreeKeys.js'
Object.assign(STRINGS.tr, PRODUCT_TREE_STRINGS.tr)
Object.assign(STRINGS.en, PRODUCT_TREE_STRINGS.en)

import { INTERFACE_STRINGS } from './interfaceKeys.js'
Object.assign(STRINGS.tr, INTERFACE_STRINGS.tr)
Object.assign(STRINGS.en, INTERFACE_STRINGS.en)

// Ürün ağacı sayfası: yan panel, liste, belge çekmecesi, pencereler (ptp.*).
import { PRODUCT_TREE_PANEL_STRINGS } from './productTreePanelKeys.js'
Object.assign(STRINGS.tr, PRODUCT_TREE_PANEL_STRINGS.tr)
Object.assign(STRINGS.en, PRODUCT_TREE_PANEL_STRINGS.en)

// Belge onayı (07-belge-onayi-tasarimi): onay paneli, belge yetkileri, İşlerim, bildirimler (bo.*).
import { BELGE_ONAYI_STRINGS } from './belgeOnayiKeys.js'
Object.assign(STRINGS.tr, BELGE_ONAYI_STRINGS.tr)
Object.assign(STRINGS.en, BELGE_ONAYI_STRINGS.en)

// Belge içi değişiklik izleme (07-belge-onayi-tasarimi §3, §5.1): işaretler, bekleyen kararlar,
// Değişiklikler paneli (bd.*).
import { BELGE_DEGISIKLIK_STRINGS } from './belgeDegisiklikKeys.js'
Object.assign(STRINGS.tr, BELGE_DEGISIKLIK_STRINGS.tr)
Object.assign(STRINGS.en, BELGE_DEGISIKLIK_STRINGS.en)

Object.assign(STRINGS.tr, OVERVIEW_WORKSPACE_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_WORKSPACE_STRINGS.en)

Object.assign(STRINGS.tr, OVERVIEW_50_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_50_STRINGS.en)
for (const terms of [UX262_A, UX262_B, UX262_C, UX262_D, UX262_E, UX262_F, RUN_MOTION_KEYS]) {
  Object.assign(STRINGS.tr, terms.tr)
  Object.assign(STRINGS.en, terms.en)
}

Object.assign(STRINGS.tr, OVERVIEW_CONTROLS_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_CONTROLS_STRINGS.en)

Object.assign(STRINGS.tr, OVERVIEW_INSIGHTS_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_INSIGHTS_STRINGS.en)

Object.assign(STRINGS.tr, OVERVIEW_RELATIONS_STRINGS.tr)
Object.assign(STRINGS.en, OVERVIEW_RELATIONS_STRINGS.en)

import { aiQuestionKeys } from './aiQuestionKeys.js'
import { vModelGuideKeys } from './vModelGuideKeys.js'
import { fileIntentKeys } from './fileIntentKeys.js'
import { trashPlusKeys } from './trashPlusKeys.js'
import { linkClarityKeys } from './linkClarityKeys.js'
import { outlineStartKeys } from './outlineStartKeys.js'
import { importUndoKeys } from './importUndoKeys.js'
import { overviewLiteKeys } from './overviewLiteKeys.js'
import { CREATION_DIALOG_STRINGS } from './creationDialogKeys.js'
import { DATA_LABEL_STRINGS } from './dataLabelKeys.js'
import { DOCUMENT_CLASS_KEYS } from './documentClassKeys.js'
import { PALETTE_STRINGS } from './paletteKeys.js'
import { SESSION_IDLE_STRINGS } from './sessionIdleKeys.js'
import { AUDIT_SENTENCE_STRINGS } from './auditSentenceKeys.js'
import { DOCUMENT_SCREEN_STRINGS } from './documentScreenKeys.js'
import { IMPORT_HUB_STRINGS } from './importHubKeys.js'
import { NOTIFICATION_STRINGS } from './notificationKeys.js'
import { OFFICE_EDITOR_STRINGS } from './officeEditorKeys.js'
import { OUTPUT_STRINGS } from './outputKeys.js'
import { ROLE_STRINGS } from './roleKeys.js'

for (const group of [
  aiQuestionKeys,
  vModelGuideKeys,
  fileIntentKeys,
  trashPlusKeys,
  linkClarityKeys,
  outlineStartKeys,
  importUndoKeys,
  overviewLiteKeys,
  CREATION_DIALOG_STRINGS,
  DATA_LABEL_STRINGS,
  DOCUMENT_CLASS_KEYS,
  PALETTE_STRINGS,
  SESSION_IDLE_STRINGS,
  AUDIT_SENTENCE_STRINGS,
  DOCUMENT_SCREEN_STRINGS,
  IMPORT_HUB_STRINGS,
  NOTIFICATION_STRINGS,
  OFFICE_EDITOR_STRINGS,
  OUTPUT_STRINGS,
  ROLE_STRINGS,
]) {
  Object.assign(STRINGS.tr, group.tr)
  Object.assign(STRINGS.en, group.en)
}

// Apply once to static interface labels before interpolation, including SVG labels.
prepareUiHeadings(STRINGS.tr, 'tr')
prepareUiHeadings(STRINGS.en, 'en')
