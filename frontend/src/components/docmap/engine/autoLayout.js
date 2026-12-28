// ============================================================================
//  autoLayout.js — Belge Haritası otomatik yerleşimi (Sugiyama-lite, saf fonksiyonlar).
//  Bağ FROM -> TO ise TO belgesi FROM'un bir üst katmanında durur. Yalnızca satisfies/verifies
//  katmanlamaya katılır; 'references' yok sayılır. Çıktı belirlenimcidir (kod, sonra id sırası).
// ============================================================================
import { GRID, NODE_H, NODE_W, snap } from './geometry.js'
import { isStructuralKind } from './graph.js'

const X_STEP = NODE_W + 64
const Y_STEP = NODE_H + 96
const SWEEPS = 4
const ISOLATED_PER_ROW = 8
const FREE_GAP = 32 // iki düğüm arasında istenen en az boşluk
const SEARCH_STEP = GRID * 4

function cmpDoc(a, b) {
  const ca = String(a.code ?? '')
  const cb = String(b.code ?? '')
  if (ca !== cb) return ca < cb ? -1 : 1
  const ia = String(a.id)
  const ib = String(b.id)
  return ia < ib ? -1 : ia > ib ? 1 : 0
}

function finitePos(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
}

function collides(x, y, occupied) {
  for (const o of occupied) {
    if (
      x < o.x + NODE_W + FREE_GAP &&
      x + NODE_W + FREE_GAP > o.x &&
      y < o.y + NODE_H + FREE_GAP &&
      y + NODE_H + FREE_GAP > o.y
    ) {
      return true
    }
  }
  return false
}

// İstenen noktaya en yakın boş ızgara noktasını halka halka arar.
function findFree(wantX, wantY, occupied) {
  const sx = snap(wantX)
  const sy = snap(wantY)
  if (!collides(sx, sy, occupied)) return { x: sx, y: sy }
  for (let r = 1; r < 10000; r++) {
    const ring = []
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        ring.push({ dx, dy, d: dx * dx + dy * dy })
      }
    }
    ring.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx)
    for (const c of ring) {
      const x = sx + c.dx * SEARCH_STEP
      const y = sy + c.dy * SEARCH_STEP
      if (!collides(x, y, occupied)) return { x, y }
    }
  }
  return { x: sx, y: sy }
}

function positionsList(existing) {
  if (!existing) return []
  const src = existing instanceof Map ? [...existing.values()] : Array.from(existing)
  return src.filter(finitePos).map((p) => ({ x: p.x, y: p.y }))
}

/**
 * Yeni bir düğüm için boş bir nokta bulur (mevcutlarla çakışmaz, ızgaraya yaslı).
 * `near` verilirse ona en yakın boş nokta; verilmezse mevcut düğümlerin altındaki ilk satır.
 * @param {Map<string,{x:number,y:number}>|Array<{x:number,y:number}>} existingPositions
 * @param {{x:number,y:number}} [near]
 * @returns {{x:number,y:number}}
 */
export function placeNew(existingPositions, near) {
  const occupied = positionsList(existingPositions)
  if (finitePos(near)) return findFree(near.x, near.y, occupied)
  if (occupied.length === 0) return { x: 0, y: 0 }
  const minX = Math.min(...occupied.map((o) => o.x))
  const maxY = Math.max(...occupied.map((o) => o.y))
  return findFree(minX, maxY + Y_STEP, occupied)
}

// Kenarı değen ya da bir ızgara adımından az binen kartlar üst üste sayılmaz.
const overlaps = (a, b) =>
  Math.abs(a.x - b.x) < NODE_W - GRID && Math.abs(a.y - b.y) < NODE_H - GRID

/** Nokta, verilen konumlardaki bir kartın üstüne biniyor mu? */
export function overlapsAny(point, positions) {
  return positionsList(positions).some((o) => overlaps(point, o))
}

/**
 * Belge sırasında (eski önce) üst üste binen kartlardan yeniyi en yakın boş yere taşır.
 * @param {Array<{id:string}>} documents
 * @param {Map<string,{x:number,y:number}>} positions
 * @param {{has(id:string):boolean}|null} [fixed] yerinden oynatılmayacak belgeler
 * @returns {{positions: Map<string,{x:number,y:number}>, moved: string[]}}
 */
