// ============================================================================
//  graph.js — belge bağ grafiği yardımcıları (saf fonksiyonlar).
//  Bağ: fromDocumentId --kind--> toDocumentId. Yalnızca 'satisfies' ve 'verifies' döngüsüz kalmalıdır.
// ============================================================================

const ACYCLIC_KINDS = new Set(['satisfies', 'verifies'])

/**
 * Bu tür bağlar yerleşimde/döngü denetiminde yer alır mı.
 * @param {string} kind
 * @returns {boolean}
 */
export function isStructuralKind(kind) {
  return ACYCLIC_KINDS.has(kind)
}

/**
 * Bağın tekil anahtarı (projectId hariç): `from|to|kind`.
 * @param {{fromDocumentId:string,toDocumentId:string,kind:string}} link
 * @returns {string}
 */
export function linkKey(link) {
  return `${link.fromDocumentId}|${link.toDocumentId}|${link.kind}`
}

/**
 * from -> to (kind) bağı eklenirse satisfies/verifies grafiğinde döngü oluşur mu.
 * 'references' asla döngü oluşturmaz. Kendine bağ (from === to) döngü sayılır.
 * Düzenleme senaryosunda güncellenen bağı `links` dışına çıkarıp çağırın.
 * @param {Array<{fromDocumentId:string,toDocumentId:string,kind:string}>} links
 * @param {string} fromId
 * @param {string} toId
 * @param {string} kind
 * @returns {boolean}
 */
export function wouldCycle(links, fromId, toId, kind) {
  if (!ACYCLIC_KINDS.has(kind)) return false
  if (fromId === toId) return true
  const next = new Map()
  for (const l of links || []) {
    if (!ACYCLIC_KINDS.has(l.kind)) continue
    if (!next.has(l.fromDocumentId)) next.set(l.fromDocumentId, [])
    next.get(l.fromDocumentId).push(l.toDocumentId)
  }
  // toId'den bağ yönünde ilerleyip fromId'ye ulaşılabiliyorsa yeni bağ döngü kapatır.
  const seen = new Set([toId])
  const stack = [toId]
  while (stack.length) {
    const cur = stack.pop()
    if (cur === fromId) return true
    for (const n of next.get(cur) || []) {
      if (!seen.has(n)) {
        seen.add(n)
        stack.push(n)
      }
    }
  }
  return false
}

/**
 * Bir belgenin doğrudan komşuları (tüm bağ türleri).
 * upstream: bu belgenin bağlandığı (TO) belgeler — diyagramda yukarıdakiler.
 * downstream: bu belgeye bağlanan (FROM) belgeler — diyagramda aşağıdakiler.
 * linkIds: belgeye değen bağların id'leri.
 * @param {string} id
 * @param {Array<{id?:string,fromDocumentId:string,toDocumentId:string}>} links
 * @returns {{upstream:Set<string>, downstream:Set<string>, linkIds:Set<string>}}
 */
export function neighbours(id, links) {
  const upstream = new Set()
  const downstream = new Set()
  const linkIds = new Set()
  for (const l of links || []) {
    const touches = l.fromDocumentId === id || l.toDocumentId === id
    if (!touches) continue
    if (l.id != null) linkIds.add(l.id)
    if (l.fromDocumentId === id && l.toDocumentId !== id) upstream.add(l.toDocumentId)
    if (l.toDocumentId === id && l.fromDocumentId !== id) downstream.add(l.fromDocumentId)
  }
  return { upstream, downstream, linkIds }
}

/**
 * Seçili belgenin bütün zinciri (madde 14): yukarı (bu belgenin karşıladığı/doğruladığı belgeler ve
 * onların yukarısı) ve aşağı (bu belgeyi karşılayan/doğrulayanlar ve onların aşağısı) yönde
 * satisfies + verifies bağları üzerinden geçişli; 'references' yalnız doğrudan (bu belgeye değen).
 * Derinlik: belgenin kendisi 0, doğrudan komşular 1, daha uzaktakiler 2+ (en kısa yol).
 * Bağ derinliği: bağın uzak ucunun derinliği (doğrudan bağlar 1).
 * @param {string} id
 * @param {Array<{id?:string,fromDocumentId:string,toDocumentId:string,kind:string}>} links
 * @returns {{docs: Map<string, number>, links: Map<string, number>}}
 */
export function chainOf(id, links) {
  const docs = new Map()
  const linkDepth = new Map()
  if (id == null) return { docs, links: linkDepth }
  docs.set(id, 0)
  const list = (links || []).filter(Boolean)
  const up = new Map()
  const down = new Map()
  for (const l of list) {
    if (!ACYCLIC_KINDS.has(l.kind)) continue
    if (!up.has(l.fromDocumentId)) up.set(l.fromDocumentId, [])
    up.get(l.fromDocumentId).push(l)
    if (!down.has(l.toDocumentId)) down.set(l.toDocumentId, [])
    down.get(l.toDocumentId).push(l)
  }
  const setDoc = (d, n) => {
    if (!docs.has(d) || docs.get(d) > n) docs.set(d, n)
  }
  const setLink = (l, n) => {
    if (l.id == null) return
    if (!linkDepth.has(l.id) || linkDepth.get(l.id) > n) linkDepth.set(l.id, n)
  }
  // Yön başına BFS (yukarı: from -> to; aşağı: to -> from). Döngüye dayanıklı.
  const walk = (adj, far) => {
    const depth = new Map([[id, 0]])
    const queue = [id]
    while (queue.length) {
      const cur = queue.shift()
      const d = depth.get(cur)
      for (const l of adj.get(cur) || []) {
        const next = far(l)
        setLink(l, d + 1)
        if (next === id || depth.has(next)) continue
        depth.set(next, d + 1)
        setDoc(next, d + 1)
        queue.push(next)
      }
    }
  }
  walk(up, (l) => l.toDocumentId)
  walk(down, (l) => l.fromDocumentId)
  for (const l of list) {
    if (ACYCLIC_KINDS.has(l.kind)) continue
    if (l.fromDocumentId !== id && l.toDocumentId !== id) continue
    const other = l.fromDocumentId === id ? l.toDocumentId : l.fromDocumentId
    if (other === id) continue
    setDoc(other, 1)
    setLink(l, 1)
  }
  return { docs, links: linkDepth }
}
