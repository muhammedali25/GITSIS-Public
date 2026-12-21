// ============================================================================
//  documentModel.js — Şartname belgesinin SAF (React'siz) modeli.
//  Sunucu düğümleri DÜZ listedir (DFS sırası, `parentNodeId` ile ağaç). Bu dosya:
//    - ağaç/çocuk/üst dizinleri, görünür liste (daraltılmış başlıklar atlanır)
//    - içindekiler (başlıklar), bölüm göstergeleri (değişti / gözden geçirme / şüpheli)
//    - belge içi arama, yerleştirme kuralları (hangi tür nereye konabilir)
//    - iyimser (yerel) taşıma + yeniden numaralama; sunucu yanıtı yine esastır
//    - V6: belge tipine göre eklenebilecek blok türleri (insertKindsFor) ve türetme hedefleri
//      (derivationTargets) — tip VERİSİNDEN (nodeKinds / reqTypes / testTypes, features)
//  Hepsi test edilir (tests: components/spec/__tests__/documentModel.test.js).
// ============================================================================
import { stripHtml } from '../../utils/format.js'
import { needsReview, suspectCounts } from '../../utils/reviewState.js'
import { getModel } from '../../utils/dataModelStore.js'
import { featuresOf } from '../../utils/docTypeFeatures.js'

export const MAX_DEPTH = 20

/** parentNodeId -> çocuk kimlikleri (belge sırasında); kök anahtarı null. */
export function childrenMap(nodes) {
  const m = new Map()
  for (const n of nodes) {
    const k = n.parentNodeId ?? null
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(n.id)
  }
  return m
}

export const indexById = (nodes) => new Map(nodes.map((n) => [n.id, n]))

/** Bir düğümün üstlerinin kimlikleri (en yakın üst önce). */
export function ancestorsOf(byId, id) {
  const out = []
  let cur = byId.get(id)
  let guard = 0
  while (cur?.parentNodeId && guard++ < MAX_DEPTH + 5) {
    out.push(cur.parentNodeId)
    cur = byId.get(cur.parentNodeId)
  }
  return out
}

/** Alt ağacın kimlikleri (düğümün kendisi hariç). */
export function descendantIds(children, id) {
  const out = []
  const stack = [...(children.get(id) || [])].reverse()
  while (stack.length) {
    const cur = stack.pop()
    out.push(cur)
    const kids = children.get(cur) || []
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i])
  }
  return out
}

/** Daraltılmış başlıkların altı çıkarılmış görünür liste (DFS sırası korunur). */
export function visibleNodes(nodes, collapsed) {
  if (!collapsed || collapsed.size === 0) return nodes
  const out = []
  let skipDepth = null
  for (const n of nodes) {
    if (skipDepth != null) {
      if (n.depth > skipDepth) continue
      skipDepth = null
    }
    out.push(n)
    if (n.kind === 'heading' && collapsed.has(n.id)) skipDepth = n.depth
  }
  return out
}

/** İçindekiler: yalnız başlıklar. */
export function outlineOf(nodes) {
  return nodes
    .filter((n) => n.kind === 'heading')
    .map((n) => ({ id: n.id, number: n.number || '', heading: n.heading || '', depth: n.depth }))
}

// --- Göstergeler --------------------------------------------------------------
/**
 * Düğümün tek başına göstergeleri. `req`: AppContext'teki canlı gereksinim satırı
 * (needsReview / suspect). Kaynak değişti/kaldırıldı düğüm özniteliğinden gelir.
 */
export function nodeIndicators(node, req = null) {
  const a = node.attributes || {}
  const sc = req ? suspectCounts(req) : null
  const suspect = sc ? sc.fromChildren + sc.fromParent + sc.verifies + sc.linked : 0
  return {
    changed: Boolean(a.sourceChanged),
    removed: Boolean(a.sourceRemoved),
    review: Boolean(req && needsReview(req)),
    suspect: suspect > 0,
  }
}