export function separateOverlaps(documents, positions, fixed = null) {
  const next = new Map(positions)
  const moved = []
  const kept = [...next].filter(([id, p]) => fixed?.has(id) && finitePos(p)).map(([, p]) => p)
  for (const d of documents || []) {
    const p = next.get(d.id)
    if (!finitePos(p) || fixed?.has(d.id)) continue
    if (!kept.some((o) => overlaps(p, o))) {
      kept.push(p)
      continue
    }
    const others = [...next].filter(([id]) => id !== d.id).map(([, o]) => o)
    const spot = placeNew(others, p)
    next.set(d.id, spot)
    moved.push(d.id)
    kept.push(spot)
  }
  return { positions: next, moved }
}

/**
 * Belgeleri satisfies/verifies DAG'ında katmanlı yerleştirir: hedefler (TO) kaynakların üstünde.
 * Döngüler ve bilinmeyen id'ler güvenle yok sayılır. Bağsız belgeler en altta bir sıra oluşturur.
 * @param {Array<{id:string,code?:string}>} documents
 * @param {Array<{fromDocumentId:string,toDocumentId:string,kind:string}>} links
 * @param {{keep?: Map<string,{x:number,y:number}>}} [opts] keep: yerinden oynatılmayacak belgeler
 * @returns {Map<string,{x:number,y:number}>} id -> sol-üst konum (keep'tekiler aynen dahil)
 */
