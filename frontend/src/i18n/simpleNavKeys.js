// ============================================================================
//  simpleNavKeys.js — Menü sadeleştirme (görev tanımı 26 §13, dilim V3): üç yerli sol menü
//  (Belgeler · İşlerim · Çıktılar), "Çıktılar" sayfası, belge araç çubuğundaki "Diğer", proje
//  ayarlarındaki "Uzman modüller" ve belgesiz gereksinim odağı. Dil: sistem mühendisinin kelimeleri;
//  belge / belge tipi ADLARI burada yoktur (sunucudan gelir).
// ============================================================================
export const SIMPLE_NAV_STRINGS = {
  tr: {
    // Sol menü
    'sn.ws.docs': 'Dokümanlar',
    'sn.ws.work': 'İşlerim',
    'sn.ws.outputs': 'Aktarım ve kayıtlar',
    'sn.ws.expert': 'Uzman ekranlar',
    'sn.nav.files': 'Dosya kütüphanesi',
    'sn.nav.work': 'İşlerim',
    'sn.nav.outputs': 'Dışa aktar',
    'sn.nav.templates': 'Şablonlar',
    'sn.nav.reviews': 'Gözden geçirmeler',
    'sn.work.sub': 'Sizden beklenen gözden geçirme, karar, onay ve imzalar.',
    'sn.work.assignedNone': 'Size atanmış gereksinim ya da test yok.',
    'sn.work.allClear': 'Şu an sizden beklenen bir iş yok.',
    'page.outputs.title': 'Dışa aktar',
    'page.outputs.sub': 'Müşteriye ve kuruma giden dokümanlar ve matrisler',

    // Çıktılar sayfası
    'sn.out.title': 'Dışa aktar',
    'sn.out.sub': 'Müşteriye ve kuruma giden her şey buradan alınır.',
    'sn.out.open': 'Aç',
    'sn.out.docs.title': 'Dokümanlar',
    'sn.out.docs.desc':
      'Serbest dokümanları özgün Word veya Excel biçiminde indirebilirsiniz. Diğer dokümanlar için Word ve Excel tablosu seçeneklerini kullanın.',
    'sn.out.docs.empty': 'Henüz doküman yok',
    'sn.out.docs.emptyHint': 'Çıktı almak için önce doküman haritasında bir doküman oluşturun.',
    'sn.out.docs.toChain': 'Doküman haritası’na git',
    'sn.out.docs.version': 'sürüm {v}',
    'sn.out.docs.word': 'Word',
    'sn.out.docs.wordOf': '{code} dokümanını Word olarak indir',
    'sn.out.docs.excelOf': '{code} dokümanını Excel tablosu olarak indir',
    'sn.out.docs.baselines': 'Kayıtlı sürümler',
    'sn.out.docs.baselinesOf': '{code} dokümanının kayıtlı sürümleri',
    'sn.out.mx.title': 'Matrisler',
    'sn.out.mx.desc': 'Dokümanlar arasındaki bağlantıları Excel tablosu olarak indirin.',
    'sn.out.mx.compliance':
      'Müşteri isterlerinin hangi sistem gereksinimleriyle karşılandığını gösterir; müşteriye sunulur.',
    'sn.out.mx.verification':
      'Her gereksinimin hangi yöntemle ve hangi testle doğrulandığını, sonucuyla birlikte gösterir.',
    'sn.out.mx.trace':
      'Müşteri isterinden sisteme, alt sisteme ve teste kadar bağlantıları tek tabloda gösterir.',
    'sn.out.more.title': 'Baseline’lar ve şablonlar',
    'sn.out.more.desc':
      'Dondurulmuş sürümler ve Word çıktı ayarları. Baseline’lara ilgili dokümanın satırından ulaşabilirsiniz.',
    'sn.out.more.snapshots': 'Proje Baseline’ları',
    'sn.out.more.snapshotsDesc':
      'Projenin tümünün dondurulmuş kopyaları: alma, karşılaştırma ve geri yükleme.',
    'sn.out.more.templates': 'Word şablonları ve çıktı profilleri',
    'sn.out.more.templatesDesc':
      'Her doküman türünün Word çıktısında kullanılan kurum şablonu ve çıktı ayarları.',
    'sn.out.more.auditDesc':
      'Bir Baseline’ın dokümanlarını, matrislerini ve kanıtlarını tek ZIP dosyasında toplar.',

    // Belge sayfası araç çubuğu
    'sn.doc.add': 'Ekle',
    'sn.doc.deriveHint':
      'Seçili gereksinimlerden (seçim yoksa alt karşılığı olmayanlardan) alt dokümana gereksinim türetir.',
    'sn.doc.more': 'Diğer',
    'sn.doc.moreLabel': 'Diğer doküman araçları',

    // Belgesiz gereksinim odağı
    'sn.unfiled.focus':
      'Gereksinim aşağıda seçildi. “Bir dokümana yerleştir” ile taşıyabilirsiniz.',
    'sn.unfiled.focusMissing':
      'Aradığınız gereksinim henüz bir dokümana yerleştirilmemiş ya da bu listede görünmüyor. Dokümansız maddeler aşağıdadır.',

    // Proje ayarları
    'sn.set.tab.doctypes': 'Doküman türleri ve şablonlar',
    'sn.set.tab.approval': 'Onay ve imza',
    'sn.set.tab.modules': 'Uzman modüller',
    'sn.mod.title': 'Uzman modüller',
    'sn.mod.desc':
      'Günlük işte gerekmeyen ekranlar kapalı gelir. Açtığınız ekranın sol menüdeki yeri burada yazar. Kapatınca ekran gizlenir, verisi silinmez.',
    'sn.mod.storage':
      'Bu seçim şimdilik yalnız sizin tarayıcınızda ve bu proje için saklanır; diğer üyelerin menüsünü değiştirmez.',
    'sn.mod.count': 'Açık modül: {n} / {total}',
    'sn.mod.on': 'Açık',
    'sn.mod.off': 'Kapalı',
    'sn.mod.profileDefaults':
      'Proje profili emniyet kritik (DO-178C) olduğu için şu modüller açık gelir: {names}. İstediğinizi kapatabilirsiniz.',
    'sn.mod.offNotice': '“{name}” modülü kapalı; menüde görünmüyor.',
    'sn.mod.offShort': 'Modül kapalı.',
    'sn.mod.settings': 'Modül ayarına git',
    'sn.mod.paletteOff': '{name} (kapalı modül)',
    'shell.palette.group.modules': 'Kapalı modüller',
    'sn.mod.tables.name': 'Tablolar ve eski izlenebilirlik ekranları',
    'sn.mod.tables.desc':
      'Türe göre gereksinim ve test tabloları, seviye matrisi, gereksinim haritası, kapsam raporu, izlenebilirlik dışa aktarımı ve eski ağaç görünümü. Açıkken kayıt bağlantıları doküman yerine tabloyu açar.',
    'sn.mod.productTree.name': 'Gereksinim hiyerarşisi',
    'sn.mod.productTree.desc':
      'Karşılama bağlantılarıyla kurulan gereksinim kırılımı ve parça numarası tutarlılık denetimi.',
    'sn.mod.testPlans.name': 'Test planları ve kusurlar',
    'sn.mod.testPlans.desc':
      'Kodlu test planları, test döngüleri, test ortamları ve kusur kayıtları.',
    'sn.mod.impact.name': 'Etki analizi',
    'sn.mod.impact.desc':
      'Bir kaydın değişmesinin yukarı, aşağı ve yana doğru neleri etkilediğini gösteren ayrı sayfa ve rapor.',
    'sn.mod.hazards.name': 'Tehlike ve risk',
    'sn.mod.hazards.desc':
      'Tehlike kayıtları, risk matrisi ve kalan risk kabulü. Sunucu tarafındaki modül “Tehlike / risk” ayar sekmesinden etkinleştirilir.',
    'sn.mod.auditPackage.name': 'Denetim paketi',
    'sn.mod.auditPackage.desc':
      'Bir Baseline’ın dokümanlarını ve kanıtlarını denetçi için tek ZIP dosyasında toplar; hedef kataloğu ayarlardadır.',
    'sn.mod.whatIf.name': 'Ya şöyle olsaydı',
    'sn.mod.whatIf.desc': 'Canlı kayıtlara dokunmadan bir değişikliği dener ve etkisini gösterir.',
    'sn.mod.metrics.name': 'Panolar, ölçümler ve zamanlanmış raporlar',
    'sn.mod.metrics.desc':
      'Projenin durumunu gösteren panoları, sayıları ve düzenli raporları açar.',
    'sn.mod.openproject.name': 'OpenProject bağlantıları',
    'sn.mod.openproject.desc':
      'Gereksinim ve kusurları kurum içi OpenProject iş paketlerine bağlar; “Bağlantılar” ayar sekmesini açar.',
    'sn.mod.lifecycle.name': 'Durum akışı düzenleyici',
    'sn.mod.lifecycle.desc':
      'Kayıtların ve dokümanların hangi durumlardan geçeceğini ve geçiş koşullarını tanımlar.',
    'sn.mod.dataModel.name': 'Madde ve bağlantı türleri düzenleyici',
    'sn.mod.dataModel.desc':
      'Madde türleri, bağlantı kuralları, özel öznitelikler ve konu alanları ayar sekmelerini açar.',
    'sn.mod.consistency.name': 'Tutarlılık adayları ve yazım kalitesi kuralları',
    'sn.mod.consistency.desc':
      'Doküman kalite sayfasında tutarsızlık adaylarını tarar; yazım kalitesi kurallarının ayar sekmesini açar.',
    'sn.mod.captureRules.name': 'Yakalama kuralları',
    'sn.mod.captureRules.desc':
      'Müşteri dokümanından maddelerin nasıl ayıklanacağını belirleyen kural setleri.',
    'sn.mod.query.name': 'Sorgu satırı',
    'sn.mod.query.desc': 'Tabloların üstünde yazarak süzmeye yarayan sorgu dili satırı.',
    'sn.mod.ai.name': 'Yapay zekâ yardımcısı',
    'sn.mod.ai.desc':
      'Yüzen yardımcı düğmesi, yapay zekâ ile doküman analizi ve soru sorma. Yerel model kurulu değilse çalışmaz.',
    'sn.mod.place': 'Sol menüde: {group} › {page}',
    'sn.mod.placeSettings': 'Proje ayarları › {tab}',
    'sn.mod.go': 'Sayfaya git',
    'sn.mod.goSettings': 'Ayarına git',
    'sn.mod.engineering.name': 'Mühendislik ekranları',
    'sn.mod.engineering.desc':
      'Arayüz yönetimi, V-Model rehberi ve test sayıları. Ürün ağacı bu ayardan bağımsızdır.',
  },
  en: {
    'sn.ws.docs': 'Documents',
    'sn.ws.work': 'My work',
    'sn.ws.outputs': 'Transfers and records',
    'sn.ws.expert': 'Expert screens',
    'sn.nav.files': 'File library',
    'sn.nav.work': 'My work',
    'sn.nav.outputs': 'Export',
    'sn.nav.templates': 'Templates',
    'sn.nav.reviews': 'Reviews',
    'sn.work.sub': 'Reviews, decisions, approvals and signatures waiting for you.',
    'sn.work.assignedNone': 'No requirement or test is assigned to you.',
    'sn.work.allClear': 'Nothing is waiting for you right now.',
    'page.outputs.title': 'Export',
    'page.outputs.sub': 'Documents and matrices delivered to the customer and the organisation',

    'sn.out.title': 'Export',
    'sn.out.sub': 'Everything delivered to the customer and the organisation is taken from here.',
    'sn.out.open': 'Open',
    'sn.out.docs.title': 'Documents',
    'sn.out.docs.desc':
      'Download free-form documents in their original Word or Excel format. Other documents offer Word and Excel table exports.',
    'sn.out.docs.empty': 'No documents yet',
    'sn.out.docs.emptyHint': 'Create a document on the document map first.',
    'sn.out.docs.toChain': 'Go to the document map',
    'sn.out.docs.version': 'version {v}',
    'sn.out.docs.word': 'Word',
    'sn.out.docs.wordOf': 'Download {code} as Word',
    'sn.out.docs.excelOf': 'Download {code} as an Excel table',
    'sn.out.docs.baselines': 'Saved versions',
    'sn.out.docs.baselinesOf': 'Saved versions of {code}',
    'sn.out.mx.title': 'Matrices',
    'sn.out.mx.desc': 'Tables that show the links between documents; each downloads as Excel.',
    'sn.out.mx.compliance':
      'Shows which system requirements satisfy each customer requirement; delivered to the customer.',
    'sn.out.mx.verification':
      'Shows by which method and which test each requirement is verified, with the result.',
    'sn.out.mx.trace':
      'Shows the links from customer requirement to system, subsystem and test in one table.',
    'sn.out.more.title': 'Baselines and templates',
    'sn.out.more.desc':
      'Frozen versions and the layout of the Word output. The baselines of a document are in its row above.',
    'sn.out.more.snapshots': 'Project baselines',
    'sn.out.more.snapshotsDesc': 'Frozen copies of the whole project: take, compare and restore.',
    'sn.out.more.templates': 'Word templates and export profiles',
    'sn.out.more.templatesDesc':
      'The organisation template and output settings used for each document type.',
    'sn.out.more.auditDesc':
      'Collects the documents, matrices and evidence of a baseline in one ZIP file.',

    'sn.doc.add': 'Add',
    'sn.doc.deriveHint':
      'Derives requirements into a lower document from the selected requirements (or, with no selection, from those without a lower counterpart).',
    'sn.doc.more': 'More',
    'sn.doc.moreLabel': 'More document tools',

    'sn.unfiled.focus':
      'This requirement is not placed in a document yet. It is highlighted and selected below; use “Place in a document” to file it.',
    'sn.unfiled.focusMissing':
      'The requirement you are looking for is not placed in a document yet or is not visible in this list. Unfiled items are below.',

    'sn.set.tab.doctypes': 'Document types and templates',
    'sn.set.tab.approval': 'Approval and signature',
    'sn.set.tab.modules': 'Expert modules',
    'sn.mod.title': 'Expert modules',
    'sn.mod.desc':
      'Screens that daily work does not need start switched off. When you switch one on, its place in the left menu is shown here. Switching it off hides the screen without deleting data.',
    'sn.mod.storage':
      'For now this choice is stored only in your browser for this project; it does not change the menu of other members.',
    'sn.mod.count': 'Modules on: {n} / {total}',
    'sn.mod.on': 'On',
    'sn.mod.off': 'Off',
    'sn.mod.profileDefaults':
      'Because the project profile is safety critical (DO-178C), these modules start switched on: {names}. You can switch off any of them.',
    'sn.mod.offNotice': 'The “{name}” module is off; it is not shown in the menu.',
    'sn.mod.offShort': 'Module off.',
    'sn.mod.settings': 'Go to module setting',
    'sn.mod.paletteOff': '{name} (module off)',
    'shell.palette.group.modules': 'Closed modules',
    'sn.mod.tables.name': 'Tables and legacy traceability screens',
    'sn.mod.tables.desc':
      'Requirement and test tables by type, level matrix, requirement map, coverage report, traceability export and the old tree view. While on, record links open the table instead of the document.',
    'sn.mod.productTree.name': 'Requirement hierarchy',
    'sn.mod.productTree.desc':
      'Requirement breakdown built from Satisfies links and the part number consistency check.',
    'sn.mod.testPlans.name': 'Test plans and defects',
    'sn.mod.testPlans.desc': 'Coded test plans, test cycles, test environments and defect records.',
    'sn.mod.impact.name': 'Impact analysis',
    'sn.mod.impact.desc':
      'A separate page and report showing what a change to a record affects upwards, downwards and sideways.',
    'sn.mod.hazards.name': 'Hazard and risk',
    'sn.mod.hazards.desc':
      'Hazard records, risk matrix and residual risk acceptance. The server-side module is enabled on the “Hazard / risk” settings tab.',
    'sn.mod.auditPackage.name': 'Audit package',
    'sn.mod.auditPackage.desc':
      'Collects the documents and evidence of a baseline in one ZIP file for the auditor; the objective catalogue is in the settings.',
    'sn.mod.whatIf.name': 'What if',
    'sn.mod.whatIf.desc': 'Tries a change without touching live records and shows its effect.',
    'sn.mod.metrics.name': 'Dashboards, metrics and scheduled reports',
    'sn.mod.metrics.desc': 'Opens dashboards, figures and regular reports about the project.',
    'sn.mod.openproject.name': 'OpenProject connections',
    'sn.mod.openproject.desc':
      'Links requirements and defects to in-house OpenProject work packages; opens the “Connections” settings tab.',
    'sn.mod.lifecycle.name': 'State flow editor',
    'sn.mod.lifecycle.desc':
      'Defines which states records and documents pass through and the transition conditions.',
    'sn.mod.dataModel.name': 'Item and link type editor',
    'sn.mod.dataModel.desc':
      'Opens the item types, link rules, custom attributes and subject fields settings tabs.',
    'sn.mod.consistency.name': 'Consistency candidates and writing quality rules',
    'sn.mod.consistency.desc':
      'Scans for inconsistency candidates on the document quality page; opens the settings tab of the writing quality rules.',
    'sn.mod.captureRules.name': 'Capture rules',
    'sn.mod.captureRules.desc':
      'Rule sets that decide how clauses are extracted from a customer document.',
    'sn.mod.query.name': 'Query bar',
    'sn.mod.query.desc': 'The query language bar above tables for filtering by typing.',
    'sn.mod.ai.name': 'AI assistant',
    'sn.mod.ai.desc':
      'Floating assistant button, AI document analysis and asking questions. Does not work unless a local model is installed.',
    'sn.mod.place': 'In the left menu: {group} › {page}',
    'sn.mod.placeSettings': 'Project settings › {tab}',
    'sn.mod.go': 'Go to page',
    'sn.mod.goSettings': 'Go to setting',
    'sn.mod.engineering.name': 'Engineering screens',
    'sn.mod.engineering.desc':
      'Interface management, V-Model guide and test counts. Product tree remains available independently.',
  },
}
