// ============================================================================
//  roleKey.js — Yeni rolün iç anahtarını adından üretir. Kişi yalnız adı yazar, anahtar ekranda
//  görünmez. Kural sunucudakiyle uyumludur: küçük harfle başlar, [a-z0-9_], en çok 32 karakter.
// ============================================================================
const MAX_BASE = 28 // çakışma eki (_2 … _999) için yer kalır

const trimmed = (s) => s.slice(0, MAX_BASE).replace(/^_+|_+$/g, '')

/** `taken`: kullanılmakta olan anahtarlar (dizi ya da Set). */
export function roleKeyFromName(name, taken = []) {
  const slug = trimmed(
    String(name ?? '')
      .toLocaleLowerCase('tr')
      .replaceAll('ı', 'i')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+/, ''),
  )
  const base = slug.length < 2 || !/^[a-z]/.test(slug) ? trimmed(`rol_${slug}`) : slug
  const used = new Set(taken)
  let key = base
  for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`
  return key
}
