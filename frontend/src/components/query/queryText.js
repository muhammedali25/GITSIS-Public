// ============================================================================
//  queryText.js — sorgu hata / uyarı kodlarının arayüz diline çevrilmesi (sözleşme 19 §2.6).
//  Kod makine-okurdur; başlık arayüz dilindedir. Ayrıntı: Türkçe arayüzde sunucunun Türkçe iletisi, İngilizce
//  arayüzde yapısal alanlardan (found / expected) kurulur. Konum: sütun (1 tabanlı), varsa uzunluk.
// ============================================================================
import { QUERY_ERROR_CODES } from '../../utils/queryLang.js'

/**
 * Yazım sürerken sorgunun SONUNDA biten sözdizimi hatası: "henüz tamamlanmadı" (kırmızı alarm değil).
 * Yalnız yazarken doğrulamasından gelen QUERY_SYNTAX için; metnin ortasındaki hata gerçek hatadır.
 */
export function isIncomplete(err, text) {
  return Boolean(
    err &&
    err.code === 'QUERY_SYNTAX' &&
    err.position != null &&
    err.position >= String(text ?? '').trimEnd().length,
  )
}

/** { heading, where, detail, expected[], suggestions[] } — t(key, params). */
export function queryErrorText(err, t, lang) {
  if (!err) return null
  const known = QUERY_ERROR_CODES.includes(err.code)
  const heading = known ? t(`qry.err.${err.code}`) : t('qry.err.generic')
  const where = err.column != null ? t('qry.err.at', { col: err.column }) : ''
  let detail
  if (lang === 'tr') detail = err.message || ''
  else if (err.found) detail = t('qry.err.found', { found: err.found })
  else detail = err.message && !known ? err.message : ''
  // Sunucu iletisi başlıkla başlıyorsa tekrar gösterilmez ("Bilinmeyen alan — …: Bilinmeyen alan: "x"" gürültüsü).
  const fh = heading.toLocaleLowerCase('tr')
  if (detail && detail.toLocaleLowerCase('tr').startsWith(fh))
    detail = detail.slice(heading.length).replace(/^[\s:.\-—]+/, '')
  return {
    heading,
    where,
    detail,
    expected: (err.expected || []).slice(0, 8),
    suggestions: (err.suggestions || []).slice(0, 5),
  }
}

/** Uyarı satırı: bilinen kod arayüz dilinde, değilse sunucu iletisi. */
export function queryWarningText(w, t) {
  const code = w?.code
  if (code === 'QUERY_UNKNOWN_VALUE' || code === 'QUERY_SHORT_TERM') {
    const base = t(`qry.warn.${code}`)
    const v = w.value ?? w.found ?? w.term
    return v != null && v !== '' ? `${base} (${v})` : base
  }
  return w?.message || w?.error || String(code || '')
}
