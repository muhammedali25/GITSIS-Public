// ============================================================================
//  pageLabels.js — Hiyerarsi/test sayfalarinin gorunen adlari (FE-27 / UI-22).
//  Metinler constants.js'te SABIT KODLANMAZ; i18n anahtarlarindan gelir
//  (TR/EN). Sayfa adlandirmasi (durum/terim) urun karari olarak degismedi.
// ============================================================================
const NAV_KEYS = {
  'req-system': 'nav.reqSystem',
  'test-system': 'nav.testSystem',
  glossary: 'nav.glossary',
}

const ADD_KEYS = {
  'req-system': 'page.add.reqSystem',
  'test-system': 'page.add.test',
}

/** Sayfa anahtarindan (req-system, test-system...) gorunen sayfa adi. */
export function pageNavLabel(t, key) {
  const k = NAV_KEYS[key]
  return k ? t(k) : key || ''
}

/** Sayfanin "Ekle" dugmesi / form basligi metni. */
export function pageAddLabel(t, key) {
  const k = ADD_KEYS[key]
  return k ? t(k) : ''
}