export function layoutDocuments(documents, links, opts = {}) {
  const keep = opts && opts.keep instanceof Map ? opts.keep : new Map()
  const docs = [...(documents || [])].filter((d) => d && d.id != null).sort(cmpDoc)
  const rank = new Map(docs.map((d, i) => [d.id, i]))

  // Kenarlar (FROM -> TO), tekrarsız, bilinmeyen id ve kendine bağ elenmiş.
  const edgeSet = new Set()
  const out = new Map(docs.map((d) => [d.id, []])) // from -> [to]
  for (const l of links || []) {
    if (!l || !isStructuralKind(l.kind)) continue
    if (!rank.has(l.fromDocumentId) || !rank.has(l.toDocumentId)) continue
    if (l.fromDocumentId === l.toDocumentId) continue
    const k = `${l.fromDocumentId}\u0000${l.toDocumentId}`
    if (edgeSet.has(k)) continue
    edgeSet.add(k)
    out.get(l.fromDocumentId).push(l.toDocumentId)
  }
  for (const arr of out.values()) arr.sort((a, b) => rank.get(a) - rank.get(b))

  // Döngü kırma: yinelemesiz DFS, geri kenarlar atılır.
  const state = new Map() // 0 beyaz / 1 gri / 2 siyah
  const dag = new Map(docs.map((d) => [d.id, []]))
  for (const d of docs) {
    if (state.get(d.id)) continue
    state.set(d.id, 1)
    const stack = [{ id: d.id, i: 0 }]
    while (stack.length) {
      const top = stack[stack.length - 1]
      const outs = out.get(top.id)
      if (top.i >= outs.length) {
        state.set(top.id, 2)
        stack.pop()
        continue
      }
      const to = outs[top.i++]
      const s = state.get(to) || 0
      if (s === 1) continue // geri kenar
      dag.get(top.id).push(to)
      if (s === 0) {
        state.set(to, 1)
        stack.push({ id: to, i: 0 })
      }
    }
  }

  // Katman: hedefler (çıkış kenarı olmayanlar) 0; katman(from) = max(katman(to)) + 1.
  const layer = new Map()
  const indeg = new Map(docs.map((d) => [d.id, 0])) // bu düğüme gelen (from) sayısı
  const incoming = new Map(docs.map((d) => [d.id, []]))
  for (const [from, tos] of dag) {
    for (const to of tos) {
      indeg.set(to, indeg.get(to) + 1)
      incoming.get(to).push(from)
    }
  }
  // Kahn: kaynak düğümleri (gelen yok) önce; ama katman hedeften saydığı için uzun yol hesaplanır.
  const topo = []
  const q = docs.filter((d) => indeg.get(d.id) === 0).map((d) => d.id)
  const indegWork = new Map(indeg)
  while (q.length) {
    const id = q.shift()
    topo.push(id)
    for (const to of dag.get(id)) {
      indegWork.set(to, indegWork.get(to) - 1)
      if (indegWork.get(to) === 0) q.push(to)
    }
  }
  // Ters topolojik sırayla (hedeflerden kaynaklara) katman ata.
  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i]
    let l = 0
    for (const to of dag.get(id)) l = Math.max(l, layer.get(to) + 1)
    layer.set(id, l)
  }

  // Bileşenler (yönsüz), yalnızca kenarı olan düğümler.
  const hasEdge = new Set()
  const adj = new Map(docs.map((d) => [d.id, []]))
  for (const [from, tos] of dag) {
    for (const to of tos) {
      hasEdge.add(from)
      hasEdge.add(to)
      adj.get(from).push(to)
      adj.get(to).push(from)
    }
  }
  const seen = new Set()
  const components = []
  for (const d of docs) {
    if (!hasEdge.has(d.id) || seen.has(d.id)) continue
    const comp = []
    const st = [d.id]
    seen.add(d.id)
    while (st.length) {
      const id = st.pop()
      comp.push(id)
      for (const n of adj.get(id)) {
        if (!seen.has(n)) {
          seen.add(n)
          st.push(n)
        }
      }
    }
    comp.sort((a, b) => rank.get(a) - rank.get(b))
    components.push(comp)
  }
  components.sort((a, b) => rank.get(a[0]) - rank.get(b[0]))

  const computed = new Map()
  let offsetX = 0
  let maxLayer = -1
  for (const comp of components) {
    const layers = []
    for (const id of comp) {
      const l = layer.get(id)
      if (!layers[l]) layers[l] = []
      layers[l].push(id)
    }
    for (let i = 0; i < layers.length; i++) if (!layers[i]) layers[i] = []
    // Başlangıç sırası zaten (kod, id); barycenter süpürmeleri.
    const order = new Map()
    const reindex = () => layers.forEach((ids) => ids.forEach((id, i) => order.set(id, i)))
    reindex()
    const sortBy = (ids, nbrsOf) => {
      const bary = new Map()
      for (const id of ids) {
        const ns = nbrsOf(id)
        bary.set(
          id,
          ns.length ? ns.reduce((s, n) => s + order.get(n), 0) / ns.length : order.get(id),
        )
      }
      ids.sort((a, b) => bary.get(a) - bary.get(b) || rank.get(a) - rank.get(b))
    }
    for (let s = 0; s < SWEEPS; s++) {
      // Aşağı: hedefe (üst katman) göre; yukarı: kaynaklara (alt katman) göre.
      for (let l = 1; l < layers.length; l++) {
        sortBy(layers[l], (id) => dag.get(id))
        reindex()
      }
      for (let l = layers.length - 2; l >= 0; l--) {
        sortBy(layers[l], (id) => incoming.get(id))
        reindex()
      }
    }
    const width = Math.max(...layers.map((ids) => ids.length))
    layers.forEach((ids, l) => {
      const shift = snap(((width - ids.length) / 2) * X_STEP)
      ids.forEach((id, i) => {
        computed.set(id, { x: snap(offsetX + shift + i * X_STEP), y: l * Y_STEP })
      })
    })
    maxLayer = Math.max(maxLayer, layers.length - 1)
    offsetX += width * X_STEP
  }

  // Bağsız belgeler: altta düzenli satırlar.
  const isolated = docs.filter((d) => !hasEdge.has(d.id))
  const isoY = (maxLayer + 1) * Y_STEP
  isolated.forEach((d, i) => {
    computed.set(d.id, {
      x: (i % ISOLATED_PER_ROW) * X_STEP,
      y: isoY + Math.floor(i / ISOLATED_PER_ROW) * Y_STEP,
    })
  })

  const result = new Map()
  const occupied = []
  for (const d of docs) {
    const k = keep.get(d.id)
    if (finitePos(k)) {
      result.set(d.id, { x: k.x, y: k.y })
      occupied.push({ x: k.x, y: k.y })
    }
  }
  if (occupied.length === 0) {
    for (const d of docs) result.set(d.id, computed.get(d.id))
    return result
  }

  // keep varken: yeni belgeler, bağlı oldukları sabit komşunun yakınına, aksi halde hesaplanan noktaya.
  for (const d of docs) {
    if (result.has(d.id)) continue
    let want = computed.get(d.id)
    for (const l of links || []) {
      if (!l || l.fromDocumentId === l.toDocumentId) continue
      let other = null
      let dy = 0
      if (l.fromDocumentId === d.id) {
        other = l.toDocumentId
        dy = Y_STEP // hedef sabitse kaynak altına
      } else if (l.toDocumentId === d.id) {
        other = l.fromDocumentId
        dy = -Y_STEP // kaynak sabitse hedef üstüne
      }
      if (other == null) continue
      if (!isStructuralKind(l.kind)) dy = 0
      const kp = keep.get(other)
      if (finitePos(kp)) {
        want = { x: kp.x + (dy === 0 ? X_STEP : 0), y: kp.y + dy }
        break
      }
    }
    const spot = findFree(want.x, want.y, occupied)
    result.set(d.id, spot)
    occupied.push(spot)
  }
  return result
}
