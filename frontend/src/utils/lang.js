// ============================================================================
//  lang.js — Etiket dili (UI-24). `<html lang="tr">` iken CSS `uppercase`
//  Turkce kurali uygular: "Priority" -> "PRİORİTY". Turkce arayuzde gecen
//  Ingilizce terimlerin (Priority, Satisfies, Verifies, Baseline...) kendi
//  elemaninda `lang="en"` olmali. Metnin dilini kesin bilemeyiz; bilinen
//  Ingilizce terimler + saf ASCII ve Ingilizce sonekli sozcuk sezgisi kullanilir.
// ============================================================================
const EN_TERMS = new Set([
  'priority',
  'satisfies',
  'verifies',
  'baseline',
  'level',
  'dal level',
  'status',
  'type',
  'text_id',
  'text id',
  'id',
  'risk',
  'owner',
  'safety',
  'severity',
  'score',
  'version',
  'comment',
  'description',
  'title',
  'category',
  'assigned to',
])
const EN_SUFFIX = /(ity|ies|tion|ing|ance|ence|ment|ness|ship|line|level)$/i

/**
 * Bir etiket icin `lang` ozniteligi. Arayuz Ingilizceyse undefined (belgenin
 * dili yeter). Turkce arayuzde Ingilizce oldugu anlasilan etikete 'en'.
 */
export function labelLang(text, uiLang) {
  if (uiLang !== 'tr') return undefined
  const s = String(text || '').trim()
  if (!s || !/^[A-Za-z0-9_ ./()-]+$/.test(s)) return undefined
  const lower = s.toLowerCase()
  if (EN_TERMS.has(lower)) return 'en'
  const words = lower.split(/[\s/_-]+/).filter(Boolean)
  return words.length > 0 && words.every((w) => EN_TERMS.has(w) || EN_SUFFIX.test(w))
    ? 'en'
    : undefined
}
