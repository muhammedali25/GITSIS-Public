// ============================================================================
//  hazardUtils.js — Tehlike / risk modülünün saf yardımcıları (sözleşme 17). React yoktur; testle korunur.
//  Risk sınıfı gösterimi: renk TEMA belirteçlerinden (ton) gelir ve tek başına anlam taşımaz — her rozet
//  simge + sınıf adı taşır. Ton, sınıfın KABUL EDİLEBİLİRLİĞİNDEN türetilir (ayardaki serbest renk yalnız
//  küçük bir nokta olarak eklenir; kontrast garantisi tema belirteçlerindedir).
// ============================================================================

/** Kabul edilebilirlik -> { tone, glyph } (renk dışı ikinci sinyal: simge). */
export const ACCEPTABILITY_STYLE = {
  unacceptable: { tone: 'err', glyph: '✕' },
  requires_acceptance: { tone: 'warn', glyph: '▲' },
  acceptable: { tone: 'ok', glyph: '✓' },
}
const UNKNOWN_STYLE = { tone: 'neutral', glyph: '?' }

export const acceptabilityStyle = (acceptability) =>
  ACCEPTABILITY_STYLE[acceptability] || UNKNOWN_STYLE

/** Tehlike durumu -> rozet tonu + simge. */
export const HAZARD_STATUS_STYLE = {
  draft: { tone: 'neutral', glyph: '○' },
  open: { tone: 'info', glyph: '●' },
  controlled: { tone: 'violet', glyph: '◐' },
  accepted: { tone: 'ok', glyph: '✓' },
  closed: { tone: 'neutral', glyph: '■' },
  obsolete: { tone: 'neutral', glyph: '✕' },
}
export const hazardStatusStyle = (s) => HAZARD_STATUS_STYLE[s] || UNKNOWN_STYLE

/** Önlem doğrulama durumu -> rozet tonu + simge. */
export const VERIFICATION_STYLE = {
  none: { tone: 'neutral', glyph: '–' },
  pending: { tone: 'neutral', glyph: '○' },
  partial: { tone: 'warn', glyph: '◐' },
  verified: { tone: 'ok', glyph: '✓' },
  failed: { tone: 'err', glyph: '✕' },
  missing: { tone: 'neutral', glyph: '?' },
}
export const verificationStyle = (s) => VERIFICATION_STYLE[s] || UNKNOWN_STYLE

/** Ayardaki sınıf (anahtar) -> sınıf nesnesi ya da null. */
export const classOf = (settings, key) =>
  settings?.matrix?.classes?.find((c) => c.key === key) || null

/** Sınıf anahtarı için okunur ad (ayar yüklü değilse anahtar). */
export const classLabel = (settings, key) => (key ? classOf(settings, key)?.label || key : '')

/** Sınıfın görünümü: { label, tone, glyph, color }. */
export function classView(settings, key) {
  const c = classOf(settings, key)
  const st = acceptabilityStyle(c?.acceptability)
  return { label: c?.label || key || '', tone: st.tone, glyph: st.glyph, color: c?.color || null }
}

const cellKey = (sev, prob) => `${sev}|${prob}`
export { cellKey }

/** Matris hücresindeki sınıf nesnesi. */
export function cellClass(settings, sev, prob) {
  const m = settings?.matrix
  return m ? classOf(settings, m.cells?.[cellKey(sev, prob)]) : null
}

/** Tehlike listesini matris hücresine göre süzer (`kind`: 'initial' | 'residual'). */
export function filterByCell(rows, kind, sev, prob) {
  return (rows || []).filter((h) => h[kind]?.severity === sev && h[kind]?.probability === prob)
}

// --- Ayar düzenleyicisi ---------------------------------------------------------------------
/** Türkçe karakterleri sadeleştirip düzey anahtarı üretir (^[a-z][a-z0-9_-]{0,39}$); `taken` çakışmaz. */
export function slugKey(label, taken = []) {
  const fold = String(label || '')
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  let base = fold || 'duzey'
  if (!/^[a-z]/.test(base)) base = `d-${base}`
  base = base.slice(0, 36)
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let i = 2; i < 1000; i++) {
    const k = `${base}-${i}`
    if (!used.has(k)) return k
  }
  return `${base}-${used.size + 1}`
}

/** Sunucudan gelen etkin ayar -> düzenlenebilir derin kopya. */
export function settingsToDraft(settings) {
  const s = settings || {}
  const m = s.matrix || {}
  return {
    matrix: {
      severities: (m.severities || []).map((x) => ({ ...x })),
      probabilities: (m.probabilities || []).map((x) => ({ ...x })),
      classes: (m.classes || []).map((x) => ({
        ...x,
        acceptanceRoles: [...(x.acceptanceRoles || [])],
      })),
      cells: { ...(m.cells || {}) },
    },
    safetyLevels: (s.safetyLevels || []).map((x) => ({ ...x })),
    safetyRequirementTypes: [...(s.safetyRequirementTypes || [])],
    safetyRequirementAttribute: s.safetyRequirementAttribute || null,
    acceptance: {
      requireSignature: Boolean(s.acceptance?.requireSignature),
      fourEyes: Boolean(s.acceptance?.fourEyes),
    },
  }
}

