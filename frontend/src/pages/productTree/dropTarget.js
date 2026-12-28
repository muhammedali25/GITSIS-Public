// ============================================================================
//  dropTarget.js — Sürüklenen kalemin bırakılacağı yer (SAF): işaretçinin dünya noktası ->
//  { kind: 'child' | 'before' | 'after' | 'invalid', targetId, parentId, index, reason, noop }
//  ya da null (boş tuval: bırakmak vazgeçmektir).
//    - Kartın orta bölümü: kartın SON çocuğu olur.
//    - Kartın sol / sağ şeridi ya da iki kardeş kart arasındaki boşluk: kardeşler arasına sıralanır.
//      Satır sonunun arkası ile sonraki satır başının önü aynı sıradır.
//    - Geçersiz: kendisi ('self'), kendi alt dalı ('descendant'), derinlik sınırı ('depth'),
//      sunucuya henüz yazılmamış kalem ('pending').
//  index: hedef üstün çocuk listesinde, sürüklenen kalem ÇIKARILDIKTAN sonraki sıra
//  (POST /components/:id/move gövdesi).
// ============================================================================
import { H_GAP, V_GAP } from './treeLayout.js'
import { MAX_DEPTH, childrenOf, descendantIds, parentIdOf, subtreeHeight } from './treeModel.js'

/** Kartın sol / sağ kenarından bu oran kadarı "araya koy" bölgesidir. */
export const EDGE_ZONE = 0.24
/** Kart dışında, en yakın karta bu kadar (dünya birimi) uzaklık "araya koy" sayılır. */
const NEAR = H_GAP * 1.5

export const isPendingId = (id) => String(id || '').startsWith('tmp-')

/** Satırdaki kart, işaretçinin solunda / altında / sağında. */
function rowHit(layout, pt) {
  const rowH = layout.cardH + V_GAP
  const row = Math.floor(pt.y / rowH) + 1
  const ids = layout.rows?.get(row)
  if (!ids || !ids.length) return null
  const top = (row - 1) * rowH
  if (pt.y < top || pt.y > top + layout.cardH) return null
  // Satır soldan sağa sıralı: ikili arama.
  let lo = 0
  let hi = ids.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const n = layout.nodes.get(ids[mid])
    if (pt.x < n.x) hi = mid - 1
    else if (pt.x > n.x + n.w) lo = mid + 1
    else return { on: ids[mid] }
  }
  return { left: hi >= 0 ? ids[hi] : null, right: lo < ids.length ? ids[lo] : null }
}

/**
 * @param {object} o
 * @param {{x:number,y:number}} o.point dünya noktası
 * @param {object} o.layout treeLayout.layoutTree sonucu
 * @param {object} o.index treeModel.buildIndex sonucu
 * @param {string} o.dragId sürüklenen kalem
 * @param {number} [o.maxDepth]
 */
export function resolveDrop({ point, layout, index, dragId, maxDepth = MAX_DEPTH }) {
  if (!point || !layout || !index || !dragId || !index.byId.has(dragId)) return null
  const hit = rowHit(layout, point)
  if (!hit) return null
  let kind
  let targetId
  if (hit.on) {
    targetId = hit.on
    const n = layout.nodes.get(targetId)
    const rel = (point.x - n.x) / n.w
    kind = rel < EDGE_ZONE ? 'before' : rel > 1 - EDGE_ZONE ? 'after' : 'child'
  } else {
    const { left, right } = hit
    const ln = left ? layout.nodes.get(left) : null
    const rn = right ? layout.nodes.get(right) : null
    const dl = ln ? point.x - (ln.x + ln.w) : Infinity
    const dr = rn ? rn.x - point.x : Infinity
    const sameParent =
      ln && rn && parentIdOf(index, left) === parentIdOf(index, right) && dl + dr <= H_GAP * 3
    if (sameParent) {
      // İki kardeşin arası: soldakinin arkası (sağdakinin önüyle aynı yer).
      kind = 'after'
      targetId = left
    } else if (dl <= dr && dl <= NEAR) {
      kind = 'after'
      targetId = left
    } else if (dr < dl && dr <= NEAR) {
      kind = 'before'
      targetId = right
    } else return null
  }
  return judge({ kind, targetId, index, dragId, maxDepth })
}

/** Hedefin geçerliliği ve taşıma gövdesi (index). Klavye / test için ayrı da kullanılır. */
export function judge({ kind, targetId, index, dragId, maxDepth = MAX_DEPTH }) {
  const base = { kind, targetId, parentId: null, index: 0, reason: null, noop: false }
  const invalid = (reason) => ({ ...base, kind: 'invalid', intent: kind, reason })
  if (isPendingId(dragId) || isPendingId(targetId)) return invalid('pending')
  if (targetId === dragId) return invalid('self')
  if (descendantIds(index, dragId).has(targetId)) return invalid('descendant')
  const height = subtreeHeight(index, dragId)
  const targetDepth = index.depth.get(targetId) || 1
  const newDepth = kind === 'child' ? targetDepth + 1 : targetDepth
  if (newDepth + height - 1 > maxDepth) return invalid('depth')
  const parentId = kind === 'child' ? targetId : parentIdOf(index, targetId)
  const sibs = childrenOf(index, parentId).filter((x) => x.id !== dragId)
  let at
  if (kind === 'child') at = sibs.length
  else {
    const i = sibs.findIndex((x) => x.id === targetId)
    at = kind === 'before' ? i : i + 1
  }
  const cur = parentIdOf(index, dragId)
  const curIndex = childrenOf(index, cur).findIndex((x) => x.id === dragId)
  const noop = (cur ?? null) === (parentId ?? null) && curIndex === at
  return { ...base, parentId: parentId ?? null, index: at, noop }
}

/** Sürükleme sırasında soluk gösterilecekler: kendisi + alt dalı. */
export function invalidSet(index, dragId) {
  const s = descendantIds(index, dragId)
  s.add(dragId)
  return s
}

/**
 * "Araya koy" çizgisinin yeri ve aralanacak komşular (dünya birimi): çizgi iki kartın arasındaki
 * boşluğun ortasında, kart yüksekliğinde.
 * @returns {{ x:number, y:number, h:number, left:string|null, right:string|null } | null}
 */
export function insertionMarker(layout, index, drop) {
  if (!drop || (drop.kind !== 'before' && drop.kind !== 'after')) return null
  const n = layout.nodes.get(drop.targetId)
  if (!n) return null
  const row = layout.rows.get(n.row) || []
  const i = row.indexOf(drop.targetId)
  const pid = parentIdOf(index, drop.targetId)
  const sib = (j) => (j >= 0 && j < row.length && parentIdOf(index, row[j]) === pid ? row[j] : null)
  const left = drop.kind === 'after' ? drop.targetId : sib(i - 1)
  const right = drop.kind === 'before' ? drop.targetId : sib(i + 1)
  const ln = left ? layout.nodes.get(left) : null
  const rn = right ? layout.nodes.get(right) : null
  const x = ln && rn ? (ln.x + ln.w + rn.x) / 2 : ln ? ln.x + ln.w + H_GAP / 2 : rn.x - H_GAP / 2
  return { x, y: n.y, h: n.h, left, right }
}
