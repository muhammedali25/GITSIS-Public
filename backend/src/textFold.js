// ============================================================================
//  textFold.js — Turkce duyarsiz, UZUNLUK KORUYAN katlama (harf -> harf).
//  search.js ile AYNI tablo (search.js buradan alir); kalite denetimi ve
//  sozluk eslemesi bu katlamayla calisir, boylece eslesme konumlari (start/end)
//  ozgun metinle birebir ortusur.
// ============================================================================
export const FOLD_FROM = 'İIıÇĞÖŞÜçğöşüÂÎÛâîûÉÈÊéèêÁÀÄáàäËëÏïÔÕôõÑñ';
export const FOLD_TO = 'iiiCGOSUcgosuAIUaiuEEEeeeAAAaaaEeIiOOooNn';
if ([...FOLD_FROM].length !== [...FOLD_TO].length || FOLD_FROM.length !== FOLD_TO.length)
  throw new Error('textFold.js: katlama tablosu tutarsiz.');
export const FOLD_MAP = new Map([...FOLD_FROM].map((c, i) => [c, FOLD_TO[i]]));

/** Harf-harfe, uzunluk koruyan Turkce duyarsiz katlama. */
export function fold(text) {
  const s = String(text ?? '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const c = FOLD_MAP.get(ch) ?? ch;
    const l = c.toLowerCase();
    out += l.length === 1 ? l : c;
  }
  return out;
}
