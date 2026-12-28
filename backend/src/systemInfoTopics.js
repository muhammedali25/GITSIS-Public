// Describe the scope of each purpose, even in an empty draft. Quantities,
// actual links, test outcomes and release contents belong to the authored sections.
const topics = {
  tdk14a: {
    tr: {
      identification: [
        'Bu yazılım test planı, hangi yazılım elemanlarının hangi seviyede sınanacağını ve testlere başlamak için gereken koşulları tanımlar.',
        'Testin amacı ve seviyesi, hangi ortamın hazırlanacağını ve kimlerin görev alacağını belirler. Aynı ortamı paylaşan testlerin sırası, kurulum için gereken süre ve ortak kaynakların kullanılabildiği zamanlar dikkate alınarak planlanır.',
      ],
      summary: [
        'Test Ortamı bölümü, test yerini ve kurulum için gereken donanım, yazılım ve diğer malzemeleri ele alır. Kurulumun nasıl kontrol edileceği, katılımcı kuruluşların görevleri ve personelin hazırlığı da bu bölümün kapsamındadır.',
        'Test Tanımı bölümünde test seviyeleri, test sınıfları ve ortak uygulama koşulları açıklanır. Verilerin hangi aşamada kaydedileceği ve değerlendirme için nasıl işleneceği test sürecinin bir parçasıdır.',
        'Planlanan testler, sınanacak eleman ve test kodu üzerinden takvimle ilişkilendirilir. İzlenebilirlik bölümü, bir gereksinim için hangi testlerin planlandığını incelemeye yarar.',
      ],
    },
    en: {
      identification: [
        'This software test plan defines which software items are to be tested, the level at which each will be exercised and the conditions for starting the work.',
        'The test objective and level determine the environment and personnel needed. When tests share a facility, their sequence depends on setup time and the availability of shared resources.',
      ],
      summary: [
        'The test environment section covers the site, hardware, software and materials needed for setup. It also addresses installation checks, the responsibilities of participating organizations and staff preparation.',
        'The test descriptions explain the levels and classes of testing and the conditions that apply across tests. The test process covers when to capture data and how to prepare it for analysis.',
        'The item under test and the test identifier provide a way to match planned work to the schedule. Requirements traceability shows which tests are planned for a given requirement.',
      ],
    },
  },
  tdk15: {
    tr: {
      identification: [
        'Bu Sistem Gereksinim Dokümanı (SGD), sistemden beklenen yetenekleri ve bu yeteneklerin hangi çalışma koşullarında sağlanacağını tanımlar. Kapsam, sistemin dışarıdan gözlenebilen davranışını, diğer sistemlerle etkileşimini ve tasarımı sınırlayan koşulları içerir.',
        'Bir işlev için geçerli performans sınırları çalışma moduna göre değişebilir. Örneğin tepki süresini değerlendirirken önce ilgili modun süre sınırı esas alınır. Ölçülecek zaman aralığını ise işlevi tetikleyen olay ile sistemden beklenen tepki belirler.',
      ],
      summary: [
        'Gereksinimler bölümü, sistemin durum ve modlarından başlayarak yetenekleri, iç ve dış arayüzleri ve veri gereksinimlerini ele alır. Emniyet, güvenlik, çevre koşulları ve kaynak kullanımıyla ilgili maddeler, birden fazla işlevi etkileyebilen sınırları tanımlar.',
        'Vasıflandırma Yöntemleri bölümünde her maddenin SGD kimliği, gereksinim metni ile planlanan doğrulama yöntemini eşleştirir. Bir maddeye test bağlanmışsa testin kimliği ve son durumu da aynı satırda izlenebilir. Faz veya alt sistem bilgisi bulunan maddeler için doğrulamanın kapsamı ayrıca belirtilir.',
        'Gereksinimlerin İzlenebilirliği bölümü, bir sistem gereksiniminin hangi üst gereksinimden kaynaklandığını ve aynı üst gereksinimi başka hangi sistem maddelerinin karşıladığını gösterir. Alt gereksinim bağlantıları, bir değişikliğin etkisini daha ayrıntılı maddelere kadar izlemeye yarar.',
      ],
    },
    en: {
      identification: [
        'This system requirements specification defines the required capabilities and the operating conditions under which the system must deliver them. Its scope includes observable behavior, interactions with other systems and constraints on the design.',
        'Performance limits for a function may vary by operating mode. For a response time requirement, for example, the applicable mode determines which limit to use. The triggering event and the expected system response define the interval to measure.',
      ],
      summary: [
        'The requirements section starts with system states and modes, then covers capabilities, external and internal interfaces, and data requirements. Safety, security, environmental and resource constraints can affect several functions at once.',
        'The qualification provisions use the system requirement ID to match the text of a requirement to its planned verification method. Where a test is linked, the same row shows the test ID and its latest status. Further details identify the applicable phase or subsystem where specified.',
        'Requirements traceability lets the reader follow a system requirement back to its source or start with a parent requirement and find the system requirements that address it. Links to lower-level requirements help identify the detailed provisions a change may affect.',
      ],
    },
  },
  tdk16: {
    tr: {
      identification: [
        'Bu tasarım dokümanı, sistem düzeyindeki görevlerin bileşenler arasında nasıl paylaşıldığını ve bu bileşenlerin birlikte nasıl çalıştığını açıklar.',
        'Bir bileşenin sistem içindeki sorumluluğu, sağladığı işlevlerle ve diğer bileşenlerden beklediği girdilerle tanımlanır. Sistem sınırını geçen veri ve kontrol akışları, dışarıdaki birimlerle kurulan ilişkiyi belirler.',
      ],
      summary: [
        'Sistem Seviyesi Tasarım Kararları bölümünde sistem mimarisini biçimlendiren gereksinimler ve seçilen çözümün gerekçeleri açıklanır. Bileşenlerin görevleri ve kaynak kullanımı bu kararların tasarıma nasıl yansıdığını gösterir.',
        'İşleyiş senaryoları, bir olayın hangi bileşende işleme alındığını ve denetimin hangi sırayla el değiştirdiğini anlatır. Arayüz tanımları ve diyagramlar, senaryodaki her aktarımın uçlarını ve yönünü incelemeye yarar.',
        'İzlenebilirlik bölümündeki tahsisler, bir gereksinim değiştiğinde hangi bileşenlerin tasarımının yeniden ele alınabileceğini gösterir.',
      ],
    },
    en: {
      identification: [
        'This design description explains how the system distributes responsibilities among its components and how the components work together.',
        'A component’s role depends on the functions it provides and the inputs it needs from other components. Data and control flows across the system boundary identify its interactions with external entities.',
      ],
      summary: [
        'System-level design decisions explain which requirements shape the system architecture and why particular solutions were chosen. Component responsibilities and resource allocations show how those decisions affect the design.',
        'Execution scenarios describe which component handles an event and how control passes between components. The interface descriptions and diagrams identify the endpoints and direction of each transfer in a scenario.',
        'The allocations in the traceability section help identify which component designs may need review when a requirement changes.',
      ],
    },
  },
  tdk17: {
    tr: {
      identification: [
        'Bu doküman, bir arayüz üzerinden etkileşen tarafların birbirinden beklediği davranışları gereksinim olarak tanımlar. Her yükümlülüğün kapsamını, ilgili uç ve aktarımın gerçekleştiği koşullar belirler.',
        'Gönderici açısından bir aktarımın ne zaman başlayacağı, alıcı açısından hangi verinin hangi sınırlar içinde kabul edileceği önem taşır. Aktarım yönü değiştiğinde bu sorumluluklar da değişebilir.',
      ],
      summary: [
        'Arayüz tanımları ve diyagramlar, bağlantının uçlarını ve aktarım yönünü gösterir. Projeye özgü arayüz kodu altında veri sınırları, zamanlama ve hata durumlarında beklenen tepkiler birlikte ele alınır.',
        'Öncelik ve kritiklik bilgileri, bir arayüz gereksinimi karşılanmadığında bunun etkisini değerlendirmeye yardımcı olur. Vasıflandırma Yöntemleri bölümü ilgili kabul sınırlarını ve doğrulama yaklaşımını, izlenebilirlik bölümü ise üst ve alt gereksinimlerle kurulan bağları açıklar.',
      ],
    },
    en: {
      identification: [
        'This specification defines the behavior that each side of an interface requires of the other. Each obligation applies to a particular endpoint under stated transfer conditions.',
        'For the sender, a key condition is when a transfer must begin. For the receiver, the corresponding conditions define which data it must accept and within what limits. These responsibilities may change when the direction of transfer reverses.',
      ],
      summary: [
        'Interface descriptions and diagrams identify the endpoints and direction of transfer. The project interface ID brings together requirements for data limits, timing and responses to errors.',
        'Precedence and criticality help assess the consequences of an unmet interface requirement. The qualification provisions cover acceptance limits and verification methods. Traceability records connect the interface requirements to their parent and child requirements.',
      ],
    },
  },
  tdk18: {
    tr: {
      identification: [
        'Bu doküman, bir arayüzün iki ucunun birlikte çalışmasını sağlayan tasarım kararlarını açıklar. Kapsam, bağlantının kurulmasından aktarılan bilginin karşı uçta yorumlanmasına kadar uzanır.',
        'Arayüzün kimliğini, birbirine bağlanan uçlar ve projede bu bağlantıya verilen kod belirler. Aynı uçlar arasında birden fazla aktarım varsa her aktarımın yönü ve amacı, hangi tasarım kurallarının geçerli olduğunu ayırt etmeye yardımcı olur.',
      ],
      summary: [
        'Arayüz Tasarımı bölümü tarafların sorumluluklarını ve ortak tasarım kurallarını açıklar. Bağlantı diyagramları, verinin hangi uçtan çıktığını ve hangi uca ulaştığını gösterir.',
        'Arayüze özgü tanımlar fiziksel bağlantıyı, veri biçimini ve protokolü ayrıntılandırır. Aktarımların önceliği ve hata durumunda izlenecek işlem sırası, iki ucun aynı olaya nasıl karşılık vereceğini belirler.',
        'İzlenebilirlik bölümünde tasarımın dayandığı sistem veya konfigürasyon elemanı gereksinimleri ile bu gereksinimlerden etkilenen arayüzler karşılıklı olarak incelenebilir.',
      ],
    },
    en: {
      identification: [
        'This document describes the design decisions that allow the two ends of an interface to work together. It covers the connection itself and how the receiving endpoint interprets the information that crosses it.',
        'The endpoints and the project interface ID identify the connection. Where several exchanges use the same endpoints, the purpose and direction of each exchange distinguish the design rules that apply.',
      ],
      summary: [
        'The interface design section explains the responsibilities of each party and the conventions they share. Connection diagrams show where data originates and where it is delivered.',
        'Individual interface descriptions specify the physical connection, data format and protocol. Transfer priorities and the sequence for handling errors determine how both endpoints respond to the same event.',
        'Traceability links allow a review to start with an interface and find the system or configuration item requirements behind it, or to start with a requirement and identify the interfaces it affects.',
      ],
    },
  },
  tdk19: {
    tr: {
      identification: [
        'Bu doküman, yazılım konfigürasyon elemanının sistem içinde üstlendiği işlevleri ve bu işlevleri yerine getirirken uyması gereken koşulları tanımlar.',
        'Elemanın sınırı, dışarıdan aldığı girdiler ve diğer birimlere sağladığı çıktılar üzerinden belirlenir. Bu sınır içinde kalan veri işleme, saklama ve paylaşma görevleri iç veri ve iç arayüz gereksinimlerinin konusudur.',
      ],
      summary: [
        'Gereksinimler bölümü, çalışma durumları ve modları ile bu modlarda kullanılabilen yetenekleri ele alır. Dış arayüz maddeleri diğer birimlerle etkileşimi, uyarlama maddeleri ise kurulum koşullarına göre değişebilen davranışları tanımlar.',
        'Kaynak kullanımı, yazılım kalitesi, emniyet ve güvenlikle ilgili gereksinimler, işlevlerin hangi sınırlar içinde yerine getirileceğini belirler. Öncelik ve kritiklik, bir maddenin karşılanmamasının etkisini değerlendirmede kullanılır.',
        'Vasıflandırma Yöntemleri bölümü, eleman düzeyinde beklenen doğrulama kanıtını açıklar. İzlenebilirlik bölümünde ilgili maddenin üst gereksinimi ve varsa alt maddelerle bağlantıları incelenebilir.',
      ],
    },
    en: {
      identification: [
        'This specification defines the functions assigned to the software configuration item and the conditions under which it must perform them within the system.',
        'Inputs received from outside the item and outputs supplied to other units define its boundary. Internal data and interface requirements cover the processing, storage and exchange of information within that boundary.',
      ],
      summary: [
        'The requirements section describes operating states and modes and the capabilities available in each. External interface requirements address interactions with other units. Adaptation requirements cover behavior that may vary by installation.',
        'Resource use, software quality, safety and security requirements constrain how the functions operate. Precedence and criticality help assess the impact of an unmet requirement.',
        'The qualification provisions describe the verification evidence expected at item level. The traceability section connects individual requirements to their sources and, where applicable, to more detailed requirements.',
      ],
    },
  },
  tdk20: {
    tr: {
      identification: [
        'Bu doküman, yazılım konfigürasyon elemanına tahsis edilen işlevlerin yazılım birimleri arasında nasıl paylaşıldığını açıklar. Tasarımın kapsamına birimlerin sorumlulukları, bağımlılıkları ve birlikte kullandıkları kaynaklar girer.',
        'Elemanın dış arayüzleri, sistemin diğer bölümlerine sunduğu hizmetleri ve onlardan aldığı girdileri tanımlar. İç arayüzler ise bir işlev yürütülürken verinin ve denetimin birimler arasında nasıl aktarıldığını belirler.',
      ],
      summary: [
        'Eleman düzeyindeki tasarım kararları, çalışma modlarının ve kaynak kısıtlarının yazılım mimarisine etkisini açıklar. Genel çalışma kavramı, başlatma, normal çalışma ve hata sonrası toparlanma sırasında birimlerin hangi sırayla devreye girdiğini ele alır.',
        'Detaylı tasarımda bir yazılım biriminin girdileri, kullandığı yerel veriler ve uyguladığı algoritma üzerinden çıktının nasıl üretildiği açıklanır. İstisna durumlarındaki davranış, ilgili arayüzün hata işleme kurallarıyla birlikte değerlendirilir.',
        'İzlenebilirlik bölümünde, gereksinimden yola çıkarak onu karşılayan yazılım birimlerine veya birimden yola çıkarak tasarımına yön veren gereksinimlere ulaşılabilir.',
      ],
    },
    en: {
      identification: [
        'This document describes how software units share the functions allocated to the software configuration item. The design covers the responsibilities of individual units, their dependencies and the resources they share.',
        'External interfaces define the services the item offers to the rest of the system and the inputs it receives. Internal interfaces govern how data and control pass between units as they perform a function.',
      ],
      summary: [
        'Design decisions at item level explain how operating modes and resource constraints shape the software architecture. The concept of execution follows the sequence of unit interactions during startup, normal operation and recovery from errors.',
        'The detailed design explains how each software unit uses its inputs, local data and algorithms to produce its outputs. Exception handling is described in the context of the error handling rules for the relevant interface.',
        'The traceability section identifies the units that implement a requirement and the requirements that drive the design of a particular unit.',
      ],
    },
  },
  tdk22: {
    tr: {
      identification: [
        'Bu test raporu, gözlenen sistem davranışını ilgili test durumunda tanımlanan beklenen sonuçla karşılaştırır. Değerlendirmenin kapsamını sınanan işlevler, ürün konfigürasyonu ve testin yürütüldüğü koşullar belirler.',
        'Test kodu, sonuç kaydını ilgili test tanımıyla eşleştirir. Aynı test birden fazla kez uygulandığında koşum zamanı, kullanılan sürüm ve ortam bilgileri sonuçların hangi koşullarda elde edildiğini ayırt etmeye yarar.',
      ],
      summary: [
        'Test Sonuçlarına Genel Bakış bölümü, sonuçların toplu değerlendirmesini, test ortamının gözlemler üzerindeki olası etkisini ve iyileştirme önerilerini kapsar.',
        'Ayrıntılı sonuçlarda, test sırasında karşılaşılan bir sorun ile uygulanan prosedürdeki bir sapma ayrı ayrı ele alınır. Bu ayrım, beklenen sonuçtan farklı bir gözlemin hangi koşullarda ortaya çıktığını incelemeyi kolaylaştırır.',
        'Test günlüğü, işlemleri zaman sırasıyla izlemeye ve bir bulguyu ilgili koşumla ilişkilendirmeye yarar. Tekrarlanan testler karşılaştırılırken iki koşum arasında değişen koşullar bu kayıtlardan incelenebilir.',
      ],
    },
    en: {
      identification: [
        'This test report assesses the observed behavior against the expectations defined for the test cases. The assessment applies to the functions exercised, the product configuration under test and the conditions of execution.',
        'The test ID links a result to its test description. When a test is repeated, the run time, version and environment distinguish the conditions under which each result was obtained.',
      ],
      summary: [
        'The results overview covers the overall assessment, the possible influence of the test environment on observations and recommendations for improvement.',
        'The detailed results distinguish problems encountered during testing from departures from the prescribed procedure. This distinction helps explain the circumstances in which an observation differed from the expected result.',
        'The test log places events in chronological order and connects a finding to a particular run. When comparing repeated tests, the log can help identify conditions that changed between runs.',
      ],
    },
  },
  tdk24: {
    tr: {
      identification: [
        'Bu doküman, belirli bir yazılım sürümünün içeriğini ve hedef kurulum ortamında kullanılması için gereken koşulları tanımlar. Sürümün kapsamını, birlikte teslim edilen yazılım elemanları ve bunlara eşlik eden materyaller belirler.',
        'Sürüm numarası teslimatın bütününü tanımlar. Tek tek dosyaların ve kütüphanelerin sürüm bilgileri ise kurulu bir yazılımın bu teslimatla aynı içeriğe sahip olup olmadığını kontrol etmeye yarar.',
      ],
      summary: [
        'Materyal envanteri teslim ortamlarını ve belgeleri, yazılım envanteri ise dosyaları, kaynak kodunu ve derleme araçlarını ele alır. Teslimata dahil edilmeyen ilgili dokümanlar ayrıca belirtilir.',
        'Değişiklikler bölümünde önceki sürüme göre yapılan düzenlemeler, gerekçeleri ve ilgili kayıtlarla birlikte incelenebilir. Uyarlama verileri, kurulum yerine göre belirlenen ayarları açıklar.',
        'Yükleme talimatları, ön koşullardan kurulumun doğrulanmasına kadar izlenecek sırayı verir. Bilinen hatalar bölümünde bir sorunun ortaya çıktığı koşullar, etkisi ve varsa geçici çözümü ele alınır.',
      ],
    },
    en: {
      identification: [
        'This software version description identifies the contents of a release and the conditions for its use at the target installation. The release comprises the software items and accompanying materials delivered together.',
        'The release number identifies the delivery as a whole. The versions of individual files and libraries provide a way to check whether an installed copy matches that delivery.',
      ],
      summary: [
        'The materials inventory covers delivery media and documents. The software inventory identifies files, source code and build tools. Related documents outside the delivery are listed separately.',
        'The changes section relates differences from the preceding release to their rationale and change records. Adaptation data identifies settings that depend on the installation site.',
        'The installation instructions cover prerequisites, the order of installation and checks on the installed software. The known errors section describes the conditions that trigger a problem, its impact and any available workaround.',
      ],
    },
  },
  tdk29: {
    tr: {
      identification: [
        'Bu doküman, donanım konfigürasyon elemanının (DKE) tasarımını ve onu oluşturan birimlerin birlikte nasıl çalıştığını açıklar. Elemanın sınırı, dış bağlantıları ile bu bağlantılar üzerinden aldığı girdiler ve sağladığı çıktılarla belirlenir.',
        'Donanıma tahsis edilen bir işlev, birden fazla birimin belirli bir sırayla çalışmasını gerektirebilir. Böyle bir işlevin tasarımı, birimlerin görevleri kadar aralarındaki aktarımın zamanlamasına da bağlıdır.',
      ],
      summary: [
        'DKE seviyesindeki tasarım kararları, çalışma modlarına göre beklenen tepkileri, zaman sınırlarını ve hata davranışını ele alır. Mimari tasarım bölümü, bu kararların birimlerin görev dağılımına ve kaynak kullanımına nasıl yansıdığını açıklar.',
        'Çalışma senaryosu, donanım birimleri arasındaki etkileşim sırasını ve varsa gömülü yazılımın bu sıradaki rolünü gösterir. Arayüz diyagramları üzerinden bağlantı uçları, aktarım yönleri ve aktarımın başlayabilmesi için gereken koşullar incelenebilir.',
        'Gereksinimlerin İzlenebilirliği bölümü, bir donanım birimine hangi gereksinimlerin tahsis edildiğini ve belirli bir gereksinimi hangi birimlerin karşıladığını incelemeye yarar.',
      ],
    },
    en: {
      identification: [
        'This document describes the design of the hardware configuration item (HWCI) and the interaction of its constituent units. External connections and the inputs and outputs they carry define the boundary of the item.',
        'A function allocated to hardware may require several units to act in sequence. The design of such a function depends on the timing of transfers between units as well as the responsibility of each unit.',
      ],
      summary: [
        'Design decisions at HWCI level address responses in different operating modes, timing constraints and fault behavior. The architecture section explains how these decisions affect the distribution of work and the use of resources.',
        'The execution scenario follows the sequence of interactions among hardware units and the role of embedded software where applicable. Interface diagrams identify the endpoints and direction of transfers. The accompanying descriptions cover the conditions for initiating them.',
        'Requirements traceability identifies the requirements allocated to a hardware unit and the units involved in meeting a particular requirement.',
      ],
    },
  },
  tdk31: {
    tr: {
      identification: [
        'Bu arayüz kontrol dokümanı, birbirine bağlanan birimlerin uyumlu çalışması için her iki tarafın da uyması gereken bağlantı koşullarını tanımlar.',
        'Ortak sınırda bir tarafın sağladığı özellik, karşı tarafın kabul edebildiği aralıkla birlikte değerlendirilir. Bu karşılaştırma, bağlantının türüne göre fiziksel ölçüleri, elektriksel değerleri veya aktarılan verinin biçimini ve zamanlamasını kapsar.',
      ],
      summary: [
        'Genel bağlantı şeması, arayüzlerin sistem içindeki yerini ve bağlantının iki ucunu gösterir. Uçlara verilen proje kodları, şemadaki bağlantıyı ilgili teknik tanımla eşleştirir.',
        'Mekanik ve fiziksel arayüzlerde montaj ölçüleri, hizalama ve çevre koşulları ele alınır. Elektriksel arayüzlerde güç, sinyal, kablaj ve koruma özellikleri birlikte değerlendirilir.',
        'Veri arayüzleri için protokol, mesaj yapısı ve zamanlama kuralları açıklanır. Bu bilgiler, bir uçta yapılan değişikliğin karşı uçtaki veri alışverişine etkisini incelemeye yarar.',
      ],
    },
    en: {
      identification: [
        'This interface control document defines the connection conditions that both parties must meet for their units to operate together.',
        'At the shared boundary, a characteristic provided by one endpoint must fall within the range the other can accept. Depending on the connection, this comparison covers physical dimensions, electrical values or the format and timing of exchanged data.',
      ],
      summary: [
        'The connection diagram locates each interface within the system and identifies both endpoints. Project identifiers link the connections on the diagram to their technical descriptions.',
        'Mechanical and physical interfaces are described in terms of mounting dimensions, alignment and environmental conditions. Electrical interfaces cover power, signals, wiring and protection.',
        'For data interfaces, the protocol, message structure and timing rules provide the basis for assessing how a change at one endpoint may affect the exchange of information at the other.',
      ],
    },
  },
};