/** Başlık kimliği -> { changed, review, suspect, total } (alt ağaçtaki gereksinimler). */
export function sectionStats(nodes, reqOf) {
  const byId = indexById(nodes)
  const stats = new Map()
  const bump = (id, key) => {
    let s = stats.get(id)
    if (!s) {
      s = { changed: 0, review: 0, suspect: 0, total: 0 }
      stats.set(id, s)
    }
    s[key] += 1
  }
  for (const n of nodes) {
    if (n.kind === 'heading') continue
    const req = n.requirementId ? reqOf(n.requirementId) : null
    const ind = nodeIndicators(n, req)
    const counted = n.kind === 'requirement' || n.kind === 'clause' || n.kind === 'testItem'
    if (!counted && !ind.changed) continue
    for (const anc of ancestorsOf(byId, n.id)) {
      if (byId.get(anc)?.kind !== 'heading') continue
      if (counted) bump(anc, 'total')
      if (ind.changed || ind.removed) bump(anc, 'changed')
      if (ind.review) bump(anc, 'review')
      if (ind.suspect) bump(anc, 'suspect')
    }
  }
  return stats
}

/** Belge özeti: tüm belgedeki göstergeler. */
export function documentStats(nodes, reqOf) {
  const out = { changed: 0, review: 0, suspect: 0, requirements: 0, clauses: 0, removed: 0 }
  for (const n of nodes) {
    const req = n.requirementId ? reqOf(n.requirementId) : null
    const ind = nodeIndicators(n, req)
    if (n.kind === 'requirement') out.requirements += 1
    if (n.kind === 'clause') out.clauses += 1
    if (ind.changed) out.changed += 1
    if (ind.removed) out.removed += 1
    if (ind.review) out.review += 1
    if (ind.suspect) out.suspect += 1
  }
  return out
}

// --- Arama ---------------------------------------------------------------------
const fold = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/İ/g, 'i')

/** Düğümün aranabilir düz metni. */
export function searchTextOf(node) {
  const r = node.requirement
  const tc = node.testCase
  return fold(
    [
      node.number,
      node.heading,
      stripHtml(node.body || ''),
      node.clauseNo,
      r?.text_id,
      r?.title,
      stripHtml(r?.description || ''),
      tc?.text_id,
      tc?.title,
    ]
      .filter(Boolean)
      .join(' '),
  )
}

/** Eşleşen düğüm kimlikleri (boş sorguda null = süzgeç yok). */
export function searchNodes(nodes, query) {
  const q = fold(query).trim()
  if (!q) return null
  const out = new Set()
  for (const n of nodes) if (searchTextOf(n).includes(q)) out.add(n.id)
  return out
}

// --- Yerleştirme kuralları (sözleşme §4) -----------------------------------------
/** `parentKind` altına `kind` konabilir mi? parentKind null = kök. */
export function canContain(parentKind, kind) {
  if (parentKind === 'text') return false
  if (kind === 'requirement' || kind === 'testItem')
    return parentKind == null || parentKind === 'heading' || parentKind === 'clause'
  if (kind === 'heading') return parentKind == null || parentKind === 'heading'
  return (
    parentKind == null ||
    parentKind === 'heading' ||
    parentKind === 'requirement' ||
    parentKind === 'clause' ||
    parentKind === 'testItem'
  )
}

/**
 * `nodeId` düğümü `newParentId` altına (null = kök) taşınabilir mi?
 * { ok, reason: 'cycle' | 'kind' | 'depth' }
 */
export function canMoveUnder(nodes, nodeId, newParentId) {
  const byId = indexById(nodes)
  const node = byId.get(nodeId)
  if (!node) return { ok: false, reason: 'kind' }
  if (newParentId === nodeId) return { ok: false, reason: 'cycle' }
  if (newParentId && ancestorsOf(byId, newParentId).includes(nodeId))
    return { ok: false, reason: 'cycle' }
  const parent = newParentId ? byId.get(newParentId) : null
  if (!canContain(parent?.kind ?? null, node.kind)) return { ok: false, reason: 'kind' }
  const children = childrenMap(nodes)
  const subtreeDepth = Math.max(
    0,
    ...descendantIds(children, nodeId).map((id) => byId.get(id).depth - node.depth),
  )
  const newDepth = parent ? parent.depth + 1 : 0
  if (newDepth + subtreeDepth >= MAX_DEPTH) return { ok: false, reason: 'depth' }
  return { ok: true }
}

