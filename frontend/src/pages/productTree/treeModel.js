// ============================================================================
//  treeModel.js — Ürün ağacının saf yardımcıları (React/DOM yok): dizin, sıralı çocuklar,
//  derinlik, yol, alt dal, iyimser taşıma, klavye gezinmesi (ağaca göre) ve Alt+ok taşımaları,
//  arama eşleşmeleri. Ağaçta tek bir sanal kök vardır: `parentId === null` olanlar köklerdir.
// ============================================================================

/** Derinlik sınırı (sunucu: 409 COMPONENT_DEPTH). Kökler derinlik 1'dir. */
export const MAX_DEPTH = 20

const ROOT = ''
const keyOf = (parentId) => (parentId == null ? ROOT : String(parentId))
const collator =
  typeof Intl !== 'undefined'
    ? new Intl.Collator('tr', { sensitivity: 'base', numeric: true })
    : null

/** Kardeş sırası: sortIndex, sonra ad (Türkçe sıralama), sonra kimlik — kararlı. */
export function compareItems(a, b) {
  const sa = Number.isFinite(a?.sortIndex) ? a.sortIndex : 0
  const sb = Number.isFinite(b?.sortIndex) ? b.sortIndex : 0
  if (sa !== sb) return sa - sb
  const na = String(a?.name || '')
  const nb = String(b?.name || '')
  const c = collator ? collator.compare(na, nb) : na < nb ? -1 : na > nb ? 1 : 0
  if (c) return c
  return String(a?.id) < String(b?.id) ? -1 : String(a?.id) > String(b?.id) ? 1 : 0
}

/**
 * Dizin: { byId, children: Map(parentKey -> item[] sıralı), roots, depth: Map(id -> 1..), order: id[] (önce-derinlik) }.
 * Üstü bilinmeyen (silinmiş / okunamayan) kalem kök sayılır; döngü (bozuk veri) kök olarak kırılır.
 */
export function buildIndex(items) {
  const list = Array.isArray(items) ? items : []
  const byId = new Map(list.map((it) => [it.id, it]))
  const children = new Map()
  for (const it of list) {
    const p =
      it.parentId != null && byId.has(it.parentId) && it.parentId !== it.id ? it.parentId : null
    const k = keyOf(p)
    if (!children.has(k)) children.set(k, [])
    children.get(k).push(it)
  }
  for (const arr of children.values()) arr.sort(compareItems)
  const depth = new Map()
  const order = []
  const parentOf = new Map()
  // Yığınla önce-derinlik (özyineleme yok: 2000 düğümde de güvenli).
  const roots = children.get(ROOT) || []
  const stack = roots.map((r) => [r, 1, null]).reverse()
  while (stack.length) {
    const [it, d, p] = stack.pop()
    if (depth.has(it.id)) continue
    depth.set(it.id, d)
    parentOf.set(it.id, p)
    order.push(it.id)
    const kids = children.get(keyOf(it.id)) || []
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push([kids[i], d + 1, it.id])
  }
  // Döngüdeki (köke ulaşmayan) kalemler kök gibi sona eklenir.
  for (const it of list)
    if (!depth.has(it.id)) {
      depth.set(it.id, 1)
      parentOf.set(it.id, null)
      order.push(it.id)
      roots.push(it)
    }
  return { byId, children, roots, depth, order, parentOf }
}

/** Sıralı çocuklar (id null -> kökler). */
export const childrenOf = (index, id) => index.children.get(keyOf(id)) || []

/** Kalemin dizindeki üstü (yoksa null). */
export const parentIdOf = (index, id) => (index.parentOf.has(id) ? index.parentOf.get(id) : null)

/** Kökten kaleme yol (kalem dahil). */
export function pathOf(index, id) {
  const out = []
  let cur = id
  const seen = new Set()
  while (cur != null && index.byId.has(cur) && !seen.has(cur)) {
    seen.add(cur)
    out.unshift(index.byId.get(cur))
    cur = parentIdOf(index, cur)
  }
  return out
}

/** Atalar (üstten alta; kalem hariç). */
export const ancestorIds = (index, id) =>
  pathOf(index, id)
    .slice(0, -1)
    .map((x) => x.id)

/** Alt dal kimlikleri (kalem hariç). */
export function descendantIds(index, id) {
  const out = new Set()
  const stack = [...childrenOf(index, id)]
  while (stack.length) {
    const it = stack.pop()
    if (out.has(it.id)) continue
    out.add(it.id)
    stack.push(...childrenOf(index, it.id))
  }
  return out
}

/** Alt dalın seviye sayısı (yaprak = 1). */
export function subtreeHeight(index, id) {
  let best = 1
  const stack = [[id, 1]]
  const seen = new Set()
  while (stack.length) {
    const [cur, h] = stack.pop()
    if (seen.has(cur)) continue
    seen.add(cur)
    if (h > best) best = h
    for (const c of childrenOf(index, cur)) stack.push([c.id, h + 1])
  }
  return best
}

/** Kalemin kardeşleri arasındaki sırası (0..). */
export function siblingIndex(index, id) {
  return childrenOf(index, parentIdOf(index, id)).findIndex((x) => x.id === id)
}

