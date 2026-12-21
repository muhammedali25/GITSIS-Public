import {
  closing,
  commonBlocks,
  field,
  form,
  heading,
  interfaces,
  marker,
  notes,
  overview,
  scope,
  signalDetails,
  specifications,
  value,
} from './tdkDesignB.js';

export const fields = [
  field('kimlik', 'Sistem veya KE kimliği ve proje tarafları', 'System or CI identification and project participants'),
  ...overview,
  field('arayuzler', 'Arayüz sınırları ve genel bağlantı şeması', 'Interface boundaries and connection diagram'),
  field('mekanik', 'Mekanik ve fiziksel arayüzlerin kapsamı', 'Scope of mechanical and physical interfaces'),
  field(
    'mekanikDetay',
    'Boyutlar, montaj, hizalama ve çevre koşulları',
    'Dimensions, installation, alignment and environment',
  ),
  field('elektrik', 'Elektriksel arayüzlerin kapsamı', 'Scope of electrical interfaces'),
  field('elektrikDetay', 'Güç, sinyaller, kablaj ve koruma', 'Power, signals, wiring and protection'),
  field('veri', 'Veri arayüzlerinin kapsamı', 'Scope of data interfaces'),
  field('veriDetay', 'Protokol, mesaj biçimi ve zamanlama', 'Protocol, message format and timing'),
  ...notes,
];

const groups = [
  ['mekanik', 'mechanical', 'Mekanik/Fiziksel', 'Mechanical/Physical'],
  ['elektrik', 'electrical', 'Elektriksel', 'Electrical'],
  ['veri', 'data', 'Veri', 'Data'],
];

export const markers = [
  ...fields.map(({ key }) => marker('tdk31', key)),
  ...groups.flatMap(([key]) => ['liste', 'ozellik', 'uclar'].map((suffix) => 'tdk31.' + key + suffix)),
  'tdk31.veriprotokol',
  'tdk31.verimesaj',
];

export function blocks(ctx, helpers) {
  const result = commonBlocks('tdk31', fields, ctx, helpers);
  const { l, paragraph, purpose } = helpers;
  for (const [key, kind] of groups) {
    const rows = interfaces(ctx, kind);
    const prefix = 'tdk31.' + key;
    result[prefix + 'liste'] = form(ctx, purpose, kind, () =>
      rows.map((r) => [
        value(r.code),
        value(r.name),
        [value(r.revision), ...(r.needsReview === true ? [l('İnceleme gerekli', 'Review required')] : [])],
      ]),
    );
    result[prefix + 'ozellik'] = form(ctx, purpose, kind + 'spec', () =>
      specifications(rows, helpers, kind === 'data'),
    );
    const lines = (describe) => async (write) => {
      for (const r of rows) {
        const detail = describe(r);
        if (detail) await write(paragraph(value(r.code) + '   ' + detail));
      }
    };
    result[prefix + 'uclar'] = lines((r) => value(r.source) + ' → ' + value(r.target));
    if (kind === 'data') {
      result[prefix + 'protokol'] = lines((r) => (value(r.protocol) === '—' ? '' : value(r.protocol)));
      result[prefix + 'mesaj'] = lines((r) => signalDetails(r, l).join(', '));
    }
  }
  return result;
}

