// ============================================================================
//  treeView.js — Tuvalin açılış ve "Sığdır" görünümü (SAF). Görünüm { x, y, k }: ekran = dünya·k + kayma.
//    - fitTree : bütün ağaç; hiçbir kart, tuvalin üstünde duran denetimlerin (`covers`: yakınlaştırma,
//      küçük harita) altında kalmaz. En çok %100.
//    - openTree: ağaç okunur boyda sığıyorsa fitTree. Sığmıyorsa kök üstte, okunur ölçeklerden
//      yandan en az kart keseni.
//    - branchView: kullanıcı dal açınca genişleyen ağacın görünümü.
//    - closeToFit: ilk açılışta ekrana sığmayan düzeylerin kapanacak dalları.
//  Ağacın ekseni (x = 0) tuvalin tam ortasındadır. Okunur ölçekler 1/16 adımlıdır: 16'nın katı olan
//  kart kenarları ve çizgiler tam piksele oturur, bütün aralar ekranda da eşit çıkar.
// ============================================================================
import { READ_ZOOM, layoutTree } from './treeLayout.js'

const PAD = 12
const CLEAR = 8
const STEP = 1 / 16

const isCovered = (n, { x, y, k }, covers) =>
  covers.some(
    (c) =>
      n.x * k + x < c.x + c.w + CLEAR &&
      (n.x + n.w) * k + x > c.x - CLEAR &&
      n.y * k + y < c.y + c.h + CLEAR &&
      (n.y + n.h) * k + y > c.y - CLEAR,
  )

/** @param {Array<{x:number,y:number,w:number,h:number}>} covers tuvale göre ekran kutuları */
export function fitTree(layout, size, covers = []) {
  const b = layout.bounds
  if (!b || !size.w || !size.h) return null
  const nodes = [...layout.nodes.values()]
  const half = Math.max(-b.x, b.x + b.w)
  const at = (w, h, k) => ({
    x: Math.round(w / 2),
    y: Math.round(h / 2 - (b.y + b.h / 2) * k),
    k,
  })
  const into = (w, h) => {
    const full = Math.min(1, Math.max(1, w / 2 - PAD) / half, Math.max(1, h - 2 * PAD) / b.h)
    for (let k = Math.floor(full / STEP) * STEP; k >= READ_ZOOM; k -= STEP) {
      const v = at(w, h, k)
      if (!nodes.some((n) => isCovered(n, v, covers))) return v
    }
    const top = Math.min(full, READ_ZOOM)
    for (let k = top; k > top / 4; k *= 0.985) {
      const v = at(w, h, k)
      if (!nodes.some((n) => isCovered(n, v, covers))) return v
    }
    return null
  }
  let best = into(size.w, size.h)
  if (best?.k >= READ_ZOOM) return best
  // Küçük ölçekte ağacın bütünü görünsün diye: köşedeki denetimin solu ya da üstü daha genişse orası.
  for (const c of covers)
    for (const v of [
      c.x > size.w / 2 ? into(c.x, size.h) : null,
      c.y > size.h / 2 ? into(size.w, c.y) : null,
    ])
      if (v && (!best || v.k > best.k * 1.1)) best = v
  return best || at(size.w, size.h, Math.min(1, size.w / (2 * half), size.h / b.h))
}

// Açılışta eksen hep ortadadır: köşedeki denetime yer açmak için yana kaydırılmış görünüm alınmaz.
const isReadable = (view, size) => view.k >= READ_ZOOM && view.x === Math.round(size.w / 2)

/**
 * Açılışta kapanacak dallar: ağaç okunur boyda sığıyorsa hiçbiri; sığmıyorsa sığan son düzeyin altı.
 * Birden çok kart gösteren ilk düzey sığmasa da açıktır, yoksa ekranda yalnız kök kalırdı.
 * @param {object} index yerleşimin dizini
 * @param {Set<string>} open açık dallar
 * @param {object} grid layoutTree ölçüleri
 * @param {Set<string>} keep kullanıcının karar verdiği dallar; hiç kapanmaz
 */
export function closeToFit(index, open, grid, size, covers = [], keep = new Set()) {
  const none = new Set()
  if (!size.w || !size.h) return none
  const fits = (layout) => {
    const view = fitTree(layout, size, covers)
    return !view || isReadable(view, size)
  }
  const full = layoutTree(index, (id) => open.has(id), grid)
  if (fits(full)) return none
  const depthOf = (id) => full.nodes.get(id)?.depth ?? Infinity
  const staysOpen = (id, levels) => open.has(id) && (keep.has(id) || depthOf(id) < levels)
  const deepest = Math.max(...[...full.nodes.values()].map((n) => n.depth))
  let shown = 0
  for (let levels = 1; levels <= deepest; levels += 1) {
    const layout = layoutTree(index, (id) => staysOpen(id, levels), grid)
    if (shown && !fits(layout)) break
    if (layout.order.length > 1) shown = levels
  }
  return shown ? new Set([...open].filter((id) => !staysOpen(id, shown))) : none
}

export function openTree(layout, size, covers = []) {
  const whole = fitTree(layout, size, covers)
  if (!whole || isReadable(whole, size)) return whole
  const nodes = [...layout.nodes.values()]
  // Kesik kart en ağırıdır; sonra denetim altında kalan, sonra hiç görünmeyen gelir.
  const costOf = ({ x, y, k }) => {
    let sum = 0
    for (const n of nodes) {
      const top = n.y * k + y
      if (top >= size.h || top + n.h * k <= 0) continue
      const left = n.x * k + x
      const right = left + n.w * k
      if (right <= 0 || left >= size.w) sum += 1
      else if (left < 0 || right > size.w) sum += 4
      else if (isCovered(n, { x, y, k }, covers)) sum += 2
    }
    return sum
  }
  let best = null
  for (let k = 1; k >= READ_ZOOM; k -= STEP) {
    const view = { x: Math.round(size.w / 2), y: 2 * PAD - layout.bounds.y * k, k }
    const cost = costOf(view)
    if (!best || cost < best.cost) best = { view, cost }
  }
  return best.view
}

/**
 * Dal açılınca satırlar genişler, kartlar yandan kesilebilir. Ağaç okunur boyda sığıyorsa bütünü
 * gösterilir; sığmıyorsa açılan kart ekrandaki yüksekliğinde kalır (`top`) ve dalı yandan görünür.
 */
export function branchView(layout, size, covers, id, top) {
  const view = openTree(layout, size, covers)
  const card = layout.nodes.get(id)
  if (!view || !card) return view
  const whole = fitTree(layout, size, covers)
  if (isReadable(whole, size)) return whole
  const branch = [...layout.nodes.values()].filter((n) => n.parentId === id)
  const left = Math.min(card.x, ...branch.map((n) => n.x)) * view.k
  const right = Math.max(card.x + card.w, ...branch.map((n) => n.x + n.w)) * view.k
  const seen = left + view.x >= 0 && right + view.x <= size.w
  return {
    x: seen ? view.x : Math.round(size.w / 2 - (left + right) / 2),
    y: Math.round(top - card.y * view.k),
    k: view.k,
  }
}
