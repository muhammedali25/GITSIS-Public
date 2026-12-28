import { extensions } from './tdkExtensions.js';

// Match the body headings in wordFormats, including headings omitted from the
// cached contents pages. The Word writer binds by order and depth. Keys are
// persisted in purposeNodes and must survive edits to either translation.
//
// field names a single editable Word detail. action opens a related tool.
// auto identifies a data source for a generated block, not a count of rows.
// A filtered table or a combined section can have a different row count.
export const purposeCatalog = {
  ...Object.fromEntries(
    Object.entries(extensions)
      .filter(([, mod]) => mod.purpose)
      .map(([id, mod]) => [id, mod.purpose]),
  ),
  tdk04: {
    content: 'requirement',
    sections: [
      {
        key: 'konu',
        depth: 1,
        tr: 'Konu',
        en: 'Subject',
        helpTr:
          'Şartnamenin kapsadığı mal veya hizmeti sözleşmedeki adıyla tanıtın. Hangi teslimatlar kapsam dışında kalıyor?',
        helpEn:
          'Name the goods or services as listed in the contract. Identify any deliveries outside this specification.',
        action: 'cover',
      },
      {
        key: 'istekler',
        depth: 1,
        tr: 'İstek ve Özellikler',
        en: 'Requirements and Characteristics',
        helpTr: 'Tüm teslimatlara uygulanan isteklerle yalnızca belirli model veya kalemlere ait özellikleri ayırın.',
        helpEn:
          'Separate requirements common to all deliveries from characteristics that apply only to particular models or line items.',
      },
      {
        key: 'genel',
        depth: 2,
        tr: 'Genel Özellikler',
        en: 'General Characteristics',
        helpTr: 'Kullanım amacını, teslimat kapsamını ve ürünle birlikte sağlanacak aksesuar veya hizmetleri belirtin.',
        helpEn: 'Describe the intended use, the scope of supply and any accessories or services included.',
      },
      {
        key: 'teknik',
        depth: 2,
        tr: 'Teknik Özellikler',
        en: 'Technical Characteristics',
        helpTr: 'Her özelliği ayrı bir gereksinim olarak yazın. Ölçü birimini, toleransı ve ölçüm koşullarını ekleyin.',
        helpEn: 'Write one requirement per characteristic. Include the unit, tolerance and conditions of measurement.',
        auto: 'retired',
      },
      {
        key: 'numune',
        depth: 1,
        tr: 'Numune Alma',
        en: 'Sampling',
        helpTr: 'Partiyi tanımlayın. Kaç numunenin nereden, ne zaman ve hangi yöntemle seçileceğini belirtin.',
        helpEn: 'Define the lot and specify the sample size, selection method, location and time of sampling.',
      },
      {
        key: 'muayene',
        depth: 1,
        tr: 'Kontrol ve Muayene Metodları',
        en: 'Inspection and Acceptance Methods',
        helpTr:
          'Her teknik madde için muayene yerini, yöntemi, kullanılacak cihazı ve kabul veya ret sınırını belirtin.',
        helpEn:
          'For each technical requirement, give the inspection site, method, instrument and limits for acceptance or rejection.',
        action: 'tests',
        auto: 'requirements',
      },
      {
        key: 'ambalaj',
        depth: 1,
        tr: 'Ambalajlama ve İşaretleme',
        en: 'Packaging and Marking',
        helpTr:
          'Taşıma ve depolama için gerekli korumayı, ambalaj tipini ve etikette bulunacak parti veya seri bilgilerini yazın.',
        helpEn:
          'Specify protection during transport and storage, the packaging type and the lot or serial data required on labels.',
      },
      {
        key: 'garanti',
        depth: 1,
        tr: 'Garanti Süresi ve Şartları',
        en: 'Warranty Period and Terms',
        helpTr: 'Garantiyi başlatan olayı, süreyi, kapsanan arızaları ve onarım veya değişim koşullarını tanımlayın.',
        helpEn:
          'Identify the event that starts the warranty, its duration, covered failures and terms for repair or replacement.',
      },
      {
        key: 'ekler',
        depth: 1,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr: 'Her ekin adını, hangi özelliği açıkladığını ve ilgili şartname maddesini yazın.',
        helpEn:
          'List each appendix by title, the characteristic it explains and the specification clause that cites it.',
        action: 'references',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'İlgili Dokümanlar',
        en: 'Referenced Documents',
        helpTr: 'Atıf yapılan standart ve çizimleri numara, başlık, yayın numarası ve tarihle sıralayın.',
        helpEn: 'List the cited standards and drawings with their document numbers, titles, issues and dates.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'sozluk',
        depth: 1,
        tr: 'Tanımlar ve Kısaltmalar',
        en: 'Definitions and Abbreviations',
        helpTr: 'Tedarikçi ile muayene ekibinin farklı yorumlayabileceği ifadeleri ve kısa gösterimleri belirleyin.',
        helpEn: 'Identify terms and shorthand that the supplier and inspection team might interpret differently.',
      },
      {
        key: 'tanimlar',
        depth: 2,
        tr: 'Tanımlar',
        en: 'Definitions',
        helpTr:
          'Parti, numune ve kusur gibi kabul kararını etkileyen terimleri bu şartnamedeki anlamlarıyla tanımlayın.',
        helpEn: 'Define terms that affect acceptance, such as lot, sample or defect, as used in this specification.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Metin ve çizimlerde kullanılan kısaltmaları açık adlarıyla alfabetik sıralayın.',
        helpEn: 'Expand the abbreviations used in the text and drawings and list them alphabetically.',
      },
    ],
  },
  tdk14a: {
    content: 'structured',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr: 'Test planına giren yazılım elemanlarını, sürümleri ve test seviyelerini sınırlandırın.',
        helpEn: 'Define which software items, releases and test levels the plan covers.',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr:
          'Sistem ve test edilecek yazılım konfigürasyon elemanlarının adlarını, kodlarını, kısaltmalarını ve sürümlerini verin.',
        helpEn:
          'Give the names, codes, abbreviations and versions of the system and software configuration items under test.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'Yazılımın sistemdeki görevini, çalışma yerlerini, kullanıcılarını ve geliştirme ile bakım ekiplerini tanıtın.',
        helpEn: 'Describe the software’s role in the system, operating sites, users, developers and maintenance teams.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr: 'Planın hangi test kararlarını kapsadığını, kimlerin kullanacağını ve erişim kısıtlarını açıklayın.',
        helpEn: 'Explain the testing decisions covered by the plan, its intended readers and access restrictions.',
      },
      {
        key: 'planlar',
        depth: 2,
        tr: 'Diğer Planlarla İlişki',
        en: 'Relationship to Other Plans',
        helpTr:
          'Testin hangi geliştirme, entegrasyon veya kalite planındaki çıktılara ve tarihlere bağlı olduğunu gösterin.',
        helpEn:
          'Identify the deliverables and dates in development, integration or quality plans that testing depends on.',
        action: 'references',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Reference Documents',
        helpTr:
          'Kullanılan gereksinim belgelerini, test standartlarını ve kılavuzları numara, başlık, revizyon ve tarihle belirtin.',
        helpEn:
          'Give the number, title, revision and date of the requirements documents, test standards and manuals used.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'ortam',
        depth: 1,
        tr: 'Test Ortamı',
        en: 'Software Test Environment',
        helpTr: 'Test yerlerinin ortak altyapısını açıklayın. Her yerde farklı olan kaynakları ve kısıtları ayırın.',
        helpEn:
          'Describe the infrastructure shared by the test sites and distinguish site-specific resources and constraints.',
      },
      {
        key: 'site',
        depth: 2,
        tr: 'Test Yeri',
        en: 'Test Site',
        helpTr: 'Her tesisin yerini, kullanım aralığını, kapasitesini ve sağlayacağı altyapıyı belirtin.',
        helpEn: 'Identify each facility, its location, availability, capacity and supporting infrastructure.',
        field: 'site',
      },
      {
        key: 'software',
        depth: 3,
        tr: 'Yazılım Elemanları',
        en: 'Software Items',
        helpTr:
          'İşletim sistemi, test sürücüsü, benzetici ve veri tabanı için sürüm, kullanım amacı, ortam ve erişim gereksinimlerini yazın.',
        helpEn:
          'List versions, purposes, media and access needs for operating systems, test drivers, simulators and databases.',
        action: 'versions',
        field: 'software',
      },
      {
        key: 'hardware',
        depth: 3,
        tr: 'Donanım ve Yerleşik Yazılım Elemanları',
        en: 'Hardware and Firmware Items',
        helpTr:
          'Cihazların modelini, adedini, kullanım süresini, yerleşik yazılım sürümünü ve kalibrasyon geçerliliğini belirtin.',
        helpEn: 'Give equipment models, quantities, periods of use, firmware versions and calibration validity.',
        action: 'components',
        field: 'hardware',
      },
      {
        key: 'materials',
        depth: 3,
        tr: 'Diğer Materyaller',
        en: 'Other Materials',
        helpTr:
          'Kılavuzları, test veri kümelerini, kayıt ortamlarını ve sarf malzemelerini hangi yerde gerektiğiyle birlikte listeleyin.',
        helpEn: 'List manuals, test datasets, recording media and consumables by site.',
        field: 'materials',
      },
      {
        key: 'rights',
        depth: 3,
        tr: 'Mülkiyet Durumu, Müşteri Hakları ve Lisans',
        en: 'Proprietary Nature, Acquirer’s Rights, and Licensing',
        helpTr:
          'Her araç ve veri kümesinin sahibini, müşteri kullanım haklarını ve lisansın süre veya kullanıcı sınırlarını yazın.',
        helpEn:
          'For each tool and dataset, identify the owner, customer usage rights and licence limits on duration or users.',
        field: 'rights',
      },
      {
        key: 'setup',
        depth: 3,
        tr: 'Kurulum, Test ve Kontrol',
        en: 'Installation, Testing and Control',
        helpTr:
          'Ortam elemanlarını kimin sağlayacağını, nasıl kurup sınayacağını ve test boyunca değişiklikleri nasıl yöneteceğini belirtin.',
        helpEn:
          'Specify who supplies each environment item, how it is installed and tested, and how changes are controlled during testing.',
        field: 'setup',
      },
      {
        key: 'team',
        depth: 3,
        tr: 'Katılımcı Organizasyonlar',
        en: 'Participating Organizations',
        helpTr:
          'Her kuruluş için personel sayısını, yetkinlikleri, görev zamanını ve icra, gözlem veya onay sorumluluğunu belirtin.',
        helpEn:
          'For each organization, give staffing, skills, time commitments and responsibilities for execution, witnessing or approval.',
        field: 'team',
      },
      {
        key: 'personel',
        depth: 3,
        tr: 'Personel',
        en: 'Personnel',
        helpTr:
          'Her tesiste gereken rolleri ve vardiyaları planlayın. Özel yetkinlik gerektiren işlemleri ilgili rolle eşleştirin.',
        helpEn: 'Plan roles and shifts for each site. Match tasks requiring specialist skills to qualified roles.',
      },
      {
        key: 'training',
        depth: 3,
        tr: 'Oryantasyon Planı',
        en: 'Orientation Plan',
        helpTr:
          'Kimlerin hangi araç, saha kuralı veya prosedür için ne zaman eğitim alacağını ve hazırlığın nasıl doğrulanacağını açıklayın.',
        helpEn:
          'State who needs training on tools, site rules or procedures, when it occurs and how readiness is confirmed.',
        field: 'training',
      },
      {
        key: 'sahaTestleri',
        depth: 3,
        tr: 'Gerçekleştirilecek Testler',
        en: 'Tests to be Performed',
        helpTr:
          'Her test yerini orada uygulanacak test kodlarıyla eşleştirin. Ayrıntılar için planlanan testlere atıf yapın.',
        helpEn: 'Match each site to its assigned test IDs and refer to the planned tests for details.',
        action: 'tests',
      },
      {
        key: 'tanim',
        depth: 1,
        tr: 'Test Tanımı',
        en: 'Test Identification',
        helpTr:
          'Testleri amaçlarına ve kapsadıkları yazılım elemanlarına göre düzenleyin. Ortak kuralları testlere özgü koşullardan ayırın.',
        helpEn: 'Organize tests by objective and software item. Separate common rules from test-specific conditions.',
        action: 'tests',
      },
      {
        key: 'genel',
        depth: 2,
        tr: 'Genel Bilgi',
        en: 'General Information',
        helpTr: 'Birden fazla test için geçerli kapsamı, varsayımları ve başlangıç koşullarını özetleyin.',
        helpEn: 'Summarize the scope, assumptions and entry conditions shared by multiple tests.',
      },
      {
        key: 'levels',
        depth: 3,
        tr: 'Test Seviyeleri',
        en: 'Test Levels',
        helpTr:
          'Her grup kodunu test seviyesi ve sınıfıyla eşleştirin. Yazılım elemanı, entegrasyon ve sistem seviyelerinin sınırlarını belirtin.',
        helpEn:
          'Map each group code to a level and class. Define the boundaries of item, integration and system testing.',
        field: 'levels',
      },
      {
        key: 'siniflar',
        depth: 3,
        tr: 'Test Sınıfları',
        en: 'Test Classes',
        helpTr:
          'Zamanlama, hatalı girdi, kapasite ve performans gibi sınıfları hangi amaçla kullanacağınızı açıklayın.',
        helpEn:
          'Explain the purpose of each applicable class, such as timing, invalid input, capacity or performance testing.',
      },
      {
        key: 'conditions',
        depth: 3,
        tr: 'Genel Test Koşulları',
        en: 'General Test Conditions',
        helpTr:
          'Hangi gruplarda nominal, en düşük ve en yüksek değerlerin deneneceğini ve geçerli ortam sınırlarını yazın.',
        helpEn:
          'Specify which groups exercise nominal, minimum and maximum values and give the applicable environmental limits.',
        field: 'conditions',
      },
      {
        key: 'surec',
        depth: 3,
        tr: 'Test Süreci',
        en: 'Test Progression',
        helpTr:
          'Artırımlı testlerin sırasını, aşamalar arası geçiş ölçütlerini ve başarısızlık sonrası dönüş noktasını tanımlayın.',
        helpEn:
          'Define the order of incremental tests, the criteria for advancing and where to resume after a failure.',
      },
      {
        key: 'records',
        depth: 3,
        tr: 'Veri Kaydetme, Azaltma ve Analizi',
        en: 'Data Recording, Reduction and Analysis',
        helpTr:
          'Ham verinin nasıl ve hangi sıklıkta kaydedileceğini, nasıl özetleneceğini ve sonuçların hangi yöntemle değerlendirileceğini yazın.',
        helpEn:
          'Describe how often raw data are captured, how they are reduced and which method is used to evaluate results.',
        field: 'records',
      },
      {
        key: 'planlanan',
        depth: 2,
        tr: 'Planlanan Testler',
        en: 'Planned Tests',
        helpTr:
          'Her test grubunun doğrulama amacını ve kapsamını verin. Ayrıntılı adımlar için test açıklama dokümanına atıf yapın.',
        helpEn:
          'Give the verification objective and scope of each group. Refer to the test description for detailed steps.',
        action: 'tests',
      },
      {
        key: 'ogeler',
        depth: 3,
        tr: 'Test Edilecek Elemanlar',
        en: 'Items to be Tested',
        helpTr:
          'Test edilecek yazılımı, alt sistemi veya sistemi kodu ve sürümüyle tanımlayın. Her birine uygulanacak testleri belirtin.',
        helpEn:
          'Identify each software item, subsystem or system by code and version and specify its applicable tests.',
        action: 'components',
        auto: 'components',
      },
      {
        key: 'testKodlari',
        depth: 4,
        tr: 'Testlerin Projeye Özgü Tanımlayıcıları',
        en: 'Project-Unique Test Identifiers',
        helpTr:
          'Her test koduna yöntem, ilgili gereksinimler, önkoşullar, özel veri veya süre ihtiyacı ve emniyet önlemlerini ekleyin.',
        helpEn:
          'For each test ID, give the method, requirements covered, preconditions, special data or duration needs and safety precautions.',
        action: 'tests',
        auto: 'tests',
      },
      {
        key: 'schedule',
        depth: 1,
        tr: 'Test Takvimi',
        en: 'Test Schedules',
        helpTr:
          'Her tesiste kurulum, veri hazırlığı, eğitim, icra, tekrar testleri ve rapor onayı için tarih ve bağımlılıkları sıralayın.',
        helpEn:
          'Schedule setup, data preparation, training, execution, retests and report approval by site, including dependencies.',
        field: 'schedule',
      },
      {
        key: 'izlenebilirlik',
        depth: 1,
        tr: 'Gereksinimlerin İzlenebilirliği',
        en: 'Requirements Traceability',
        helpTr:
          'Her testin doğruladığı gereksinimleri ve her gereksinimi karşılayan testleri inceleyin. Bağlantısız maddeleri açıklayın.',
        helpEn: 'Review coverage from tests to requirements and back. Explain any items without links.',
        action: 'links',
        auto: 'traces',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr:
          'Test planını etkileyen riskleri, kabul varsayımlarını ve özel durumlarda devam kararının nasıl verileceğini açıklayın.',
        helpEn:
          'Explain planning risks, acceptance assumptions and how the team decides whether to proceed in exceptional cases.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Test seviyelerinin, sınıflarının, ortamların ve araçların kısa adlarını alfabetik olarak açın.',
        helpEn: 'Expand abbreviations for test levels, classes, environments and tools in alphabetical order.',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Saha yerleşimleri, kaynak listeleri ve ayrıntılı takvimleri ek harfiyle listeleyip ilgili bölümden atıf yapın.',
        helpEn:
          'List site layouts, resource lists and detailed schedules by appendix letter and cite them from the relevant sections.',
        action: 'references',
      },
    ],
  },
  tdk14b: {
    content: 'structured',
    sections: [
      {
        key: 'genel',
        depth: 1,
        tr: 'Genel',
        en: 'General',
        helpTr:
          'Planın hangi teslimat ve kabul aşamalarında kullanılacağını ve hangi sistem konfigürasyonunu kapsadığını belirtin.',
        helpEn:
          'State the delivery and acceptance stages where this plan applies and identify the system configuration covered.',
      },
      {
        key: 'amac',
        depth: 2,
        tr: 'Amaç',
        en: 'Purpose',
        helpTr: 'Testlerle hangi ürünün hangi sözleşme veya kabul koşullarına uygunluğunun gösterileceğini açıklayın.',
        helpEn:
          'Identify the product under test and the contractual or acceptance conditions the tests will demonstrate.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr: 'Test edilecek sistemi, alt sistemlerini, çalışma ortamını ve test sınırındaki dış birimleri tanıtın.',
        helpEn:
          'Introduce the system under test, its subsystems, operating environment and external entities at the test boundary.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Plan, doğrulama matrisi ve faaliyet tablosunun birlikte nasıl okunacağını ve dağıtım kısıtlarını belirtin.',
        helpEn:
          'Explain how to use the plan, verification matrix and activity table together and note distribution restrictions.',
      },
      {
        key: 'referanslar',
        depth: 2,
        tr: 'İlgili Dokümanlar',
        en: 'Related Documents',
        helpTr:
          'Proje dokümanlarını ve uygulanacak standartları alfabetik sıralayın. Geçerli revizyonları ve ilgili maddeleri belirtin.',
        helpEn:
          'List project documents and applicable standards alphabetically, identifying the governing revisions and clauses.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'plan',
        depth: 1,
        tr: 'Test Planı',
        en: 'Test Plan',
        helpTr:
          'Teslimat öncesi hangi test aşamalarının tamamlanması gerektiğini ve aralarındaki bağımlılıkları özetleyin.',
        helpEn: 'Summarize the stages of testing required before delivery and how they depend on one another.',
      },
      {
        key: 'seviyeler',
        depth: 2,
        tr: 'Test Seviyeleri',
        en: 'Test Levels',
        helpTr:
          'Bileşen, alt sistem ve sistem testlerinin her birinde hangi bütünleşme düzeyinin ve amacın esas alındığını açıklayın.',
        helpEn:
          'Explain the integration state and objective for each applicable component, subsystem and system test level.',
      },
      {
        key: 'levels',
        depth: 3,
        tr: 'Test Grupları ve Seviyeleri',
        en: 'Test Groups and Levels',
        helpTr: 'Her grubun kodunu, seviyesini, sınıfını ve kapsamını yazın. Eklerde aynı tanımlayıcıları kullanın.',
        helpEn: 'Give each group’s code, level, class and scope. Use the same identifiers in the appendices.',
        field: 'levels',
      },
      {
        key: 'planlanan',
        depth: 4,
        tr: 'Planlanan Testler',
        en: 'Planned Tests',
        helpTr:
          'Test kodu, amaç, yöntem, önkoşullar ve gerekli onayları belirtin. Çevre veya uyumluluk testlerinde standart maddesini ekleyin.',
        helpEn:
          'Give the test ID, objective, method, preconditions and approvals. Cite the applicable clause for environmental or compatibility tests.',
        action: 'tests',
        auto: 'tests',
      },
      {
        key: 'ortam',
        depth: 2,
        tr: 'Test Ortamı ve Kaynaklar',
        en: 'Test Environment and Resources',
        helpTr:
          'Her test grubu için tesis, ekipman, personel ve zaman ihtiyacını birlikte planlayın. Paylaşılan kaynakları işaretleyin.',
        helpEn: 'Plan facility, equipment, staffing and time needs for each test group. Identify shared resources.',
      },
      {
        key: 'site',
        depth: 3,
        tr: 'Test Yeri',
        en: 'Test Site',
        helpTr:
          'Test kodlarını tesis veya laboratuvarlarla eşleştirin. Gerekli saha koşullarını ve tesis onaylarını belirtin.',
        helpEn: 'Map test IDs to facilities or laboratories. State required site conditions and facility approvals.',
        field: 'site',
      },
      {
        key: 'software',
        depth: 3,
        tr: 'Yazılım Elemanları',
        en: 'Software Items',
        helpTr: 'Uyarım, veri toplama ve analiz yazılımlarını sürüm, kullanım amacı ve doğrulama durumuyla listeleyin.',
        helpEn: 'List stimulus, acquisition and analysis software by version, purpose and verification status.',
        action: 'versions',
        field: 'software',
      },
      {
        key: 'hardware',
        depth: 3,
        tr: 'Donanım Elemanları',
        en: 'Hardware Items',
        helpTr:
          'Ölçüm cihazları ve düzenekler için model, adet, çalışma aralığı, doğruluk ve kalibrasyon tarihlerini verin.',
        helpEn: 'Specify model, quantity, range, accuracy and calibration dates for instruments and fixtures.',
        field: 'hardware',
      },
      {
        key: 'materials',
        depth: 3,
        tr: 'Diğer Materyaller',
        en: 'Other Materials',
        helpTr: 'Çizim, kılavuz, kablo takımı ve sarf malzemelerini ihtiyaç duyulan testlerle eşleştirin.',
        helpEn: 'Match drawings, manuals, cable sets and consumables to the tests that require them.',
        field: 'materials',
      },
      {
        key: 'schedule',
        depth: 3,
        tr: 'Test Takvimi',
        en: 'Test Schedule',
        helpTr:
          'Deneme işletimi, hazırlık gözden geçirmesi, test, tekrar ve raporlama tarihlerini proje takvimiyle ilişkilendirin.',
        helpEn:
          'Align trial operation, readiness review, testing, retesting and reporting dates with the project schedule.',
        field: 'schedule',
      },
      {
        key: 'team',
        depth: 3,
        tr: 'Personel ve Organizasyon',
        en: 'Personnel and Organization',
        helpTr:
          'Her seviyede icra, gözlem, kayıt, denetim ve raporlama görevlerini kuruluş ve sorumlu rolle eşleştirin.',
        helpEn:
          'Assign execution, observation, recording, oversight and reporting to organizations and roles at each level.',
        field: 'team',
      },
      {
        key: 'training',
        depth: 3,
        tr: 'Test Eğitimi',
        en: 'Test Training',
        helpTr: 'Hangi ekibin hangi donanım veya prosedür için ne zaman, nerede ve nasıl eğitim alacağını belirtin.',
        helpEn:
          'Specify who needs equipment or procedure training, when and where it takes place and how it is delivered.',
        field: 'training',
      },
      {
        key: 'risks',
        depth: 2,
        tr: 'Testler Kapsamında Karşılaşılabilecek Riskler',
        en: 'Testing Risks',
        helpTr:
          'Kritik ekipman eksikliği, saha gecikmesi veya kaynak çakışması için olası etkiyi, önlemi ve sorumluyu yazın.',
        helpEn:
          'For missing equipment, site delays or resource conflicts, give the likely impact, mitigation and owner.',
        field: 'risks',
      },
      {
        key: 'izlenebilirlik',
        depth: 2,
        tr: 'İzlenebilirlik',
        en: 'Traceability',
        helpTr:
          'Her teslimat gereksinimini doğrulama yöntemi ve ilgili test koduyla eşleştirin. Ek A’daki iki yönlü izleri gözden geçirin.',
        helpEn:
          'Map each delivery requirement to a verification method and applicable test ID. Review both directions in Appendix A.',
        action: 'links',
      },
      {
        key: 'yaklasim',
        depth: 2,
        tr: 'Test Yaklaşımı ve Değerlendirme',
        en: 'Test Approach and Evaluation',
        helpTr:
          'Hangi kanıtların kabul kararında kullanılacağını ve sonuçların kim tarafından değerlendirileceğini belirleyin.',
        helpEn: 'Specify the evidence used for acceptance and who evaluates the results.',
      },
      {
        key: 'metodoloji',
        depth: 3,
        tr: 'Metodoloji Yaklaşımı',
        en: 'Methodology',
        helpTr:
          'Analiz, gösterim, muayene, test veya uygunluk belgesi seçiminizi gerekçelendirin. Sözleşmeye özgü yöntemleri tanımlayın.',
        helpEn:
          'Justify the choice of analysis, demonstration, inspection, test or certificate of conformity. Define any contract-specific methods.',
      },
      {
        key: 'records',
        depth: 3,
        tr: 'Kayıt',
        en: 'Recording',
        helpTr:
          'Günlükleri, ölçümleri ve prosedür üzerindeki düzeltmeleri kimin kaydedeceğini, onaylayacağını ve saklayacağını yazın.',
        helpEn: 'Identify who records, approves and retains daily logs, measurements and corrections to procedures.',
        field: 'records',
      },
      {
        key: 'conditions',
        depth: 3,
        tr: 'Sınırlar',
        en: 'Limitations',
        helpTr: 'Ortam, arayüz, personel veya ölçüm düzeni kısıtlarının hangi sonuçları etkileyebileceğini açıklayın.',
        helpEn:
          'Explain which results may be affected by limits on the environment, interfaces, staffing or measurement setup.',
        field: 'conditions',
      },
      {
        key: 'criteria',
        depth: 3,
        tr: 'Değerlendirme Kriterleri',
        en: 'Evaluation Criteria',
        helpTr:
          'Önkoşulların geçerliliğini, adım toleranslarını ve ölçüm veya gözlemlerden genel sonuca nasıl ulaşılacağını tanımlayın.',
        helpEn:
          'Define valid preconditions, step tolerances and how observations or measurements determine the overall result.',
        field: 'criteria',
      },
      {
        key: 'exceptions',
        depth: 3,
        tr: 'Uygunsuzluk Durumları',
        en: 'Nonconformities',
        helpTr:
          'Beklenen sonuç gözlenmezse bulgunun nasıl açılacağını, kimin durdurma veya devam kararı vereceğini ve tekrar koşullarını yazın.',
        helpEn:
          'If the expected result is absent, specify how to log a finding, who may stop or continue the test and when to retest.',
        field: 'exceptions',
      },
      {
        key: 'sozluk',
        depth: 1,
        tr: 'Kısaltmalar ve Tanımlar',
        en: 'Abbreviations and Definitions',
        helpTr: 'Plan ve ekler arasında tutarlı kullanılması gereken yöntem kodlarını ve kabul terimlerini belirleyin.',
        helpEn: 'Identify method codes and acceptance terms that need consistent usage across the plan and appendices.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Matristeki doğrulama yöntemi kısaltmalarını ve test grubu kodlarını açık adlarıyla verin.',
        helpEn: 'Expand verification method abbreviations and test group codes used in the matrix.',
      },
      {
        key: 'tanimlar',
        depth: 2,
        tr: 'Tanımlar',
        en: 'Definitions',
        helpTr: 'Her doğrulama yöntemini ve geçerli, başarısız veya tekrarlanacak test ölçütlerini tanımlayın.',
        helpEn: 'Define each verification method and the criteria for a valid, failed or repeat test.',
      },
      {
        key: 'ekler',
        depth: 1,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Ek A’daki gereksinim doğrulama matrisini ve Ek B’deki test faaliyet tablosunu karşılaştırın. Kod, sorumlu, yer ve tarih farklarını giderin.',
        helpEn:
          'Compare the verification matrix in Appendix A with the test activity table in Appendix B. Reconcile IDs, responsibilities, locations and dates.',
        action: 'links',
        auto: 'traces',
      },
    ],
  },
  tdk15: {
    content: 'requirement',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr: 'Kabulü bu gereksinimlere göre yapılacak sistemi ve alt sistem sınırlarını belirtin.',
        helpEn: 'Define the system to be accepted against these requirements and the boundaries of its subsystems.',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr: 'Sistemin resmi adını, numarasını, kısaltmasını, sürümünü ve yayın bilgilerini kaydedin.',
        helpEn: 'Record the system’s official name, number, abbreviation, version and release details.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'Sistemin amacını, yapısını ve geçmişini özetleyin. Kullanıcıları, işletim yerlerini ve destek kuruluşlarını belirtin.',
        helpEn:
          'Outline the system’s purpose, structure and history. Identify users, operating sites and support organizations.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Gereksinimlerin nasıl düzenlendiğini, doğrulama bilgilerinin yerini ve kullanım ile gizlilik koşullarını açıklayın.',
        helpEn:
          'Explain how requirements are organized, where to find verification information and what restrictions apply to use and disclosure.',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Reference Documents',
        helpTr:
          'Kaynak şartnameleri, arayüz belgelerini ve standartları numara, başlık, revizyon ve tarihle listeleyin.',
        helpEn: 'List source specifications, interface documents and standards by number, title, revision and date.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'gereksinimler',
        depth: 1,
        tr: 'Gereksinimler',
        en: 'Requirements',
        helpTr:
          'Her kabul koşulunu benzersiz kodlu, tek başına doğrulanabilir bir maddeye dönüştürün. Uygulama koşulunu ve başarı ölçütünü yazın.',
        helpEn:
          'Give each acceptance condition a unique ID and a separately verifiable statement. Include its operating conditions and success criterion.',
      },
      {
        key: 'modlar',
        depth: 2,
        tr: 'Gerekli Sistem Durumları ve Modları',
        en: 'Required States and Modes',
        helpTr:
          'Başlangıç durumunu, geçişleri tetikleyen olayları ve her modda geçerli gereksinimleri bir durum şeması veya tabloda gösterin.',
        helpEn:
          'Use a state diagram or table to show the initial state, transition triggers and requirements applicable in each mode.',
        action: 'diagram',
      },
      {
        key: 'yetenekler',
        depth: 2,
        tr: 'Sistem Yetenek Gereksinimleri',
        en: 'System Capability Requirements',
        helpTr:
          'Her yeteneği kendi adı altında toplayın. Girdiyi, sistemin tepkisini, beklenen çıktıyı, süreyi ve hatalı girdi davranışını belirtin.',
        helpEn:
          'Group requirements by named capability. Specify the input, system response, expected output, timing and handling of invalid inputs.',
        auto: 'retired',
      },
      {
        key: 'disArayuzler',
        depth: 2,
        tr: 'Sistem Dış Arayüz Gereksinimleri',
        en: 'System External Interface Requirements',
        helpTr:
          'Her dış arayüz için projeye özgü kod, taraflar, veri biçimi, birim, aktarım sıklığı ve protokol gereksinimlerini yazın.',
        helpEn:
          'Give each external interface a project ID and specify its parties, data format, units, transfer frequency and protocol.',
      },
      {
        key: 'diyagramlar',
        depth: 3,
        tr: 'Dış Arayüz Tanımları ve Şemaları',
        en: 'Interface Identification and Diagrams',
        helpTr:
          'Şemada sistem sınırını, dış uçları ve veri yönlerini kodlarıyla gösterin. Ayrıntılı arayüz şartnamesinin sürümünü belirtin.',
        helpEn:
          'Show the system boundary, external endpoints and flow directions with their IDs. Cite the detailed interface specification revision.',
        action: 'diagram',
      },
      {
        key: 'icArayuzler',
        depth: 2,
        tr: 'Sistem İç Arayüz Gereksinimleri',
        en: 'System Internal Interface Requirements',
        helpTr:
          'Alt sistemler arasındaki zorunlu alışverişleri, zamanlamayı ve hata tepkilerini belirtin. Tasarıma bırakılan kararları ayırın.',
        helpEn:
          'Specify mandatory exchanges, timing and error responses between subsystems. Identify decisions deferred to design.',
      },
      {
        key: 'veri',
        depth: 2,
        tr: 'Sistem İç Veri Gereksinimleri',
        en: 'System Internal Data Requirements',
        helpTr:
          'Saklanan her veri grubu için yapıyı, kapasiteyi, bütünlük kurallarını, saklama süresini ve kurtarma ihtiyacını tanımlayın.',
        helpEn:
          'For each stored dataset, define structure, capacity, integrity rules, retention time and recovery needs.',
      },
      {
        key: 'uyarlama',
        depth: 2,
        tr: 'Uyarlama Gereksinimleri',
        en: 'Adaptation Requirements',
        helpTr:
          'Kurulum yerine bağlı değerleri ve işletim parametrelerini yazın. Kimlerin hangi aralıkta değişiklik yapabileceğini belirtin.',
        helpEn:
          'List site-dependent values and operating parameters. Specify who may adjust them and within what ranges.',
      },
      {
        key: 'emniyet',
        depth: 2,
        tr: 'Emniyet Gereksinimleri',
        en: 'Safety Requirements',
        helpTr:
          'Kişi, mal veya çevreye zarar verebilecek her tehlike için önleyici davranışı, güvenli durumu ve tepki süresini tanımlayın.',
        helpEn:
          'For each hazard to people, property or the environment, define preventive behavior, the safe state and response time.',
        action: 'links',
      },
      {
        key: 'guvenlik',
        depth: 2,
        tr: 'Güvenlik ve Gizlilik Gereksinimleri',
        en: 'Security and Privacy Requirements',
        helpTr:
          'Korunacak bilgi ve işlevleri sınıflandırın. Rol bazında erişim, paylaşım, kayıt ve saklama sınırlarını belirtin.',
        helpEn:
          'Classify protected information and functions. Specify access, sharing, logging and retention limits by role.',
      },
      {
        key: 'cevre',
        depth: 2,
        tr: 'Sistem Çevre Gereksinimleri',
        en: 'System Environment Requirements',
        helpTr:
          'Çalışma, depolama ve taşıma için sıcaklık, nem, titreşim veya elektromanyetik koşulları birim ve süreleriyle ayırın.',
        helpEn:
          'Distinguish operating, storage and transit limits for temperature, humidity, vibration or electromagnetic exposure. Give units and durations.',
      },
      {
        key: 'kaynaklar',
        depth: 2,
        tr: 'Bilgisayar Kaynak Gereksinimleri',
        en: 'Computer Resource Requirements',
        helpTr:
          'İşlem, depolama ve iletişim ihtiyaçlarını hangi sistem yükü ve eşzamanlı kullanım senaryosuna göre belirlediğinizi açıklayın.',
        helpEn:
          'State the system load and concurrency scenario used to size processing, storage and communications resources.',
      },
      {
        key: 'donanim',
        depth: 3,
        tr: 'Bilgisayar Donanım Gereksinimleri',
        en: 'Computer Hardware Requirements',
        helpTr:
          'Zorunlu işlemci, bellek, depolama ve giriş çıkış birimleri için asgari kapasite ve uyumluluk koşullarını yazın.',
        helpEn:
          'Specify minimum capacities and compatibility requirements for processors, memory, storage and input/output devices.',
        action: 'components',
      },
      {
        key: 'kullanim',
        depth: 3,
        tr: 'Bilgisayar Donanımı Kaynak Kullanım Gereksinimleri',
        en: 'Computer Hardware Resource Utilization Requirements',
        helpTr:
          'En yüksek yükte işlemci, bellek ve hat kullanım sınırlarını, ölçüm aralığını ve ayrılacak yedek kapasiteyi belirtin.',
        helpEn:
          'Give CPU, memory and link utilization limits at peak load, the measurement window and required spare capacity.',
      },
      {
        key: 'yazilim',
        depth: 3,
        tr: 'Bilgisayar Yazılım Gereksinimleri',
        en: 'Computer Software Requirements',
        helpTr:
          'İşletim sistemi, veri tabanı ve destek araçlarının zorunlu sürümlerini ve birlikte çalışma koşullarını listeleyin.',
        helpEn:
          'List required versions of operating systems, databases and support tools and their interoperability conditions.',
        action: 'versions',
      },
      {
        key: 'iletisim',
        depth: 3,
        tr: 'Bilgisayar İletişim Gereksinimleri',
        en: 'Computer Communications Requirements',
        helpTr:
          'Her bağlantı için ortamı, aktarım hızını, izin verilen gecikmeyi ve bağlantı kesilince beklenen davranışı tanımlayın.',
        helpEn:
          'For each link, define the medium, transfer rate, permitted latency and expected behavior after loss of connectivity.',
      },
      {
        key: 'kalite',
        depth: 2,
        tr: 'Sistem Kalite Faktörleri',
        en: 'System Quality Factors',
        helpTr:
          'Kullanılabilirlik, güvenilirlik veya bakım kolaylığı hedeflerini ölçü, çalışma koşulu ve gözlem süresiyle ifade edin.',
        helpEn:
          'Express availability, reliability or maintainability targets with a metric, operating conditions and observation period.',
      },
      {
        key: 'kisitlar',
        depth: 2,
        tr: 'Tasarım ve Yapılandırma Kısıtları',
        en: 'Design and Construction Constraints',
        helpTr:
          'Boyut, ağırlık, malzeme, standart veya mevcut altyapıdan gelen zorunlu sınırları dayanaklarıyla yazın.',
        helpEn:
          'Document mandatory limits on dimensions, weight, materials, standards or compatibility with existing infrastructure and cite their sources.',
        action: 'references',
      },
      {
        key: 'personel',
        depth: 2,
        tr: 'Personel İle İlgili Gereksinimler',
        en: 'Personnel-Related Requirements',
        helpTr:
          'İşletme ve bakım için vardiya başına kişi sayısı, rol, yetkinlik ve erişilebilirlik ihtiyaçlarını verin.',
        helpEn: 'Specify staffing per shift, roles, skills and accessibility needs for operations and maintenance.',
      },
      {
        key: 'egitim',
        depth: 2,
        tr: 'Eğitim İle İlgili Gereksinimler',
        en: 'Training-Related Requirements',
        helpTr:
          'Operatör, bakım personeli ve eğitmenler için kazanılacak becerileri, eğitim araçlarını ve yeterlik ölçütlerini ayrı ayrı yazın.',
        helpEn:
          'Distinguish skills, training aids and proficiency criteria for operators, maintainers and instructors.',
      },
      {
        key: 'mevzuat',
        depth: 2,
        tr: 'Yasal ve Mevzuatla İlgili Gereksinimler',
        en: 'Legal and Legislative Requirements',
        helpTr:
          'Uygulanacak düzenlemenin madde ve sürümünü, sisteme getirdiği yükümlülüğü ve uygunluk kanıtını belirtin.',
        helpEn:
          'Cite the applicable provision and revision, the obligation it imposes on the system and the evidence of compliance.',
        action: 'references',
      },
      {
        key: 'lojistik',
        depth: 2,
        tr: 'Lojistik Destek İle İlgili Gereksinimler',
        en: 'Logistics-Related Requirements',
        helpTr:
          'Bakım seviyelerini, yedek parça temin süresini, destek ekipmanını ve saha desteğinin sınırlarını tanımlayın.',
        helpEn: 'Define maintenance levels, spare part lead times, support equipment and the extent of field support.',
      },
      {
        key: 'diger',
        depth: 2,
        tr: 'Diğer Gereksinimler',
        en: 'Other Requirements',
        helpTr: 'Önceki gruplara girmeyen çizim, kılavuz veya ek teslimat isteklerini kaynak ve kabul ölçütüyle yazın.',
        helpEn:
          'State requirements for drawings, manuals or other deliverables outside the preceding groups, including source and acceptance criterion.',
      },
      {
        key: 'paketleme',
        depth: 2,
        tr: 'Paketleme Gereksinimleri',
        en: 'Packaging Requirements',
        helpTr: 'Sistemin ve ayrı teslim edilen parçaların ambalaj, koruma, etiket ve taşıma koşullarını belirtin.',
        helpEn:
          'Specify packaging, protection, labeling and shipping conditions for the system and separately delivered parts.',
      },
      {
        key: 'oncelik',
        depth: 2,
        tr: 'Gereksinimlerin Öncelikleri ve Kritikliği',
        en: 'Precedence and Criticality of Requirements',
        helpTr:
          'Öncelik sırasını ve karşılanmama etkisini ayrı değerlendirin. Çelişen maddelerde hangi kuralın belirleyici olduğunu yazın.',
        helpEn:
          'Distinguish precedence from the impact of noncompliance. State which rule governs conflicting requirements.',
      },
      {
        key: 'yontemler',
        depth: 1,
        tr: 'Vasıflandırma Yöntemleri',
        en: 'Qualification Provisions',
        helpTr:
          'Her maddeye doğrulama yöntemi atayın. Gerekli testleri bağlayın ve özel yöntemlerde kabul kanıtını açıklayın.',
        helpEn:
          'Assign a verification method to each requirement. Link applicable tests and describe the evidence needed for special methods.',
        action: 'tests',
        auto: 'requirements',
      },
      {
        key: 'izlenebilirlik',
        depth: 1,
        tr: 'Gereksinimlerin İzlenebilirliği',
        en: 'Requirements Traceability',
        helpTr:
          'Üst isterlerden sistem maddelerine ve alt gereksinimlere giden izleri iki yönde inceleyin. Kaynağı olmayan türetilmiş maddeleri gerekçelendirin.',
        helpEn:
          'Review links in both directions between source, system and lower-level requirements. Justify derived requirements without a parent.',
        action: 'links',
        auto: 'requirements',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr: 'Gereksinimlerin yorumunu etkileyen varsayımları, ölçüm kurallarını ve özel terimleri açıklayın.',
        helpEn:
          'Explain assumptions, measurement conventions and special terms that affect interpretation of the requirements.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Sistem adları, modlar ve doğrulama yöntemleri için kullanılan kısaltmaları alfabetik sıralayın.',
        helpEn:
          'List abbreviations for system names, modes and verification methods alphabetically with their meanings.',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Durum tabloları, arayüz şemaları ve ayrıntılı ölçüm profillerini harfle adlandırın. İlgili maddelerden atıf yapın.',
        helpEn:
          'Assign letters to state tables, interface diagrams and detailed measurement profiles. Cite them from the relevant requirements.',
        action: 'references',
      },
    ],
  },
  tdk16: {
    content: 'structured',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr:
          'Mimarisi açıklanacak sistemi veya alt sistemi sınırlandırın. Hangi tasarım seviyeleri başka dokümanlarda ele alınıyor?',
        helpEn: 'Define the system or subsystem boundary. Which levels of design are covered in separate documents?',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr: 'Sistemin tam adını, tanımlayıcı numarasını, kısaltmasını, sürümünü ve yayın numarasını verin.',
        helpEn: 'Give the full system name, identifier, abbreviation, version and release number.',
        action: 'cover',
        field: 'kimlik',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'Sistemin amacını, yapısını ve gelişimini özetleyin. Kullanım yerlerini, kullanıcıları ve bakım sorumlularını tanıtın.',
        helpEn:
          'Summarize the purpose, structure and history of the system. Identify operating sites, users and support organizations.',
        field: 'sistem',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Hangi tasarım kararlarını ve mimari görünümleri sunduğunuzu, dokümanın kullanım ve gizlilik koşullarını açıklayın.',
        helpEn:
          'Describe the decisions and architectural views covered here and any restrictions on use or disclosure.',
        field: 'ozet',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Reference Documents',
        helpTr:
          'Dayanak gereksinim, arayüz ve tasarım dokümanlarının numarasını, başlığını, revizyonunu ve tarihini kaydedin.',
        helpEn: 'Record the number, title, revision and date of each requirements, interface or design document used.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'kararlar',
        depth: 1,
        tr: 'Sistem Seviyesi Tasarım Kararları',
        en: 'System-Wide Design Decisions',
        helpTr:
          'Her kararı ilgili gereksinim ve gerekçeyle eşleştirin. Moda bağlı davranışı ve emniyet, güvenlik veya gizlilik açısından kritik seçimleri ayırın.',
        helpEn:
          'Tie each decision to a driving requirement and rationale. Distinguish mode-dependent behavior and decisions critical to safety, security or privacy.',
        action: 'links',
        field: 'kararlar',
      },
      {
        key: 'mimari',
        depth: 1,
        tr: 'Sistem Mimari Tasarımı',
        en: 'System Architectural Design',
        helpTr:
          'Mimari çizimde sistem sınırını, bileşenleri ve dış birimleri gösterin. Çizimdeki kodları bileşen listesiyle eşleştirin.',
        helpEn:
          'Show the system boundary, components and external entities in an architectural diagram. Match its identifiers to the component list.',
        action: 'diagram',
      },
      {
        key: 'bilesenler',
        depth: 2,
        tr: 'Sistem Bileşenleri',
        en: 'System Components',
        helpTr:
          'Kod, sürüm ve hiyerarşiyi gözden geçirin. Her bileşenin görevini, geliştirme türünü ve elle yapılan işlemleri açıklayın. Kaynak paylarını ve şartname ağacını belirtin.',
        helpEn:
          'Review codes, versions and hierarchy. Describe responsibilities, development or reuse and manual operations. Include resource allocations and the specification tree.',
        action: 'components',
        field: 'gorevler',
        auto: 'components',
      },
      {
        key: 'senaryolar',
        depth: 2,
        tr: 'Sistem İşleyiş Senaryoları',
        en: 'Concept of Execution',
        helpTr:
          'Başlatma, normal çalışma ve hata kurtarma senaryolarında tetikleyiciyi, işlem sırasını, veri ve kontrol akışını gösterin.',
        helpEn:
          'For startup, normal operation and recovery, show the trigger, sequence of operations, data transfers and control flow.',
        action: 'diagram',
        field: 'senaryolar',
      },
      {
        key: 'arayuzler',
        depth: 2,
        tr: 'Arayüz Tasarımı',
        en: 'Interface Design',
        helpTr: 'İç ve dış arayüzler için verilen tasarım kararlarını, sorumlu tarafları ve ortak kuralları açıklayın.',
        helpEn:
          'Explain design decisions, responsible parties and shared conventions for internal and external interfaces.',
        field: 'arayuzler',
      },
      {
        key: 'diyagramlar',
        depth: 3,
        tr: 'Arayüz Tanımlama ve Diyagramlar',
        en: 'Interface Identification and Diagrams',
        helpTr:
          'Her arayüzün kodunu, iki ucunu ve aktarım yönünü diyagramda gösterin. Metinde ilgili şekle atıf yapın.',
        helpEn:
          'Label each interface, both endpoints and the direction of transfer on the diagram. Cite the figure in the text.',
        action: 'diagram',
        field: 'diyagramlar',
      },
      {
        key: 'protokoller',
        depth: 3,
        tr: 'Projeye Özel Arayüz Tanımlayıcısı',
        en: 'Project-Unique Identifier of Interface',
        helpTr:
          'Arayüz kodu altında veri biçimini, birimleri, protokolü, zamanlamayı ve hata davranışını belirtin veya sürümlü tasarım kaynağını gösterin.',
        helpEn:
          'Under each interface ID, specify data formats, units, protocol, timing and error handling or cite the applicable design revision.',
        action: 'references',
        field: 'protokoller',
      },
      {
        key: 'izlenebilirlik',
        depth: 1,
        tr: 'Gereksinimlerin İzlenebilirliği',
        en: 'Requirements Traceability',
        helpTr:
          'Bileşenlerden tahsis edilen gereksinimlere ve geri yöndeki bağlantıları inceleyin. Tahsis edilmemiş maddeleri ve işaretli bağlantıları açıklayın.',
        helpEn:
          'Review allocations from components to requirements and back. Explain unallocated requirements and links flagged for review.',
        action: 'links',
        auto: 'requirements',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr:
          'Mimariyi yorumlamak için gerekli varsayımları, gösterim kurallarını ve önceki tasarımdan devralınan kararları açıklayın.',
        helpEn: 'Explain assumptions, notation and inherited decisions needed to interpret the architecture.',
        field: 'notlar',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Metinde ve mimari diyagramlarda geçen kısaltmaları alfabetik sırayla açın.',
        helpEn: 'Expand abbreviations used in the text and architecture diagrams in alphabetical order.',
        field: 'kisaltmalar',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Büyük şema ve ayrıntılı çizimleri ek harfi, başlık ve doküman numarasıyla listeleyin. İlgili tasarım bölümünden atıf yapın.',
        helpEn:
          'List large diagrams and detailed drawings by appendix letter, title and document number. Cite them from the relevant design section.',
        action: 'references',
        field: 'ekler',
      },
    ],
  },
  tdk19: {
    content: 'requirement',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr:
          'Gereksinimleri tanımlanan yazılım konfigürasyon elemanlarını ve bunların sistem içindeki sınırlarını belirtin.',
        helpEn:
          'Identify the software configuration items covered by the requirements and their boundaries within the system.',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr: 'Sistemin ve her konfigürasyon elemanının tam adını, kodunu, kısaltmasını ve geçerli sürümünü verin.',
        helpEn:
          'Give the full name, ID, abbreviation and applicable version of the system and each configuration item.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'KE’nin sistemdeki görevini, birlikte çalıştığı birimleri, kullanıcılarını, kullanım yerlerini ve destek ekibini tanıtın.',
        helpEn: 'Describe the CSCI’s role in the system, cooperating units, users, operating sites and support team.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Bu belirtimin hangi işlevleri kapsadığını, gereksinimlerin nasıl bulunduğunu ve bilgi paylaşım kısıtlarını açıklayın.',
        helpEn:
          'Explain which functions this specification covers, how to find individual requirements and what disclosure restrictions apply.',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Referenced Documents',
        helpTr: 'Üst gereksinim, arayüz ve tasarım belgelerini numara, ad, revizyon ve tarihle belirtin.',
        helpEn:
          'Identify the higher-level specifications, interface documents and design records by number, title, revision and date.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'gereksinimler',
        depth: 1,
        tr: 'Gereksinimler',
        en: 'Requirements',
        helpTr:
          'Kodun proje, KE, grup ve sıra bölümlerini ve varsa istisnaları açıklayın. Her maddeyi doğru KE ile ilişkilendirin.',
        helpEn:
          'Explain the project, item, group and sequence parts of each ID and any exceptions. Associate every requirement with the correct CSCI.',
        action: 'components',
        field: 'numbering',
        auto: 'components',
      },
      {
        key: 'modlar',
        depth: 2,
        tr: 'Gerekli Durum ve Modlar',
        en: 'Required States and Modes',
        helpTr: 'KE’nin durumlarını, mod geçiş koşullarını ve her modda geçerli gereksinim kodlarını gösterin.',
        helpEn: 'Show CSCI states, conditions for mode transitions and requirement IDs applicable in each mode.',
        action: 'diagram',
        field: 'modes',
      },
      {
        key: 'yetenekler',
        depth: 2,
        tr: 'Konfigürasyon Elemanı Yetenek Gereksinimleri',
        en: 'CSCI Capability Requirements',
        helpTr:
          'İşlevleri kullanıcıya veya diğer birimlere sundukları yeteneklere göre gruplayın. Alt yeteneklerin sınırlarını belirleyin.',
        helpEn:
          'Group functions by the capabilities they provide to users or other items. Define the scope of each subordinate capability.',
      },
      {
        key: 'yetenek',
        depth: 3,
        tr: 'KE Yetenekleri',
        en: 'CSCI Capabilities',
        helpTr:
          'Her yetenek için çalışma koşulunu, girdiyi, beklenen tepkiyi, süre sınırını ve geçersiz girdide yapılacak işlemi belirtin.',
        helpEn:
          'For each capability, specify operating conditions, input, expected response, time limit and handling of invalid input.',
        field: 'capabilities',
      },
      {
        key: 'disArayuzler',
        depth: 2,
        tr: 'KE Dış Arayüz Gereksinimleri',
        en: 'CSCI External Interface Requirements',
        helpTr:
          'KE sınırını geçen kullanıcı, donanım ve yazılım etkileşimlerini belirleyin. Hangi arayüz şartnamelerinin geçerli olduğunu yazın.',
        helpEn:
          'Identify user, hardware and software interactions crossing the CSCI boundary. State which interface specifications apply.',
      },
      {
        key: 'diyagramlar',
        depth: 3,
        tr: 'Dış Arayüz Tanımları ve Şemaları',
        en: 'Interface Identification and Diagrams',
        helpTr: 'Şemada her dış arayüzün kodunu, gönderen ve alan uçları, yönü ve ilgili çizim numarasını gösterin.',
        helpEn:
          'Show each external interface ID, sending and receiving endpoints, direction and drawing reference on the diagram.',
        action: 'diagram',
        field: 'interfaces',
      },
      {
        key: 'sozluk',
        depth: 3,
        tr: 'Projeye Özel Arayüz Tanımlayıcıları',
        en: 'Project-Unique Interface Identifiers',
        helpTr:
          'Her arayüz kodu için veri alanlarını tür, uzunluk, birim ve değer aralığıyla tanımlayın. Protokolü, sıralamayı ve hata yanıtını ekleyin.',
        helpEn:
          'For each interface ID, define field types, lengths, units and ranges. Include protocol, sequencing and error responses.',
        action: 'references',
        field: 'dictionary',
      },
      {
        key: 'icArayuzler',
        depth: 2,
        tr: 'KE İç Arayüz Gereksinimleri',
        en: 'CSCI Internal Interface Requirements',
        helpTr:
          'Yazılım birimleri arasında zorunlu çağrıları, veri yönlerini ve zamanlamayı yazın. Tasarıma bırakılan konular için ilgili belgeye atıf yapın.',
        helpEn:
          'Specify required calls, data directions and timing between software units. Cite the design document for deferred details.',
        action: 'references',
        field: 'internal',
      },
      {
        key: 'veri',
        depth: 2,
        tr: 'KE İç Veri Gereksinimleri',
        en: 'CSCI Internal Data Requirements',
        helpTr:
          'Dosya, tablo veya kayıtlar için alan yapısını, geçerli değerleri, güncelleme kurallarını ve kalıcılık koşullarını yazın.',
        helpEn:
          'Define field structures, valid values, update rules and persistence requirements for files, tables or records.',
      },
      {
        key: 'uyarlama',
        depth: 2,
        tr: 'Uyarlama Gereksinimleri',
        en: 'Adaptation Requirements',
        helpTr:
          'Sahaya göre değişen parametreler için varsayılan değeri, izin verilen aralığı ve değişikliğin ne zaman etkinleşeceğini belirtin.',
        helpEn: 'For each site-specific parameter, state its default, permitted range and when a change takes effect.',
      },
      {
        key: 'emniyet',
        depth: 2,
        tr: 'Emniyet Gereksinimleri',
        en: 'Safety Requirements',
        helpTr:
          'Tehlikeli çıktıyı veya durumu tanımlayın. KE’nin bunu nasıl algılayacağını ve hangi sürede güvenli duruma geçeceğini belirtin.',
        helpEn:
          'Identify hazardous outputs or states. Specify how the CSCI detects them and the time allowed to reach a safe state.',
        action: 'links',
        field: 'safety',
      },
      {
        key: 'guvenlik',
        depth: 2,
        tr: 'Güvenlik ve Gizlilik Gereksinimleri',
        en: 'Security and Privacy Requirements',
        helpTr:
          'Her rolün hangi veriyi okuyup değiştirebildiğini, yetkisiz istekte beklenen tepkiyi ve kaydedilecek olayları belirtin.',
        helpEn:
          'Specify what each role can read or change, how unauthorized requests are handled and which events are recorded.',
        field: 'security',
      },
      {
        key: 'ortam',
        depth: 2,
        tr: 'KE Ortam Gereksinimleri',
        en: 'CSCI Environment Requirements',
        helpTr:
          'Hedef çalışma ortamını ve benzetim ortamını ayırın. Bağımlı servislerin yokluğunda beklenen davranışı açıklayın.',
        helpEn:
          'Distinguish target and simulated environments. Specify expected behavior when dependent services are unavailable.',
      },
      {
        key: 'kaynaklar',
        depth: 2,
        tr: 'Bilgisayar Kaynak Gereksinimleri',
        en: 'Computer Resource Requirements',
        helpTr:
          'KE’nin kullanacağı platformları, paylaşılan kaynakları ve kapasite hesabında esas alınan eşzamanlı işlem yükünü tanımlayın.',
        helpEn: 'Identify target platforms, shared resources and the concurrent workload used to size the CSCI.',
      },
      {
        key: 'donanim',
        depth: 3,
        tr: 'Bilgisayar Donanım Gereksinimleri',
        en: 'Computer Hardware Requirements',
        helpTr: 'İşlemci mimarisi, asgari bellek, depolama ve çevre birimleri için gerekli özellikleri yazın.',
        helpEn: 'Specify processor architecture, minimum memory, storage and required peripherals.',
        action: 'components',
      },
      {
        key: 'kullanim',
        depth: 3,
        tr: 'Bilgisayar Donanımı Kaynak Kullanımı Gereksinimleri',
        en: 'Computer Hardware Resource Utilization Requirements',
        helpTr:
          'İşlemci, bellek ve giriş çıkış sınırlarını birimleriyle yazın. Ölçüm süresini, yük profilini ve tepe değerlerini belirtin.',
        helpEn:
          'Set processor, memory and I/O limits with units. State the measurement duration, load profile and peak values.',
        field: 'limits',
      },
      {
        key: 'yazilim',
        depth: 3,
        tr: 'Bilgisayar Yazılım Gereksinimleri',
        en: 'Computer Software Requirements',
        helpTr:
          'İşletim sistemi, sürücüler, kitaplıklar ve çalışma zamanı için desteklenen sürüm aralıklarını belirtin.',
        helpEn: 'Specify supported version ranges for the operating system, drivers, libraries and runtime.',
        action: 'versions',
      },
      {
        key: 'iletisim',
        depth: 3,
        tr: 'Bilgisayar İletişim Gereksinimleri',
        en: 'Computer Communications Requirements',
        helpTr:
          'Bağlantı türü, bant genişliği, gecikme, zaman aşımı ve yeniden bağlantı koşullarını her iletişim kanalı için yazın.',
        helpEn: 'Define link type, bandwidth, latency, timeout and reconnection conditions for each channel.',
      },
      {
        key: 'kalite',
        depth: 2,
        tr: 'Yazılım Kalite Faktörleri',
        en: 'Software Quality Factors',
        helpTr:
          'Güvenilirlik, bakım kolaylığı ve taşınabilirlik için ölçülebilir hedefleri ve değerlendirilecek çalışma koşullarını belirtin.',
        helpEn:
          'Set measurable targets for reliability, maintainability and portability and state the conditions for evaluation.',
      },
      {
        key: 'kisitlar',
        depth: 2,
        tr: 'Tasarım ve Gerçekleştirme Kısıtlamaları',
        en: 'Design and Implementation Constraints',
        helpTr:
          'Zorunlu dil, araç, standart, yeniden kullanım veya mimari kararları kaynakları ve uygulanacakları birimlerle eşleştirin.',
        helpEn:
          'Link mandated languages, tools, standards, reuse or architectural decisions to their sources and affected units.',
        action: 'references',
        field: 'constraints',
      },
      {
        key: 'personel',
        depth: 2,
        tr: 'Personel İle İlgili Gereksinimler',
        en: 'Personnel-Related Requirements',
        helpTr:
          'İşletim ve destek rolleri için gereken beceri, yetki, eşzamanlı kullanıcı sayısı ve iş yükü sınırlarını verin.',
        helpEn:
          'Give required skills, permissions, concurrent user counts and workload limits for operations and support roles.',
      },
      {
        key: 'egitim',
        depth: 2,
        tr: 'Eğitim İle İlgili Gereksinimler',
        en: 'Training-Related Requirements',
        helpTr:
          'Kullanım, kurulum ve bakım eğitimlerinin hedef kitlesini, uygulama ortamını ve başarı ölçütlerini ayırın.',
        helpEn:
          'Distinguish audiences, practice environments and success criteria for user, installation and maintenance training.',
      },
      {
        key: 'mevzuat',
        depth: 2,
        tr: 'Yasal ve Mevzuatla İlgili Gereksinimler',
        en: 'Legal and Legislative Requirements',
        helpTr:
          'Yazılımı etkileyen her yükümlülüğün dayanak maddesini, etkilediği işlevi ve beklenen uygunluk kaydını yazın.',
        helpEn:
          'For each applicable obligation, identify the governing clause, affected software function and required compliance record.',
        action: 'references',
      },
      {
        key: 'lojistik',
        depth: 2,
        tr: 'Lojistik Destek İle İlgili Gereksinimler',
        en: 'Logistics-Related Requirements',
        helpTr:
          'Kurulum, güncelleme, yedekleme, geri yükleme ve saha desteği için teslim edilecek araç ve belgeleri tanımlayın.',
        helpEn:
          'Identify the tools and documentation to deliver for installation, updates, backup, recovery and field support.',
      },
      {
        key: 'diger',
        depth: 2,
        tr: 'Diğer Gereksinimler',
        en: 'Other Requirements',
        helpTr:
          'Başka bir gruba girmeyen KE yükümlülüklerini ayrı kodlarla yazın. Her biri için doğrulanabilir bir sonuç tanımlayın.',
        helpEn: 'Assign separate IDs to CSCI obligations outside the preceding groups. Give each a verifiable outcome.',
      },
      {
        key: 'paketleme',
        depth: 2,
        tr: 'Paketleme Gereksinimleri',
        en: 'Packaging Requirements',
        helpTr:
          'Teslim paketinin içeriğini, sürüm etiketini, dağıtım ortamını ve beraberinde verilecek yükleme bilgilerini belirtin.',
        helpEn:
          'Specify package contents, version label, distribution medium and accompanying installation information.',
      },
      {
        key: 'oncelik',
        depth: 2,
        tr: 'Gereksinimlerin Önceliği ve Kritikliği',
        en: 'Precedence and Criticality of Requirements',
        helpTr:
          'Öncelik düzeylerini ve kritiklik ölçütlerini açıklayın. Bir gereksinimin karşılanmamasının sistem üzerindeki etkisini belirtin.',
        helpEn:
          'Explain priority levels and criticality criteria. State the system impact of failing to meet a requirement.',
        field: 'criticality',
      },
      {
        key: 'yontemler',
        depth: 1,
        tr: 'Vasıflandırma Yöntemleri',
        en: 'Qualification Provisions',
        helpTr:
          'Her KE maddesi için planlanan yöntemi ve bağlı testi gözden geçirin. Özel yöntemlerde madde kodunu ve gerekli kanıtı belirtin.',
        helpEn:
          'Review the planned method and linked tests for each CSCI requirement. For special methods, give the requirement ID and evidence needed.',
        action: 'tests',
        field: 'special',
        auto: 'requirements',
      },
      {
        key: 'izlenebilirlik',
        depth: 1,
        tr: 'Gereksinimlerin İzlenebilirliği',
        en: 'Requirements Traceability',
        helpTr:
          'Üst ve alt gereksinim bağlantılarını iki yönde inceleyin. Tasarımdan türeyen her madde için kodu, gerekçeyi ve kaynak kararı yazın.',
        helpEn:
          'Review parent and child links in both directions. Give the ID, rationale and source decision for each design-derived requirement.',
        action: 'links',
        field: 'rationale',
        auto: 'traces',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr: 'KE’ye özgü terimleri, numaralandırma istisnalarının arka planını ve ek açıklamaları kaydedin.',
        helpEn: 'Record CSCI-specific terminology, background to numbering exceptions and clarifications.',
        field: 'notes',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'KE adlarını, arayüz kodlarını ve teknik kısaltmaları alfabetik sırayla açıklayın.',
        helpEn: 'Expand item names, interface codes and technical abbreviations in alphabetical order.',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Veri sözlüklerini, şemaları ve diğer ekleri harf, başlık ve doküman numarasıyla ilgili maddelere bağlayın.',
        helpEn:
          'Link data dictionaries, diagrams and other appendices to the relevant requirements by letter, title and document number.',
        action: 'references',
        field: 'appendices',
      },
    ],
  },
  tdk21: {
    content: 'test',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr:
          'Hangi sistem sürümünün, yazılım elemanlarının ve test gruplarının bu prosedürlerle sınanacağını belirtin.',
        helpEn: 'Identify the system version, software items and test groups covered by these procedures.',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr:
          'Test edilecek sistemin adını, tanımlayıcısını, kısaltmasını ve test planında belirtilen sürümünü verin.',
        helpEn:
          'Give the name, identifier, abbreviation and version of the system under test as specified in the test plan.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'Test edilen işlevin sistemdeki yerini, etkileştiği birimleri ve gerçek ya da benzetilmiş çalışma koşullarını açıklayın.',
        helpEn:
          'Describe the function under test, the units it interacts with and the actual or simulated operating conditions.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Testi uygulayan kişinin hazırlık, adım ve kabul bilgilerini nerede bulacağını ve erişim kısıtlarını açıklayın.',
        helpEn:
          'Tell the operator where to find setup instructions, steps and acceptance criteria. Note any access restrictions.',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Referenced Documents',
        helpTr:
          'Test planını, gereksinim belgelerini, işletim kılavuzlarını ve prosedürleri numara, ad, revizyon ve tarihle belirtin.',
        helpEn:
          'Identify the test plan, requirements documents, operating manuals and procedures by number, title, revision and date.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'hazirlik',
        depth: 1,
        tr: 'Test Hazırlıkları',
        en: 'Test Preparations',
        helpTr:
          'Hazırlık başlıklarına yalnızca ad verin. Kategori ve test kimlikleri 4. bölümde yer alır. Emniyet uyarılarını ve gizlilik önlemlerini ilgili işlemden önce belirtin.',
        helpEn:
          'Use titles only for preparations. Category and test IDs appear in Section 4. Place safety warnings and handling precautions before the relevant operation.',
      },
      {
        key: 'ortak',
        depth: 2,
        tr: 'Ortak Test Hazırlıkları',
        en: 'Common Preparations',
        helpTr:
          'Ortak başlangıç düzenini ve sistemin teste hazır olduğunu gösteren işaretleri açıklayın. Tek bir teste özgü koşulları ilgili testin ön koşullarına yazın.',
        helpEn:
          'Describe the shared setup and signs of readiness. Record case-specific conditions in the preconditions for the relevant test.',
      },
      {
        key: 'donanim',
        depth: 3,
        tr: 'Donanım Hazırlığı',
        en: 'Hardware Preparation',
        helpTr:
          'Cihaz bağlantılarını, kabloları ve anahtar konumlarını şemada gösterin. Donanımı hazır duruma getiren adımları sıralayın.',
        helpEn:
          'Show equipment connections, cabling and switch settings on a diagram. List the steps to prepare the hardware for testing.',
        action: 'diagram',
      },
      {
        key: 'yazilim',
        depth: 3,
        tr: 'Yazılım Hazırlığı',
        en: 'Software Preparations',
        helpTr:
          'Test yazılımı, benzetici, sürücüler ve veri kümelerinin sürümlerini, yükleme sırasını ve ilk değerlerini belirtin.',
        helpEn:
          'List versions, loading order and initial values for software under test, simulators, drivers and datasets.',
        action: 'versions',
      },
      {
        key: 'diger',
        depth: 3,
        tr: 'Diğer Test Öncesi Hazırlıklar',
        en: 'Other Pre-Test Preparations',
        helpTr:
          'Personel görevlerini, saha izinlerini, çevre koşullarını ve başlangıçtan önce tamamlanacak kontrolleri belirtin.',
        helpEn:
          'Identify staff duties, site permissions, environmental conditions and checks required before starting.',
      },
      {
        key: 'tanimlar',
        depth: 1,
        tr: 'Test Tanımları',
        en: 'Test Descriptions',
        helpTr:
          'Ortak amaç, varsayım ve kısıtları açıklayın. Test ID’leri yalnızca Test Durumları bölümündeki testlere verilir.',
        helpEn:
          'Describe the shared objective, assumptions and constraints. Only individual cases in Test Cases receive a test ID.',
        action: 'tests',
      },
      {
        key: 'durumlar',
        depth: 2,
        tr: 'Test Durumları',
        en: 'Test Cases',
        helpTr:
          'Her bağımsız test için bir test durumu ekleyin ve gereksinimlerini bağlayın. Ön koşullar, girdiler, kısıtlar ve prosedür aynı test ID’sine aittir. Her adımı beklenen sonuç ve geçme ölçütüyle eşleştirin.',
        helpEn:
          'Link requirements for each case. Give prerequisites, inputs and constraints. Pair each step with its expected result, tolerance and pass criterion.',
        action: 'tests',
        auto: 'tests',
      },
      {
        key: 'izlenebilirlik',
        depth: 1,
        tr: 'Gereksinimlerin İzlenebilirliği',
        en: 'Requirements Traceability',
        helpTr:
          'Test kodlarını doğruladıkları KE ve sistem gereksinimleriyle karşılaştırın. Eksik veya yanlış bağlantıları düzeltin.',
        helpEn:
          'Compare test IDs with the CSCI and system requirements they verify. Resolve missing or incorrect links.',
        action: 'links',
        auto: 'tests',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr:
          'Prosedürün tekrarlanması için gerekli zamanlama kurallarını, ölçüm yorumlarını ve özel gösterimleri açıklayın.',
        helpEn:
          'Explain timing conventions, measurement interpretation and special notation needed to repeat the procedure.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Düzenek, sinyal ve test adımlarında kullanılan kısa adları alfabetik olarak açın.',
        helpEn: 'Expand the abbreviations used for fixtures, signals and test steps in alphabetical order.',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Bağlantı çizimleri, uzun girdi dizileri veya örnek çıktıları harfle listeleyin ve ilgili test adımından atıf yapın.',
        helpEn:
          'List wiring diagrams, long input sequences or sample outputs by appendix letter and cite them from the relevant step.',
        action: 'references',
      },
    ],
  },
  tdk22: {
    content: 'test',
    sections: [
      {
        key: 'kapsam',
        depth: 1,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr: 'Sonuçları raporlanan test grubunu, tarih aralığını ve değerlendirilen ürün sürümünü belirtin.',
        helpEn: 'State the test group, execution window and product version assessed in this report.',
      },
      {
        key: 'kimlik',
        depth: 2,
        tr: 'Tanım',
        en: 'Identification',
        helpTr:
          'Test edilen sistem ve yazılımın adı, kodu, sürümü ve derleme numarasıyla raporun hangi konfigürasyona ait olduğunu gösterin.',
        helpEn: 'Identify the tested configuration by system and software name, ID, version and build number.',
        action: 'cover',
      },
      {
        key: 'sistem',
        depth: 2,
        tr: 'Sisteme Genel Bakış',
        en: 'System Overview',
        helpTr:
          'Sistemin amacını, test edilen işlevleri ve test sırasında gerçek veya benzetilmiş olan komşu birimleri tanıtın.',
        helpEn:
          'Describe the system’s purpose, the functions exercised and which neighboring units were real or simulated.',
        action: 'components',
      },
      {
        key: 'ozet',
        depth: 2,
        tr: 'Dokümana Genel Bakış',
        en: 'Document Overview',
        helpTr:
          'Özet sonuç, ayrıntılı bulgu ve koşum günlüğü arasındaki ilişkiyi ve raporun dağıtım kısıtlarını açıklayın.',
        helpEn:
          'Explain how the summary, detailed findings and run log relate to one another and note distribution restrictions.',
      },
      {
        key: 'referanslar',
        depth: 1,
        tr: 'Referanslar',
        en: 'Referenced Documents',
        helpTr:
          'Uygulanan test açıklamasını, planı ve gereksinim belgelerini koşumda kullanılan revizyon ve tarihlerle belirtin.',
        helpEn:
          'Cite the test description, plan and requirements documents with the revisions and dates used during execution.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'genelBakis',
        depth: 1,
        tr: 'Test Sonuçlarına Genel Bakış',
        en: 'Overview of Test Results',
        helpTr: 'Kapsamı, tamamlanma durumunu ve ürünün kullanımını etkileyen başlıca bulguları özetleyin.',
        helpEn: 'Summarize coverage, completion and the main findings affecting use of the product.',
      },
      {
        key: 'degerlendirme',
        depth: 2,
        tr: 'Test Edilen Yazılımın Genel Değerlendirilmesi',
        en: 'Overall Assessment of the Software Tested',
        helpTr:
          'Güncel tanıma uyan son sonuçları yorumlayın. Çalıştırılmamış ve tekrarı gereken testleri, kalan eksikleri ve karşılanmayan gereksinimleri belirtin.',
        helpEn:
          'Interpret the latest results matching current definitions. Identify unexecuted tests, required reruns, remaining deficiencies and unmet requirements.',
        action: 'tests',
        auto: 'tests',
      },
      {
        key: 'ortam',
        depth: 2,
        tr: 'Test Ortamının Etkisi',
        en: 'Impact of Test Environment',
        helpTr:
          'Test ortamını işletim ortamıyla karşılaştırın. Benzetim, donanım veya yük farklarının sonuçların geçerliliğini nasıl etkilediğini açıklayın.',
        helpEn:
          'Compare the test and operational environments. Explain how simulation, equipment or load differences affect validity.',
      },
      {
        key: 'iyilestirmeler',
        depth: 2,
        tr: 'Önerilen İyileştirmeler',
        en: 'Recommended Improvements',
        helpTr:
          'Her öneriyi ilgili test kodu ve bulguyla ilişkilendirin. Tasarım, işletim veya testte yapılacak değişikliği ve beklenen etkisini açıklayın.',
        helpEn:
          'Tie each recommendation to a test ID and finding. Describe the proposed change to design, operation or testing and its expected effect.',
        action: 'tests',
      },
      {
        key: 'detaylar',
        depth: 1,
        tr: 'Detaylı Test Sonuçları',
        en: 'Detailed Test Results',
        helpTr: 'Her test için sonucu, kanıtı, ortaya çıkan sorunu ve prosedürden sapmayı ayrı ayrı ele alın.',
        helpEn:
          'For each test, distinguish the outcome, supporting evidence, problems encountered and departures from the procedure.',
      },
      {
        key: 'durumlar',
        depth: 2,
        tr: 'Test Durumları',
        en: 'Test Cases',
        helpTr: 'Her durumu test kodu, uygulanan prosedür sürümü ve ilgili koşum kaydıyla tanımlayın.',
        helpEn: 'Identify each case by test ID, procedure revision and corresponding run record.',
        action: 'tests',
      },
      {
        key: 'sonuclar',
        depth: 3,
        tr: 'Test Sonuçlarının Özeti',
        en: 'Summary of Test Results',
        helpTr:
          'Her durum için geçerli sonucu ve dayanak ölçümü belirtin. Önceki tanıma ait sonuçların neden tekrar gerektirdiğini açıklayın.',
        helpEn:
          'Give the current outcome and supporting measurement for each case. Explain why results from an earlier definition require a rerun.',
        action: 'tests',
        auto: 'tests',
      },
      {
        key: 'sorunlar',
        depth: 3,
        tr: 'Karşılaşılan Sorunlar',
        en: 'Problems Encountered',
        helpTr:
          'Sorunlu adımı, gözlenen değeri, uygunsuzluk kaydını ve her düzeltme girişiminin sonucunu yazın. Tekrarın başladığı adımı belirtin.',
        helpEn:
          'Record the affected step, observation, nonconformance ID and outcome of each correction attempt. Identify the step where retesting resumed.',
        action: 'tests',
      },
      {
        key: 'sapmalar',
        depth: 3,
        tr: 'Test Senaryolarından/Prosedürlerinden Sapmalar/Düzeltmeler',
        en: 'Deviations from Test Cases and Procedures',
        helpTr:
          'Planlanan ve uygulanan işlem arasındaki farkı, nedenini, etkilenen koşumu ve sonucun geçerliliğine etkisini açıklayın.',
        helpEn:
          'Explain the difference between the planned and actual procedure, its cause, the affected run and the impact on validity.',
      },
      {
        key: 'gunluk',
        depth: 1,
        tr: 'Test Günlüğü',
        en: 'Test Log',
        helpTr:
          'Tekrarlar dahil her koşumu tarih, saat, yer, uygulayan, tanık, ortam ve sürümle izleyin. Cihaz ve kalibrasyon kayıtlarına atıf yapın.',
        helpEn:
          'Track every attempt chronologically, including retries, with time, place, operator, witness, environment and build. Cite equipment and calibration records.',
        action: 'tests',
        auto: 'runs',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr:
          'Sonuçların yorumunu etkileyen eksik kayıtları, istisnaları ve ölçümlere ilişkin açıklamaları belirtin.',
        helpEn:
          'Explain missing records, exceptions and measurement details that affect interpretation of the results.',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Sonuç kodlarını, günlükteki cihaz adlarını ve raporda kullanılan kısaltmaları açıklayın.',
        helpEn: 'Expand outcome codes, abbreviated equipment names in the log and other report abbreviations.',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Appendices',
        helpTr:
          'Yazılım veya donanım test günlüklerini, ölçüm dosyalarını ve uygunsuzluk raporlarını ek harfi ve test koduyla listeleyin.',
        helpEn:
          'List software or hardware test logs, measurement files and nonconformance reports by appendix letter and test ID.',
        action: 'references',
      },
    ],
  },
  tdk38: {
    content: 'structured',
    sections: [
      {
        key: 'giris',
        depth: 1,
        tr: 'Giriş',
        en: 'Introduction',
        helpTr:
          'Raporun amacını ve seçilen başlangıç ve bitiş tarihlerini belirtin. Dönem sonu durumuyla dönem içindeki faaliyetleri ayırın.',
        helpEn:
          'State the report’s purpose and selected start and end dates. Distinguish the closing position from activity during the period.',
        action: 'cover',
      },
      {
        key: 'kapsam',
        depth: 2,
        tr: 'Kapsam',
        en: 'Scope',
        helpTr:
          'Ürünü, projeyi, geçerli sözleşme maddelerini ve proje aşamalarını tanımlayın. Uygulanan Konfigürasyon Yönetim Planı’nın numarasını ve sürümünü belirtin.',
        helpEn:
          'Identify the product, project, applicable contract clauses and phases. Cite the configuration management plan by number and version.',
        action: 'cover',
        field: 'scope',
      },
      {
        key: 'referanslar',
        depth: 2,
        tr: 'Referanslar',
        en: 'References',
        helpTr:
          'Dayanak plan, standart ve talimatları yayımlayan kuruluş, numara, başlık, revizyon ve tarihle listeleyin.',
        helpEn:
          'List the issuing authority, number, title, revision and date for cited plans, standards and directives.',
        action: 'references',
        auto: 'references',
      },
      {
        key: 'degerlendirme',
        depth: 1,
        tr: 'Konfigürasyon Durum Değerlendirmesi',
        en: 'Configuration Status Accounting',
        helpTr:
          'Dönemin önemli değişikliklerini ve açık konuları özetleyin. Kayıtların hangi ürün ve tarihler için eksik olduğunu belirtin.',
        helpEn:
          'Summarize significant changes and open issues. Identify products or dates for which records are incomplete.',
      },
      {
        key: 'elemanlar',
        depth: 2,
        tr: 'Konfigürasyon Elemanları',
        en: 'Configuration Items',
        helpTr:
          'Dönemde tanımlanan elemanları gözden geçirin. Listede bulunmayan donanım, mekanik parça, yazılım veya dokümanları kod ve tanımlarıyla ekleyin.',
        helpEn:
          'Review items identified during the period. Add codes and descriptions for missing hardware, mechanical parts, software or documents.',
        action: 'components',
        field: 'additionalItems',
        auto: 'components',
      },
      {
        key: 'anahat',
        depth: 2,
        tr: 'Anahat Durumu',
        en: 'Baseline Status',
        helpTr:
          'Dönemde oluşturulan her anahattın adını, tarihini, kapsamını ve onay kaydını verin. Yayın tarihinden anahat oluşturulduğu sonucunu çıkarmayın.',
        helpEn:
          'Give the name, date, scope and approval record of each baseline established during the period. A release date alone does not establish a baseline.',
        action: 'versions',
        field: 'baselines',
      },
      {
        key: 'degisiklikler',
        depth: 2,
        tr: 'Değişiklik Durumu',
        en: 'Change Status',
        helpTr:
          'Devreden, açılan ve kapanan değişiklik taleplerini gözden geçirin. Sapma ve feragat izinleri için talep kodunu, etkilenen elemanı, geçerlilik sınırlarını ve kararı yazın.',
        helpEn:
          'Review carried-over, opened and closed change requests. For deviations and waivers, record the request ID, affected item, limits of applicability and decision.',
        field: 'waivers',
        auto: 'changes',
      },
      {
        key: 'surumler',
        depth: 2,
        tr: 'Sürüm ve Yayın Durumu',
        en: 'Version and Release Status',
        helpTr:
          'Her elemanın dönem sonunda geçerli sürümünü kontrol edin. Dönem içindeki yayınlar için önceki sürümü ve değişiklik açıklamasını belirtin.',
        helpEn:
          'Confirm the version of each item effective at period end. For releases during the period, identify the previous version and describe the change.',
        action: 'versions',
        auto: 'releases',
      },
      {
        key: 'olcumler',
        depth: 2,
        tr: 'Ölçümler ve Göstergeler',
        en: 'Metrics and Indicators',
        helpTr:
          'Plandaki her gösterge için veri kaynağını, hesabı, hedefi ve dönem değerini belirtin. Eksik veriyle sıfır değeri ayırt edin.',
        helpEn:
          'Give the source, calculation, target and period value for each planned indicator. Distinguish missing data from a measured zero.',
        field: 'indicators',
      },
      {
        key: 'tetkikler',
        depth: 2,
        tr: 'Doğrulama ve Denetim Durumu',
        en: 'Verification and Audit Status',
        helpTr:
          'Fonksiyonel tetkiklerde doğrulanan işlevleri, fiziksel tetkiklerde ürün ile çizimler arasındaki farkları ayrı ayrı yazın. Tarih, tutanak numarası ve açık bulguları ekleyin.',
        helpEn:
          'Separate functions verified in functional audits from product and drawing discrepancies in physical audits. Give dates, record IDs and open findings.',
        action: 'cover',
      },
      {
        key: 'notlar',
        depth: 1,
        tr: 'Notlar',
        en: 'Notes',
        helpTr:
          'Dönem karşılaştırmasını etkileyen kapsam değişikliklerini, veri kesim tarihlerini ve istisnaları açıklayın.',
        helpEn: 'Explain changes in scope, data cutoffs and exceptions that affect comparisons between periods.',
        field: 'notes',
      },
      {
        key: 'kisaltmalar',
        depth: 2,
        tr: 'Kısaltmalar',
        en: 'Abbreviations',
        helpTr: 'Durum tablolarında ve tetkik kayıtlarında kullanılan kısaltmaları alfabetik olarak açın.',
        helpEn: 'Expand abbreviations used in status tables and audit records in alphabetical order.',
        field: 'abbreviations',
      },
      {
        key: 'tanimlar',
        depth: 2,
        tr: 'Tanımlar',
        en: 'Definitions',
        helpTr:
          'Anahat, geçerli sürüm, yayın ve devreden talep terimlerinin bu raporda nasıl kullanıldığını tanımlayın.',
        helpEn: 'Define how the report uses baseline, effective version, release and carried-over request.',
        field: 'definitions',
      },
      {
        key: 'ekler',
        depth: 2,
        tr: 'Ekler',
        en: 'Annexes',
        helpTr:
          'Ek kayıtları harf, ad, doküman numarası ve sürümle sıralayın. İlgili dönem tablosundan eke atıf yapın.',
        helpEn:
          'List supporting records by annex letter, title, document number and version. Cite each annex from the relevant period table.',
        action: 'references',
        field: 'annexes',
      },
    ],
  },
};
