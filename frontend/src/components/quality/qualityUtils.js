// ============================================================================
//  qualityUtils.js — Aşama 6 kalite arayüzünün saf yardımcıları: ciddiyet sözlüğü, skor tonu,
//  kural kimliği -> i18n anahtarı, bulguların sıralanması ve öğe kimliği çözümü.
//  Sözleşme: 14-yazim-kalitesi-api-sozlesmesi.md §4–§7.
// ============================================================================

export const SEVERITIES = ['blocking', 'major', 'minor', 'info']
export const SEVERITY_ORDER = { blocking: 0, major: 1, minor: 2, info: 3 }
export const SEVERITY_TONE = { blocking: 'err', major: 'warn', minor: 'info', info: 'neutral' }
export const SEVERITY_GLYPH = { blocking: '✕', major: '!', minor: '•', info: 'i' }

/** 14 §6.1 kural kimlikleri (katalog sunucudan gelir; bu liste yalnız i18n kapsama denetimi içindir). */
export const RULE_IDS = [
  'QA-TEST-CRITERIA',
  'QA-BOUNDS',
  'QA-REFERENCE',
  'QA-TEST-ACTION',
  'QA-TEST-EXPECTED',
  'QA-TEST-OBSERVABLE',
  'QA-TEST-REPEAT',
  'QA-TEST-SPLIT',
  'QA-EMPTY',
  'QA-AMBIGUOUS',
  'QA-TBD',
  'QA-NO-OBLIGATION',
  'QA-MIXED-OBLIGATION',
  'QA-CONVENTION',
  'QA-MULTIPLE',
  'QA-AND-OR',
  'QA-PASSIVE',
  'QA-ABSOLUTE',
  'QA-NUMBER-UNIT',
  'QA-TOLERANCE',
  'QA-NEGATIVE',
  'QA-GLOSSARY',
  'QA-PRONOUN',
  'QA-LENGTH',
  'QA-ESCAPE',
  'QA-DESIGN',
  'QA-DUPLICATE',
  'QA-NO-METHOD',
  'QA-NO-RATIONALE',
  'QA-EARS',
]

export const EARS_PATTERNS = ['ubiquitous', 'event', 'state', 'unwanted', 'optional', 'complex']

/** Kural kimliği için i18n anahtarı (kısa ad). */
export const ruleKey = (id) => `qa.rule.${id}`

/** Skor aralığına göre ton: ≥ 90 ok, ≥ 70 warn, aksi err; skor yoksa neutral. */
export function scoreTone(score) {
  if (score == null || Number.isNaN(Number(score))) return 'neutral'
  const n = Number(score)
  if (n >= 90) return 'ok'
  if (n >= 70) return 'warn'
  return 'err'
}

export const formatScore = (score) =>
  score == null || Number.isNaN(Number(score)) ? '—' : String(Math.round(Number(score)))

/** Bulguları ciddiyete, sonra konuma göre sıralar (kaynağı değiştirmez). */
export function sortFindings(list) {
  return [...(list || [])].sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) ||
      (a.start ?? 0) - (b.start ?? 0),
  )
}

/** Bulguları ciddiyete göre sayar: { blocking, major, minor, info }. */
export function countBySeverity(list) {
  const out = { blocking: 0, major: 0, minor: 0, info: 0 }
  for (const f of list || []) if (f.severity in out && !f.waived) out[f.severity] += 1
  return out
}

/** Açık (muaf olmayan) bulgu sayısı. */
export const openCount = (list) => (list || []).filter((f) => !f.waived).length

/** Bütün metne (ya da cümleye) ait kurallar: yalnız listede görünür, altı çizilmez. */
export const WHOLE_TEXT_RULES = [
  'QA-EMPTY',
  'QA-NO-OBLIGATION',
  'QA-EARS',
  'QA-LENGTH',
  'QA-MIXED-OBLIGATION',
  'QA-NO-METHOD',
  'QA-NO-RATIONALE',
]
export const isUnderlinable = (f) => f.end > f.start && !WHOLE_TEXT_RULES.includes(f.ruleId)

/** Açıklama zengin metin (HTML etiketli) mi? Alt çizgi yalnız düz değerde çizilir. */
export const isRichValue = (value) => /<\/?[a-z][^>]*>/i.test(String(value || ''))

/**
 * Bulgunun düz değerdeki konumu. Sunucu konumu alıntıyla örtüşmüyorsa alıntının ona en yakın
 * geçişi alınır; alıntı artık metinde yoksa (bayat sonuç) null.
 */
export function locateFinding(value, f) {
  const text = String(value || '')
  const excerpt = String(f.excerpt || '').trim()
  if (!excerpt) return null
  const at = f.start ?? 0
  if (text.slice(at, f.end).trim() === excerpt) return { start: at, end: f.end }
  let best = -1
  for (let i = text.indexOf(excerpt); i >= 0; i = text.indexOf(excerpt, i + 1))
    if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i
  return best < 0 ? null : { start: best, end: best + excerpt.length }
}

/**
 * Düz metni alt çizgili / çizgisiz parçalara böler: [{ text, severity | null, finding }]. Çakışan bulgularda
 * en ağır ciddiyet kazanır. Çizilecek bulgu yoksa ya da değer zengin metinse boş dizi.
 */
export function underlineSegments(value, findings) {
  const text = String(value || '')
  if (isRichValue(text)) return []
  const spans = []
  for (const f of findings || []) {
    if (f.waived || !isUnderlinable(f)) continue
    const span = locateFinding(text, f)
    if (span) spans.push({ ...span, severity: f.severity, finding: f })
  }
  if (!spans.length) return []
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.start, s.end])])].sort(
    (a, b) => a - b,
  )
  const out = []
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const [from, to] = [cuts[i], cuts[i + 1]]
    const [worst] = sortFindings(spans.filter((s) => s.start <= from && s.end >= to))
    const severity = worst?.severity ?? null
    const last = out[out.length - 1]
    if (last && last.finding === worst?.finding) last.text += text.slice(from, to)
    else out.push({ text: text.slice(from, to), severity, finding: worst?.finding })
  }
  return out
}

/** Öğe türüne göre API varlık türü: test -> 'testcase', diğer -> 'requirement'. */
export const entityTypeOf = (kind) =>
  kind === 'testcase' || kind === 'test' ? 'testcase' : 'requirement'

/** Düz metinden kısaltılmış alıntı (liste satırı için). */
export function clip(text, n = 80) {
  const s = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

/** Eğilim noktalarından SVG yolu için ölçeklenmiş koordinatlar (0..100 skor). */
export function trendPoints(
  points,
  current,
  { width = 520, height = 140, pad = 24, padX = pad } = {},
) {
  const pts = [...(points || []).map((p) => ({ label: p.versionLabel || p.name, score: p.score }))]
  if (current && current.score != null)
    pts.push({ label: 'live', score: current.score, live: true })
  const usable = pts.filter((p) => p.score != null)
  const n = usable.length
  const x = (i) => (n <= 1 ? width / 2 : padX + (i * (width - 2 * padX)) / (n - 1))
  const y = (s) => pad + ((100 - Math.max(0, Math.min(100, s))) * (height - 2 * pad)) / 100
  return usable.map((p, i) => ({ ...p, x: x(i), y: y(p.score) }))
}