// --- Iyimser yerel işlemler -------------------------------------------------------
function toTree(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, { ...n, _kids: [] }]))
  const roots = []
  for (const n of nodes) {
    const t = byId.get(n.id)
    const p = n.parentNodeId ? byId.get(n.parentNodeId) : null
    if (p) p._kids.push(t)
    else roots.push(t)
  }
  return { byId, roots }
}

/** Ağacı DFS düz listeye çevirir; derinlik, konum ve başlık numaralarını yeniden hesaplar. */
function flattenTree(roots) {
  const out = []
  const walk = (kids, parent, depth, headingPath, sectionNumber) => {
    let headingCount = 0
    kids.forEach((k, i) => {
      const { _kids, ...rest } = k
      let number = null
      let section = sectionNumber
      let nextPath = headingPath
      if (rest.kind === 'heading') {
        headingCount += 1
        number = [...headingPath, headingCount].join('.')
        section = number
        nextPath = [...headingPath, headingCount]
      }
      const node = {
        ...rest,
        parentNodeId: parent ? parent.id : null,
        depth,
        position: i,
        childCount: _kids.length,
        number,
        sectionNumber: section,
      }
      out.push(node)
      walk(_kids, node, depth + 1, nextPath, section)
    })
  }
  walk(roots, null, 0, [], '')
  return out
}

/**
 * Düğümü (alt ağacıyla) yerel olarak taşır. `place`: { beforeNodeId } | { afterNodeId } |
 * { position: 'first' | 'last' } (varsayılan last). Geçersiz hedefte listeyi DEĞİŞTİRMEDEN döner.
 */
export function moveLocal(nodes, nodeId, { parentNodeId, ...place } = {}) {
  const { byId, roots } = toTree(nodes)
  const node = byId.get(nodeId)
  if (!node) return nodes
  const targetParentId = parentNodeId === undefined ? node.parentNodeId : parentNodeId
  if (!canMoveUnder(nodes, nodeId, targetParentId).ok) return nodes
  const detach = (arr) => {
    const i = arr.indexOf(node)
    if (i >= 0) arr.splice(i, 1)
  }
  const oldParent = node.parentNodeId ? byId.get(node.parentNodeId) : null
  detach(oldParent ? oldParent._kids : roots)
  const targetParent = targetParentId ? byId.get(targetParentId) : null
  const siblings = targetParent ? targetParent._kids : roots
  let idx = siblings.length
  if (place.beforeNodeId) {
    const i = siblings.findIndex((s) => s.id === place.beforeNodeId)
    if (i >= 0) idx = i
  } else if (place.afterNodeId) {
    const i = siblings.findIndex((s) => s.id === place.afterNodeId)
    if (i >= 0) idx = i + 1
  } else if (place.position === 'first') idx = 0
  siblings.splice(idx, 0, node)
  node.parentNodeId = targetParentId
  return flattenTree(roots)
}

/** Girintile: önceki kardeşin son çocuğu. null = yapılamaz. */
export function indentTarget(nodes, nodeId) {
  const byId = indexById(nodes)
  const node = byId.get(nodeId)
  if (!node) return null
  const sibs = nodes.filter((n) => (n.parentNodeId ?? null) === (node.parentNodeId ?? null))
  const i = sibs.findIndex((n) => n.id === nodeId)
  const prev = sibs[i - 1]
  if (!prev) return null
  return canMoveUnder(nodes, nodeId, prev.id).ok
    ? { parentNodeId: prev.id, position: 'last' }
    : null
}

/** Girintiyi azalt: eski üstün hemen arkasına. null = yapılamaz. */
export function outdentTarget(nodes, nodeId) {
  const byId = indexById(nodes)
  const node = byId.get(nodeId)
  if (!node?.parentNodeId) return null
  const parent = byId.get(node.parentNodeId)
  const grand = parent.parentNodeId ?? null
  return canMoveUnder(nodes, nodeId, grand).ok
    ? { parentNodeId: grand, afterNodeId: parent.id }
    : null
}

