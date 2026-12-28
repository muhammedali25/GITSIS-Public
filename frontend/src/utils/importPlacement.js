// ============================================================================
//  importPlacement.js — Tablodan içe aktarmada "hangi belgeye, hangi tiple" seçimi.
//  Kullanıcı gerçek gereksinim belgesini seçer; sunucunun istediği hedef sayfa
//  (targetId) seçilen madde tipinden bulunur. Saf fonksiyonlar.
// ============================================================================
import { canReceiveFile } from './docTypeFeatures.js'

/**
 * Yeni dosyayla güncellenebilecek dokümanlar. `reason` doluysa doküman görünür ama seçilemez:
 * 'owner' (sahibi başkası), 'review' (incelemede), 'approved' (onaylı ya da kilitli).
 * Seçilebilenler önce gelir. Kuralın sahibi sunucudur, burada yalnız neden önceden söylenir.
 */
export function updateTargets(documents) {
  const rows = (documents || [])
    .filter(
      (doc) =>
        doc.status !== 'obsolete' &&
        !doc.cloudUrl &&
        !doc.nativeWord &&
        !doc.nativeSpreadsheet &&
        canReceiveFile(doc.type),
    )
    .map((doc) => {
      const rights = doc.rights || {}
      const reason =
        rights.isOwner === false
          ? 'owner'
          : rights.roundOpen || doc.status === 'in_review'
            ? 'review'
            : rights.completed || rights.canEditContent === false || doc.status === 'approved'
              ? 'approved'
              : null
      return { ...doc, reason }
    })
  return [...rows.filter((doc) => !doc.reason), ...rows.filter((doc) => doc.reason)]
}

/** İçe aktarma yetkisi olan tüm madde tipleri (hedef sayfaların sırasıyla, yinelenmeden). */
export function importableTypes(targets) {
  return [...new Set((targets || []).flatMap((target) => target.types || []))]
}

/** Seçilen belgeye eklenebilecek tipler. Belge yoksa ya da tip listesi boşsa tümü. */
export function typesForDocument(targets, doc) {
  const all = importableTypes(targets)
  const allowed = doc?.type?.reqTypes || []
  return allowed.length ? all.filter((type) => allowed.includes(type)) : all
}

/** Gereksinim kabul eden ve en az bir içe aktarılabilir tipi olan belgeler. */
export function importDocuments(documents, targets) {
  return (documents || []).filter((doc) => {
    if (
      ['obsolete', 'in_review', 'approved'].includes(doc.status) ||
      doc.rights?.canEditContent === false ||
      doc.rights?.completed ||
      doc.rights?.roundOpen ||
      doc.approvalRound ||
      doc.cloudUrl ||
      [
        'review',
        'review_comments',
        'reviewed',
        'control',
        'control_comments',
        'checked',
        'approval',
        'approved',
        'publishing',
        'published',
      ].includes(doc.milestone)
    )
      return false
    const kinds = doc.type?.nodeKinds || []
    if (kinds.length && !kinds.includes('requirement')) return false
    return typesForDocument(targets, doc).length > 0
  })
}

/** Bu tipi taşıyan hedef sayfalar (özel sayfalar varsa birden fazla olabilir). */
export function targetsForType(targets, type) {
  return (targets || []).filter((target) => (target.types || []).includes(type))
}

/** Tip için hedef sayfa: tercih edilen sayfa tipi taşıyorsa o, yoksa ilk uyan. */
export function targetIdForType(targets, type, preferredId) {
  const matching = targetsForType(targets, type)
  return (matching.find((target) => target.id === preferredId) || matching[0])?.id || ''
}

/**
 * Pencere açılışındaki tip ve sayfa. Bir sayfadan açıldıysa (`pageId`) o sayfanın tipi, yoksa
 * ilk tip. Hedef dokümanı her zaman kullanıcı seçer, burada tahmin edilmez.
 */
export function initialImportChoice(targets, pageId) {
  const page = (targets || []).find((target) => target.id === pageId)
  const type = (page?.types || importableTypes(targets))[0] || ''
  return { type, targetId: targetIdForType(targets, type, pageId) }
}
