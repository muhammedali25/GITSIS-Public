// ============================================================================
//  treeLayout.js — Ürün ağacının SAF yerleşimi (React/DOM yok). Yukarıdan aşağı, her zaman
//  otomatik ve simetrik "düzenli ağaç" (tidy tree):
//    - Her alt dal için satır başına sol / sağ kontur tutulur; kardeş dallar konturlar arasında
//      en az H_GAP kalacak biçimde yan yana dizilir.
//    - Bir satırdaki kartlar üst kartın ekseni etrafında tam aynadır: bir yandaki dal genişleyince
//      karşısındaki kart da aynı kadar açılır. Dalı olmayan kartların araları eşittir.
//    - Çocuklar `perRow`dan çoksa alt alta satırlara bölünür; eksik kalan son satır da ortadadır.
//      Gövde çizgisi satırların ortasındaki aralıktan iner, dallar bütün derinliklerinde ona yol
//      bırakır. Sonraki satır, öncekinin en derin dalının altından başlar; satır (`row`) bu yüzden
//      düzeyden (`depth`) ayrıdır.
//    - Kökler görünmez tek bir sanal kökün çocuklarıdır; yerleşim sanal kökün ekseninde (x = 0)
//      ortalanır: dal açıp kapamak ağacı ekseninden kaydırmaz.
//  Konumlar dünya birimindedir; düğüm konumu kartın sol-üst köşesidir. Bütün ölçüler 16'nın katıdır:
//  kart kenarları, çizgiler ve zeminin noktaları aynı düzene oturur. Karmaşıklık O(n·satır).
// ============================================================================
import { childrenOf } from './treeModel.js'

/** Kart genişliği (dünya birimi). Dar tuvalde iki kart yan yana sığsın diye daralır. */
export const NODE_W = 224
export const NODE_W_NARROW = 160
/** En kısa kart: düzey adı ve tek satır ad. */
export const CARD_H = 80
const NAME_LINE = 16
const META_ROW = 32
/** Kartın iç boşluğu, dört yanda. */
export const CARD_PAD = 16
/** Kardeş kartlar arası yatay boşluk; gövde çizgisi bu boşluğun ortasından geçer. */
export const H_GAP = 32
/** Satırlar arası dikey boşluk (bağ çizgileri + kartın altındaki aç/kapa düğmesi). */
export const V_GAP = 48
/** Bağın yatay kolu çocuğun bu kadar üstündedir; aç/kapa düğmesine değmez. */
export const ARM = 16
/** Bağın köşe yarıçapı. */
export const EDGE_R = 12
/** Kartların okunduğu en küçük ölçek: açılış bunun altına inmez, satır genişliği buna göredir. */
export const READ_ZOOM = 0.875
/** Okunur boydaki en geniş satırın tuval kenarına en az uzaklığı (ekran px). */
const SIDE = 6

/** Çerçeve genişliğine göre diziliş: kart eni, satırdaki en çok kart (hep çift), en geniş satır. */
export function gridFor(width) {
  if (!width) return { nodeW: NODE_W, perRow: Infinity, maxWidth: Infinity }
  const maxWidth = (width - 2 * SIDE) / READ_ZOOM
  const nodeW = maxWidth < 2 * NODE_W + H_GAP ? NODE_W_NARROW : NODE_W
  const fits = Math.floor((maxWidth + H_GAP) / (nodeW + H_GAP))
  return { nodeW, perRow: Math.max(2, fits - (fits % 2)), maxWidth }
}

