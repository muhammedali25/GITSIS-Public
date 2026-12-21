// ============================================================================
//  treeLayout.js — Ürün ağacının SAF yerleşimi (React/DOM yok). Yukarıdan aşağı, her zaman
//  otomatik ve simetrik "düzenli ağaç" (tidy tree):
//    - Her alt dal için seviye başına sol / sağ kontur tutulur; kardeş dallar konturlar arasında
//      en az GAP kalacak biçimde yan yana dizilir.
//    - Dizme hem soldan sağa hem sağdan sola yapılır ve ikisinin ortalaması alınır: ayrım koşulları
//      doğrusal eşitsizlikler olduğundan ortalama da geçerlidir (çakışma yok) ve ayna görüntüsü ağaç
//      ayna görüntüsü yerleşim verir (simetri). Üst, ilk ve son çocuğun tam ortasındadır.
//    - Kökler görünmez tek bir sanal kökün çocuklarıdır; yerleşim sanal kökün ekseninde (x = 0)
//      ortalanır: dal açıp kapamak ağacı ekseninden kaydırmaz.
//  Konumlar dünya birimindedir; düğüm konumu kartın sol-üst köşesidir. Karmaşıklık O(n·derinlik).
// ============================================================================
import { childrenOf } from './treeModel.js'

/** Kart genişliği / yüksekliği (dünya birimi). */
export const NODE_W = 224
export const CARD_H = 132
/** Kardeş dallar arası en küçük yatay boşluk. */
export const H_GAP = 28
/** Seviyeler arası dikey boşluk (bağ çizgileri + kartın altındaki aç/kapa düğmesi). */
export const V_GAP = 76
export const ROW_H = CARD_H + V_GAP
/** Bağın köşe yarıçapı. */
export const EDGE_R = 12

// Simetrik yuvarlama: ayna görüntüsü (+a / -a) aynı tamsayıya gider (Math.round(-2.5) = -2 olurdu).
const sround = (v) => (v < 0 ? -Math.round(-v) : Math.round(v))

/**
 * Bir düğüm listesinin (aynı üstün çocukları) göreli x konumları: soldan ve sağdan dizmenin
 * ortalaması, ilk ile son çocuğun ortası 0 olacak biçimde.
 * @param {Array<Array<{l:number,r:number}>>} contours her çocuğun konturu (çocuk merkezine göre)
 * @returns {number[]}
 */
export function packSiblings(contours, gap = H_GAP) {
  const n = contours.length
  if (n === 0) return []
  if (n === 1) return [0]
  // Soldan sağa.
  const left = [0]
  const accR = contours[0].map((c) => c.r)
  for (let i = 1; i < n; i += 1) {
    const c = contours[i]
    let s = -Infinity
    const m = Math.min(accR.length, c.length)
    for (let d = 0; d < m; d += 1) s = Math.max(s, accR[d] - c[d].l + gap)
    left.push(s)
    for (let d = 0; d < c.length; d += 1)
      accR[d] = d < accR.length ? Math.max(accR[d], c[d].r + s) : c[d].r + s
  }
  // Sağdan sola.
  const right = new Array(n)
  right[n - 1] = 0
  const accL = contours[n - 1].map((c) => c.l)
  for (let i = n - 2; i >= 0; i -= 1) {
    const c = contours[i]
    let s = Infinity
    const m = Math.min(accL.length, c.length)
    for (let d = 0; d < m; d += 1) s = Math.min(s, accL[d] - c[d].r - gap)
    right[i] = s
    for (let d = 0; d < c.length; d += 1)
      accL[d] = d < accL.length ? Math.min(accL[d], c[d].l + s) : c[d].l + s
  }
  const lc = (left[0] + left[n - 1]) / 2
  const rc = (right[0] + right[n - 1]) / 2
  return left.map((v, i) => (v - lc + (right[i] - rc)) / 2)
}

/**
 * Yerleşim.
 * @param {object} index treeModel.buildIndex sonucu
 * @param {(id:string)=>boolean} isOpen dal açık mı
 * @returns {{
 *   nodes: Map<string,{x:number,y:number,cx:number,depth:number,parentId:string|null}>,
 *   order: string[], edges: Array<{from:string,to:string}>,
 *   rows: Map<number,string[]>, bounds: {x:number,y:number,w:number,h:number}|null,
 *   hidden: Map<string,number>
 * }}
 *   rows: derinlik -> soldan sağa kimlikler; hidden: kapalı dalın gizli torun sayısı.
 */
