// ============================================================================
//  docProfiles.js — Faz 1 (Karar 1 ve 5): proje profilleri ve belge tipi
//  katalogu. Profiller VERIDIR (kod dali degil): proje acilirken secilen profil
//  projenin DocumentType satirlarini (ve gerekiyorsa oznitelik tanimlarini)
//  tohumlar; proje yurutucusu sonradan tipleri ekler/duzenler/pasiflestirir.
//
//  Belge tipi alanlari (DocumentType ile ayni):
//    key, name, shortCode, role, description, nodeKinds[], reqTypes[],
//    testTypes[], idPrefix, repeatable, optional, generated, features, sortIndex
//  features (V6): tip davranis farklari veri olarak (docTypeFeatures.js); tohum
//  rol varsayilanlarini ACIKCA yazar.
//  role (raporlar belgeyi bu rolle yorumlar):
//    customer | system | subsystem | test-plan | test-description |
//    software-high | software-low | report | generic
//  Arac standartlara uygunluk IDDIA ETMEZ; profil yalniz beklenen izlenebilirlik
//  yapisini hazir sunar.
// ============================================================================
import { REQ_TYPE, TEST_TYPE } from './constants.js';
import { roleDefaults } from './docTypeFeatures.js';

export const NODE_KINDS = ['heading', 'requirement', 'text', 'testItem', 'clause'];
export const DOCUMENT_ROLES = [
  'customer',
  'system',
  'subsystem',
  'test-plan',
  'test-description',
  'software-high',
  'software-low',
  'report',
  'generic',
];
export const DOCUMENT_STATUSES = ['draft', 'in_review', 'approved', 'obsolete'];

const REQ_NODES = ['heading', 'text', 'requirement'];
const TEST_NODES = ['heading', 'text', 'testItem'];

const GENERAL_TYPES = [
  {
    key: 'customer-requirements',
    // Sahip kararı 6 (24.11.2026): varsayılan ad "Teknik İster Dokümanı" (TİD). İkinci tur kararı 9:
    // birden çok müşteri belgesi yeniden serbest (şartname + ek isterler + standartlar) -> repeatable.
    // Müşteriden gelen yeni SÜRÜM yine aynı belgenin revizyonu olarak içe alınır (kullanıcı seçer).
    // Yalnız YENİ projeler: mevcut projelerin tip satırları proje verisidir, değiştirilmez.
    name: 'Teknik İster Dokümanı',
    shortCode: 'TİD',
    repeatable: true,
    role: 'customer',
    description: 'Müşteri teknik şartnamesinden çıkarılan maddeler (kaynak belge yapısıyla).',
    nodeKinds: ['heading', 'text', 'requirement', 'clause'],
    reqTypes: [REQ_TYPE.GENERIC],
    testTypes: [],
    idPrefix: 'USR',
  },
  {
    key: 'system-requirements',
    name: 'Sistem Gereksinim Dokümanı',
    shortCode: 'SGD',
    role: 'system',
    description: 'Müşteri isterlerinden türetilen sistem gereksinimleri.',
    nodeKinds: REQ_NODES,
    reqTypes: [REQ_TYPE.GENERIC],
    testTypes: [],
    idPrefix: 'SYS',
  },
  {
    key: 'test-evaluation-master-plan',
    name: 'Test ve Değerlendirme Ana Planı',
    shortCode: 'TDAP',
    role: 'test-plan',
    // İkinci tur kararı 8: bir seviyeye bağlı değildir; tüm seviyelerin doğrulamasını planlar
    // (gereksinim başına yöntem tablosu belgenin içinde gösterilir).
    description: 'Doğrulamanın genel planı: her gereksinim hangi yöntemle doğrulanacak; genel yaklaşım.',
    nodeKinds: TEST_NODES,
    reqTypes: [],
    testTypes: [TEST_TYPE.GENERIC],
    idPrefix: 'TC-SYS',
  },
  {
    key: 'subsystem-requirements',
    name: 'Alt Sistem Gereksinim Dokümanı',
    shortCode: 'ASGD',
    role: 'subsystem',
    description: 'Alt sistem (yazılım/donanım) gereksinimleri; isteğe bağlı, alt sistem başına tekrarlanabilir.',
    nodeKinds: REQ_NODES,
    reqTypes: [REQ_TYPE.GENERIC],
    testTypes: [],
    idPrefix: 'SW',
    repeatable: true,
    optional: true,
  },
  {
    key: 'test-description',
    name: 'Test Açıklama Dokümanı',
    shortCode: 'TAD',
    role: 'test-description',
    description: 'Test prosedürleri ve test maddeleri; seviye başına tekrarlanabilir (kabul, sistem, alt sistem).',
    nodeKinds: TEST_NODES,
    reqTypes: [],
    // İkinci tur kararı 8: müşteri seviyesinin karşılığı kabul testleridir (ayrı test açıklama belgesi).
    testTypes: [TEST_TYPE.GENERIC],
    idPrefix: 'TC-SUB',
    repeatable: true,
  },
  // V6 (S2): üretilen rapor tipleri DM / GIM artık tohumlanmaz; matrisler Bağ matrisinin
  // hazır sütun setleridir. Mevcut projelerdeki satırlar `deactivateGeneratedDocumentTypes`
  // ile pasifleştirilir (silinmez).
];