/** Aynı üst altında bir kardeşle yer değiştirme hedefi (delta -1 yukarı, +1 aşağı). */
export function swapTarget(nodes, nodeId, delta) {
  const byId = indexById(nodes)
  const node = byId.get(nodeId)
  if (!node) return null
  const sibs = nodes.filter((n) => (n.parentNodeId ?? null) === (node.parentNodeId ?? null))
  const i = sibs.findIndex((n) => n.id === nodeId)
  const other = sibs[i + delta]
  if (!other) return null
  return delta < 0
    ? { parentNodeId: node.parentNodeId ?? null, beforeNodeId: other.id }
    : { parentNodeId: node.parentNodeId ?? null, afterNodeId: other.id }
}

/**
 * "Ekle" yerleşimi: aynı üstte önce/sonra veya ilk/son çocuk. Yalnız doküman yapısını belirler.
 * Dönen: sunucu gövdesine eklenecek { parentNodeId?, beforeNodeId? | afterNodeId? | position? }.
 */
export function insertPlacement(node, where, byId, kind) {
  if (!node) return { position: 'last' }
  node = insertionAnchor(node, where, byId, kind)
  const parentNodeId = node.parentNodeId ?? undefined
  if (where === 'firstChild') return { parentNodeId: node.id, position: 'first' }
  if (where === 'lastChild') return { parentNodeId: node.id, position: 'last' }
  if (where === 'before')
    return { ...(parentNodeId ? { parentNodeId } : {}), beforeNodeId: node.id }
  return { ...(parentNodeId ? { parentNodeId } : {}), afterNodeId: node.id }
}

// Önceki editörle iç içe kaydedilmiş maddeleri değiştirmeden, yeni maddeyi
// bölümdeki en dış maddenin yanına ekle. Eksik üst veya döngüde izin verme.
function insertionAnchor(node, where, byId, kind) {
  if (!byId || !['requirement', 'testItem'].includes(kind) || !['before', 'after'].includes(where))
    return node
  let current = node
  for (let i = 0; current.parentNodeId && i < MAX_DEPTH; i++) {
    const parent = byId.get(current.parentNodeId)
    if (parent?.kind !== 'requirement' && parent?.kind !== 'testItem') break
    current = parent
  }
  return current
}

/** Yeni `kind` düğümü bu yerleşimde geçerli mi? (menüde seçenekleri kapatmak için) */
export function placementAllowsKind(nodesOrIndex, node, where, kind) {
  if (!node) return true
  const byId = nodesOrIndex instanceof Map ? nodesOrIndex : indexById(nodesOrIndex)
  node = insertionAnchor(node, where, byId, kind)
  const inside = where === 'firstChild' || where === 'lastChild'
  const parent = inside ? node : node.parentNodeId ? byId.get(node.parentNodeId) : null
  if (!inside && node.parentNodeId && !parent) return false
  const depth = node.depth ?? ancestorsOf(byId, node.id).length
  if (depth + (inside ? 1 : 0) >= MAX_DEPTH) return false
  return canContain(parent?.kind ?? null, kind)
}

/** Bir düğümün gösterilen başlığı (ikincil metin). */
export function nodeTitleOf(node) {
  if (node.kind === 'heading') return node.heading || ''
  if (node.kind === 'requirement') return node.requirement?.title || node.requirement?.text_id || ''
  if (node.kind === 'testItem') return node.testCase?.title || node.testCase?.text_id || ''
  return stripHtml(node.body || '').slice(0, 80)
}

/** Konum izi için bölüm etiketi: "2.1 Gecikme". */
export function sectionLabelOf(nodes, node) {
  if (!node) return null
  const byId = indexById(nodes)
  const head =
    node.kind === 'heading'
      ? node
      : [node.id, ...ancestorsOf(byId, node.id)]
          .map((i) => byId.get(i))
          .find((n) => n?.kind === 'heading')
  if (!head) return null
  return { id: head.id, number: head.number || '', heading: head.heading || '' }
}

// --- V6: belge tipine göre ekleme türleri ------------------------------------------
/**
 * Ekleme menülerinin tür anahtarları (kanonik sıra). `clause` (kaynak madde) yalnız tip onu
 * AÇIKÇA listelediğinde sunulur (bugün içe almayla gelir; boş liste = bugünkü menü).
 */
