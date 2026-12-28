// ============================================================================
//  geometry.js — Belge Haritası tuvalinin saf geometri fonksiyonları (React/DOM yok).
//  Koordinatlar "dünya" birimindedir; düğüm konumu sol-üst köşedir.
//  Görünüm (view) = { x, y, k }: ekran = dünya * k + (x, y). k, [MIN_ZOOM, MAX_ZOOM] aralığındadır.
//  Bağ yönü: FROM belgesi (karşılar/doğrular) -> TO belgesi; düzende TO yukarıda durur.
// ============================================================================

/** Düğüm genişliği (dünya birimi). */
export const NODE_W = 240
/** Düğüm yüksekliği (dünya birimi). */
export const NODE_H = 112
/** Izgara aralığı; tüm konumlar buna yaslanır. */
export const GRID = 16
/** En küçük yakınlaştırma katsayısı. */
export const MIN_ZOOM = 0.25
/** En büyük yakınlaştırma katsayısı. */
export const MAX_ZOOM = 2

const EDGE_OFFSET_MIN = 48
const EDGE_OFFSET_MAX = 220

const NORMALS = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
}

function num(v, d = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : d
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

// Eksik/NaN alanlı dikdörtgeni güvenli hale getirir.
function normRect(r) {
  const src = r || {}
  return {
    x: num(src.x),
    y: num(src.y),
    w: num(src.w, NODE_W) > 0 ? num(src.w, NODE_W) : NODE_W,
    h: num(src.h, NODE_H) > 0 ? num(src.h, NODE_H) : NODE_H,
  }
}

/**
 * Değeri en yakın ızgara çizgisine yaslar. Sonlu olmayan girdi 0 döner; -0 üretmez.
 * @param {number} v
 * @returns {number}
 */
export function snap(v) {
  return Math.round(num(v) / GRID) * GRID + 0
}

/**
 * Sol-üst konumdan düğüm dikdörtgeni üretir.
 * @param {{x:number,y:number}} pos
 * @returns {{x:number,y:number,w:number,h:number}}
 */
export function nodeRect(pos) {
  return { x: num(pos && pos.x), y: num(pos && pos.y), w: NODE_W, h: NODE_H }
}

/**
 * Dikdörtgenin dört kenar orta noktası (bağlantı portları).
 * @param {{x:number,y:number,w?:number,h?:number}} rect
 * @returns {{top:{x:number,y:number},right:{x:number,y:number},bottom:{x:number,y:number},left:{x:number,y:number}}}
 */
export function ports(rect) {
  const r = normRect(rect)
  return {
    top: { x: r.x + r.w / 2, y: r.y },
    right: { x: r.x + r.w, y: r.y + r.h / 2 },
    bottom: { x: r.x + r.w / 2, y: r.y + r.h },
    left: { x: r.x, y: r.y + r.h / 2 },
  }
}

// a dikdörtgeninin b'ye bakan kenarı ('top'|'right'|'bottom'|'left'). b nokta olabilir (w=h=0).
function sideToward(a, b) {
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const cdx = b.x + b.w / 2 - (a.x + a.w / 2)
  const cdy = b.y + b.h / 2 - (a.y + a.h / 2)
  let vertical
  if (gapX > 0 && gapY > 0) vertical = gapY * 2 >= gapX
  else if (gapY > 0) vertical = true
  else if (gapX > 0) vertical = false
  else vertical = Math.abs(cdy) / a.h >= Math.abs(cdx) / a.w
  if (vertical) return cdy < 0 ? 'top' : 'bottom'
  return cdx < 0 ? 'left' : 'right'
}

function offsetFor(p1, p2) {
  return clamp(Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.5, EDGE_OFFSET_MIN, EDGE_OFFSET_MAX)
}

// Kübik Bezier -> { d, mid (t=0.5), angle (t=1 teğeti, radyan) }.
export function bezier(p1, c1, c2, p2) {
  const f = (n) => Math.round(n * 100) / 100
  const d = `M ${f(p1.x)} ${f(p1.y)} C ${f(c1.x)} ${f(c1.y)}, ${f(c2.x)} ${f(c2.y)}, ${f(p2.x)} ${f(p2.y)}`
  const mid = {
    x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8,
    y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8,
  }
  let angle = Math.atan2(p2.y - c2.y, p2.x - c2.x)
  if (!Number.isFinite(angle)) angle = 0
  return { d, mid, angle, c1, c2 }
}

// --- Engelden kaçınma ----------------------------------------------------------------------------
/** Paralel bağlar arasındaki şerit aralığı (dünya birimi). */
export const LANE_GAP = 18
// Eğri ile engel blok arasında bırakılan pay; kapsam hapının yarı ölçüsü (+ pay).
const CLEARANCE = 10
const PILL_HALF_W = 28
const PILL_HALF_H = 14
const SAMPLES = 24
const SIDES = ['top', 'right', 'bottom', 'left']
// Yan porttan kavis: denenecek kontrol noktası uzaklıkları (kısa olan önce, maliyet seçer).
const BOW_OFFSETS = [72, 120, 180, 260, 360, 480]

export function cubicAt(p1, c1, c2, p2, t) {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * p1.x + b * c1.x + c * c2.x + d * p2.x,
    y: a * p1.y + b * c1.y + c * c2.y + d * p2.y,
  }
}

