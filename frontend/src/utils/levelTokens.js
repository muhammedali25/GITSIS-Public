// ============================================================================
//  levelTokens.js — Seviye renk belirteçleri ve rozet bilgisi (TİD, SGD, ASGD, TDAP, TAD).
//  Renkler src/index.css'te `--lvl-*` değişkenleridir (iki temada ayrı); burada yalnız adlar ve
//  satır içi stil üretilir. Renk tek başına anlam taşımaz: rozet her zaman kısaltmayı yazar.
// ============================================================================
export const LEVEL_KEYS = Object.freeze(['tid', 'sgd', 'asgd', 'tdap', 'tad'])

/** Kısaltma metni (çeviri gerektirmez; belge tipi kodlarıdır). */
export const LEVEL_CODE = Object.freeze({
  tid: 'TİD',
  sgd: 'SGD',
  asgd: 'ASGD',
  tdap: 'TDAP',
  tad: 'TAD',
})

/** Kısaltma -> seviye anahtarı (büyük/küçük harf ve İ fark etmez). */
export function levelKeyOf(code) {
  const k = String(code || '')
    .toLocaleLowerCase('en')
    .replaceAll(String.fromCharCode(0x307), '')
    .replaceAll(String.fromCharCode(0x131), 'i')
  return LEVEL_KEYS.includes(k) ? k : null
}

/** Satır içi renk stili: yazı rengi ve yumuşak zemin aynı değişkenden. */
export function levelStyle(key) {
  const k = levelKeyOf(key)
  if (!k) return {}
  return {
    color: `rgb(var(--lvl-${k}))`,
    backgroundColor: `rgb(var(--lvl-${k}) / 0.13)`,
    borderColor: `rgb(var(--lvl-${k}) / 0.45)`,
  }
}

/** Kenar / çizgi rengi (V diyagramı kutuları ve bağlantı çizgileri). */
export function levelStroke(key) {
  const k = levelKeyOf(key)
  return k ? `rgb(var(--lvl-${k}))` : 'rgb(var(--ui-line))'
}
