// Dokuman adindan kisa kod: sozcuklerin bas harfleri ("Kırtasiye Talep Listesi" -> "KTL"), tek sozcukte ilk uc
// harf, en cok 6 karakter. Istemcideki suggestShortCode ile ayni kural; ad bos ise 'DOK'.
export function shortCodeFromTitle(title) {
  const words = String(title || '')
    .normalize('NFC')
    .toLocaleUpperCase('tr-TR')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (!words.length) return 'DOK';
  if (words.length === 1) return Array.from(words[0]).slice(0, 3).join('');
  return words
    .slice(0, 6)
    .map((word) => Array.from(word)[0])
    .join('');
}
