import { getModel } from './dataModelStore.js'
import { parsePlannedMethods } from './plannedMethods.js'

// 2b-2: çoğaltma başlık kuralı (sunucudaki duplicateTitle ile AYNI; arayüz kuralı kullanıcıya gösterir).
export const DEFAULT_SUFFIX = ' (kopya)'
export const DEFAULT_PREFIX = 'Kopya: '

/** Bir başlığa adlandırma kuralını uygular. Boş başlık boş kalır (başlık isteğe bağlıdır). */
export function duplicateTitle(title, { titleMode = 'suffix', titleText } = {}) {
  const t = String(title || '')
  if (!t.trim()) return ''
  if (titleMode === 'none') return t
  const text =
    typeof titleText === 'string'
      ? titleText
      : titleMode === 'prefix'
        ? DEFAULT_PREFIX
        : DEFAULT_SUFFIX
  return titleMode === 'prefix' ? `${text}${t}` : `${t}${text}`
}

/** Bir gereksinim tipinin doğrulayan testinin tipi (backend/src/constants.js VERIFIES_TARGET_TYPES ile aynı). */
export const VERIFYING_TEST_TYPE = { Requirement: 'Test' }

/**
 * Bir gereksinim tipinin dogrulayan testinin tipi (veri modeli: dogrulama kurallari; yerlesik projede
 * VERIFYING_TEST_TYPE ile ayni). Birden fazla aday varsa ilk aktif test tipi; yoksa undefined.
 */
export function verifyingTestTypeOf(reqType) {
  return getModel().verifyingTestTypes(reqType)[0]
}

/** Planlanan yöntem (T/A/D/I) -> test doğrulama yöntemi. (C — Uygunluk Belgesi bir test yöntemi değildir.) */
export const METHOD_OF_PLANNED = { T: 'Test', A: 'Analysis', D: 'Demonstration', I: 'Inspection' }

/**
 * Planlanan yöntem(ler) ("T", "D,A") -> doğrulayan test için ÖNERİLEN yöntem: kanonik sırada karşılığı olan
 * ilk yöntem; hiçbiri yoksa 'Test'. Yalnız ön doldurmadır, kullanıcı değiştirebilir.
 */
export function testMethodOfPlanned(value) {
  const key = parsePlannedMethods(value).find((k) => METHOD_OF_PLANNED[k])
  return key ? METHOD_OF_PLANNED[key] : 'Test'
}
