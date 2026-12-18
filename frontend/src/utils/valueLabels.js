// ============================================================================
//  valueLabels.js — Depolanan SABIT degerlerin (durum, oncelik, tip, bag turu,
//  alan) kullaniciya gosterilen, cevrilmis etiketi. Depolanan deger DEGISMEZ
//  ("Approved", "Satisfies", "Assigned To"...); yalnizca gorunum cevrilir.
//  Bilinmeyen deger oldugu gibi gosterilir (kullanici tanimli alan adlari vb.).
// ============================================================================
import { CATEGORY } from './constants.js'
import { serverLinkLabel } from './taxonomy.js'
import { getModel } from './dataModelStore.js'

// Eski (ASCII Turkce) varsayilan alan adlari -> dogru yazim. Yeni kayitlar
// dogru yazimla acilir; eski veride gorunum duzeltilir.
const LEGACY_FIELD = {
  'Arayuz / HMI': CATEGORY.HMI,
  'Yazilim / Kontrol': CATEGORY.SOFTWARE,
  Donanim: CATEGORY.HARDWARE,
  Veritabani: CATEGORY.DATABASE,
  'Sunucu / Altyapi': CATEGORY.SERVER,
  Haberlesme: CATEGORY.COMMS,
  'Guvenlik / Emniyet': CATEGORY.SAFETY,
}

/** Eski ASCII alan adini dogru yazimina cevirir; baska degerlere dokunmaz. */
export function normalizeField(value) {
  return (value && LEGACY_FIELD[value]) || value
}

/**
 * kind: 'status' | 'priority' | 'type' | 'link' | 'approval'
 * t: cevirici. Anahtar `val.<kind>.<deger>`; yoksa degerin kendisi.
 */
export function valueLabel(kind, value, t) {
  if (value === null || value === undefined || value === '') return value
  // Veri modeli (1b): ozel tip / bag tipi adi ve lider tarafindan degistirilen yerlesik ad modelden gelir;
  // degismemis yerlesikler yerel ceviriyle (bugunku gorunum) gosterilir.
  if (kind === 'type' || kind === 'link') {
    const code = t('lang.code')
    const lang = code === 'en' ? 'en' : 'tr'
    const m = getModel()
    const custom =
      kind === 'type'
        ? m.customLabelOf(String(value), lang)
        : m.customLinkLabelOf(String(value), lang)
    if (custom) return custom
  }
  const key = `val.${kind}.${value}`
  const out = t(key)
  return out === key ? String(value) : out
}

/** Bağ türü adı: önce sunucu taksonomisi (tek kaynak), yoksa yerel i18n karşılığı. */
export const linkTypeLabel = (value, t) => {
  const code = t('lang.code')
  const server = code === 'tr' || code === 'en' ? serverLinkLabel(value, code) : null
  return server || valueLabel('link', value, t)
}
/**
 * Sunucunun gonderdigi Turkce bag adi (`linkTypeNameTr`) yalniz TR arayuzunde ve bilinmeyen (ozel)
 * tip icin kullanilir; bilinen tipler dile gore cevrilir (EN arayuzde Turkce kalmaz).
 */
export const linkNameOf = (type, nameTr, t) => {
  const label = linkTypeLabel(type, t)
  return label === String(type) && nameTr && t('lang.code') === 'tr' ? nameTr : label
}
export const statusLabel = (value, t) => valueLabel('status', value, t)
export const priorityLabel = (value, t) => valueLabel('priority', value, t)
export const typeLabel = (value, t) => valueLabel('type', value, t)