const inside = (pt, r, pad) =>
  pt.x > r.x - pad && pt.x < r.x + r.w + pad && pt.y > r.y - pad && pt.y < r.y + r.h + pad

const boxesTouch = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const sameRect = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

// Port kenarı boyunca kaydırma (şerit): üst/alt portlar x, sol/sağ portlar y ekseninde. Mutlak eksen
// kullanıldığı için A->B ve B->A bağları da aynı şeride göre ayrışır.
function lanePort(rect, side, lane) {
  const p = ports(rect)[side]
  if (!lane) return p
  const shift = lane * LANE_GAP
  if (side === 'top' || side === 'bottom') {
    const x = clamp(p.x + shift, rect.x + 12, rect.x + rect.w - 12)
    return { x, y: p.y }
  }
  return { x: p.x, y: clamp(p.y + shift, rect.y + 12, rect.y + rect.h - 12) }
}

function build(a, b, fromPort, toPort, off, lane) {
  const p1 = lanePort(a, fromPort, lane)
  const p2 = lanePort(b, toPort, lane)
  // Paralel bağlar iç içe kavislensin (öteleme tek başına dikey kısımları üst üste bindirir).
  const o = Math.max(24, off + lane * LANE_GAP * 2)
  const n1 = NORMALS[fromPort]
  const n2 = NORMALS[toPort]
  const c1 = { x: p1.x + n1.x * o, y: p1.y + n1.y * o }
  const c2 = { x: p2.x + n2.x * o, y: p2.y + n2.y * o }
  return { p1, c1, c2, p2 }
}

// Eğrinin engellere çarpma sayısı (0 = temiz). Kendi uçlarına yalnız orta bölümde bakılır.
function hits(g, a, b, obstacles) {
  const { p1, c1, c2, p2 } = g
  const minX = Math.min(p1.x, c1.x, c2.x, p2.x) - CLEARANCE - PILL_HALF_W
  const minY = Math.min(p1.y, c1.y, c2.y, p2.y) - CLEARANCE - PILL_HALF_H
  const box = {
    x: minX,
    y: minY,
    w: Math.max(p1.x, c1.x, c2.x, p2.x) + CLEARANCE + PILL_HALF_W - minX,
    h: Math.max(p1.y, c1.y, c2.y, p2.y) + CLEARANCE + PILL_HALF_H - minY,
  }
  const local = obstacles.filter((r) => boxesTouch(r, box))
  let n = 0
  for (let i = 1; i < SAMPLES; i++) {
    const t = i / SAMPLES
    const pt = cubicAt(p1, c1, c2, p2, t)
    for (const r of local) if (inside(pt, r, CLEARANCE)) n += 1
    if (t > 0.12 && t < 0.88 && (inside(pt, a, -2) || inside(pt, b, -2))) n += 1
  }
  // Kapsam hapı (mid, t=0.5) başka bir bloğun altında kalmasın.
  const mid = cubicAt(p1, c1, c2, p2, 0.5)
  const pill = {
    x: mid.x - PILL_HALF_W,
    y: mid.y - PILL_HALF_H,
    w: PILL_HALF_W * 2,
    h: PILL_HALF_H * 2,
  }
  for (const r of local) if (boxesTouch(r, pill)) n += 2
  return n
}

