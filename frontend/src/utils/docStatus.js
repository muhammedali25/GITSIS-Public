// ============================================================================
//  docStatus.js — Belgenin GÖSTERİLEN durumu (saf işlev, veritabanına yazmaz).
//  Yaşam döngüsü OLMAYAN belgede saklanan "Taslak" / "Gözden geçirmede" durumu, bütün maddeler
//  onaylıysa "Onaylı" gösterilir. Yaşam döngülü belgede bu işlev kullanılmaz; saklanan durum ve
//  Belge özellikleri penceresi değişmez. Liste, sunucunun aynı kuralla verdiği `displayStatus`u okur.
// ============================================================================
const DERIVABLE = ['draft', 'in_review']

export function displayDocStatus(status, allApproved) {
  return allApproved && DERIVABLE.includes(status) ? 'approved' : status
}

/**
 * B2-3: belgenin anlatı düğümleri (başlık / metin / madde metni) kilitli mi? Yalnız yaşam döngüsü
 * OLMAYAN (`workflowKnown` ve `!hasWorkflow`) ve "Onaylı" görünen belgede. `rows`: belgedeki
 * gereksinim / test maddelerinin canlı kayıtları; biri henüz yoksa (undefined) sunucunun
 * `displayStatus`u kullanılır. Sunucu aynı kuralı 409 DOCUMENT_APPROVED ile uygular.
 * K1-F3: sunucu okuyucudan bağımsız `narrativeLocked` (boolean) verirse o geçerlidir; görünen
 * maddelerden türetme yalnız alan yoksa (eski sunucu) kullanılır.
 */
export function narrativeLockedOf(doc, { workflowKnown, hasWorkflow, rows }) {
  if (doc && typeof doc.narrativeLocked === 'boolean') return doc.narrativeLocked
  if (!doc || !workflowKnown || hasWorkflow) return false
  if (rows.some((row) => !row)) return (doc.displayStatus || doc.status) === 'approved'
  const allApproved = rows.length > 0 && rows.every((row) => row.approvalStatus === 'Approved')
  return displayDocStatus(doc.status, allApproved) === 'approved'
}
