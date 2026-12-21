// ============================================================================
//  listMoves.js — Ürün ağacı listesinde taşıma hedefinin saf hesabı. DOM yok; testle doğrulanır.
//  `index`, taşınan kalem eski yerinden çıkarıldıktan SONRAKİ kardeş listesindeki 0 tabanlı
//  yerdir (tree.move(id, { parentId, index }) sözleşmesi).
// ============================================================================

export const MAX_TREE_DEPTH = 20

/** `descendantId`, `ancestorId`'nin kendisi ya da altındaki bir kalem mi? */
export function isInSubtree(byId, ancestorId, descendantId) {
  let cur = descendantId
  let guard = 0
  while (cur != null && guard < 1000) {
    if (cur === ancestorId) return true
    cur = byId.get(cur)?.parentId ?? null
    guard += 1
  }
  return false
}

/** Bir dalın yüksekliği (yalnız kendisi = 1). */
export function subtreeHeight(childrenOf, id) {
  let best = 1
  for (const c of childrenOf(id) || []) best = Math.max(best, 1 + subtreeHeight(childrenOf, c.id))
  return best
}

/**
 * Bırakma hedefini çözer. zone: 'before' | 'after' | 'inside'.
 * Dönüş: { valid, reason, parentId, index }. reason: 'self' | 'subtree' | 'depth' | 'noop' | null.
 * 'noop' (aynı yere bırakma) geçersiz sayılır ama kullanıcıya yasak gösterilmez.
 */
export function resolveMove(tree, dragId, targetId, zone, maxDepth = MAX_TREE_DEPTH) {
  const { byId, childrenOf, depthOf } = tree
  const drag = byId.get(dragId)
  const target = byId.get(targetId)
  if (!drag || !target) return { valid: false, reason: 'self', parentId: null, index: 0 }
  if (dragId === targetId) return { valid: false, reason: 'self', parentId: null, index: 0 }
  if (isInSubtree(byId, dragId, targetId))
    return { valid: false, reason: 'subtree', parentId: null, index: 0 }

  let parentId
  let pos
  if (zone === 'inside') {
    parentId = targetId
    pos = (childrenOf(targetId) || []).length
  } else {
    parentId = target.parentId ?? null
    const siblings = childrenOf(parentId) || []
    const at = siblings.findIndex((s) => s.id === targetId)
    pos = zone === 'before' ? at : at + 1
  }
  const oldParent = drag.parentId ?? null
  let noop = false
  if (oldParent === parentId) {
    const siblings = childrenOf(parentId) || []
    const oldIdx = siblings.findIndex((s) => s.id === dragId)
    if (oldIdx < pos) pos -= 1
    noop = pos === oldIdx
  }
  const newDepth = parentId == null ? 1 : depthOf(parentId) + 1
  if (newDepth + subtreeHeight(childrenOf, dragId) - 1 > maxDepth)
    return { valid: false, reason: 'depth', parentId, index: pos }
  if (noop) return { valid: false, reason: 'noop', parentId, index: pos }
  return { valid: true, reason: null, parentId, index: pos }
}

/** Satırın dikey konumundan bölge: üst çeyrek 'before', alt çeyrek 'after', ortası 'inside'. */
export function zoneOf(clientY, rect) {
  const h = rect.height || 1
  const r = (clientY - rect.top) / h
  if (r < 0.25) return 'before'
  if (r > 0.75) return 'after'
  return 'inside'
}

/** Klavye taşıması: 'up' | 'down' | 'indent' | 'outdent' → resolveMove sonucu (yoksa null). */
export function keyboardMove(tree, id, dir, visible = tree) {
  const item = tree.byId.get(id)
  if (!item) return null
  const parentId = item.parentId ?? null
  const siblings = visible.childrenOf(parentId) || []
  const idx = siblings.findIndex((s) => s.id === id)
  if (dir === 'up') return idx > 0 ? resolveMove(tree, id, siblings[idx - 1].id, 'before') : null
  if (dir === 'down')
    return idx >= 0 && idx < siblings.length - 1
      ? resolveMove(tree, id, siblings[idx + 1].id, 'after')
      : null
  if (dir === 'indent')
    return idx > 0 ? resolveMove(tree, id, siblings[idx - 1].id, 'inside') : null
  if (dir === 'outdent') return parentId == null ? null : resolveMove(tree, id, parentId, 'after')
  return null
}

/** Belge çekmecesinden sürüklenen belgenin taşıma türü (yük: belge kimliği). */
export const DOCUMENT_MIME = 'application/x-gitsis-document'

/** Sürüklenen şey bir belge mi? (dragover sırasında yalnız `types` okunabilir.) */
export function hasDocumentDrag(e) {
  return Array.from(e?.dataTransfer?.types || []).includes(DOCUMENT_MIME)
}

/** Bir söz verilen işlemi sessizce yutar: hata bildirimi ürün ağacı kancasında yapılır. */
export function quiet(p) {
  return Promise.resolve(p).catch(() => undefined)
}
