// ============================================================================
//  rowIndexes.js  —  Liste satirlari icin TEK GECISLI (O(bag)) indeksler.
//  Satir basina `links.filter(...)` / `approvals.find(...)` taramasi satir x bag
//  maliyetindedir (PERF-17: 6000 satir x 31.600 bag = 5,6 sn). Bu indeksler
//  veriyi bir kez okuyup Map'e cevirir; satir basina maliyet O(1) olur.
//  Saf fonksiyonlar (yan etki yok).
// ============================================================================
import { LINK_TYPE } from './constants.js'

// Backend src/versioning.js SUSPECT_LINK_TYPES ile ayni (utils/suspect.js).
const SUSPECT_TYPES = new Set([LINK_TYPE.SATISFIES, LINK_TYPE.VERIFIES])

const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1)

/** id -> o kaydin (ister kaynak ister hedef) TUM bag sayisi. Kendine bag bir kez sayilir. */
export function buildLinkCounts(links) {
  const counts = new Map()
  for (const l of links || []) {
    bump(counts, l.fromId)
    if (l.toId !== l.fromId) bump(counts, l.toId)
  }
  return counts
}

/** Sozluk terimi icin: id -> kendisine (toId) gelen 'Assigned To' bag sayisi. */
export function buildAssignedToCounts(links) {
  const counts = new Map()
  for (const l of links || []) {
    if (l.type === LINK_TYPE.ASSIGNED_TO) bump(counts, l.toId)
  }
  return counts
}

/**
 * Supheli bag indeksi. Gereksinim: cikis (fromId) Satisfies/Verifies baglari;
 * test: gelen (toId) Verifies baglari — utils/suspect.js ile ayni kural.
 */
export function buildSuspectIndex(links) {
  const requirement = new Map()
  const test = new Map()
  for (const l of links || []) {
    if (!l.isSuspect) continue
    if (SUSPECT_TYPES.has(l.type)) bump(requirement, l.fromId)
    if (l.type === LINK_TYPE.VERIFIES) bump(test, l.toId)
  }
  return { requirement, test }
}

export function suspectCountOf(index, id, kind = 'requirement') {
  return (kind === 'test' ? index?.test : index?.requirement)?.get(id) || 0
}

/** `${entityType}:${entityId}` -> oy kaydi; yalnizca `voterId`'nin oylari. */
export function buildMyVoteIndex(approvals, voterId) {
  const index = new Map()
  for (const a of approvals || []) {
    if (a.voterId === voterId) index.set(`${a.entityType}:${a.entityId}`, a)
  }
  return index
}
