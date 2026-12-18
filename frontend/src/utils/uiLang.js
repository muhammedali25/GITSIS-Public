// ============================================================================
//  uiLang.js — Aktif arayüz dili, hook kullanamayan biçimleyiciler (tarih,
//  yüzde) için. Tek yazan LanguageProvider'dır; varsayılan 'tr'.
// ============================================================================
let current = 'tr'

export const setUiLang = (lang) => {
  current = lang === 'en' ? 'en' : 'tr'
}
export const getUiLang = () => current