// Adın yaklaşık eni (13 px, yarı kalın). Yazı tipinin yüklenmesini beklemez, bol tutulur.
export function nameWidth(name) {
  let w = 0
  for (const ch of name) {
    if (/[ıiljtfrI .,:;'|()/-]/.test(ch)) w += 4.6
    else if (/[mwMW@%&]/.test(ch)) w += 11.6
    else w += ch === ch.toLocaleLowerCase('tr') ? 7.7 : 9.4
  }
  return w
}

/**
 * Kart boyu ağacın içeriğine göredir ve bütün kartlarda aynıdır: iki satıra taşan ad ikinci
 * satırı, stok no ya da bağlı doküman alt sırayı getirir. Hiçbirinde olmayan sıra yer tutmaz.
 * @param {(item:object)=>boolean} hasDocs
 */
export function cardShape(items, hasDocs, nodeW = NODE_W) {
  let lines = 1
  let meta = false
  for (const it of items) {
    if (lines === 1 && nameWidth(it.name || '') > nodeW - 2 * CARD_PAD) lines = 2
    if (!meta && (it.partNo || hasDocs(it))) meta = true
    if (meta && lines === 2) break
  }
  return { lines, meta, cardH: CARD_H + (lines - 1) * NAME_LINE + (meta ? META_ROW : 0) }
}

// Simetrik yuvarlama: ayna görüntüsü (+a / -a) aynı tamsayıya gider (Math.round(-2.5) = -2 olurdu).
const sround = (v) => (v < 0 ? -Math.round(-v) : Math.round(v))

/**
 * Aynı üstün çocuklarının göreli x konumları: ortadan dışa, çift çift ve tam ayna. Her çift, iki
 * yandaki koşullardan büyüğü kadar açılır; en dar simetrik diziliş budur.
 * @param {Array<Array<{l:number,r:number}>>} contours her çocuğun konturu (çocuk merkezine göre)
 * @param {number} [gap]
 * @param {boolean} [trunk] satırın ortasından gövde çizgisi geçer (kart sayısı çift)
 * @returns {number[]}
 */
export function packSiblings(contours, gap = H_GAP, trunk = false) {
  const n = contours.length
  const xs = new Array(n).fill(0)
  const outer = { l: [], r: [] } // yerleşenlerin derinlik başına sınırı (eksene uzaklık)
  const place = (c, x) =>
    c.forEach((at, d) => {
      outer.r[d] = Math.max(outer.r[d] ?? -Infinity, x + at.r)
      outer.l[d] = Math.max(outer.l[d] ?? -Infinity, -x - at.l)
    })
  if (n % 2) place(contours[(n - 1) / 2], 0)
  if (trunk) {
    const depth = Math.max(...contours.map((c) => c.length))
    outer.l = new Array(depth).fill(-gap / 2)
    outer.r = new Array(depth).fill(-gap / 2)
  }
  for (let i = Math.floor(n / 2) - 1; i >= 0; i -= 1) {
    const left = contours[i]
    const right = contours[n - 1 - i]
    let x = 0
    for (let d = 0; d < Math.max(left.length, right.length); d += 1) {
      if (right[d]) x = Math.max(x, (outer.r[d] ?? -Infinity) - right[d].l + gap)
      if (left[d]) x = Math.max(x, (outer.l[d] ?? -Infinity) + left[d].r + gap)
      if (left[d] && right[d]) x = Math.max(x, (left[d].r - right[d].l + gap) / 2)
    }
    xs[i] = -x
    xs[n - 1 - i] = x
    place(left, -x)
    place(right, x)
  }
  return xs
}

/** Alt düzeyin sütun sayısı: üsttekinin yarısı, hep çift. */
const halve = (cols) => (cols === Infinity ? cols : Math.max(2, 2 * Math.floor(cols / 4)))

/** Satırın eksene göre tam genişliği: eksen tuvalin ortasında durunca sığması gereken en. */
function reach(contours, xs) {
  let half = 0
  contours.forEach((c, i) => {
    for (const at of c) half = Math.max(half, -xs[i] - at.l, xs[i] + at.r)
  })
  return 2 * half
}

/**
 * Kardeşleri satırlara böler. Taban satırların yeri `perRow` ile sabittir: dalları açılınca
 * `maxWidth`i aşan satır kendi içinde ikişer azalır, öbür satırların dizilişi değişmez. Altından
 * gövde geçen satırda kart sayısı çifttir. Köklerin arasında gövde yoktur (`trunk` yanlış).
 * @returns {Array<{ from: number, xs: number[] }>}
 */
function breakRows(contours, perRow, maxWidth, trunk) {
  const n = contours.length
  if (n <= perRow) {
    const xs = packSiblings(contours)
    if (n === 1 || reach(contours, xs) <= maxWidth) return [{ from: 0, xs }]
  }
  const rows = []
  let from = 0
  while (from < n) {
    const end = Math.min(n, (Math.floor(from / perRow) + 1) * perRow)
    let size = end - from
    let xs
    for (;;) {
      const part = contours.slice(from, from + size)
      xs = packSiblings(part, H_GAP, trunk && size % 2 === 0)
      if (size <= (trunk ? 2 : 1) || reach(part, xs) <= maxWidth) break
      size -= trunk ? 2 - (size % 2) : 1
    }
    rows.push({ from, xs })
    from += size
  }
  return rows
}

/**
 * Yerleşim.
 * @param {object} index treeModel.buildIndex sonucu
 * @param {(id:string)=>boolean} isOpen dal açık mı
 * @param {{nodeW?:number, perRow?:number, maxWidth?:number, cardH?:number, lines?:number,
 *   meta?:boolean}} [grid] gridFor ve cardShape sonuçları; verilmezse her düzey tek satırdır
 * @returns {{
 *   nodes: Map<string,{x:number,y:number,w:number,h:number,cx:number,depth:number,row:number,
 *     place:[number,number,number],parentId:string|null}>,
 *   order: string[], edges: Array<{from:string,to:string}>,
 *   cardH: number, lines: number, meta: boolean,
 *   rows: Map<number,string[]>, bounds: {x:number,y:number,w:number,h:number}|null,
 *   hidden: Map<string,number>
 * }}
 *   depth: düzey (tür adı ve rengi); row: ekrandaki satır (1..); place: [satır içindeki sıra,
 *   satırdaki kart sayısı, kaçıncı kardeş satırı]; rows: satır -> soldan sağa kimlikler;
 *   hidden: kapalı dalın gizli torun sayısı.
 */
export function layoutTree(
  index,
  isOpen = () => true,
  {
    nodeW = NODE_W,
    perRow = Infinity,
    maxWidth = Infinity,
    cardH = CARD_H,
    lines = 1,
    meta = false,
  } = {},
) {
  const rowH = cardH + V_GAP
  const own = { l: -nodeW / 2, r: nodeW / 2 }
  const seat = new Map() // id -> { x, row, place } (üstüne göre)
  const contourOf = new Map()
  const hidden = new Map()

  // Sonradan-sıra (post-order) yığınla: önce çocukların konturu.
  const post = []
  const stack = index.roots.map((r) => [r.id, perRow])
  const visible = new Set()
  while (stack.length) {
    const [id, cols] = stack.pop()
    if (visible.has(id)) continue
    visible.add(id)
    post.push([id, cols])
    const kids = childrenOf(index, id)
    if (!kids.length || !isOpen(id)) continue
    // Tek çocuk yeri kimseyle paylaşmaz: zincir, sütun kaybetmeden iner.
    const next = kids.length > 1 ? halve(cols) : cols
    for (const k of kids) stack.push([k.id, next])
  }
  const kidsOf = (id) => (isOpen(id) ? childrenOf(index, id).filter((k) => visible.has(k.id)) : [])

  /** Kardeşleri yerleştirir; ortak konturlarını ilk satırlarından başlayarak döndürür. */
  const arrange = (kids, cols, trunk) => {
    const merged = []
    const grow = (row, l, r) => {
      const c = merged[row]
      merged[row] = c ? { l: Math.min(c.l, l), r: Math.max(c.r, r) } : { l, r }
    }
    const cs = kids.map((k) => contourOf.get(k.id))
    const lines = breakRows(cs, cols, maxWidth, trunk)
    let row = 0
    let last = 0
    lines.forEach(({ from, xs }, line) => {
      let deep = 0
      last = row
      xs.forEach((x, i) => {
        const kid = kids[from + i].id
        const c = cs[from + i]
        seat.set(kid, { x, row, place: [i + 1, xs.length, line] })
        c.forEach((at, d) => grow(row + d, at.l + x, at.r + x))
        deep = Math.max(deep, c.length)
        contourOf.delete(kid) // bellek: çocuk konturu artık gerekmez
      })
      row += deep
    })
    // Gövde son satırın üstüne dek iner: komşu dallar da üstüne binmez.
    if (trunk) for (let d = 0; d < last; d += 1) grow(d, 0, 0)
    return merged
  }

  for (let p = post.length - 1; p >= 0; p -= 1) {
    const [id, cols] = post[p]
    const kids = kidsOf(id)
    contourOf.set(id, kids.length ? [own, ...arrange(kids, cols, true)] : [own])
  }

  // Kökler: sanal kökün çocukları.
  const roots = index.roots.filter((r) => visible.has(r.id))
  if (roots.length) arrange(roots, perRow, false)

  // Mutlak konumlar (önce-sıra).
  const nodes = new Map()
  const order = []
  const edges = []
  const rows = new Map()
  let x0 = Infinity
  let x1 = -Infinity
  let maxRow = 0
  const walk = [...roots].reverse().map((r) => [r.id, 0, 0, 1, null])
  while (walk.length) {
    const [id, px, above, depth, parentId] = walk.pop()
    const at = seat.get(id)
    const cx = px + at.x
    const row = above + 1 + at.row
    const rx = sround(cx)
    const x = rx - nodeW / 2
    nodes.set(id, {
      x,
      y: (row - 1) * rowH,
      w: nodeW,
      h: cardH,
      cx: rx,
      depth,
      row,
      place: at.place,
      parentId,
    })
    order.push(id)
    if (!rows.has(row)) rows.set(row, [])
    rows.get(row).push(id)
    if (parentId) edges.push({ from: parentId, to: id })
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x + nodeW)
    if (row > maxRow) maxRow = row
    const allKids = childrenOf(index, id)
    if (allKids.length && !isOpen(id)) hidden.set(id, countDescendants(index, id))
    const kids = kidsOf(id)
    for (let i = kids.length - 1; i >= 0; i -= 1) walk.push([kids[i].id, cx, row, depth + 1, id])
  }
  for (const ids of rows.values()) ids.sort((a, b) => nodes.get(a).x - nodes.get(b).x)
  const bounds = nodes.size ? { x: x0, y: 0, w: x1 - x0, h: maxRow * rowH - V_GAP } : null
  return { nodes, order, edges, rows, bounds, hidden, cardH, lines, meta }
}

/** Kardeşler birden çok satırdaysa üstteki (-1) / alttaki (1) satırın en yakın kardeşi; yoksa null. */
export function siblingInRow(layout, index, id, dir) {
  const n = layout.nodes.get(id)
  if (!n) return null
  let best = null
  for (const s of childrenOf(index, n.parentId)) {
    const c = layout.nodes.get(s.id)
    const rows = c ? (c.row - n.row) * dir : 0
    if (rows <= 0) continue
    const side = Math.abs(c.cx - n.cx)
    if (!best || rows < best.rows || (rows === best.rows && side < best.side))
      best = { id: s.id, rows, side }
  }
  return best?.id || null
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

/** Aç/kapa düğmesi kartın 4 px altında, 24 px boyundadır. */
const TOGGLE_END = 28
const r2 = (n) => Math.round(n * 100) / 100
const middle = (p) => p.x + (p.w ?? NODE_W) / 2

/**
 * Üst kartın alt ortasından çocuk kartın üst ortasına dik açılı, köşeleri yuvarlatılmış bağ. Yatay
 * kol çocuğun hemen üstündedir: alt satıra giden çizgi gövdeden inip kendi satırının üstünde dağılır,
 * kardeşlerin kolları aynı yoldadır. Kartlar üst ortadan ölçeklenir; yalnız üstün alt kenarı
 * ölçekle yer değiştirir.
 */
export function edgePath(p, c) {
  const sx = middle(p)
  const sy = p.y + (p.h ?? CARD_H) * (p.s ?? 1)
  const ex = middle(c)
  const ey = c.y
  const my = ey - Math.min(ARM, (ey - sy) / 2)
  const dx = ex - sx
  const r = Math.max(0, Math.min(EDGE_R, Math.abs(dx) / 2, Math.abs(ey - my)))
  // İlk satırda gövde köşesi aç/kapa düğmesinin altından başlar; yay düğmenin arkasında yarım kalmaz.
  const drop = Math.abs(my - sy)
  const rt = Math.min(r, drop, Math.max(4, drop - TOGGLE_END))
  if (Math.abs(dx) < 0.5 || r < 0.5)
    return `M ${r2(sx)} ${r2(sy)} L ${r2(sx)} ${r2(my)} L ${r2(ex)} ${r2(my)} L ${r2(ex)} ${r2(ey)}`
  const sg = dx > 0 ? 1 : -1
  const vs = ey >= sy ? 1 : -1
  return (
    `M ${r2(sx)} ${r2(sy)} L ${r2(sx)} ${r2(my - rt * vs)} ` +
    `Q ${r2(sx)} ${r2(my)} ${r2(sx + rt * sg)} ${r2(my)} ` +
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
    if (n.x < x + w && n.x + n.w > x && n.y < y + h && n.y + n.h > y) ids.add(id)
  }
  const edges = layout.edges.filter((e) => {
    if (ids.has(e.from) || ids.has(e.to)) return true
    const a = layout.nodes.get(e.from)
    const b = layout.nodes.get(e.to)
    const lx = Math.min(a.cx, b.cx)
    const rx = Math.max(a.cx, b.cx)
    return lx < x + w && rx > x && a.y + a.h < y + h && b.y > y
  })
  return { ids, edges }
}
