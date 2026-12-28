// ============================================================================
//  docTypeFeatures.js — V6: belge tipi farkları VERİ olarak (istemci aynası).
//
//  Sunucudaki backend/src/docTypeFeatures.js ile AYNI kurallar:
//    featuresOf(type) = { ...ROLE_DEFAULTS[type.role ?? 'generic'],
//                         listed: !type.generated,          (üretilen rapor tipi; rapor rolü de false)
//                         ...geçerli(type.features) }
//  `DocumentType.features` yalnız role göre DEĞİŞTİRİLEN anahtarları tutar; boş nesne =
//  bugünkü davranış. Okumada bilinmeyen anahtar / geçersiz değer yok sayılır.
//  Ortak test vektörü: backend/tests/fixtures/docTypeFeatures.json (iki taraf da okur).
//
//  Anahtarlar:
//    complianceTracked  boolean           maddeleri uyum sütunlarını taşır
//    acceptsIngestion   boolean           müşteri belgesi içe alma / revizyon hedefi
//    tableView          { preset, scope } belgenin Tablo görünümünün varsayılanı
//    wordTable          'methods' | null  Word çıktısına eklenen tablo (TDAP yöntem tablosu)
//    vArm               'left' | 'right' | 'top' | 'none'   V diyagramındaki kol
//    vLevel             'customer' | 'system' | 'subsystem' | null
//    listed             boolean           seçiciler, listeler ve aktarma hedeflerinde görünür
//  Saf modül.
// ============================================================================

export const FEATURE_KEYS = Object.freeze([
  'complianceTracked',
  'acceptsIngestion',
  'tableView',
  'wordTable',
  'vArm',
  'vLevel',
  'listed',
])
export const V_ARMS = Object.freeze(['left', 'right', 'top', 'none'])
export const V_LEVELS = Object.freeze(['customer', 'system', 'subsystem'])
export const TABLE_PRESETS = Object.freeze(['tidm', 'gim', 'dm', 'document', 'methods'])
export const TABLE_SCOPES = Object.freeze(['document', 'project'])
export const WORD_TABLES = Object.freeze(['methods'])

const DOC_TABLE = Object.freeze({ preset: 'document', scope: 'document' })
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
  })

/** Rol varsayılanları: bugünkü kod dallarının birebir karşılığı (sunucuyla aynı). */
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
  // Rapor tipi listelenmez (sunucuyla aynı karar; bugünkü davranış).
  report: base({ listed: false }),
  generic: base({}),
})

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** Tek anahtarın değerini doğrular; geçersizse `undefined`. */
function cleanValue(key, v) {
  switch (key) {
    case 'complianceTracked':
    case 'acceptsIngestion':
    case 'listed':
      return typeof v === 'boolean' ? v : undefined
    case 'tableView': {
      if (!isPlainObject(v)) return undefined
      if (Object.keys(v).some((k) => k !== 'preset' && k !== 'scope')) return undefined
      if (!TABLE_PRESETS.includes(v.preset) || !TABLE_SCOPES.includes(v.scope)) return undefined
      return { preset: v.preset, scope: v.scope }
    }
    case 'wordTable':
      return v === null || WORD_TABLES.includes(v) ? v : undefined
    case 'vArm':
      return V_ARMS.includes(v) ? v : undefined
    case 'vLevel':
      return v === null || V_LEVELS.includes(v) ? v : undefined
    default:
      return undefined
  }
}

