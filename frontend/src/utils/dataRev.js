// ============================================================================
//  dataRev.js — Proje koleksiyonlarının "veri değişti mi?" imzaları (saf, O(n)).
//  `workflowRev` (useWorkflowStates) yalnız adet / onay / kilit / sürüm sayar; koşum kaydı sürümü
//  artırmaz. Kendi sunucu kopyasını tutan görünümler (belge, Tablo kipi, sorgu satırı) buradaki
//  imzalarla yeniden okur.
// ============================================================================

/** Satırın, kopyaları eskiten alanları (updatedAt yok: düğümdeki kopyayla karşılaştırılabilenler). */
export const SIG_FIELDS = Object.freeze([
  'version',
  'approvalStatus',
  'locked',
  'verificationStatus',
])

/** Satır özeti (FNV-1a, 32 bit). */
function rowHash(r) {
  const text = [r.id, r.updatedAt, r.status, ...SIG_FIELDS.map((f) => r[f])].join('|')
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Liste imzası: adet : sürüm toplamı : onaylı : kilitli : satır özetlerinin toplamı (sıradan
 * bağımsız). En büyük updatedAt'e güvenilmez: onay yolunun yazdığı saat dilimi kaymış (ileri) bir
 * damga, sonraki koşum kaydını gizlerdi.
 */
export function dataRev(rows) {
  let ver = 0
  let approved = 0
  let locked = 0
  let hash = 0
  for (const r of rows || []) {
    ver += Number(r.version) || 0
    if (r.approvalStatus === 'Approved') approved += 1
    if (r.locked) locked += 1
    hash = (hash + rowHash(r)) >>> 0
  }
  const count = rows?.length || 0
  return `${count}:${ver}:${approved}:${locked}:${count ? hash.toString(36) : ''}`
}

/** Bağ imzası: adet : şüpheli adedi. */
export function linksRev(links) {
  let suspect = 0
  for (const l of links || []) if (l.isSuspect ?? l.suspect) suspect += 1
  return `${links?.length || 0}:${suspect}`
}

/**
 * Belge düğümündeki kopya (`snapshot`) canlı satırdaki bir DEĞİŞİKLİĞİN gerisinde mi? Yalnız önceki
 * canlı satır varken (koleksiyonun ilk gelişi sayılmaz), değişen ve kopyada da bulunan alanlar için.
 */
export function isStaleSnapshot(previous, live, snapshot) {
  if (!previous || !live || !snapshot) return false
  return SIG_FIELDS.some(
    (f) =>
      previous[f] !== live[f] &&
      live[f] !== undefined &&
      snapshot[f] !== undefined &&
      live[f] !== snapshot[f],
  )
}