/** Taslak -> sunucuya gidecek `settings` (rank dizi sırasından; boş alanlar temizlenir). */
export function draftToSettings(d) {
  const lvl = (x, i) => ({
    key: x.key,
    label: String(x.label || '').trim(),
    rank: i + 1,
    description: String(x.description || '').trim(),
  })
  return {
    matrix: {
      severities: d.matrix.severities.map(lvl),
      probabilities: d.matrix.probabilities.map(lvl),
      classes: d.matrix.classes.map((c, i) => ({
        key: c.key,
        label: String(c.label || '').trim(),
        rank: i + 1,
        acceptability: c.acceptability,
        acceptanceRoles: [...new Set(c.acceptanceRoles || [])],
        ...(c.color && /^#[0-9a-fA-F]{6}$/.test(c.color) ? { color: c.color } : {}),
      })),
      cells: { ...d.matrix.cells },
    },
    safetyLevels: d.safetyLevels.map((x, i) => ({
      key: String(x.key).trim(),
      label: String(x.label || '').trim() || String(x.key).trim(),
      ...(String(x.labelEn || '').trim() ? { labelEn: String(x.labelEn).trim() } : {}),
      rank: i + 1,
    })),
    safetyRequirementTypes: [...new Set(d.safetyRequirementTypes)],
    safetyRequirementAttribute: d.safetyRequirementAttribute || null,
    acceptance: {
      requireSignature: Boolean(d.acceptance.requireSignature),
      fourEyes: Boolean(d.acceptance.fourEyes),
    },
  }
}

export const draftChanged = (a, b) =>
  JSON.stringify(draftToSettings(a)) !== JSON.stringify(draftToSettings(b))

/**
 * İstemci tarafı ön denetim (sunucu esas). Dönüş: hata kodu listesi (i18n `hz.set.err.<kod>`).
 *  levels: şiddet / olasılık ad ve tekrar; classes: ad; cells: her hücre tanımlı sınıf; safetyLevels: anahtar biçimi.
 */
export function validateDraft(d) {
  const errs = []
  const m = d.matrix
  if (m.severities.length < 2 || m.severities.length > 10) errs.push('severityCount')
  if (m.probabilities.length < 2 || m.probabilities.length > 10) errs.push('probabilityCount')
  if (m.classes.length < 2 || m.classes.length > 8) errs.push('classCount')
  for (const [list, code] of [
    [m.severities, 'levelLabel'],
    [m.probabilities, 'levelLabel'],
    [m.classes, 'classLabel'],
  ])
    if (list.some((x) => !String(x.label || '').trim())) errs.push(code)
  const keys = new Set(m.classes.map((c) => c.key))
  for (const s of m.severities)
    for (const p of m.probabilities)
      if (!keys.has(m.cells[cellKey(s.key, p.key)])) {
        errs.push('cellMissing')
        break
      }
  const seen = new Set()
  for (const x of d.safetyLevels) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,19}$/.test(String(x.key).trim())) errs.push('safetyKey')
    if (seen.has(String(x.key).trim())) errs.push('safetyDuplicate')
    seen.add(String(x.key).trim())
  }
  return [...new Set(errs)]
}

/** Yeni düzey eklendiğinde hücreleri doldurur: en az riskli (son) sınıf. */
export function fillCells(d) {
  const m = d.matrix
  const fallback = m.classes[m.classes.length - 1]?.key
  const keys = new Set(m.classes.map((c) => c.key))
  const cells = {}
  for (const s of m.severities)
    for (const p of m.probabilities) {
      const k = cellKey(s.key, p.key)
      cells[k] = keys.has(d.matrix.cells[k]) ? d.matrix.cells[k] : fallback
    }
  return { ...d, matrix: { ...m, cells } }
}

/** Dizide öğeyi bir basamak yukarı (-1) ya da aşağı (+1) taşır. */
export function moveItem(list, index, delta) {
  const j = index + delta
  if (j < 0 || j >= list.length) return list
  const out = [...list]
  ;[out[index], out[j]] = [out[j], out[index]]
  return out
}

/** `HAZARD_SETTINGS_IN_USE.removed` içinde kaldırılan anahtar sayısı. */
export const removedCount = (removed) =>
  Object.values(removed || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0)

/** Tehlike kütüğü sorgusu: boş değerleri düşürür. */
export function logQuery(f) {
  const q = {}
  if (f.status) q.status = f.status
  if (f.riskClass) q.riskClass = f.riskClass
  if (f.residualRiskClass) q.residualRiskClass = f.residualRiskClass
  if (f.ownerId) q.ownerId = f.ownerId
  if (f.safetyLevel) q.safetyLevel = f.safetyLevel
  if (f.q && f.q.trim()) q.q = f.q.trim()
  if (f.unverified) q.unverified = 1
  return q
}

/** Geçiş düğmesi için engel anahtarlarının okunur listesi hazırlığı: ilk engel var mı. */
export const transitionBlocked = (tr) => (tr?.unmet || []).length > 0

/** Hata gövdesindeki `unmet` dizisi (HAZARD_CONDITIONS) ya da boş dizi. */
export const unmetOf = (err) =>
  Array.isArray(err?.data?.unmet) ? err.data.unmet : Array.isArray(err?.unmet) ? err.unmet : []

/**
 * Emniyet seviyesi (DAL) görünen adı: dile göre ad (`labelEn` yalnız İngilizcede), anahtar adın içinde
 * geçmiyorsa "A — Felaket" biçiminde öne alınır. Yalnız gösterim; saklanan değer anahtardır.
 */
export function safetyLevelLabel(level, lang = 'tr') {
  if (!level) return ''
  const name = (lang === 'en' && level.labelEn) || level.label || level.key
  const key = String(level.key ?? '')
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!key || new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'iu').test(String(name)))
    return name
  return `${key} — ${name}`
}
