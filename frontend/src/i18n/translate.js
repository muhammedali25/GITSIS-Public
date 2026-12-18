// ============================================================================
//  translate.js — React DISI cevirici. Servis/yardimci katmani (apiClient,
//  documentService...) hook kullanamaz; gecerli dil LanguageContext'in sakladigi
//  tarayici tercihinden okunur. Bilesenlerde `useLang().t` kullanilir.
// ============================================================================
import { STRINGS } from './translations.js'

const STORAGE_KEY = 'gitsis_lang' // LanguageContext ile AYNI

export function currentLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'tr' || saved === 'en') return saved
  } catch {
    /* depo erisilemez: varsayilan */
  }
  return 'tr'
}

/** key -> cevrilmis metin ({x} yer tutucular vars ile); anahtar yoksa TR, o da yoksa anahtarin kendisi. */
export function translate(key, vars, lang = currentLang()) {
  const table = STRINGS[lang] || STRINGS.tr
  let str = table[key] ?? STRINGS.tr[key] ?? key
  if (vars) for (const k of Object.keys(vars)) str = str.split(`{${k}}`).join(String(vars[k]))
  return str
}

/** Anahtar tabloda var mi? */
export function hasTranslation(key) {
  return key in STRINGS.tr
}
