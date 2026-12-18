// ============================================================================
//  importPlacement.js — Tablodan içe aktarmada "hangi belgeye, hangi tiple" seçimi.
//  Kullanıcı gerçek gereksinim belgesini seçer; sunucunun istediği hedef sayfa
//  (targetId) seçilen madde tipinden bulunur. Saf fonksiyonlar.
// ============================================================================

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
    if (doc.status === 'obsolete') return false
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
 * Pencere açılışındaki seçim. Bir sayfadan açıldıysa (`pageId`) o sayfanın tipini taşıyan
 * ilk belge; içe aktarma merkezinden açıldıysa ilk belge.
 */
export function initialImportChoice(targets, documents, pageId) {
  const page = (targets || []).find((target) => target.id === pageId)
  const fits = (doc) =>
    typesForDocument(targets, doc).some((type) => !page || page.types.includes(type))
  const doc = importDocuments(documents, targets).find(fits) || null
  const types = doc ? typesForDocument(targets, doc) : page?.types || importableTypes(targets)
  const type = types.find((value) => !page || page.types.includes(value)) || types[0] || ''
  return { documentId: doc?.id || '', type, targetId: targetIdForType(targets, type, pageId) }
}
