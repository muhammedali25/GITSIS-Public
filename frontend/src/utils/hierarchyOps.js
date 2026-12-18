// ============================================================================
//  hierarchyOps.js — Gereksinim agaci (PBS) icin saf yardimcilar: gecerli ust
//  tip kurali, aday listesi, soy (descendant) kumesi ve hata kodu -> i18n.
//  Tip kurali veri modelinden gelir (birincil ust kurallari; yerlesik projede constants.js ile ayni).
//  Nihai dogrulama her zaman backend'dedir; bu yalnizca UX on-kontroludur.
// ============================================================================
import { getModel } from './dataModelStore.js'

/**
 * Bir tipin agactaki dogrudan ALT tipleri (birincil ust kurallarinin tersi; pasif tipler yeni oge icin
 * sunulmaz). User -> [System]; System -> [Software, Hardware] (+ [System], sistemden sisteme ayristirma
 * aciksa); yaprak tipler -> [].
 */
export function childTypesOf(type) {
  return getModel().primaryChildTypes(type)
}

/**
 * "Alt gereksinim ekle" formu icin RequirementForm `pageConfig`i: yalnizca
 * ust tipin gecerli alt tipleri secilebilir (tek ise kilitli). Alt tipi
 * olmayan (yaprak) tipler icin null.
 */
export function childFormConfig(parentType, label = '') {
  const types = childTypesOf(parentType)
  if (!types.length) return null
  return {
    key: 'req-child',
    navLabel: label,
    lockedType: types.length === 1 ? types[0] : null,
    typeOptions: types,
    addLabel: label,
  }
}

/** Verilen tipin agactaki (varsayilan) gecerli ust TIPI; kok tipler icin null. */
export function parentTypeOf(type) {
  return parentTypesOf(type)[0] || null
}

/** Verilen tipin agactaki TUM gecerli ust tipleri (model kurallari; bos = kok tip). */
export function parentTypesOf(type) {
  return getModel().primaryParentTypes(type, { active: false })
}

/**
 * Bir grup alt tipinin ORTAK gecerli ust tipi: hepsinin izinli ust tipleri kesisimindeki ilk tip;
 * kesisim bos ya da koksuz ise null (tasima secenegi yok).
 */
export function commonParentType(types) {
  const lists = (types || []).map(parentTypesOf)
  if (!lists.length) return null
  const common = lists[0].filter((p) => lists.every((l) => l.includes(p)))
  return common[0] || null
}

/** `rootId` altindaki tum soy kimlikleri (dongu korumali). */
export function descendantIds(requirements, rootId) {
  const kids = new Map()
  for (const r of requirements || []) {
    if (!r.parentId) continue
    if (!kids.has(r.parentId)) kids.set(r.parentId, [])
    kids.get(r.parentId).push(r.id)
  }
  const out = new Set()
  const stack = [rootId]
  while (stack.length) {
    const cur = stack.pop()
    for (const k of kids.get(cur) || []) {
      if (out.has(k) || k === rootId) continue
      out.add(k)
      stack.push(k)
    }
  }
  return out
}

/** Ust olabilecek gereksinimler: `parentType` tipinde, `exclude` disinda. */
export function parentCandidates(requirements, parentType, exclude = new Set()) {
  if (!parentType) return []
  return (requirements || []).filter((r) => r.type === parentType && !exclude.has(r.id))
}

/** Silme/tasima hata kodu -> i18n anahtari (bilinmeyen kod icin null). */
const ERROR_KEYS = {
  HAS_CHILDREN: 'delchildren.err.HAS_CHILDREN',
  REPARENT_INVALID: 'delchildren.err.REPARENT_INVALID',
  LOCKED_DESCENDANT: 'delchildren.err.LOCKED_DESCENDANT',
  HIDDEN_DESCENDANTS: 'delchildren.err.HIDDEN_DESCENDANTS',
  // Kilitli (onayli) ust kaydin altina olusturma/tasima/ust degistirme.
  LOCKED_PARENT: 'err.LOCKED_PARENT',
  INVALID_PARENT_TYPE: 'parent.err.INVALID_PARENT_TYPE',
  HIERARCHY_CYCLE: 'parent.err.HIERARCHY_CYCLE',
}
export const hierarchyErrorKey = (code) => ERROR_KEYS[code] || null