const INTERFACE_CONTROL = {
  key: 'interface-control',
  name: 'Arayüz Kontrol Belgesi',
  shortCode: 'ICD',
  role: 'generic',
  description: 'Bir arayüzün iki ucunu ve aralarında geçerli gereksinimleri tanımlayan belge.',
  nodeKinds: REQ_NODES,
  reqTypes: [REQ_TYPE.GENERIC],
  testTypes: [],
  idPrefix: 'IF',
  repeatable: true,
  optional: true,
};

const DO178C_EXTRA_TYPES = [
  {
    key: 'software-high-level-requirements',
    name: 'Yazılım Üst Düzey Gereksinimleri (HLR)',
    shortCode: 'HLR',
    role: 'software-high',
    description: 'DO-178C üst düzey yazılım gereksinimleri; türetilmiş gereksinimler gerekçesiyle işaretlenir.',
    nodeKinds: REQ_NODES,
    reqTypes: [REQ_TYPE.GENERIC],
    testTypes: [],
    idPrefix: 'SW',
    repeatable: true,
  },
  {
    key: 'software-low-level-requirements',
    name: 'Yazılım Alt Düzey Gereksinimleri (LLR)',
    shortCode: 'LLR',
    role: 'software-low',
    description: 'DO-178C alt düzey yazılım gereksinimleri (tasarım). Bağımsız gözden geçirme notu belgede tutulur.',
    nodeKinds: REQ_NODES,
    reqTypes: [REQ_TYPE.GENERIC],
    testTypes: [],
    idPrefix: 'SW',
    repeatable: true,
  },
];

/**
 * Test açıklama belgesi alanları (kurum test şablonu): yeni sütun yok, proje öznitelikleri.
 * `general` ve `do178c` profilleri yeni projelere tohumlar; mevcut projelere otomatik EKLENMEZ,
 * profil farkı (`profile-diff/apply`) ile alınabilir. Belge çıktısı dolu olanları test maddesinde basar.
 * Etiketler profilin dilindedir (TR); EN karşılıkları: Test Inputs, Evaluation Criteria,
 * Assumptions and Constraints (öznitelik yöneticisinden yeniden adlandırılabilir).
 */
export const TEST_DESCRIPTION_ATTRIBUTES = Object.freeze([
  { entityType: 'testcase', key: 'test_inputs', label: 'Test Girdileri', dataType: 'text' },
  { entityType: 'testcase', key: 'evaluation_criteria', label: 'Değerlendirme Kriteri', dataType: 'text' },
  { entityType: 'testcase', key: 'assumptions_constraints', label: 'Varsayım ve Kısıtlar', dataType: 'text' },
]);

/** Tohumlanan etiketlerin EN karşılıkları (belge çıktısı EN iken, etiket hâlâ tohum değerindeyse kullanılır). */
export const TEST_DESCRIPTION_ATTRIBUTE_EN = Object.freeze({
  test_inputs: 'Test Inputs',
  evaluation_criteria: 'Evaluation Criteria',
  assumptions_constraints: 'Assumptions and Constraints',
});