export const INSERT_KIND_KEYS = Object.freeze([
  'heading',
  'text',
  'requirement-new',
  'requirement-existing',
  'clause',
  'testItem',
  'testItem-new',
])
/** Tür anahtarı -> menü etiketi (i18n). */
export const INSERT_LABEL_KEYS = Object.freeze({
  heading: 'spec.insert.heading',
  text: 'spec.insert.text',
  'requirement-new': 'spec.insert.newReq',
  'requirement-existing': 'spec.insert.existingReq',
  clause: 'spec.insert.clause',
  testItem: 'spec.insert.testItem',
  'testItem-new': 'spec.insert.newTest',
})
/** Ekleme anahtarının düğüm türü (requirement-new -> requirement). */
export const baseKindOf = (k) =>
  k.startsWith('requirement') ? 'requirement' : k.startsWith('testItem') ? 'testItem' : k

const listOf = (v) => (Array.isArray(v) ? v : [])

/** Belge tipi bu düğüm türüne izin veriyor mu? Boş / yok `nodeKinds` = serbest. */
export function typeAllowsKind(docType, kind) {
  const kinds = listOf(docType?.nodeKinds)
  return kinds.length === 0 || kinds.includes(kind)
}

/** Türü belge düğümü, etkin proje modeli ve kullanıcının izinleri birlikte belirler. */
export function insertTypesFor(
  docType,
  entity,
  { can = null, model = getModel(), declaredOnly = false } = {},
) {
  const isReq = entity === 'requirement'
  if (!typeAllowsKind(docType, isReq ? 'requirement' : 'testItem')) return []
  const declared = listOf(isReq ? docType?.reqTypes : docType?.testTypes)
  if (declaredOnly && !declared.length) return []
  const type = model.authoringType(entity, can)
  return type && (!declared.length || declared.includes(type)) ? [type] : []
}

/**
 * Belge tipinin (ve isteğe bağlı üst düğümün) izin verdiği ekleme türleri, kanonik sırada.
 *   - `nodeKinds` dolu ise yalnız listedeki türler; boşsa bugünkü menü (kaynak madde hariç)
 *   - "Yeni gereksinim / Yeni test maddesi" yalnız eklenebilecek en az bir tip varsa
 *   - `parentNode`: undefined = yapısal denetim yok; null = kök; düğüm = onun altı (canContain)
 * Yerleştirme yetkisi (manage_documents) çağıranın işidir.
 */
export function insertKindsFor(docType, can = null, parentNode, { model = getModel() } = {}) {
  const declaredKinds = listOf(docType?.nodeKinds)
  const out = []
  for (const k of INSERT_KIND_KEYS) {
    const base = baseKindOf(k)
    if (k === 'clause' ? !declaredKinds.includes('clause') : !typeAllowsKind(docType, base))
      continue
    if (parentNode !== undefined && !canContain(parentNode?.kind ?? null, base)) continue
    if (k === 'requirement-new' && !insertTypesFor(docType, 'requirement', { can, model }).length)
      continue
    if (k === 'testItem-new' && !insertTypesFor(docType, 'test', { can, model }).length) continue
    out.push(k)
  }
  return out
}

/** `order` sırasında, yalnız `allowed` içindeki anahtarlar (menüler kendi sıralarını korur). */
export const orderedKinds = (order, allowed) => order.filter((k) => allowed.includes(k))

// Belge bağı alt gereksinimden veya testten, karşılanan gereksinimin belgesine gider.
export function directChildIds(links, sourceId, kind = 'requirement') {
  const candidates = new Set()
  const reverse = new Set()
  if (!sourceId) return candidates
  for (const { fromDocumentId: from, toDocumentId: to, kind: edge } of links || []) {
    if (!from || !to || from === to) continue
    if (kind === 'test' ? edge !== 'verifies' : !['satisfies', 'derived'].includes(edge)) continue
    if (to === sourceId) candidates.add(from)
    if (kind === 'requirement' && from === sourceId) reverse.add(to)
  }
  for (const id of reverse) candidates.delete(id)
  return candidates
}

export function derivationTargets(documents, currentDoc, { links, model = getModel(), can } = {}) {
  const ids = directChildIds(links, currentDoc?.id)
  return (documents || [])
    .filter(
      (d) =>
        ids.has(d.id) &&
        featuresOf(d.type).listed &&
        d.type?.role !== 'report' &&
        insertTypesFor(d.type, 'requirement', { model, can }).length,
    )
    .sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
}
