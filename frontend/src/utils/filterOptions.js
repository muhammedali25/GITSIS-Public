// ============================================================================
//  filterOptions.js  —  Ortak filtre cubugunun (FilterBar) secenek uretimi.
//  Uc sayfa (Hiyerarsi / Test Senaryolari / Urun Agaci) ayni listeleri
//  turettigi icin tek kaynakta toplanir.
// ============================================================================
import {
  TEST_VERIFICATION_ORDER,
  TEST_VERIFICATION_LABEL_KEY,
  testVerificationOf,
} from './testVerification.js'
import {
  VERIFICATION,
  VERIFICATION_ORDER,
  VERIFICATION_LABEL_KEY,
  hasTestGap,
} from './verification.js'

/**
 * Filtrelenebilir modular oznitelikler: varliga uyan TUM tanimlar.
 *
 * Eskiden yalnizca 'select' tipindekiler donuyordu; bu yuzden projeye
 * eklenen bir metin/sayi/tarih ozniteligi (orn. "Risk Skoru") filtre
 * menusunde HIC gorunmuyordu. Artik her tip icin uygun girdi uretilir
 * (bkz. FilterBar attrControl + useEntityFilters attrMatches). Seceneksiz
 * bir 'select' tanimi ise disarida kalir — secilecek bir sey yoktur.
 *
 * Siralama EntityTable sutun sirasiyla ayni olsun diye `order` ile yapilir.
 */
export function filterableAttrDefs(attributeDefs, entityType) {
  return (attributeDefs || [])
    .filter((d) => d.entityType === entityType || d.entityType === 'both')
    .filter((d) => d.dataType !== 'select' || (d.options || []).length > 0)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

// Gereksinim sayfalari (Issue #105): DURUM sutunu kaydin kendi onayindan
// degil, onu DOGRULAYAN test senaryolarindan turetilir. Filtre secenekleri
// tablodaki rozetlerin BIREBIR karsiligidir: Doğrulanamaz / Doğrulanmayı
// Bekliyor / Doğrulandı / Doğrulama Başarısız (bkz. utils/verification.js).
export function requirementStatusOptions(t) {
  return VERIFICATION_ORDER.map((state) => ({
    value: state,
    label: t(VERIFICATION_LABEL_KEY[state]),
  }))
}

/**
 * Gereksinim satirinin DURUM suzgecinde eslestigi deger(ler): sutunda gorunen
 * durum; "Test yok" eksigi isaretli (or. "T,A", testsiz) satir ayrica "Test yok"
 * suzgecine de girer — isaretlenen ile suzulen hep ayni kalir.
 * @param {object} row
 * @param {(row)=>object} verificationFor  buildVerificationIndex ozeti dondurur
 * @returns {string|string[]}
 */
export function requirementStatusOf(row, verificationFor) {
  const info = verificationFor(row)
  const state = info?.state || VERIFICATION.UNVERIFIABLE
  if (state !== VERIFICATION.UNVERIFIABLE && hasTestGap(row, info?.total))
    return [state, VERIFICATION.UNVERIFIABLE]
  return state
}

// Test sayfalari: durum test DOGRULAMA SONUCUDUR (Not Run / Passed / Failed /
// Blocked / Stale) — tanim onayindan ayri bir eksen; backend turetir.
export function testStatusOptions(t) {
  return TEST_VERIFICATION_ORDER.map((v) => ({
    value: v,
    label: t ? t(TEST_VERIFICATION_LABEL_KEY[v]) : v,
  }))
}

/** Test satirinin filtrelenen/gorunen dogrulama sonucu. */
export const testStatusOf = testVerificationOf
