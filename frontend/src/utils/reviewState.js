// ============================================================================
//  reviewState.js — Faz 0 üst/alt "şüpheli" göstergesi (saf yardımcılar).
//  Sunucu her gereksinim satırına şunları ekler:
//    suspect: { fromChildren, fromParent, verifies, linked }  (bağ yönüne göre sayaçlar; `linked`: özel bağ tipleri)
//    suspectUp: fromChildren (alt değişti -> üst yeniden gözden geçirilmeli)
//    needsReview: fromChildren + fromParent + linked > 0
//  Bu modül nedeni insan okunur cümleye çevirir (tooltip) ve yön gruplar.
// ============================================================================

/** Durum süzgecindeki sanal değer: "Gözden geçirme gerekli" (needsReview). */
export const NEEDS_REVIEW_STATUS = 'needs_review'

/** Satırın şüpheli sayaçları (alan yoksa sıfır). */
export function suspectCounts(row) {
  const s = row?.suspect || {}
  return {
    fromChildren: Number(s.fromChildren ?? row?.suspectUp ?? 0) || 0,
    fromParent: Number(s.fromParent ?? 0) || 0,
    verifies: Number(s.verifies ?? 0) || 0,
    linked: Number(s.linked ?? 0) || 0,
  }
}

export const needsReview = (row) => {
  if (typeof row?.needsReview === 'boolean') return row.needsReview
  const c = suspectCounts(row)
  return c.fromChildren + c.fromParent + c.linked > 0
}

/** "2 alt gereksinim değişti" / "üst gereksinim değişti" ... (t: çevirici). */
export function reviewReasonOf(row, t) {
  const c = suspectCounts(row)
  const parts = []
  if (c.fromChildren > 0) parts.push(t('review.reason.children', { n: c.fromChildren }))
  if (c.fromParent > 0) parts.push(t('review.reason.parent', { n: c.fromParent }))
  if (c.linked > 0) parts.push(t('review.reason.linked', { n: c.linked }))
  return parts.join(' · ')
}

/**
 * Bağ yönü: Satisfies bağında hangi uç değişti?
 *  'target' (suspectFromTarget): ALT değişti -> üst gereksinim etkilenir (yukarı yayılım)
 *  'source' (suspectFromSource): ÜST değişti -> alt gereksinim etkilenir (aşağı yayılım)
 *  'both' | null (bayrak yoksa eski satır: 'source' sayılır — sunucu kuralıyla aynı)
 */
export function suspectDirectionOf(link) {
  if (!link?.isSuspect) return null
  if (link.suspectFromSource && link.suspectFromTarget) return 'both'
  if (link.suspectFromTarget) return 'target'
  return 'source'
}

/**
 * Şüpheli bağın sayfada hangi yön grubunda görüneceği:
 *  'verifies' : Doğrulama bağı (gereksinim değişti -> test yeniden gözden geçirilmeli)
 *  'up'       : Karşılama, ALT değişti (yukarı yayıldı) -> üst gereksinim etkilendi
 *  'down'     : Karşılama, ÜST değişti (aşağı yayıldı) -> alt gereksinim etkilendi
 * Yön bayrağı olmayan eski satır 'source' (üst değişti = down) sayılır; iki yönlü ('both')
 * "up" altında gösterilir (üstteki gereksinim de yeniden gözden geçirilmeli).
 */
export function suspectGroupOf(link) {
  if (link?.type === 'Verifies') return 'verifies'
  const d = suspectDirectionOf(link)
  return d === 'target' || d === 'both' ? 'up' : 'down'
}

/** Görünür ve şüpheli bağı olan kayıtlar. İki uç da sayılır (çipler ve Bağlantılar sekmesiyle aynı). */
export function suspectItemIds(links, known) {
  const out = new Set()
  for (const l of links || [])
    if (l.isSuspect && known(l.fromId) && known(l.toId)) {
      out.add(l.fromId)
      out.add(l.toId)
    }
  return out
}
