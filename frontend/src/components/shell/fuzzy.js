// ============================================================================
//  fuzzy.js — Komut paleti için bulanık eşleme (saf). Türkçe karakterler
//  katlanır (ı/İ -> i, ş -> s ...), böylece "kapsam" ve "KAPSAM" ve "kapsaM"
//  aynı bulunur ve ASCII yazan da bulur.
//  Puan: tam alt dize (başlangıç/sözcük başı ödüllü) > ardışık olmayan alt dizi.
//  Eşleşmezse -1.
// ============================================================================
const MAP = {
  ı: 'i',
  İ: 'i',
  ş: 's',
  Ş: 's',
  ğ: 'g',
  Ğ: 'g',
  ü: 'u',
  Ü: 'u',
  ö: 'o',
  Ö: 'o',
  ç: 'c',
  Ç: 'c',
}

export function fold(s) {
  return String(s ?? '')
    .replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => MAP[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

/** Tek metin için puan. `q` ve `text` ham verilir (içeride katlanır). */
export function fuzzyScore(q, text) {
  const query = fold(q).trim()
  const hay = fold(text)
  if (!query) return 0
  if (!hay) return -1
  const idx = hay.indexOf(query)
  if (idx >= 0) {
    let score = 200 - Math.min(idx, 60) - Math.min(hay.length - query.length, 60) / 4
    if (idx === 0) score += 40
    else if (/[\s\-_/.:]/.test(hay[idx - 1])) score += 25
    return score
  }
  // Boşlukla ayrılmış her sözcük ayrı ayrı alt dize olarak bulunmalı.
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length > 1 && words.every((w) => hay.includes(w))) return 120 - hay.length / 10
  // Alt dizi (harfler sırayla).
  let h = 0
  let gaps = 0
  let last = -1
  for (const ch of query) {
    const at = hay.indexOf(ch, h)
    if (at < 0) return -1
    if (last >= 0 && at !== last + 1) gaps += at - last - 1
    last = at
    h = at + 1
  }
  return Math.max(1, 80 - gaps - hay.length / 10)
}

/** Sıkı eşleme: sorgunun her sözcüğü metinde alt dize olarak geçer (harf atlamalı eşleme sayılmaz). */
export function containsWords(q, text) {
  const words = fold(q).split(/\s+/).filter(Boolean)
  const hay = fold(text)
  return words.length > 0 && words.every((w) => hay.includes(w))
}

// Kod ya da ad: tam eşit 5, başlangıç 4, sözcükleri içerir 3.
export const TIER = { equal: 5, start: 4, name: 3, keyword: 1, letters: 0.5 }

/**
 * Bir satırın eşleşme basamağı (eşleşmezse 0). `names` kod ve ad, `keywords` yalnız arama sözcükleridir.
 * Harf atlamalı eşleme yalnız `letters` verilince ve en son basamakta sayılır.
 */
export function matchTier(q, names, { keywords = [], letters = false } = {}) {
  const query = fold(q).trim()
  const texts = names.filter(Boolean).map((name) => fold(name).trim())
  if (!query || (!texts.length && !keywords.length)) return 0
  if (texts.includes(query)) return TIER.equal
  if (texts.some((text) => text.startsWith(query))) return TIER.start
  if (containsWords(query, texts.join(' '))) return TIER.name
  if (keywords.some((word) => containsWords(query, word))) return TIER.keyword
  return letters && texts.some((text) => fuzzyScore(query, text) >= 0) ? TIER.letters : 0
}

/** Birden çok alanın en iyi puanı (alan ağırlığı: dizinin başındaki daha değerli). */
export function bestScore(q, fields) {
  let best = -1
  fields.forEach((f, i) => {
    const s = fuzzyScore(q, f)
    if (s >= 0) best = Math.max(best, s - i * 5)
  })
  return best
}