// Keep the original level 4 and 5 authoring slots even though the Word TOC stops at level 3.
const endpoints = [
  'Uclar',
  'Arayüzün Kaynağı ve Hedefi',
  'Source and Destination of Interface',
  'Başlangıç ve bitiş uçlarını bağlantı kodlarıyla gösterin.',
  'Give the connection identifiers at both ends.',
];
const ground = [
  'Toprak',
  'Topraklama',
  'Grounding',
  'Toprak bağlantılarını ve direnç sınırlarını belirtin.',
  'Identify ground connections and resistance limits.',
];
const safety = [
  'Emniyet',
  'Emniyet ve Güvenlik',
  'Safety and Security',
  'Tehlikeleri ve koruma önlemlerini belirtin.',
  'Identify hazards and protective measures.',
];
const other = [
  'Diger',
  'Diğer',
  'Other',
  'Bu gruptaki ek kısıtları arayüz koduyla belirtin.',
  'List additional constraints by interface code.',
];
const properties = {
  mechanical: [
    endpoints,
    [
      'Boyut',
      'Boyutlar (form faktörü vb.)',
      'Dimensions',
      'Ölçüleri, toleransları ve boyut standardını verin.',
      'Specify dimensions, tolerances and the applicable form factor.',
    ],
    ['Agirlik', 'Ağırlık', 'Weight', 'Ağırlığı birimiyle verin.', 'Give the weight and its unit.'],
    [
      'Konnektor',
      'Konnektörler',
      'Connectors',
      'Konnektörleri yerleşim çiziminde gösterin.',
      'Locate connectors on the layout drawing.',
    ],
    [
      'Tasima',
      'Taşıma',
      'Handling',
      'Kaldırma noktalarını ve taşıma sınırlarını belirtin.',
      'Specify lifting points and handling limits.',
    ],
    [
      'Montaj',
      'Montaj',
      'Assembling and Installation',
      'Montaj yerini ve sırasını gösterin.',
      'Show mounting locations and installation order.',
    ],
    [
      'Malzeme',
      'Montaj Malzemeleri',
      'Installation Tools',
      'Bağlantı elemanlarını ve el aletlerini listeleyin.',
      'List fasteners and tools.',
    ],
    [
      'Kullanici',
      'Kullanıcı Arayüzü',
      'Physical User Interface',
      'Kulp ve tutamaçların yerini gösterin.',
      'Show handles and grips.',
    ],
    safety,
    [
      'Isi',
      'Isı Yayımı',
      'Heat Dissipation',
      'Yayılan ısıyı çalışma moduna göre verin.',
      'Give heat dissipation by operating mode.',
    ],
    [
      'Ses',
      'Akustik Gürültü',
      'Acoustic Noise',
      'Gürültü düzeyi ve ölçüm mesafesini verin.',
      'Give noise level and measurement distance.',
    ],
    [
      'Sogutma',
      'Soğutma ve Havalandırma',
      'Cooling and Ventilation',
      'Hava akışı, sıcaklık ve basınç sınırlarını belirtin.',
      'Specify airflow, temperature and pressure limits.',
    ],
    [
      'Hiza',
      'Fiziksel Ayar/Hizalama Özellikleri ve Hassasiyeti',
      'Physical Adjustment/Alignment Specifications and Precision',
      'Hizalama yöntemini ve toleransı belirtin.',
      'State the alignment method and tolerance.',
    ],
    ground,
    [
      'Denge',
      'Ağırlık Dengesi/Dağılımı',
      'Weight Balance and Distribution',
      'Taşıma ve işletmedeki denge sınırlarını verin.',
      'Give balance limits during transport and operation.',
    ],
    [
      'Yuk',
      'Suni Yük İhtiyaçları',
      'Dummy Load Requirements',
      'Gerekli suni yükleri belirtin.',
      'Specify any required dummy loads.',
    ],
    [
      'Ortam',
      'Çalışma Ortamı',
      'Operational Environment',
      'Ortam koşullarını ve izin verilen sınırları belirtin.',
      'Specify operating conditions and limits.',
    ],
    [
      'Titresim',
      'Şok ve Titreşim Koşulları/Kısıtları',
      'Shock and Vibration Limits',
      'Şok ve titreşim sınırlarını eksenlere göre belirtin.',
      'State shock and vibration limits by axis.',
    ],
    [
      'Hareket',
      'Hareket Özellikleri',
      'Motion Specifications',
      'İvme, yavaşlama ve yük sınırlarını belirtin.',
      'Give acceleration, deceleration and load limits.',
    ],
    other,
  ],
  electrical: [
    endpoints,
    [
      'Tip',
      'Arayüz Tipi',
      'Interface Type',
      'Bağlantının hangi işlevi taşıdığını belirtin.',
      'State the function of the connection.',
    ],
    [
      'Tanim',
      'Arayüz Tanımı',
      'Interface Definition',
      'Gerilim, akım, frekans, sinyal ve sonlandırma sınırlarını verin.',
      'Give voltage, current, frequency, signal and termination limits.',
    ],
    [
      'Kullanici',
      'Elektriksel Kullanıcı Arayüzü',
      'Electrical User Interface',
      'Anahtar, gösterge ve ikazların işlevini belirtin.',
      'Explain switch, indicator and warning functions.',
    ],
    ground,
    safety,
    [
      'Kablo',
      'Kablaj',
      'Wiring and Harnessing',
      'Kablo tipini, kaybı, uzunluk ve bükülme sınırlarını verin.',
      'Give cable type, loss, length and bend limits.',
    ],
    [
      'Konnektor',
      'Konnektörler',
      'Connectors',
      'Pinleri, arka kabuğu ve renk kodlarını gösterin.',
      'Show pins, backshells and color codes.',
    ],
    ['Etiket', 'Etiketleme', 'Labelling', 'Etiket içeriğini ve yerini belirtin.', 'Specify label text and placement.'],
    [
      'Filtre',
      'Filtreleme',
      'Shielding/Filtering',
      'Ekranlama ve filtreleme ihtiyaçlarını belirtin.',
      'Specify shielding and filtering needs.',
    ],
    [
      'Uyum',
      'Elektromanyetik Etkileşim/Uyumluluk',
      'Electromagnetic Interference and Compatibility',
      'Girişim ve uyumluluk sınırlarını belirtin.',
      'Specify interference and compatibility limits.',
    ],
    other,
  ],
  data: [
    endpoints,
    [
      'Seviye',
      'Arayüz Seviyesi',
      'Interface Level',
      'Aktarımın gerçekleştiği katmanı belirtin.',
      'Identify the transfer layer.',
    ],
    [
      'Protokol',
      'Arayüz Protokolü',
      'Interface Protocol',
      'Protokolün sürümünü ve bağlantı kurallarını verin.',
      'Specify the protocol revision and connection rules.',
    ],
    [
      'Mesaj',
      'Arayüz Mesajı',
      'Interface Message',
      'Mesaj alanlarını bit sırası, uzunluk, birim, aralık, varsayılan değer ve sıklıkla tanımlayın.',
      'Specify bit order, size, unit, range, default value and frequency for each message field.',
    ],
    other,
  ],
};

