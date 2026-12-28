// Each stage has a short, two-line illustration label, an explanation and a concrete example.
// Keep the two text runs separate so translations control the line break inside each box.
export const vModelGuideKeys = {
  tr: {
    'page.vModelGuide.title': 'V-Model rehberi',
    'page.vModelGuide.sub': 'İhtiyaçtan kabule kadar hangi çalışma hangi kanıtla eşleşir?',
    'help.card.vModel.title': 'V-Model nasıl okunur?',
    'help.card.vModel.body':
      'Gereksinim, tasarım ve test arasındaki ilişkiyi örneklerle keşfedin. Şemadaki aşamalar ve karar kapıları proje akışınızı değiştirmez.',
    'vmg.map': 'Doküman Haritasına dön',
    'vmg.title': 'İhtiyaçtan Kabule',
    'vmg.hint':
      'Bir kutu veya karar kapısı seçin. Bu örnek şema projenize doküman ya da zorunlu adım eklemez.',
    'vmg.scene': 'V-Model aşamaları ve karar kapıları',
    'vmg.steps': 'Adım adım',
    'vmg.diagram': 'Şema',
    'vmg.more': 'Yakınlaştır',
    'vmg.less': 'Uzaklaştır',
    'vmg.fit': 'Ekrana sığdır',
    'vmg.expand': 'Tam ekran',
    'vmg.close': 'Tam ekrandan çık',
    'vmg.drag': 'Yakınlaştırınca boş alandan sürükleyerek gezinebilirsiniz.',
    'vmg.stage': 'Aşama',
    'vmg.gate': 'Karar Kapısı',
    'vmg.pair': 'İlgili adım',
    'vmg.example': 'Örnek',
    'vmg.validation': 'Geçerleme',
    'vmg.verification': 'Doğrulama',
    'vmg.validate': 'Ürün, kullanıcının gerçek ihtiyacını karşılıyor mu?',
    'vmg.verify': 'Ürün, belirtilen gereksinimlere ve tasarıma uyuyor mu?',
    'vmg.legend':
      'Yatay çizgiler karşılıklı kontrolü gösterir. Haritada ise oku kanıt sunan dokümandan doğrulanan dokümana çizin.',
    'vmg.phase.0': 'Konsept',
    'vmg.phase.1': 'Gereksinim Analizi',
    'vmg.phase.2': 'Ön Tasarım',
    'vmg.phase.3': 'Kritik Tasarım',
    'vmg.phase.4': 'Gerçekleştirme',
    'vmg.phase.5': 'Entegrasyon, Test ve Kabul',
    'vmg.phase.6': 'Üretim ve Kurulum',
    'vmg.needs.a': 'Teknik İsterler',
    'vmg.needs.b': 'Dokümanı (TİD)',
    'vmg.needs.info':
      'Kullanıcının ihtiyacını ve ürünü hangi koşullarda kabul edeceğini yazın. Kabul senaryosunu bu aşamada düşünün.',
    'vmg.needs.example':
      'Bir operatör, eldivenle çalışırken de pompayı tek hareketle durdurabilmeli.',
    'vmg.system.a': 'Sistem Gereksinim',
    'vmg.system.b': 'Analizi',
    'vmg.system.info':
      'İhtiyacı ölçülebilir gereksinimlere ayırın. Her gereksinim için bir doğrulama yöntemi ve başarı ölçütü belirleyin.',
    'vmg.system.example':
      'Sistem Gereksinimleri Dokümanı (SGD) durdurma komutuna yanıt süresini tanımlar. Test dokümanı bu gereksinimi doğrular.',
    'vmg.arch.a': 'Sistem Mimarisi ve',
    'vmg.arch.b': 'Tasarımı',
    'vmg.arch.info':
      'Sistemi alt sistemlere ayırın. Her gereksinimi karşılayan birimi, arayüzleri ve veri akışını gösterin.',
    'vmg.arch.example':
      'Sistem Tasarım Dokümanı (STD) kumanda panelinden motor sürücüsüne kadar sinyal yolunu gösterir.',
    'vmg.components.a': 'Yazılım ve Donanım',
    'vmg.components.b': 'Mimarisi',
    'vmg.components.info':
      'İşlevleri yazılım ve donanım arasında paylaştırın. Ortak sinyallerin anlamını, zamanlamasını ve hata durumlarını belirleyin.',
    'vmg.components.example':
      'Giriş kartının gönderdiği durum kodunu ve denetleyicinin bu koda vereceği yanıtı tanımlayın.',
    'vmg.detail.a': 'Yazılım ve Donanım',
    'vmg.detail.b': 'Ayrıntılı Tasarımı',
    'vmg.detail.info':
      'Her birimin davranışını ve sınır durumlarını ayrı ayrı açıklayın. Birim testleri için beklenen sonuçları yazın.',
    'vmg.detail.example':
      'YTT ve DTT içinde düğme sinyalinin nasıl süzüldüğünü ve hangi değerin geçerli kabul edildiğini belirtin.',
    'vmg.build.a': 'Yazılım ve Donanım',
    'vmg.build.b': 'Geliştirme',
    'vmg.build.info':
      'Tasarımı çalışan yazılıma ve fiziksel birimlere dönüştürün. Test edilen sürümü tekrar oluşturabilmek için parçaları kaydedin.',
    'vmg.build.example':
      'Yazılım sürümünü, kart revizyonunu ve derleme ayarlarını aynı konfigürasyonda kaydedin.',
    'vmg.unit.a': 'Yazılım ve Donanım',
    'vmg.unit.b': 'Birim Testleri',
    'vmg.unit.info':
      'Her birimi diğerlerinden bağımsız deneyin. Gerçek sonuçları ayrıntılı tasarımda beklenen sonuçlarla karşılaştırın.',
    'vmg.unit.example':
      'Benzetilmiş bir düğme sinyaliyle yazılımın geçersiz girişleri ayıkladığını gösterin.',
    'vmg.interface.a': 'Yazılım ve Donanım',
    'vmg.interface.b': 'Entegrasyon Testleri',
    'vmg.interface.info':
      'Yazılımı gerçek donanımla birlikte çalıştırın. İki tarafın sinyalleri aynı şekilde yorumladığını sınayın.',
    'vmg.interface.example':
      'Karttan gelen durdurma sinyalinin denetleyicide doğru durum koduna dönüştüğünü kaydedin.',
    'vmg.integration.a': 'Sistem Entegrasyon',
    'vmg.integration.b': 'Testleri',
    'vmg.integration.info':
      'Alt sistemleri birleştirin. Arayüzlerin ve uçtan uca davranışın sistem mimarisiyle tutarlı olduğunu gösterin.',
    'vmg.integration.example':
      'Panel, denetleyici ve motor sürücüsü bağlıyken sinyalin doğru sürücüye ulaştığını ölçün.',
    'vmg.operation.a': 'Sistem İşletme',
    'vmg.operation.b': 'Testleri',
    'vmg.operation.info':
      'Tanımlı çalışma koşullarında her sistem gereksiniminin başarı ölçütünü sınayın. Test sonucunu ilgili gereksinime bağlayın.',
    'vmg.operation.example':
      'Sistem testi dokümanından SGD’ye bir Doğrular bağlantısı kurun. Ölçülen yanıt süresini test kaydına ekleyin.',
    'vmg.accept.a': 'Teslimat ve',
    'vmg.accept.b': 'Kabul',
    'vmg.accept.info':
      'Kullanıcıyla birlikte gerçek kullanım senaryosunu deneyin. Geçerleme, teslim edilen ürünün başlangıçtaki ihtiyacı karşıladığını gösterir.',
    'vmg.accept.example':
      'Operatör, gerçek iş eldiveniyle pompayı tek hareketle durdurur. Sonucu kabul tutanağında TİD ile ilişkilendirin.',
    'vmg.start.a': 'Proje Başlangıç',
    'vmg.start.b': 'Kapısı',
    'vmg.start.info': 'Kapsam, sorumluluklar ve kabul beklentileri üzerinde anlaşmaya varıldı mı?',
    'vmg.start.example':
      'Kabul senaryolarını ve açık varsayımları proje başlangıç kaydına ekleyin.',
    'vmg.preliminary.a': 'Ön Tasarım',
    'vmg.preliminary.b': 'Kapısı',
    'vmg.preliminary.info':
      'Önerilen mimari kritik gereksinimleri karşılıyor mu? Arayüz sahipleri belli mi?',
    'vmg.preliminary.example':
      'Sistem blok şemasını ve açık arayüz kararlarını birlikte gözden geçirin.',
    'vmg.critical.a': 'Kritik Tasarım',
    'vmg.critical.b': 'Kapısı',
    'vmg.critical.info':
      'Ayrıntılı tasarım gerçekleştirmeye hazır mı? Her kritik işlevin nasıl sınanacağı açık mı?',
    'vmg.critical.example': 'YTT, DTT ve birim testi planı arasındaki eksikleri kapatın.',
    'vmg.proof.a': 'Doğrulama',
    'vmg.proof.b': 'Kapısı',
    'vmg.proof.info': 'Test edilen sürüm belli mi? Birim ve entegrasyon sonuçları izlenebilir mi?',
    'vmg.proof.example':
      'Başarısız sonuçları, giderilen bulguları ve yeniden test kayıtlarını karşılaştırın.',
    'vmg.production.a': 'Üretim',
    'vmg.production.b': 'Kapısı',
    'vmg.production.info': 'Doğrulanan konfigürasyon tutarlı biçimde yeniden üretilebilir mi?',
    'vmg.production.example': 'Ürün ağacını, üretim talimatlarını ve doğrulanan sürümü eşleştirin.',
    'vmg.delivery.a': 'Teslimat',
    'vmg.delivery.b': 'Kapısı',
    'vmg.delivery.info':
      'Kabul kanıtları, kurulum ve teslimat dosyaları aynı konfigürasyonu mu tanımlıyor?',
    'vmg.delivery.example':
      'Kabul tutanağını, kurulum kılavuzunu ve teslimat listesini birlikte kontrol edin.',
    'vmg.audience':
      'Bu rehber yazılım ve donanım geliştiren projeler içindir. Yalnız ofis dokümanı hazırlıyorsanız atlayabilirsiniz.',
  },
  en: {
    'page.vModelGuide.title': 'V-Model guide',
    'page.vModelGuide.sub': 'See how work and evidence fit together from needs to acceptance.',
    'help.card.vModel.title': 'How to read the V-Model',
    'help.card.vModel.body':
      'Explore how requirements, design and tests fit together. The stages and gates in the guide do not change project workflows.',
    'vmg.map': 'Back to Document Map',
    'vmg.title': 'From Needs to Acceptance',
    'vmg.hint':
      'Select a box or a gate. This example adds no documents or mandatory steps to your project.',
    'vmg.scene': 'V-Model stages and decision gates',
    'vmg.steps': 'Step by step',
    'vmg.diagram': 'Diagram',
    'vmg.more': 'Zoom in',
    'vmg.less': 'Zoom out',
    'vmg.fit': 'Fit to screen',
    'vmg.expand': 'Full screen',
    'vmg.close': 'Exit full screen',
    'vmg.drag': 'When zoomed in, drag the background to pan.',
    'vmg.stage': 'Stage',
    'vmg.gate': 'Decision Gate',
    'vmg.pair': 'Related step',
    'vmg.example': 'Example',
    'vmg.validation': 'Validation',
    'vmg.verification': 'Verification',
    'vmg.validate': 'Does the product meet the real needs of its users?',
    'vmg.verify': 'Does the product meet its specified requirements and design?',
    'vmg.legend':
      'Horizontal lines indicate matching checks. On the map, draw the arrow from the evidence document to the document it verifies.',
    'vmg.phase.0': 'Concept',
    'vmg.phase.1': 'Requirements Analysis',
    'vmg.phase.2': 'Preliminary Design',
    'vmg.phase.3': 'Critical Design',
    'vmg.phase.4': 'Implementation',
    'vmg.phase.5': 'Integration, Testing and Acceptance',
    'vmg.phase.6': 'Production and Installation',
    'vmg.needs.a': 'Technical Requirements',
    'vmg.needs.b': 'Document',
    'vmg.needs.info':
      'Record the user need and acceptance conditions. Think through an acceptance scenario at this point.',
    'vmg.needs.example': 'An operator wearing gloves must be able to stop a pump in one action.',
    'vmg.system.a': 'System Requirements',
    'vmg.system.b': 'Analysis',
    'vmg.system.info':
      'Turn needs into measurable requirements. Define a verification method and success criterion for each.',
    'vmg.system.example':
      'Specify the required response time in the system requirements document. A test document verifies that requirement.',
    'vmg.arch.a': 'System Architecture and',
    'vmg.arch.b': 'Design',
    'vmg.arch.info':
      'Assign requirements to subsystems. Document the interfaces and data flows between them.',
    'vmg.arch.example':
      'The design document shows the signal path from the control panel to the motor drive.',
    'vmg.components.a': 'Software and Hardware',
    'vmg.components.b': 'Architecture',
    'vmg.components.info':
      'Allocate functions to software and hardware. Describe timing, signal semantics and faults.',
    'vmg.components.example':
      'Define the input board status code and the response expected from the controller.',
    'vmg.detail.a': 'Detailed Software and',
    'vmg.detail.b': 'Hardware Design',
    'vmg.detail.info':
      'Describe each unit and its boundary conditions. Define expected unit test outcomes.',
    'vmg.detail.example':
      'Record which button inputs to filter and which values are valid in the design descriptions.',
    'vmg.build.a': 'Software and Hardware',
    'vmg.build.b': 'Development',
    'vmg.build.info':
      'Build the software and hardware. Record what it takes to reproduce the tested version.',
    'vmg.build.example':
      'Record the software version, board revision and build parameters together.',
    'vmg.unit.a': 'Software and Hardware',
    'vmg.unit.b': 'Unit Tests',
    'vmg.unit.info': 'Test each unit in isolation. Compare the results to the detailed design.',
    'vmg.unit.example':
      'Simulate a button signal to demonstrate that the software filters invalid inputs.',
    'vmg.interface.a': 'Software and Hardware',
    'vmg.interface.b': 'Integration Tests',
    'vmg.interface.info':
      'Run the software on the hardware and check how the two sides interpret signals.',
    'vmg.interface.example':
      'Record whether the board stop signal produces the expected controller status.',
    'vmg.integration.a': 'System Integration',
    'vmg.integration.b': 'Tests',
    'vmg.integration.info':
      'Connect the subsystems and check the interfaces and end-to-end behaviour against the architecture.',
    'vmg.integration.example':
      'Measure the signal at the correct drive with panel, controller and drive connected.',
    'vmg.operation.a': 'System Operation',
    'vmg.operation.b': 'Tests',
    'vmg.operation.info':
      'Verify the success criteria for each system requirement under specified conditions. Link the result to its requirement.',
    'vmg.operation.example':
      'Link the system test document to the requirements document using Verifies. Record the response time.',
    'vmg.accept.a': 'Delivery and',
    'vmg.accept.b': 'Acceptance',
    'vmg.accept.info':
      'Run the use case with the customer. Validate that the delivered product meets the original need.',
    'vmg.accept.example':
      'An operator wearing work gloves stops the pump in one action. Link the result to the original need.',
    'vmg.start.a': 'Project Start',
    'vmg.start.b': 'Gate',
    'vmg.start.info': 'Are scope, responsibilities and acceptance expectations agreed?',
    'vmg.start.example': 'Record the acceptance scenarios and assumptions at kickoff.',
    'vmg.preliminary.a': 'Preliminary',
    'vmg.preliminary.b': 'Design Gate',
    'vmg.preliminary.info':
      'Does the architecture address critical requirements? Are the interface owners known?',
    'vmg.preliminary.example': 'Review the block diagram and pending interface decisions.',
    'vmg.critical.a': 'Critical Design',
    'vmg.critical.b': 'Gate',
    'vmg.critical.info':
      'Is the design ready to implement? Is there a verification method for each critical function?',
    'vmg.critical.example':
      'Close gaps between the software and hardware designs and the unit test plan.',
    'vmg.proof.a': 'Verification',
    'vmg.proof.b': 'Gate',
    'vmg.proof.info':
      'Is the version under test clear? Are the unit and integration results traceable?',
    'vmg.proof.example': 'Compare failures, resolved findings and retest records.',
    'vmg.production.a': 'Production',
    'vmg.production.b': 'Gate',
    'vmg.production.info': 'Can the verified configuration be reproduced consistently?',
    'vmg.production.example':
      'Match the bill of materials and production instructions to the verified revision.',
    'vmg.delivery.a': 'Delivery',
    'vmg.delivery.b': 'Gate',
    'vmg.delivery.info':
      'Do acceptance evidence, installation instructions and delivery records refer to the same configuration?',
    'vmg.delivery.example':
      'Review the acceptance record, installation guide and delivery list together.',
    'vmg.audience':
      'This guide is for software and hardware projects. Skip it if you only prepare office documents.',
  },
}
