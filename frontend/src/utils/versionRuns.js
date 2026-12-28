// ============================================================================
//  versionRuns.js — Kısa aralıklı kayıtlar tek satırda. Geçmiş listeleri (madde sürümleri ve zaman
//  çizelgesi) aynı kuralı kullanır. Sürüm numaraları birleşmez, yalnız gösterim gruplanır.
// ============================================================================
export const RUN_GAP_MS = 10 * 60 * 1000

/** Yazarken oluşan sıradan kayıt: önerisi, talebi, geri dönüşü ya da özel işareti yok. */
const plain = (r) =>
  !r.proposalCode &&
  !r.changeRequestCode &&
  r.revertedFromVersion == null &&
  !r.cosmetic &&
  !(r.reviews || []).length &&
  (!r.source || r.source === 'update') &&
  (!r.action || r.action === 'changed')

const authorOf = (r) => r.changedBy || r.changedByName || null
const timeOf = (r) => Date.parse(r.changedAt ?? r.at)

/**
 * İki komşu satır aynı yazma işinin parçası mı? Oturumun gerekçesi her kayda aynen yazılır, bu
 * yüzden aynı not satırları ayırmaz, farklı not ayırır.
 */
export const sameRun = (prev, row, { gapMs = RUN_GAP_MS } = {}) =>
  Boolean(authorOf(row)) &&
  authorOf(prev) === authorOf(row) &&
  (prev.changeNote || '') === (row.changeNote || '') &&
  plain(prev) &&
  plain(row) &&
  Math.abs(timeOf(prev) - timeOf(row)) <= gapMs

/**
 * Yeniden eskiye sıralı satırları ardışık kümelere böler: aynı kişi, aralık en çok `gapMs`.
 * @returns {Array<Array<object>>} her küme en az bir satırdır, sıra korunur.
 */
export function groupRuns(rows, options) {
  const runs = []
  for (const row of rows || []) {
    const last = runs.at(-1)
    if (last && sameRun(last.at(-1), row, options)) last.push(row)
    else runs.push([row])
  }
  return runs
}