/**
 * İyimser taşıma: `id` kalemi `parentId` altına, kendisi çıkarılmış kardeş listesinde `index`
 * sırasına konur; eski ve yeni kardeşlerin sortIndex'i 0..n olarak yeniden yazılır. Saf.
 */
export function applyMove(items, id, { parentId = null, index = 0 } = {}) {
  const idx = buildIndex(items)
  const moving = idx.byId.get(id)
  if (!moving) return items
  const oldParent = parentIdOf(idx, id)
  const target = childrenOf(idx, parentId).filter((x) => x.id !== id)
  const at = Math.max(0, Math.min(target.length, Number.isFinite(index) ? index : target.length))
  target.splice(at, 0, moving)
  const patch = new Map()
  target.forEach((it, i) => patch.set(it.id, { sortIndex: i }))
  patch.set(id, { parentId: parentId ?? null, sortIndex: at })
  if (keyOf(oldParent) !== keyOf(parentId))
    childrenOf(idx, oldParent)
      .filter((x) => x.id !== id)
      .forEach((it, i) => patch.set(it.id, { sortIndex: i }))
  return items.map((it) => (patch.has(it.id) ? { ...it, ...patch.get(it.id) } : it))
}

/** Kalemin bugünkü yeri: { parentId, index } (index: kardeş listesindeki sıra). */
export function placeOf(index, id) {
  return { parentId: parentIdOf(index, id), index: siblingIndex(index, id) }
}

/**
 * Görünür kalemler (kapalı dalların altı gizli): önce-derinlik sırası. `isOpen(id)`.
 * @returns {string[]}
 */
export function visibleOrder(index, isOpen) {
  const out = []
  const stack = [...index.roots].reverse()
  const seen = new Set()
  while (stack.length) {
    const it = stack.pop()
    if (seen.has(it.id)) continue
    seen.add(it.id)
    out.push(it.id)
    if (!isOpen(it.id)) continue
    const kids = childrenOf(index, it.id)
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i])
  }
  return out
}

/**
 * Klavye gezinmesi AĞACA göre: ← → kardeşler, ↑ üst, ↓ ilk çocuk; Home / End ilk / son kök.
 * @returns {{ id: string|null, expand?: string }} expand: ↓ kapalı dalda önce açılacak kalem
 */
export function navTarget(index, id, key, isOpen = () => true) {
  if (!id || !index.byId.has(id)) {
    const first = index.roots[0]?.id || null
    return { id: first }
  }
  const parent = parentIdOf(index, id)
  const sibs = childrenOf(index, parent)
  const i = sibs.findIndex((x) => x.id === id)
  switch (key) {
    case 'ArrowLeft':
      return { id: i > 0 ? sibs[i - 1].id : null }
    case 'ArrowRight':
      return { id: i >= 0 && i < sibs.length - 1 ? sibs[i + 1].id : null }
    case 'ArrowUp':
      return { id: parent }
    case 'ArrowDown': {
      const kids = childrenOf(index, id)
      if (!kids.length) return { id: null }
      return isOpen(id) ? { id: kids[0].id } : { id: kids[0].id, expand: id }
    }
    case 'Home':
      return { id: index.roots[0]?.id || null }
    case 'End':
      return { id: index.roots[index.roots.length - 1]?.id || null }
    default:
      return { id: null }
  }
}

/**
 * Alt + ok taşıması: ← → kardeşler arasında bir adım; ↑ dışarı (üstünün hemen arkasına);
 * ↓ içeri (önceki kardeşin son çocuğu). Yapılamazsa null.
 * @returns {{ parentId: string|null, index: number } | null}
 */
export function keyMove(index, id, key, visible = index) {
  if (!visible.byId.has(id)) return null
  const parent = parentIdOf(index, id)
  const sibs = childrenOf(visible, parent)
  const i = sibs.findIndex((x) => x.id === id)
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    // Find the visible neighbour, but send its position in the full sibling list.
    const neighbour = sibs[i + (key === 'ArrowLeft' ? -1 : 1)]
    return neighbour ? { parentId: parent, index: siblingIndex(index, neighbour.id) } : null
  }
  if (key === 'ArrowUp') {
    if (parent == null) return null
    const gp = parentIdOf(index, parent)
    return { parentId: gp, index: siblingIndex(index, parent) + 1 }
  }
  if (key === 'ArrowDown') {
    if (i <= 0) return null
    const prev = sibs[i - 1]
    const depthAfter = (index.depth.get(prev.id) || 1) + subtreeHeight(index, id)
    if (depthAfter > MAX_DEPTH) return null
    return { parentId: prev.id, index: childrenOf(index, prev.id).length }
  }
  return null
}

const fold = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFC')

/** Ad ya da stok numarasında metin geçen kalemler (dizin sırasıyla). */
export function matchIds(index, q) {
  const needle = fold(q).trim()
  if (!needle) return []
  return index.order.filter((id) => {
    const it = index.byId.get(id)
    return fold(it?.name).includes(needle) || fold(it?.partNo).includes(needle)
  })
}

/** Açık dallar kümesi: varsayılan olarak ilk `levels` seviye (çocuğu olanlar). */
export function defaultExpanded(index, levels = Infinity) {
  const out = new Set()
  for (const id of index.order)
    if ((index.depth.get(id) || 1) <= levels && childrenOf(index, id).length) out.add(id)
  return out
}
