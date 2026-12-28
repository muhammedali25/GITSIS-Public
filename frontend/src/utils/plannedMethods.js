// ============================================================================
//  plannedMethods.js — "Planlanan doğrulama yöntemi" (gereksinim) için TEK ortak yardımcı (saf işlevler).
//  Sunucu alanı `Requirement.plannedVerificationMethod` tek METİNdir: `null` ya da kararlı anahtarların
//  kanonik sırada, yinelemesiz, virgülle birleşimi ("T", "T,A", "D,C,I"). Tek değerli eski kayıt aynen geçerli.
//  Kararlı anahtar API'de kalır; gösterilen KOD dile bağlıdır (TR: D -> G, C -> UB, I -> M; EN: C -> CoC).
//  Test tarafındaki `verificationMethod` (Test / Analysis / …) bu dosyanın konusu DEĞİLDİR.
// ============================================================================

/** Kanonik sıra (her yerde bu sıra kullanılır). */
export const PLANNED_METHOD_KEYS = Object.freeze(['T', 'D', 'A', 'C', 'I', 'E'])

const DEFS = Object.freeze({
  T: { tr: ['T', 'Test'], en: ['T', 'Test'] },
  D: { tr: ['G', 'Gösterim'], en: ['D', 'Demonstration'] },
  A: { tr: ['A', 'Analiz'], en: ['A', 'Analysis'] },
  C: { tr: ['UB', 'Uygunluk Belgesi'], en: ['CoC', 'Certificate of Conformance'] },
  I: { tr: ['M', 'Muayene'], en: ['I', 'Inspection'] },
  E: {
    tr: ['ÇBE', 'Çizimler, Bağlantılar, Ekipman'],
    en: ['DCE', 'Drawings, Connections, Equipment'],
  },
})

const langOf = (lang) => (lang === 'en' ? 'en' : 'tr')

/** Metin ("T,A"), dizi (["T","A"]) ya da null -> kanonik sıralı, yinelemesiz, yalnız bilinen anahtarlar. */
export function parsePlannedMethods(value) {
  if (value == null || value === '') return []
  const parts = Array.isArray(value) ? value : String(value).split(/[,;\s]+/)
  const seen = new Set(parts.map((p) => String(p ?? '').trim()).filter(Boolean))
  return PLANNED_METHOD_KEYS.filter((k) => seen.has(k))
}

/** Anahtarlar (ya da metin) -> kanonik virgüllü metin; boşsa null. */
export function joinPlannedMethods(keys) {
  const list = parsePlannedMethods(keys)
  return list.length ? list.join(',') : null
}

/** Kanonik metin biçimi ('' = boş). Karşılaştırma ve form durumu için. */
export const canonicalPlannedMethods = (value) => joinPlannedMethods(value) || ''

/** Planlanan yöntemler bu anahtarı içeriyor mu? */
export const hasPlannedMethod = (value, key) => parsePlannedMethods(value).includes(key)

/** Bir anahtarı ekle / çıkar -> kanonik metin ('' = boş). */
export function togglePlannedMethod(value, key, on) {
  const cur = parsePlannedMethods(value)
  const want = on === undefined ? !cur.includes(key) : Boolean(on)
  const next = want ? [...cur, key] : cur.filter((k) => k !== key)
  return canonicalPlannedMethods(next)
}

/** Dile göre kısa kod (TR: T, G, A, UB, M; EN: T, D, A, CoC, I). Bilinmeyen anahtar aynen döner. */
export function plannedMethodCode(key, lang) {
  return DEFS[key]?.[langOf(lang)][0] ?? String(key ?? '')
}

/** Dile göre ad. Bilinmeyen anahtar aynen döner. */
export function plannedMethodName(key, lang) {
  return DEFS[key]?.[langOf(lang)][1] ?? String(key ?? '')
}

/** Tek yöntemin tam yazımı: "G — Gösterim". */
export const plannedMethodFull = (key, lang) =>
  `${plannedMethodCode(key, lang)} — ${plannedMethodName(key, lang)}`

/** Kodların kısa yazımı: "T, G". Boşsa ''. */
export const plannedMethodCodes = (value, lang) =>
  parsePlannedMethods(value)
    .map((k) => plannedMethodCode(k, lang))
    .join(', ')

/** Adların yazımı: "Test, Gösterim". Boşsa ''. */
export const plannedMethodNames = (value, lang) =>
  parsePlannedMethods(value)
    .map((k) => plannedMethodName(k, lang))
    .join(', ')

/**
 * Değerin okunur yazımı. Kısa: "T, G"; uzun: "T — Test, G — Gösterim". Boşsa ''.
 * Hiç bilinen anahtar yoksa (beklenmeyen eski değer) ham metin kaybolmasın diye aynen döner.
 */
export function plannedMethodsLabel(value, lang, { short = false } = {}) {
  const keys = parsePlannedMethods(value)
  if (!keys.length) return value == null || Array.isArray(value) ? '' : String(value).trim()
  return keys
    .map((k) => (short ? plannedMethodCode(k, lang) : plannedMethodFull(k, lang)))
    .join(', ')
}

/** Seçenek listesi (kanonik sıra): [{ key, code, label }]. */
export const plannedMethodOptions = (lang) =>
  PLANNED_METHOD_KEYS.map((key) => ({
    key,
    code: plannedMethodCode(key, lang),
    label: plannedMethodName(key, lang),
  }))
