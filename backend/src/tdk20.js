import { closing, designBlocks, detailsFor, heading, interfaceSections, markersFor, scope } from './tdkDesignA.js';

export const purpose = {
  content: 'structured',
  sections: [
    ...scope(true),
    heading(
      'kararlar',
      1,
      'KE Seviyesi Tasarım Kararları',
      'CSCI-Wide Design Decisions',
      'Her kararın gerekçesini, dayandığı gereksinimi ve çalışma modlarına etkisini açıklayın.',
      'Explain each decision, the requirement behind it and its effect on operating modes.',
      { field: 'kararlar', action: 'links' },
    ),
    heading(
      'mimari',
      1,
      'KE Mimari Tasarımı',
      'CSCI Architectural Design',
      'KE sınırını, yazılım birimlerini ve bağımlılıklarını mimari çizimde gösterin.',
      'Show the configuration item boundary, software units and dependencies on the architecture diagram.',
      { action: 'diagram' },
    ),
    heading(
      'bilesenler',
      2,
      'KE Bileşenleri',
      'CSCI Components',
      'Birimlerin hiyerarşisini, görevlerini, yeniden kullanım durumunu ve donanım kaynaklarından aldıkları payı açıklayın.',
      'Describe unit hierarchy, responsibilities, reuse and allocation of hardware resources.',
      { field: 'gorevler', auto: 'components', action: 'components' },
    ),
    heading(
      'senaryolar',
      2,
      'Genel Çalışma Kavramı',
      'Concept of Execution',
      'Başlatma, normal işleyiş ve hata kurtarma sırasında birimler arasındaki veri ve kontrol akışını açıklayın.',
      'Explain data and control flow between units during startup, normal operation and recovery.',
      { field: 'senaryolar', action: 'diagram' },
    ),
    heading(
      'arayuzler',
      2,
      'Arayüz Tasarımı',
      'Interface Design',
      'İç ve dış arayüzler için tasarım kararlarını ve kullanılan arayüz dokümanlarının sürümlerini belirtin.',
      'Describe internal and external interface decisions and cite the versions of applicable interface documents.',
      { field: 'arayuzler', action: 'interfaces', auto: 'interfaces' },
    ),
    ...interfaceSections(20),
    heading(
      'detaylar',
      1,
      'KE Detaylı Tasarımı',
      'CSCI Detailed Design',
      'Detaylı tasarımın birimlere nasıl ayrıldığını ve ortak uygulama kurallarını açıklayın.',
      'Describe the decomposition into units and the implementation rules they share.',
      { field: 'detaylar' },
    ),
    heading(
      'birimler',
      2,
      'Yazılım Biriminin Projeye Özel Tanımlayıcısı veya Birim Grubunun Adı',
      'Project-Unique Identifier of a Software Unit or Designator of a Group of Software Units',
      'Her birimin kodunu, girdilerini, çıktılarını, algoritmasını, yerel verilerini ve istisna yönetimini açıklayın.',
      'Give each unit ID, inputs, outputs, algorithm, local data and exception handling.',
      { field: 'birimler', action: 'components' },
    ),
    ...closing(
      'Yazılım birimleri ile KE gereksinimleri arasındaki tahsisleri iki yönde inceleyin. Tasarımdan türeyen maddeleri gerekçelendirin.',
      'Review allocations between software units and CSCI requirements in both directions. Justify design-derived items.',
    ),
  ],
};

export const fields = detailsFor(purpose);
export const markers = markersFor('tdk20', fields, ['bilesenler', 'tahsisler']);

export function blocks(ctx, helpers) {
  return designBlocks('tdk20', fields, ctx, helpers);
}