function polyLength(g) {
  let len = 0
  let prev = g.p1
  for (let i = 1; i <= 12; i++) {
    const pt = cubicAt(g.p1, g.c1, g.c2, g.p2, i / 12)
    len += Math.hypot(pt.x - prev.x, pt.y - prev.y)
    prev = pt
  }
  return len
}

function finish(g, fromPort, toPort) {
  return { ...bezier(g.p1, g.c1, g.c2, g.p2), fromPort, toPort, from: g.p1, to: g.p2 }
}

function obstacleList(obstacles, a, b) {
  if (!obstacles) return []
  const list = obstacles instanceof Map ? [...obstacles.values()] : Array.from(obstacles)
  return list
    .filter(Boolean)
    .map(normRect)
    .filter((r) => !sameRect(r, a) && !sameRect(r, b))
}

/**
 * İki düğüm arasında yumuşak kübik Bezier SVG yolu. Göreli konuma göre en uygun port çiftini seçer;
 * üst üste binen/aynı dikdörtgenlerde de NaN üretmez.
 *
 * `obstacles` (isteğe bağlı): diğer blokların dikdörtgenleri. Düz yol bir bloğun içinden geçiyor ya da
 * kapsam hapı (`mid`) bir bloğun altında kalıyorsa, yol yan porttan çıkıp blokların etrafından
 * kavislenir (port çiftleri × kavis uzaklıkları denenir; engelsiz olanlardan en kısası seçilir).
 * Engel yoksa ya da düz yol temizse sonuç iki argümanlı çağrıyla aynıdır.
 * `opts.lane`: aynı iki blok arasındaki paralel bağların şeridi (0 = orta; ±0.5, ±1 …); bağlar
 * port kenarı boyunca LANE_GAP aralıkla ayrışır ve iç içe kavislenir.
 * @param {{x:number,y:number,w?:number,h?:number}} fromRect
 * @param {{x:number,y:number,w?:number,h?:number}} toRect
 * @param {Array<{x:number,y:number,w?:number,h?:number}>|Map<string,{x:number,y:number,w?:number,h?:number}>|null} [obstacles]
 * @param {{lane?:number, fromPort?:string, toPort?:string}} [opts] Sürüklemede tutulan uçlar.
 * @returns {{d:string, mid:{x:number,y:number}, fromPort:'top'|'right'|'bottom'|'left', toPort:'top'|'right'|'bottom'|'left', angle:number, from:{x:number,y:number}, to:{x:number,y:number}}}
 *   `angle`: bitiş noktasındaki gidiş yönü (ok başı için, radyan); `from`/`to`: uç noktalar.
 */
