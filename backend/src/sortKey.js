// ============================================================================
//  sortKey.js — Faz 1 (IP-1.3): belge dugumleri icin kesirli sira anahtari.
//
//  Anahtarlar 36'lik tabanda (0-9a-z) kesir hanesi dizisidir ve ASLA '0' ile
//  bitmez; boylece iki anahtar arasina her zaman yeni bir anahtar sigar ve
//  yeniden siralama yalniz tasinan dugumun anahtarini degistirir (kardesler
//  yeniden numaralanmaz). Karsilastirma DAIMA ikili (JS `<`) yapilir —
//  veritabani harmanlamasina (collation) guvenilmez.
// ============================================================================

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;
const KEY_RE = /^[0-9a-z]*[1-9a-z]$/;
const idx = (c) => DIGITS.indexOf(c);

export const isValidSortKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 256 && KEY_RE.test(k);
export const compareKeys = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** a'dan buyuk kisa bir anahtar (sona ekleme). */
export function keyAfter(k) {
  if (!k) return 'i';
  const d = idx(k[0]);
  if (d < BASE - 1) return DIGITS[d + 1];
  return `z${keyAfter(k.slice(1))}`;
}

/** k'dan kucuk kisa bir anahtar (basa ekleme). */
export function keyBefore(k) {
  if (!k) return 'i';
  const d = idx(k[0]);
  if (d > 1) return DIGITS[d - 1];
  if (d === 1) return '0i';
  return `0${keyBefore(k.slice(1))}`;
}

/** a < sonuc < b (a ya da b null olabilir). */
export function keyBetween(a, b) {
  if (a && b && !(a < b)) throw new Error(`sortKey sirasi gecersiz: ${a} >= ${b}`);
  if (!a && !b) return 'i';
  if (!a) return keyBefore(b);
  if (!b) return keyAfter(a);
  let out = '';
  let upper = b;
  for (let i = 0; i < 512; i++) {
    const da = i < a.length ? idx(a[i]) : 0;
    const db = upper == null ? BASE : i < upper.length ? idx(upper[i]) : 0;
    if (da === db) {
      out += DIGITS[da];
      continue;
    }
    const mid = Math.floor((da + db) / 2);
    if (mid > da) return out + DIGITS[mid];
    // db = da + 1: a'nin hanesini al; ust sinir bundan sonra sonsuzdur.
    out += DIGITS[da];
    upper = null;
  }
  throw new Error('sortKey uretilemedi.');
}

/**
 * n adet sirali, sabit genislikli anahtar (toplu olusturma / goc). Ornek
 * n=3 -> ['1i','2i','3i']; ardisik eklemeler keyAfter ile kisa kalir.
 */
export function sequentialKeys(n, start = 1) {
  const width = Math.max(1, (start + n).toString(BASE).length);
  const out = [];
  for (let i = 0; i < n; i++) out.push(`${(start + i).toString(BASE).padStart(width, '0')}i`);
  return out;
}