/** Saklanan `features` nesnesinin yalnız geçerli anahtarları (sabit FEATURE_KEYS sırasında). */
export function storedFeatures(raw) {
  const out = {}
  if (!isPlainObject(raw)) return out
  for (const k of FEATURE_KEYS) {
    if (!own(raw, k)) continue
    const v = cleanValue(k, raw[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

/** Rolün varsayılanları (bilinmeyen rol = generic). Yeni bir nesne döndürür. */
export function roleDefaults(role) {
  const d = ROLE_DEFAULTS[role] || ROLE_DEFAULTS.generic
  return { ...d, tableView: { ...d.tableView } }
}

/**
 * Belge tipinin etkin özellikleri. `type` bir belge tipi DTO'su ({ role, generated, features });
 * eksik alanlar bugünkü varsayılanla çözülür. Tip yoksa generic.
 */
export function featuresOf(type) {
  const t = type || {}
  const out = roleDefaults(t.role ?? 'generic')
  if (t.generated === true) out.listed = false
  return { ...out, ...storedFeatures(t.features) }
}

/**
 * Ayar ekranı için yazma öncesi doğrulama (sunucudaki `normalizeFeatures` ile aynı kural;
 * sunucu yine de 400 INVALID_FEATURES ile karar verir).
 * @returns {{ ok: true, features: object } | { ok: false, key: string|null, reason: string }}
 *   reason: 'notObject' | 'unknownKey' | 'invalidValue'
 */
export function validateFeatures(raw) {
  if (!isPlainObject(raw)) return { ok: false, key: null, reason: 'notObject' }
  const out = {}
  for (const k of Object.keys(raw)) {
    if (!FEATURE_KEYS.includes(k)) return { ok: false, key: k, reason: 'unknownKey' }
    const v = cleanValue(k, raw[k])
    if (v === undefined) return { ok: false, key: k, reason: 'invalidValue' }
    out[k] = v
  }
  return { ok: true, features: storedFeatures(out) }
}

/**
 * Rol varsayılanından FARKLI olan anahtarlar: ayar ekranı PATCH gövdesine yalnız bunları
 * yazar (boş nesne = bugünkü davranış).
 */
export function featureOverrides(role, effective, { generated = false } = {}) {
  const d = featuresOf({ role, generated })
  const eff = storedFeatures(effective)
  const out = {}
  for (const k of Object.keys(eff)) {
    if (JSON.stringify(eff[k]) !== JSON.stringify(d[k])) out[k] = eff[k]
  }
  return out
}

/** Seçicilerde / listelerde / aktarma hedeflerinde gösterilir mi. */
export const isListedType = (type) => featuresOf(type).listed

/**
 * Belgeye özel tip (belge haritasında şablonsuz oluşturulan belgenin kendi tipi). Sunucu işareti
 * `type.dedicated` (yeni) ya da `type.exportProfile.dedicated` (eski) — ikisinden biri yeterli.
 * Bu tipler tip seçicilerinde gösterilmez; listede belgeleri tek "Belgeler" başlığında toplanır.
 */
export const isDedicatedType = (type) =>
  Boolean(type) && (type.dedicated === true || type.exportProfile?.dedicated === true)

/** Müşteri kaynağını içe alır mı (içe alma hedef tipi / revizyon hedefi). Tip yoksa false. */
export const acceptsIngestion = (type) => Boolean(type) && featuresOf(type).acceptsIngestion

/**
 * Yeni dosyayla güncellenebilir mi. İçerik aktarımına açık türler ile başlık ve metin taşıyan genel
 * dokümanlar. Üretilen raporlar, özgün Word/Excel dosyaları ve bulut bağlantıları güncellenmez.
 */
export function canReceiveFile(type) {
  if (!type || type.generated || type.nativeWord || type.nativeSpreadsheet) return false
  if (type.role === 'report' || type.role === 'test-plan') return false
  if (acceptsIngestion(type)) return true
  const kinds = type.nodeKinds || []
  return (
    ['structured', 'text'].includes(type.authoringPurpose) &&
    kinds.includes('heading') &&
    kinds.includes('text')
  )
}

/** Uyum izlenir mi (uyum sütunları / uyum ve izlenebilirlik seçicileri). Tip yoksa false. */
export const isComplianceTracked = (type) => Boolean(type) && featuresOf(type).complianceTracked

/** İki özellik nesnesi aynı mı (anahtar sırasından bağımsız). */
export function sameFeatures(a, b) {
  const x = storedFeatures(a)
  const y = storedFeatures(b)
  const kx = Object.keys(x)
  if (kx.length !== Object.keys(y).length) return false
  return kx.every((k) => own(y, k) && JSON.stringify(x[k]) === JSON.stringify(y[k]))
}