function groupSections([key, kind, tr, en]) {
  const source = { auto: kind + 'Interfaces', action: 'interfaces' };
  const name = tr + (kind === 'data' ? ' Arayüzleri' : ' Arayüzler');
  return [
    heading(
      key,
      2,
      name,
      en + ' Interfaces',
      'Bu gruptaki bağlantıların kapsamını ve ortak şemalarını verin.',
      'Describe the scope and common diagrams for these connections.',
      { field: key, ...source },
    ),
    heading(
      key + 'Liste',
      3,
      (kind === 'data' ? name : tr + ' Arayüz') + ' Listesi',
      'List of ' + en + ' Interfaces',
      'Her kodun adını, uçlarını ve revizyonunu kontrol edin. İnceleme bekleyenleri belirtin.',
      'Check names, endpoints and revisions by code. Identify interfaces awaiting review.',
      source,
    ),
    heading(
      key + 'Detay',
      3,
      tr + ' Arayüz Tanımlamaları',
      en + ' Interface Identifications',
      'Listedeki her arayüzün özelliklerini ve gereksinimlerle testlere bağlantılarını açıklayın.',
      'Describe each listed interface and its links to requirements and tests.',
      { field: key + 'Detay', ...source },
    ),
    heading(
      key + 'Ozellik',
      4,
      tr + ' Arayüz Özellikleri',
      en + ' Interface Characteristics',
      'Aşağıdaki özellikleri arayüz koduna göre ayırın. Çizimlere sürümleriyle atıf yapın.',
      'Distinguish the following characteristics by interface code. Cite drawings by revision.',
    ),
    ...properties[kind].map(([suffix, title, english, helpTr, helpEn]) =>
      heading(
        key + suffix,
        5,
        title,
        english,
        helpTr,
        helpEn,
        ['Uclar', 'Protokol', 'Mesaj'].includes(suffix) ? source : undefined,
      ),
    ),
  ];
}

export const purpose = {
  content: 'structured',
  sections: [
    ...scope(
      'Kontrol edilen arayüzlerin sınırlarını ve sorumlu tarafları belirleyin.',
      'Define the boundaries of the controlled interfaces and the responsible parties.',
      'Sistemi veya konfigürasyon elemanını, müşteriyi, kullanıcıyı ve geliştiriciyi tanıtın.',
      'Identify the system or configuration item, customer, user and developer.',
    ),
    heading(
      'arayuzler',
      1,
      'Arayüz Tanımları',
      'Interface Identifications',
      'Arayüzlerin genel bağlantı şemasını verin ve uçları proje kodlarıyla işaretleyin.',
      'Provide an overall connection diagram and label endpoints with project codes.',
      { field: 'arayuzler', action: 'interfaces', auto: 'interfaces' },
    ),
    ...groups.flatMap(groupSections),
    ...closing,
  ],
};
