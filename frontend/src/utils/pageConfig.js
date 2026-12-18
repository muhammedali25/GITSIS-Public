import { REQ_PAGES, TEST_PAGES } from './constants.js'
import { getModel } from './dataModelStore.js'

/** Sayfaya düşen tipler (kind: 'requirement' | 'test'); active=false mevcut kayıtlar için pasifleri de içerir. */
export function pageTypes(pageKey, { active = true } = {}) {
  const m = getModel()
  const kind = TEST_PAGES[pageKey] ? 'test' : 'requirement'
  return m.typeKeys(kind, { active }).filter((k) => m.componentOf(k) === pageKey)
}

/** Gereksinim sayfası: { key, lockedType, typeOptions } (yeni kayıt için yalnız aktif tipler). */
export function reqPageConfig(pageKey) {
  if (!REQ_PAGES[pageKey]) return undefined
  const typeOptions = pageTypes(pageKey)
  const allTypes = pageTypes(pageKey, { active: false })
  return {
    ...REQ_PAGES[pageKey],
    typeOptions,
    // Satır süzgeci ve tip süzgeci pasif tipleri de kapsar (mevcut kayıtlar görünmeye devam eder).
    allTypes,
    lockedType: allTypes.length === 1 ? allTypes[0] : null,
  }
}

/** Pasif testler okunabilir, yeni kayıtta seçilemez. */
export function testPageConfig(pageKey) {
  if (!TEST_PAGES[pageKey]) return undefined
  const typeOptions = pageTypes(pageKey)
  const all = pageTypes(pageKey, { active: false })
  const lockedType = typeOptions[0] || all[0] || TEST_PAGES[pageKey].lockedType
  const m = getModel()
  return {
    ...TEST_PAGES[pageKey],
    lockedType,
    typeOptions,
    allTypes: all,
    verifiesTypes: m.verifiesTargets(lockedType),
  }
}