// A sequential or legacy TAD may have only the original common setup.
function testDescription(categorized) {
  return {
    tr: {
      identification: [
        'Bu Test Açıklama Dokümanı (TAD), sistemin işlevlerini sınamak için gereken başlangıç düzenini, uygulanacak işlemleri ve her işlem karşısında sistemden beklenen tepkiyi tanımlar.',
        'Aynı işlev, farklı girdiler veya başlangıç koşulları altında farklı sonuçlar verebilir. Her test durumu, hangi koşullarda hangi davranışın sınanacağını belirtir. Test kodu, test tekrarlanırken aynı ön koşullara, işlem sırasına ve değerlendirme ölçütlerine başvurmayı sağlar.',
      ],
      summary: [
        'Test Hazırlıkları bölümünde donanımın bağlantı ve başlangıç ayarları, yazılımın yüklenme sırası ve test öncesinde yapılacak kontroller ele alınır. Ortak hazırlıklar, aynı düzeni kullanan testlerin başlangıç koşullarını açıklar.',
        categorized
          ? '3. bölümdeki hazırlık başlıkları, 4. bölümdeki test kategorileriyle aynı sırayı izler. Bir testin başlangıç düzeni, ilgili hazırlık başlığı altındaki işlemler ve test durumuna özgü ön koşullar birlikte okunarak belirlenir.'
          : 'Test Tanımları bölümünde her test durumunun ön koşulları, girdileri ve kısıtları yer alır. Ortak hazırlıklara ek olarak gereken işlemler ilgili testin ön koşullarında belirtilir.',
        'Test prosedüründe her adım için uygulanacak işlem ve beklenen sonuç yan yana gösterilir. Gözlenen sonucun kabul edilebilir olup olmadığı, test durumunun değerlendirme ölçütüne ve varsa belirtilen toleransa göre belirlenir.',
        'Gereksinim bağlantıları test durumu düzeyinde kurulur. Gereksinimlerin İzlenebilirliği bölümünde bir testin hangi maddeleri sınadığı ve bir madde değiştiğinde hangi testlerin yeniden incelenmesi gerektiği test kodları üzerinden izlenebilir.',
      ],
    },
    en: {
      identification: [
        'This test description defines the starting conditions for exercising a function, the actions to perform and the response expected from the system.',
        'The same function may produce different results as its inputs or initial conditions change. Each test case specifies the behavior to examine under a particular set of conditions. Its ID provides a reference for repeating the procedure with the same preconditions and evaluation criteria.',
      ],
      summary: [
        'Test preparations cover hardware connections and initial settings, the order in which software is loaded and the checks to complete before testing. Common preparations establish the starting conditions for cases that share a setup.',
        categorized
          ? 'The preparation headings in Section 3 follow the same order as the test categories in Section 4. The starting setup for a case combines the preparations under the corresponding heading with the preconditions specific to that case.'
          : 'The test descriptions set out the preconditions, inputs and constraints for each case. The preconditions identify any additional steps needed after the common setup is complete.',
        'The procedure pairs each action with its expected result. The tester compares the observation with that result and applies the evaluation criteria for the case, including any specified tolerance, to determine whether the result is acceptable.',
        'Requirements are linked at the test case level. The requirements traceability section uses test IDs to show which requirements a case addresses and which cases may need review when a requirement changes.',
      ],
    },
  };
}

export function systemInfoTopic({ purposeKey, language, tadNumbering }) {
  const topic = purposeKey === 'tdk21' ? testDescription(tadNumbering === 'categorized') : topics[purposeKey];
  return topic?.[language];
}
