// ============================================================================
//  docTypeFeatures.js — V6 (S2): belge tipi farklari VERI olarak.
//
//  Bugune kadar belge tiplerinin davranis farklari kodda `role === '…'`
//  dallariyla yaziliydi (uyum takibi, icerik alma, TDAP yontem tablosu, V
//  diyagramindaki yer, listelerde gorunme). Bu modul bu farklari tek bir
//  cozumleyicide toplar:
//
//    featuresOf(type) = { ...ROLE_DEFAULTS[type.role ?? 'generic'],
//                         listed: !type.generated,          (uretilen rapor tipi; rapor rolu de false)
//                         ...gecerli(type.features) }
//
//  `DocumentType.features` (Json, varsayilan {}) yalniz kullanicinin role gore
//  DEGISTIRDIGI anahtarlari tutar; bos nesne = bugunku davranis. Okumada
//  bilinmeyen anahtar ve gecersiz deger yok sayilir (ornegin eski bir proje
//  sablonundan gelen bozuk veri); yazmada (POST / PATCH /document-types)
//  `normalizeFeatures` beyaz listeyle dogrular (400 INVALID_FEATURES).
//
//  Anahtarlar:
//    complianceTracked  boolean   maddeleri uyum sutunlari tasir (PUT/PATCH /compliance)
//    acceptsIngestion   boolean   musteri belgesi icerik alma / revizyon hedefi
//    tableView          { preset, scope }  belgenin Tablo gorunumunun varsayilani
//    wordTable          'methods' | null   Word ciktisina eklenen tablo (TDAP yontem tablosu)
//    vArm               'left' | 'right' | 'top' | 'none'  V diyagramindaki kol
//    vLevel             'customer' | 'system' | 'subsystem' | null  V seviyesi
//    listed             boolean   seciciler, listeler ve aktarma hedeflerinde gorunur
//
//  Ayni kurallar frontend/src/utils/docTypeFeatures.js'te aynalanir; ortak test
//  vektoru backend/tests/fixtures/docTypeFeatures.json (iki taraf da okur).
//  Bu dosya SAFTIR (veritabani, ag ya da istek kapsami yok).
// ============================================================================

export const FEATURE_KEYS = Object.freeze([
  'complianceTracked',
  'acceptsIngestion',
  'tableView',
  'wordTable',
  'vArm',
  'vLevel',
  'listed',
]);
export const V_ARMS = Object.freeze(['left', 'right', 'top', 'none']);
export const V_LEVELS = Object.freeze(['customer', 'system', 'subsystem']);
export const TABLE_PRESETS = Object.freeze(['tidm', 'gim', 'dm', 'document', 'methods']);
export const TABLE_SCOPES = Object.freeze(['document', 'project']);
export const WORD_TABLES = Object.freeze(['methods']);

const DOC_TABLE = Object.freeze({ preset: 'document', scope: 'document' });
const base = (over) =>
  Object.freeze({
    complianceTracked: false,
    acceptsIngestion: false,
    tableView: DOC_TABLE,
    wordTable: null,
    vArm: 'none',
    vLevel: null,
    listed: true,
    ...over,
  });

/**
 * Rol varsayilanlari: bugunku kod dallarinin birebir karsiligi.
 *  - customer: uyum (compliance.js), icerik alma (ingestion.js), V sol kol musteri seviyesi
 *  - system / subsystem: V sol kol, kendi seviyesi
 *  - test-plan: V'nin ustunde (karar 8), proje kapsamli yontem tablosu + Word yontem tablosu
 *  - test-description: V sag kol (seviyesi eslestirmeden gelir)
 *  - software-high / software-low / report / generic: V'de yeri yok
 *  - report: listelenmez (listed:false; seciciler / aktarma hedefleri / yeni proje formu)
 */
