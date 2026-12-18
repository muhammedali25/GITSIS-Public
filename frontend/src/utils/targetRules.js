// ============================================================================
//  targetRules.js — "İzinli hedef" süzgeci (Y-4): bir bağ hedefi ya da üst gereksinim
//  seçilirken yalnız hiyerarşi/bağ kurallarının izin verdiği adaylar seçilebilir; izin
//  verilmeyenler NEDENİYLE gösterilir (denedikten sonra hata almak yerine).
//  Kurallar veri modelinden (dataModelStore.js; yerleşik projelerde constants.js'in birebir karşılığı).
//  Nihai doğrulama her zaman sunucudadır; bu yalnızca ön-kontroldür.
//  Saf fonksiyonlar (React yok).
// ============================================================================
import { getModel } from './dataModelStore.js'
import { translate } from '../i18n/translate.js'
import { typeLabel } from './valueLabels.js'

// Kural metinlerinde tip adi: model adi (ozel / yeniden adlandirilmis), yoksa yerel ceviri; ham anahtar gosterilmez.
const typeText = (key) => typeLabel(key, (k, v) => translate(k, v)) || key
const joinTypes = (keys) => keys.map(typeText).join(' / ')

/** Neden-anahtarları (i18n: rule.reason.<kod>). */
export const REASON = {
  LINKED: 'linked',
  SELF: 'self',
  DESCENDANT: 'descendant',
  LOCKED: 'locked',
  TYPE: 'type',
}

/**
 * Ağaçta üst gereksinim adayları (Taşı / Yeni-Düzenle formu):
 *   allowed        : tip kuralına uyan ve seçilebilir olanlar
 *   blocked        : tip kuralına uyan AMA seçilemeyenler [{ row, reason }]
 *                    (kendisi, soyu, kilitli üst — kilitli üst yalnız proje lideri için seçilebilir)
 *   otherTypeCount : tip kuralı yüzünden hiç listelenmeyenlerin sayısı
 */
export function parentTargets(
  requirements,
  { type, selfId = null, descendants = new Set(), isLead = false } = {},
) {
  // Birden çok birincil üst tipi olabilir (ör. sistemden sisteme ayrıştırma açıkken System için User ve System).
  const parentTypes = getModel().primaryParentTypes(type)
  const parentType = parentTypes[0] || null
  const allowed = []
  const blocked = []
  let otherTypeCount = 0
  for (const r of requirements || []) {
    if (r.id === selfId) continue
    if (!parentTypes.includes(r.type)) {
      otherTypeCount += 1
      continue
    }
    if (descendants.has(r.id)) blocked.push({ row: r, reason: REASON.DESCENDANT })
    else if (r.locked && !isLead) blocked.push({ row: r, reason: REASON.LOCKED })
    else allowed.push(r)
  }
  return { parentType, parentTypes, allowed, blocked, otherTypeCount }
}

/**
 * Bağ hedefi adayları. `allowedTypes`: kuralın izin verdiği tipler; `linkedIds`: zaten bağlı olanlar.
 * Dönüş: { allowed, blocked: [{ row, reason: 'linked' }], otherTypeCount }.
 */
export function linkTargets(candidates, { allowedTypes, linkedIds = new Set() }) {
  const allowed = []
  const blocked = []
  let otherTypeCount = 0
  for (const r of candidates || []) {
    if (!allowedTypes.includes(r.type)) {
      otherTypeCount += 1
      continue
    }
    if (linkedIds.has(r.id)) blocked.push({ row: r, reason: REASON.LINKED })
    else allowed.push(r)
  }
  return { allowed, blocked, otherTypeCount }
}

/** Bağ seçeneği türü -> açıklama anahtarı + parametreleri (TargetRuleHint). */
export function linkRule(kind, subjectType) {
  const m = getModel()
  switch (kind) {
    case 'satisfies-up':
      return {
        key: 'rule.satisfiesUp',
        params: { type: typeText(subjectType), allowed: joinTypes(m.treeParentTypes(subjectType)) },
      }
    case 'satisfies-down':
      return {
        key: 'rule.satisfiesDown',
        params: { type: typeText(subjectType), allowed: joinTypes(m.treeChildTypes(subjectType)) },
      }
    case 'verifies':
      return {
        key: 'rule.verifies',
        params: { type: typeText(subjectType), allowed: joinTypes(m.verifiesTargets(subjectType)) },
      }
    case 'verified-by':
      return {
        key: 'rule.verifiedBy',
        params: {
          type: typeText(subjectType),
          allowed: joinTypes(m.verifyingTestTypes(subjectType)),
        },
      }
    case 'assigned-to':
      return { key: 'rule.assignedTo', params: { types: joinTypes(m.assignableTypes()) } }
    default:
      return null
  }
}

/** Ağaç üstü kuralı açıklaması. Kök tip için 'rule.parentRoot'. */
export function parentRule(type) {
  const parents = getModel().primaryParentTypes(type)
  return parents.length
    ? { key: 'rule.parent', params: { type: typeText(type), parent: joinTypes(parents) } }
    : { key: 'rule.parentRoot', params: { type: typeText(type) } }
}