export function edgePath(fromRect, toRect, obstacles = null, opts = {}) {
  const a = normRect(fromRect)
  const b = normRect(toRect)
  const lane = num(opts && opts.lane)
  const fixedFrom = SIDES.includes(opts?.fromPort) ? opts.fromPort : null
  const fromPort = fixedFrom || sideToward(a, b)
  const fixedPort = SIDES.includes(opts?.toPort) ? opts.toPort : null
  const toPort = fixedPort || sideToward(b, a)
  const p1 = ports(a)[fromPort]
  const p2 = ports(b)[toPort]
  const off = offsetFor(p1, p2)
  const base = build(a, b, fromPort, toPort, off, lane)
  const obs = obstacleList(obstacles, a, b)
  if ((!fixedPort && !obs.length) || hits(base, a, b, obs) === 0)
    return finish(base, fromPort, toPort)

  // Düz yol bir bloğa çarpıyor: port çiftleri × kavis uzaklıkları; engelsizlerden en kısası.
  let best = null
  for (const fp of fixedFrom ? [fixedFrom] : SIDES)
    for (const tp of fixedPort ? [fixedPort] : SIDES)
      for (const o of [off, ...BOW_OFFSETS]) {
        const g = build(a, b, fp, tp, o, lane)
        const n = hits(g, a, b, obs)
        // Doğal port çiftinden sapma hafifçe cezalandırılır (eşit uzunlukta düz olanı seç).
        const cost =
          n * 100000 + polyLength(g) + (fp !== fromPort ? 24 : 0) + (tp !== toPort ? 24 : 0)
        if (!best || cost < best.cost) best = { cost, g, fp, tp }
      }
  return finish(best.g, best.fp, best.tp)
}

/**
 * İki bloğun aynı kenarından çıkıp araya giren blokların yanından dolanan yol (mapMath.js `spreadBows`).
 * @param {{side:'top'|'right'|'bottom'|'left', off:number, lane?:number}} bow `off`: kontrol noktasının
 *   kenardan uzaklığı; yol bunun dörtte üçü kadar açılır
 * @returns {ReturnType<typeof edgePath>|null} yol bir bloğa değiyorsa null
 */
export function bowPath(fromRect, toRect, obstacles, { side, off, lane = 0 }) {
  const a = normRect(fromRect)
  const b = normRect(toRect)
  const g = build(a, b, side, side, off, lane)
  return hits(g, a, b, obstacleList(obstacles, a, b)) ? null : finish(g, side, side)
}

/**
 * Yeni bağ sürüklenirken kullanılan lastik çizgi: düğümden serbest bir noktaya.
 * @param {{x:number,y:number,w?:number,h?:number}} fromRect
 * @param {{x:number,y:number}} point dünya koordinatında hedef nokta
 * @returns {{d:string, mid:{x:number,y:number}, fromPort:string, angle:number, from:{x:number,y:number}, to:{x:number,y:number}}}
 */
export function edgePathToPoint(fromRect, point, sourcePort) {
  const a = normRect(fromRect)
  const pt = { x: num(point && point.x), y: num(point && point.y), w: 0, h: 0 }
  const fromPort = SIDES.includes(sourcePort) ? sourcePort : sideToward(a, pt)
  const p1 = ports(a)[fromPort]
  const p2 = { x: pt.x, y: pt.y }
  const off = offsetFor(p1, p2)
  const n = NORMALS[fromPort]
  const c1 = { x: p1.x + n.x * off, y: p1.y + n.y * off }
  // Bitişte çizgi, başlangıç kenarının dışa bakan yönünde ilerleyerek gelir (ters normal kontrol noktası).
  const c2 = { x: p2.x - n.x * off, y: p2.y - n.y * off }
  return { ...bezier(p1, c1, c2, p2), fromPort, from: p1, to: p2 }
}

function rectOfNode(n) {
  return normRect(n)
}

function nodeList(nodes) {
  if (!nodes) return []
  if (nodes instanceof Map) return [...nodes.entries()].map(([id, p]) => ({ id, ...p }))
  return Array.from(nodes)
}

/**
 * Noktanın (dünya koordinatı) içine düştüğü en üstteki düğüm. Dizide sonra gelen üsttedir.
 * @param {{x:number,y:number}} point
 * @param {Array<{id:string,x:number,y:number,w?:number,h?:number}>|Map<string,{x:number,y:number}>} nodes
 * @returns {string|null} düğümün id'si; yoksa null
 */