/** Profil katalogu (salt veri). */
export const PROJECT_PROFILES = Object.freeze({
  general: {
    key: 'general',
    name: 'Genel sistem mühendisliği',
    description:
      'Teknik İster Dokümanı, Sistem Gereksinim Dokümanı, Test ve Değerlendirme Ana Planı, alt sistem gereksinim ' +
      'dokümanları (isteğe bağlı), test açıklama dokümanları, doğrulama ve izlenebilirlik matrisleri.',
    documentTypes: [...GENERAL_TYPES, INTERFACE_CONTROL],
    attributeDefs: [...TEST_DESCRIPTION_ATTRIBUTES],
    notes: [],
  },
  do178c: {
    key: 'do178c',
    name: 'DO-178C / DO-254 destekli',
    description:
      'Genel profile ek: yazılım üst/alt düzey gereksinim belgeleri, tasarım güvence seviyesi, türetilmiş ' +
      'gereksinim işareti ve gerekçesi, bağımsız gözden geçirme notu. Araç uygunluk iddia etmez.',
    documentTypes: [...GENERAL_TYPES, ...DO178C_EXTRA_TYPES],
    attributeDefs: [
      ...TEST_DESCRIPTION_ATTRIBUTES,
      { entityType: 'requirement', key: 'derived', label: 'Türetilmiş Gereksinim', dataType: 'boolean' },
      { entityType: 'requirement', key: 'derived_rationale', label: 'Türetme Gerekçesi', dataType: 'text' },
      {
        entityType: 'requirement',
        key: 'independence_note',
        label: 'Bağımsız Gözden Geçirme Notu',
        dataType: 'text',
      },
    ],
    notes: [
      'Tasarım güvence seviyesi mevcut "DAL Level" özniteliğiyle tutulur.',
      'Türetilmiş gereksinimler "derived" ve "derived_rationale" öznitelikleriyle işaretlenir.',
    ],
  },
  empty: {
    key: 'empty',
    name: 'Boş',
    description: 'Proje Yürütücüsü doküman türlerini kendisi tanımlar.',
    documentTypes: [],
    attributeDefs: [],
    notes: [],
  },
});

export const PROFILE_KEYS = Object.keys(PROJECT_PROFILES);
export const DEFAULT_PROFILE = 'general';

/** Profil -> sortIndex atanmis belge tipi tanimlari. */
export function profileDocumentTypes(profileKey) {
  const p = PROJECT_PROFILES[profileKey];
  if (!p) return [];
  return p.documentTypes.map((t, i) => ({
    repeatable: false,
    optional: false,
    generated: false,
    idPrefix: null,
    ...t,
    features: t.features ? { ...t.features } : roleDefaults(t.role),
    sortIndex: (i + 1) * 10,
  }));
}

/** Liste ucu icin profil ozeti (GET /api/document-profiles). */
export function profileSummary(p) {
  return {
    key: p.key,
    name: p.name,
    description: p.description,
    notes: p.notes,
    documentTypes: profileDocumentTypes(p.key),
    attributeDefs: p.attributeDefs,
  };
}

/**
 * Projeye profilin EKSIK belge tiplerini (ve oznitelik tanimlarini) ekler.
 * Var olan anahtarlara dokunmaz (proje uyarlamasi korunur). Cagiranin
 * istemcisi/transaction'i ile calisir.
 * @param {{documentTypes?: boolean}} [options] documentTypes=false: belge tipi eklenmez
 * @returns {Promise<{types:string[], attributes:string[]}>} eklenen anahtarlar
 */
export async function seedProfile(db, projectId, profileKey, { documentTypes = true } = {}) {
  // `documentTypes: false` (Belge haritasi: yeni proje belge tipsiz baslar) yalniz oznitelik tanimlarini tohumlar.
  const types = documentTypes ? profileDocumentTypes(profileKey) : [];
  const current = await db.documentType.findMany({ where: { projectId }, select: { key: true, shortCode: true } });
  const existing = new Set(current.map((t) => t.key));
  const occupiedIcdCode = current.some((t) => t.shortCode.toUpperCase() === INTERFACE_CONTROL.shortCode);
  const add = types.filter((t) => !existing.has(t.key) && (t.key !== INTERFACE_CONTROL.key || !occupiedIcdCode));
  if (add.length)
    await db.documentType.createMany({ data: add.map((t) => ({ projectId, ...t })), skipDuplicates: true });
  const attrs = PROJECT_PROFILES[profileKey]?.attributeDefs || [];
  const addedAttrs = [];
  if (attrs.length) {
    const have = new Set(
      (await db.attributeDefinition.findMany({ where: { projectId }, select: { entityType: true, key: true } })).map(
        (a) => `${a.entityType}|${a.key}`,
      ),
    );
    let order = 100;
    for (const a of attrs) {
      order += 1;
      if (have.has(`${a.entityType}|${a.key}`)) continue;
      await db.attributeDefinition.create({ data: { projectId, order, ...a } });
      addedAttrs.push(a.key);
    }
  }
  return { types: add.map((t) => t.key), attributes: addedAttrs };
}
