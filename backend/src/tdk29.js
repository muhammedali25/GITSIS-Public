import { blocks as architectureBlocks } from './tdk16.js';
import {
  closing,
  commonBlocks,
  field,
  form,
  heading,
  interfaceList,
  interfaces,
  marker,
  notes,
  overview,
  scope,
  specifications,
} from './tdkDesignB.js';

export const fields = [
  field('kimlik', 'Proje, sistem ve donanım kimlikleri', 'Project, system and hardware identifiers'),
  ...overview,
  field(
    'kararlar',
    'DKE tasarım kararları, gereksinimler ve gerekçeler',
    'HWCI design decisions, requirements and rationale',
  ),
  field(
    'mimari',
    'Donanım mimarisi ve gömülü yazılım yaklaşımı',
    'Hardware architecture and embedded software approach',
  ),
  field(
    'gorevler',
    'Birimlerin görevleri, geliştirme yöntemi ve tedarik',
    'Unit responsibilities, development and sourcing',
  ),
  field(
    'kaynaklar',
    'Donanım kapasitesi, paylar ve ölçüm koşulları',
    'Hardware capacity, allocation and measurement conditions',
  ),
  field('senaryolar', 'Çalışma modları ve birimler arası etkileşim', 'Operating modes and unit interactions'),
  field(
    'arayuzler',
    'İç ve dış bağlantılar, bilgi akışı ve ön koşullar',
    'Internal and external connections, flows and preconditions',
  ),
  field(
    'diyagramlar',
    'Arayüz tarafları, yönleri ve çizim atıfları',
    'Interface endpoints, directions and drawing references',
  ),
  field(
    'protokoller',
    'Arayüz özellikleri, protokoller ve sınırlar',
    'Interface characteristics, protocols and limits',
  ),
  ...notes,
];

export const markers = [
  ...fields.map(({ key }) => marker('tdk29', key)),
  'tdk29.bilesenler',
  'tdk29.yapi',
  'tdk29.liste',
  'tdk29.ozellikler',
  'tdk29.tahsisler',
  'tdk29.gereksinimler',
];

export function blocks(ctx, helpers) {
  // The component and trace tables use the same column order and authorized edges as TDK 16.
  const architecture = architectureBlocks(ctx, helpers);
  const rows = interfaces(ctx);
  return {
    ...commonBlocks('tdk29', fields, ctx, helpers),
    'tdk29.bilesenler': architecture['tdk16.bilesenler'],
    'tdk29.yapi': architecture['tdk16.yapi'],
    'tdk29.liste': form(ctx, helpers.purpose, 'interfaces', () => interfaceList(rows, helpers.l)),
    'tdk29.ozellikler': form(ctx, helpers.purpose, 'specifications', () => specifications(rows, helpers)),
    'tdk29.tahsisler': architecture['tdk16.tahsisler'],
    'tdk29.gereksinimler': architecture['tdk16.gereksinimler'],
  };
}

export const purpose = {
  content: 'structured',
  sections: [
    ...scope(
      'Donanım konfigürasyon elemanının (DKE) sınırlarını ve kapsadığı birimleri tanımlayın.',
      'Define the boundary of the hardware configuration item (HWCI) and the units it contains.',
      'Proje numarası ve adı ile sistemin ve donanımın adlarını, tanımlarını ve kısaltmalarını verin.',
      'Give the project number and name, then identify the system and hardware by name, designation and abbreviation.',
    ),
    heading(
      'kararlar',
      1,
      'DKE Seviyesinde Tasarım Kararları',
      'HWCI-Wide Design Decisions',
      'Girdileri, çıktıları, tepki sürelerini ve hata davranışını gereksinimlere bağlayın. Moda bağlı ve kritik kararları gerekçelendirin.',
      'Link inputs, outputs, response times and fault behavior to requirements. Justify mode-dependent and critical decisions.',
      { field: 'kararlar', action: 'links' },
    ),
    heading(
      'mimari',
      1,
      'DKE Mimari Tasarımı',
      'HWCI Architectural Design',
      'Donanım birimlerini ve tasarım kurallarını açıklayın. Gömülü yazılımın tasarım yaklaşımını ayrı ele alın.',
      'Describe the hardware units and design rules. Explain the approach to embedded software separately.',
      { field: 'mimari', action: 'diagram' },
    ),
    heading(
      'bilesenler',
      2,
      'DKE Bileşenleri',
      'HWCI Components',
      'Birimlerin görevlerini, ilişkilerini, geliştirme yöntemini ve tedarik miktarlarını belirtin. Kaynak kullanımını ölçüm birimleri ve koşullarıyla verin.',
      'Describe unit responsibilities, relationships, development methods and sourcing quantities. Include resource usage, units and measurement conditions.',
      { field: 'gorevler', auto: 'components', action: 'components' },
    ),
    heading(
      'senaryolar',
      2,
      'DKE Çalışma Senaryosu',
      'HWCI Concept of Execution',
      'Her çalışma modunda donanım ve yazılım birimlerinin hangi sırada etkileştiğini gösterin.',
      'Show the sequence of interactions between hardware and software units in each operating mode.',
      { field: 'senaryolar', action: 'diagram' },
    ),
    heading(
      'arayuzler',
      2,
      'Arayüz Tasarımı',
      'Interface Design',
      'İç ve dış bağlantıların yönünü, bilgi akışını ve aktarım ön koşullarını açıklayın.',
      'Explain internal and external connections, flow directions and transfer preconditions.',
      { field: 'arayuzler', action: 'interfaces' },
    ),
    heading(
      'diyagramlar',
      3,
      'Arayüz Tanımı ve Diyagramlar',
      'Interface Identification and Diagrams',
      'Kodları ve uç noktaları bağlantı şemasında gösterin. Sabit ve değişen arayüzleri ayırın.',
      'Show identifiers and endpoints on the connection diagram. Distinguish fixed interfaces from those being modified.',
      { field: 'diyagramlar', action: 'diagram', auto: 'interfaces' },
    ),
    heading(
      'protokoller',
      3,
      'Projeye Özel Arayüz Tanımlayıcısı',
      'Project-Unique Interface Identifier',
      'Her arayüzün veri biçimini, zamanlamasını, fiziksel sınırlarını, protokolünü ve tarafların farklı beklentilerini belirtin.',
      'For each interface give data formats, timing, physical limits, protocol and any differences between endpoint expectations.',
      { field: 'protokoller', action: 'interfaces', auto: 'interfaces' },
    ),
    heading(
      'izlenebilirlik',
      1,
      'Gereksinimlerin İzlenebilirliği',
      'Requirements Traceability',
      'Birim ve gereksinim bağlantılarını iki yönde inceleyin. Tahsis edilmemiş maddeleri ve şüpheli test bağlantılarını açıklayın.',
      'Review unit and requirement links in both directions. Explain unallocated requirements and flagged test links.',
      { action: 'links', auto: 'requirements' },
    ),
    ...closing,
  ],
};