export function hitNode(point, nodes) {
  const px = num(point && point.x, NaN)
  const py = num(point && point.y, NaN)
  if (Number.isNaN(px) || Number.isNaN(py)) return null
  const list = nodeList(nodes)
  for (let i = list.length - 1; i >= 0; i--) {
    const r = rectOfNode(list[i])
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return list[i].id
  }
  return null
}

/**
 * Düğümlerin kapsayan kutusu; boşsa null.
 * @param {Array<{x:number,y:number,w?:number,h?:number}>|Map<string,{x:number,y:number}>} nodes
 * @returns {{x:number,y:number,w:number,h:number}|null}
 */
export function boundsOf(nodes) {
  const list = nodeList(nodes)
  if (list.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of list) {
    const r = rectOfNode(n)
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.w)
    maxY = Math.max(maxY, r.y + r.h)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/**
 * Sınırları görünüm alanına sığdıran görünüm. k en çok 1 olur (küçük haritalar büyütülmez), en az minZoom.
 * @param {{x:number,y:number,w:number,h:number}|null} bounds
 * @param {{w?:number,h?:number,width?:number,height?:number}} viewport
 * @param {number} [padding=48] ekran birimi
 * @returns {{x:number,y:number,k:number}}
 */
export function fitView(bounds, viewport, padding = 48, minZoom = MIN_ZOOM) {
  const vw = num(viewport && (viewport.w ?? viewport.width), 0)
  const vh = num(viewport && (viewport.h ?? viewport.height), 0)
  if (!bounds) return { x: vw / 2, y: vh / 2, k: 1 }
  const pad = Math.max(0, num(padding, 48))
  const bw = Math.max(1, num(bounds.w))
  const bh = Math.max(1, num(bounds.h))
  const raw = Math.min(Math.max(1, vw - 2 * pad) / bw, Math.max(1, vh - 2 * pad) / bh)
  const k = clamp(raw, minZoom, Math.min(1, MAX_ZOOM))
  const cx = num(bounds.x) + bw / 2
  const cy = num(bounds.y) + bh / 2
  return { x: vw / 2 - cx * k, y: vh / 2 - cy * k, k }
}

/**
 * Ekrandaki bir noktayı sabit tutarak yakınlaştırır/uzaklaştırır. Sonuç k, [MIN_ZOOM, MAX_ZOOM] ile sınırlıdır.
 * @param {{x:number,y:number,k:number}} view
 * @param {{x:number,y:number}} point ekran koordinatı (tuval öğesine göre)
 * @param {number} factor çarpan (>1 yakınlaştırır)
 * @returns {{x:number,y:number,k:number}}
 */
export function zoomAt(view, point, factor) {
  const k0 = clamp(num(view && view.k, 1), MIN_ZOOM, MAX_ZOOM)
  const vx = num(view && view.x)
  const vy = num(view && view.y)
  const f = num(factor, 1) > 0 ? num(factor, 1) : 1
  const k = clamp(k0 * f, MIN_ZOOM, MAX_ZOOM)
  const px = num(point && point.x)
  const py = num(point && point.y)
  const r = k / k0
  return { x: px - (px - vx) * r, y: py - (py - vy) * r, k }
}

/**
 * Ekran koordinatını dünya koordinatına çevirir.
 * @param {{x:number,y:number,k:number}} view
 * @param {{x:number,y:number}} point
 * @returns {{x:number,y:number}}
 */
export function screenToWorld(view, point) {
  const k = num(view && view.k, 1) || 1
  return {
    x: (num(point && point.x) - num(view && view.x)) / k,
    y: (num(point && point.y) - num(view && view.y)) / k,
  }
}

/**
 * Dünya koordinatını ekran koordinatına çevirir.
 * @param {{x:number,y:number,k:number}} view
 * @param {{x:number,y:number}} point
 * @returns {{x:number,y:number}}
 */
export function worldToScreen(view, point) {
  const k = num(view && view.k, 1) || 1
  return {
    x: num(point && point.x) * k + num(view && view.x),
    y: num(point && point.y) * k + num(view && view.y),
  }
}
