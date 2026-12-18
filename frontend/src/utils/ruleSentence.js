// ============================================================================
//  ruleSentence.js — Bağ kuralı ihlali cümlesi İSTEMCİDE kurulur (10 §2.5 / §4). Sunucu cümlesi ASCII
//  Türkçedir ve tip anahtarları İngilizcedir; yapısal `rule` nesnesi (bağ tipi + uç tipleri + izinli çiftler)
//  bağ tipi adı ve madde tipi adlarıyla (veri modeli, arayüz dili) cümleye çevrilir. Yapı yoksa ya da kod
//  bilinmiyorsa sunucu metni aynen korunur.
//  Kullanım: LinkManager (check-link), apiClient.toError (POST /links, /links/batch → LINK_RULE_FORBIDDEN...).
// ============================================================================
import { linkTypeLabel, typeLabel } from './valueLabels.js'
import { translate } from '../i18n/translate.js'

export const RULE_ERROR_CODES = [
  'LINK_RULE_FORBIDDEN',
  'LINK_TYPE_INACTIVE',
  'ITEM_TYPE_INACTIVE',
  'UNKNOWN_LINK_TYPE',
  'SELF_LINK',
]
const MAX_PAIRS = 6

/**
 * code + rule -> cümle. `t(key, vars)` verilmezse güncel dil. `fallback`: sunucu metni (yapı yoksa döner).
 * Not: tip/bağ adı çözümü valueLabels'tan gelir (model adı → yerel çeviri → anahtar).
 */
export function ruleSentence(code, rule, fallback = '', t = translate) {
  if (!code || !RULE_ERROR_CODES.includes(code)) return fallback
  const tr = (k, v) => {
    const out = t(k, v)
    return out === k ? translate(k, v) : out
  }
  const tname = (k) => typeLabel(k, t) || k
  const lname = (k) => linkTypeLabel(k, t) || k
  if (code === 'LINK_RULE_FORBIDDEN' && rule?.fromItemType && rule?.toItemType && rule?.linkType) {
    let s = tr('dm.rule.forbidden', {
      from: tname(rule.fromItemType),
      to: tname(rule.toItemType),
      link: lname(rule.linkType),
    })
    const pairs = Array.isArray(rule.allowedPairs) ? rule.allowedPairs : []
    if (pairs.length > 0) {
      const shown = pairs
        .slice(0, MAX_PAIRS)
        .map((p) => `${tname(p.fromItemType)} → ${tname(p.toItemType)}`)
        .join(', ')
      s += ` ${tr('dm.rule.allowedPairs', { pairs: shown + (pairs.length > MAX_PAIRS ? ' …' : '') })}`
    } else s += ` ${tr('dm.rule.noPairs', { link: lname(rule.linkType) })}`
    return s
  }
  if (code === 'LINK_TYPE_INACTIVE' && rule?.linkType)
    return tr('dm.rule.linkInactive', { link: lname(rule.linkType) })
  // Yapı eksikse kuralı anlatan sunucu metni korunur; yapı gerektirmeyen kodlar çevrilmiş genel cümleyi alır.
  if ((code === 'LINK_RULE_FORBIDDEN' || code === 'LINK_TYPE_INACTIVE') && fallback) return fallback
  const key = `dm.check.${code}`
  const generic = tr(key)
  return generic !== key ? generic : fallback
}

// --- Bağ cümlesi: "SGD-12, USR-3'ü karşılar" ------------------------------------------------------------
// Kod "ÖNEK-NNN" biçimindedir; belirtme hâli eki son rakamın okunuşuna göre gelir (bir: 'i, iki: 'yi,
// üç: 'ü, dört: 'ü, beş: 'i, altı: 'yı, yedi: 'yi, sekiz: 'i, dokuz: 'u, sıfır: 'ı).
const ACCUSATIVE_OF_DIGIT = ["'ı", "'i", "'yi", "'ü", "'ü", "'i", "'yı", "'yi", "'i", "'u"]

/** Kod rakamla bitiyorsa belirtme hâli eki ("'ü"); bitmiyorsa null (ek uydurulmaz). */
export function turkishAccusativeSuffix(code) {
  const m = /(\d)\s*$/.exec(String(code ?? ''))
  return m ? ACCUSATIVE_OF_DIGIT[Number(m[1])] : null
}

/**
 * İki maddenin bağını düz cümleye çevirir.
 *   TR ileri yön: "SGD-12, USR-3'ü karşılar" (etken ad + belirtme eki)
 *   TR ters yön: "USR-3, SGD-12 tarafından karşılanır" (edilgen ad)
 *   EN ya da ek kurulamazsa: "<kod> <ad> <kod>"
 * `direction`: 'forward' | 'reverse'.
 */
export function linkSentence(fromCode, name, toCode, { direction = 'forward', lang = 'tr' } = {}) {
  if (lang === 'tr' && name) {
    if (direction === 'reverse') return `${fromCode}, ${toCode} tarafından ${name}`
    const suffix = turkishAccusativeSuffix(toCode)
    if (suffix) return `${fromCode}, ${toCode}${suffix} ${name}`
  }
  return `${fromCode} ${name} ${toCode}`
}
