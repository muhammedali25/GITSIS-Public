// ============================================================================
//  generatePassword.js — Geçici parola üreteci. Yalnız `crypto.getRandomValues`
//  kullanır (Math.random asla), politikadaki sınıfların hepsini içerir ve
//  değeri hiçbir yere yazmaz / kaydetmez; çağıran yalnız ekranda bir kez gösterir.
// ============================================================================
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWER = 'abcdefghijkmnpqrstuvwxyz'
const DIGIT = '23456789'
const SYMBOL = '!#$%&*+-=?@_'
const ALL = UPPER + LOWER + DIGIT + SYMBOL

/** [0, n) aralığında düzgün dağılımlı rastgele tamsayı (reddetmeli örnekleme). */
function randomInt(n) {
  const limit = Math.floor(0x100000000 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}
const pick = (set) => set[randomInt(set.length)]

// K1-F6: politika alt sınırı 64'e kadar çıkabilir (backend/src/passwordPolicy.js). Bütün karakterler
// ASCII olduğundan 64 karakter 64 bayttır; bcrypt'in 72 bayt sınırı aşılmaz.
const MAX_LENGTH = 64

/** Politikaya uygun uzunluk: en az 16, yönetici alt sınırının 4 fazlası, en çok 64 (≤ 72 bayt). */
export function passwordLength(policy) {
  const min = Math.max(policy?.minLength || 0, policy?.adminMinLength || 0)
  return Math.min(MAX_LENGTH, Math.max(16, min + 4))
}

export function generatePassword(policy) {
  const len = passwordLength(policy)
  const chars = [pick(UPPER), pick(LOWER), pick(DIGIT), pick(SYMBOL)]
  while (chars.length < len) chars.push(pick(ALL))
  // Fisher–Yates karıştırma (aynı güvenli kaynak).
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}
