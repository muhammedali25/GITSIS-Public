// ============================================================================
//  itemTitle.js — Maddenin metninden türetilen başlık ve başlığın metni
//  tekrarlayıp tekrarlamadığı. Saf fonksiyonlar, veritabanı ve içe aktarma yok:
//  ekran, dışa aktarma ve içe aktarma aynı kuralı kullanır.
// ============================================================================

export const squash = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();

/** Maddenin onerilen basligi: metnin ilk kelimeleri (<= 9 kelime / 90 karakter). */
export function deriveTitle(text) {
  let t = squash(text).replace(/[.;:]+$/, '');
  const words = t.split(' ');
  if (words.length > 9) t = `${words.slice(0, 9).join(' ')}…`;
  if (t.length > 90) t = `${t.slice(0, 87)}…`;
  return t ? t.charAt(0).toLocaleUpperCase('tr') + t.slice(1) : '';
}

const plainKey = (s) =>
  squash(s)
    .replace(/[.;:…]+$/, '')
    .toLocaleLowerCase('tr');

/**
 * Başlık, metnin aynısı ya da metinden türetilmiş kısaltması mı?
 * @param {string} title başlık
 * @param {string} text maddenin DÜZ metni (HTML değil)
 */
export function titleRepeatsText(title, text) {
  const t = squash(title);
  if (!t || !squash(text)) return false;
  return plainKey(t) === plainKey(text) || t === deriveTitle(text);
}