export const ROLE_DEFAULTS = Object.freeze({
  customer: base({
    complianceTracked: true,
    acceptsIngestion: true,
    tableView: Object.freeze({ preset: 'tidm', scope: 'document' }),
    vArm: 'left',
    vLevel: 'customer',
  }),
  system: base({ acceptsIngestion: true, vArm: 'left', vLevel: 'system' }),
  subsystem: base({ acceptsIngestion: true, vArm: 'left', vLevel: 'subsystem' }),
  'test-plan': base({
    tableView: Object.freeze({ preset: 'methods', scope: 'project' }),
    wordTable: 'methods',
    vArm: 'top',
  }),
  'test-description': base({ acceptsIngestion: true, vArm: 'right' }),
  'software-high': base({}),
  'software-low': base({}),
  // Rapor tipi (sahip karari, V6 dalga 1): listelenmez = bugunku davranis (aktarma hedeflerinde,
  // belge zinciri seridinde ve yeni proje formunda rol 'report' gosterilmiyordu).
  report: base({ listed: false }),
  generic: base({}),
});

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Tek bir anahtarin degerini dogrular; gecersizse `undefined` (hata degil). */
function cleanValue(key, v) {
  switch (key) {
    case 'complianceTracked':
    case 'acceptsIngestion':
    case 'listed':
      return typeof v === 'boolean' ? v : undefined;
    case 'tableView': {
      if (!isPlainObject(v)) return undefined;
      const keys = Object.keys(v);
      if (keys.some((k) => k !== 'preset' && k !== 'scope')) return undefined;
      if (!TABLE_PRESETS.includes(v.preset) || !TABLE_SCOPES.includes(v.scope)) return undefined;
      return { preset: v.preset, scope: v.scope };
    }
    case 'wordTable':
      return v === null || WORD_TABLES.includes(v) ? v : undefined;
    case 'vArm':
      return V_ARMS.includes(v) ? v : undefined;
    case 'vLevel':
      return v === null || V_LEVELS.includes(v) ? v : undefined;
    default:
      return undefined;
  }
}

/**
 * Saklanan `features` nesnesinin yalniz gecerli anahtarlarini dondurur (okuma yolu; hata atmaz).
 * @returns {object} beyaz listedeki, degeri gecerli anahtarlar (sabit FEATURE_KEYS sirasinda)
 */
export function storedFeatures(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const k of FEATURE_KEYS) {
    if (!own(raw, k)) continue;
    const v = cleanValue(k, raw[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** Rolun varsayilanlari (bilinmeyen rol = generic). Yeni bir nesne dondurur. */
export function roleDefaults(role) {
  const d = ROLE_DEFAULTS[role] || ROLE_DEFAULTS.generic;
  return { ...d, tableView: { ...d.tableView } };
}

/**
 * Belge tipinin etkin ozellikleri. `type` bir DocumentType satiri ya da DTO'su
 * ({ role, generated, features }); eksik alanlar bugunku varsayilanla cozulur.
 */
export function featuresOf(type) {
  const t = type || {};
  const out = roleDefaults(t.role ?? 'generic');
  if (t.generated === true) out.listed = false;
  return { ...out, ...storedFeatures(t.features) };
}

/**
 * Yazma yolu dogrulamasi (POST / PATCH /document-types `features`). Bilinmeyen
 * anahtar ya da gecersiz deger 400 INVALID_FEATURES olarak reddedilir.
 * @param {(msg:string, status:number, code:string)=>Error} bad hata ureticisi
 * @returns {object} saklanacak nesne (yalniz verilen anahtarlar)
 */
export function normalizeFeatures(raw, bad) {
  const fail = (msg) => {
    throw bad(msg, 400, 'INVALID_FEATURES');
  };
  if (!isPlainObject(raw)) fail('features bir nesne olmalıdır.');
  const out = {};
  for (const k of Object.keys(raw)) {
    if (!FEATURE_KEYS.includes(k))
      fail(
        `Bilinmeyen doküman türü özelliği: "${String(k).slice(0, 48)}". İzin verilenler: ${FEATURE_KEYS.join(', ')}.`,
      );
    const v = cleanValue(k, raw[k]);
    if (v === undefined) fail(`"${k}" özelliğinin değeri geçersiz. ${FEATURE_HINTS[k]}`);
    out[k] = v;
  }
  return storedFeatures(out);
}

const FEATURE_HINTS = Object.freeze({
  complianceTracked: 'true veya false olmalıdır.',
  acceptsIngestion: 'true veya false olmalıdır.',
  listed: 'true veya false olmalıdır.',
  tableView: `{ "preset": ${TABLE_PRESETS.join(' | ')}, "scope": ${TABLE_SCOPES.join(' | ')} } olmalıdır.`,
  wordTable: `${WORD_TABLES.join(' | ')} ya da null olmalıdır.`,
  vArm: `${V_ARMS.join(' | ')} olmalıdır.`,
  vLevel: `${V_LEVELS.join(' | ')} ya da null olmalıdır.`,
});

/** Iki ozellik nesnesi ayni mi (anahtar sirasindan bagimsiz). */
export function sameFeatures(a, b) {
  const x = storedFeatures(a);
  const y = storedFeatures(b);
  const kx = Object.keys(x);
  if (kx.length !== Object.keys(y).length) return false;
  return kx.every((k) => own(y, k) && JSON.stringify(x[k]) === JSON.stringify(y[k]));
}