export function layoutTree(index, isOpen = () => true) {
  const offset = new Map() // id -> üstüne göre x
  const contourOf = new Map()
  const hidden = new Map()

  // Sonradan-sıra (post-order) yığınla: önce çocukların konturu.
  const post = []
  const stack = [...index.roots].map((r) => r.id)
  const seen = new Set()
  while (stack.length) {
    const id = stack.pop()
    if (seen.has(id)) continue
    seen.add(id)
    post.push(id)
    const kids = childrenOf(index, id)
    if (kids.length && isOpen(id)) for (const k of kids) stack.push(k.id)
  }
  const visible = seen
  const kidsOf = (id) => (isOpen(id) ? childrenOf(index, id).filter((k) => visible.has(k.id)) : [])

  for (let p = post.length - 1; p >= 0; p -= 1) {
    const id = post[p]
    const kids = kidsOf(id)
    const own = { l: -NODE_W / 2, r: NODE_W / 2 }
    if (!kids.length) {
      contourOf.set(id, [own])
      continue
    }
    const cs = kids.map((k) => contourOf.get(k.id))
    const xs = packSiblings(cs)
    const merged = [own]
    kids.forEach((k, i) => {
      offset.set(k.id, xs[i])
      const c = cs[i]
      for (let d = 0; d < c.length; d += 1) {
        const at = merged[d + 1]
        if (at) {
          at.l = Math.min(at.l, c[d].l + xs[i])
          at.r = Math.max(at.r, c[d].r + xs[i])
        } else merged.push({ l: c[d].l + xs[i], r: c[d].r + xs[i] })
      }
      contourOf.delete(k.id) // bellek: çocuk konturu artık gerekmez
    })
    contourOf.set(id, merged)
  }

  // Kökler: sanal kökün çocukları.
  const roots = index.roots.filter((r) => visible.has(r.id))
  const rootXs = packSiblings(
    roots.map((r) => contourOf.get(r.id) || [{ l: -NODE_W / 2, r: NODE_W / 2 }]),
  )
  roots.forEach((r, i) => offset.set(r.id, rootXs[i]))

  // Mutlak konumlar (önce-sıra).
  const nodes = new Map()
  const order = []
  const edges = []
  const rows = new Map()
  let x0 = Infinity
  let x1 = -Infinity
  let maxDepth = 0
  const walk = [...roots].reverse().map((r) => [r.id, 0, 1, null])
  while (walk.length) {
    const [id, px, depth, parentId] = walk.pop()
    const cx = px + (offset.get(id) || 0)
    const rx = sround(cx)
    const x = rx - NODE_W / 2
    const y = (depth - 1) * ROW_H
    nodes.set(id, { x, y, cx: rx, depth, parentId })
    order.push(id)
    if (!rows.has(depth)) rows.set(depth, [])
    rows.get(depth).push(id)
    if (parentId) edges.push({ from: parentId, to: id })
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x + NODE_W)
    if (depth > maxDepth) maxDepth = depth
    const allKids = childrenOf(index, id)
    if (allKids.length && !isOpen(id)) hidden.set(id, countDescendants(index, id))
    const kids = kidsOf(id)
    for (let i = kids.length - 1; i >= 0; i -= 1) walk.push([kids[i].id, cx, depth + 1, id])
  }
  // Satırlar soldan sağa (önce-sıra zaten soldan sağa üretir; güvence için sırala).
  for (const ids of rows.values()) ids.sort((a, b) => nodes.get(a).x - nodes.get(b).x)
  const bounds = nodes.size ? { x: x0, y: 0, w: x1 - x0, h: (maxDepth - 1) * ROW_H + CARD_H } : null
  return { nodes, order, edges, rows, bounds, hidden }
}

function countDescendants(index, id) {
  let n = 0
  const stack = [...childrenOf(index, id)]
  const seen = new Set()
  while (stack.length) {
    const it = stack.pop()
    if (seen.has(it.id)) continue
    seen.add(it.id)
    n += 1
    stack.push(...childrenOf(index, it.id))
  }
  return n
}

const r2 = (n) => Math.round(n * 100) / 100

/**
 * Üst kartın alt ortasından çocuk kartın üst ortasına dik açılı, köşeleri yuvarlatılmış bağ.
 * Kartlar üst ortadan ölçeklenir. Yalnızca üstün alt kenarı ölçekle yer değiştirir.
 */
export function edgePath(p, c) {
  const sx = p.x + NODE_W / 2
  const sy = p.y + CARD_H * (p.s ?? 1)
  const ex = c.x + NODE_W / 2
  const ey = c.y
  const my = sy + (ey - sy) / 2
  const dx = ex - sx
  const r = Math.max(0, Math.min(EDGE_R, Math.abs(dx) / 2, Math.abs(ey - sy) / 2))
  if (Math.abs(dx) < 0.5 || r < 0.5)
    return `M ${r2(sx)} ${r2(sy)} L ${r2(sx)} ${r2(my)} L ${r2(ex)} ${r2(my)} L ${r2(ex)} ${r2(ey)}`
  const sg = dx > 0 ? 1 : -1
  const vs = ey >= sy ? 1 : -1
  return (
    `M ${r2(sx)} ${r2(sy)} L ${r2(sx)} ${r2(my - r * vs)} ` +
    `Q ${r2(sx)} ${r2(my)} ${r2(sx + r * sg)} ${r2(my)} ` +
    `L ${r2(ex - r * sg)} ${r2(my)} ` +
    `Q ${r2(ex)} ${r2(my)} ${r2(ex)} ${r2(my + r * vs)} L ${r2(ex)} ${r2(ey)}`
  )
}

/** Dünya dikdörtgeni içinde (ya da ona değen) düğümler ve bağlar: büyük ağaçta yalnız bunlar çizilir. */
export function cullLayout(layout, rect) {
  const ids = new Set()
  if (!rect) return { ids: new Set(layout.order), edges: layout.edges }
  const { x, y, w, h } = rect
  for (const id of layout.order) {
    const n = layout.nodes.get(id)
    if (n.x < x + w && n.x + NODE_W > x && n.y < y + h && n.y + CARD_H > y) ids.add(id)
  }
  const edges = layout.edges.filter((e) => {
    if (ids.has(e.from) || ids.has(e.to)) return true
    const a = layout.nodes.get(e.from)
    const b = layout.nodes.get(e.to)
    const lx = Math.min(a.cx, b.cx)
    const rx = Math.max(a.cx, b.cx)
    return lx < x + w && rx > x && a.y + CARD_H < y + h && b.y > y
  })
  return { ids, edges }
}
