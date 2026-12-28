// ============================================================================
//  mapTools.js — Belge haritası etkileşimlerinin saf yardımcıları (React/DOM yok):
//  çoklu seçim ve alan seçimi, grup taşıma, hizalama kılavuzları, iki parmak yakınlaştırma,
//  süzgeç (adres sorgusu), haritada bul, bağ listesi sıralaması, not/çerçeve ölçüleri, geçmiş
//  (geri al / yinele) yığını ve dışa aktarma dosya adı.
// ============================================================================
import { GRID, MAX_ZOOM, MIN_ZOOM, NODE_H, NODE_W, overlapsAny, snap } from './engine/index.js'
import { foldLoose } from '../../utils/search.js'

/** Blok rengi paleti (sunucu değerleri). '' = renksiz. */
export const DOC_COLORS = ['', 'blue', 'green', 'amber', 'rose', 'violet', 'slate']
export const ANN_COLORS = DOC_COLORS
/** Not / çerçeve sınırları (sunucu ile aynı). */
export const ANN_MIN = 48
export const ANN_MAX = 4000
export const ANN_TEXT_MAX = 500
export const ANN_LIMIT = 200
export const ANN_DEFAULT = { frame: { w: 480, h: 320 }, note: { w: 208, h: 128 } }
/** Hizalama kılavuzunun yakalama mesafesi (ekran px). */
export const ALIGN_PX = 6
/** Dokunmatik uzun basma süresi (ms) — bağlam menüsü. */
export const LONG_PRESS_MS = 550
/** Geçmiş yığını en çok bu kadar adım tutar. */
export const HISTORY_LIMIT = 50
/** Art arda ok tuşu taşımaları bu süre içinde tek adımda birleşir (ms). */
export const MERGE_MS = 1000

const fin = (v) => typeof v === 'number' && Number.isFinite(v)
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// --- Seçim ---------------------------------------------------------------------------------

/** İki ekran/dünya noktasından dikdörtgen. */
export function rectFrom(a, b) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

export const rectsOverlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/** Dünya dikdörtgeniyle kesişen blokların id'leri (konum haritası sırasıyla). */
export function idsInRect(positions, rect) {
  const out = []
  if (!rect || rect.w <= 0 || rect.h <= 0) return out
  for (const [id, p] of positions || []) {
    if (rectsOverlap(rect, { x: p.x, y: p.y, w: NODE_W, h: NODE_H })) out.push(id)
  }
  return out
}

/** Kümede varsa çıkarır, yoksa ekler (yeni küme). */
export function toggleIn(set, id) {
  const n = new Set(set)
  if (n.has(id)) n.delete(id)
  else n.add(id)
  return n
}

/** Kümeler aynı mı (seçim durumunun gereksiz güncellenmemesi için). */
export function sameSet(a, b) {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

/** Grup taşıma: başlangıç konumlarına aynı fark eklenir. @returns {Array<[id,{x,y}]>} */
export function groupMoved(startPositions, dx, dy) {
  const out = []
  for (const [id, p] of startPositions) out.push([id, { x: p.x + dx, y: p.y + dy }])
  return out
}

// --- Hizalama kılavuzları ---------------------------------------------------------------------

const xLines = (r) => [r.x, r.x + r.w / 2, r.x + r.w]
const yLines = (r) => [r.y, r.y + r.h / 2, r.y + r.h]

/**
 * Sürüklenen dikdörtgenin (dünya, ham konum) kenar / orta çizgileri başka bir blokla
 * `px / k` dünya birimi içinde hizalanıyorsa oraya yaslanır; hizalanmayan eksen ızgaraya yaslanır.
 * @param {{x,y,w,h}} rect ham (yaslanmamış) dikdörtgen
 * @param {Array<{x,y,w,h}>} others diğer blokların dikdörtgenleri
 * @param {number} k görünüm ölçeği
 * @returns {{x:number, y:number, guides:Array<{axis:'x'|'y', at:number, from:number, to:number}>}}
 */
export function alignSnap(rect, others, k = 1, px = ALIGN_PX) {
  const tol = px / (fin(k) && k > 0 ? k : 1)
  const best = (lines) => {
    let b = null
    for (const o of others || [])
      for (const mine of lines(rect))
        for (const theirs of lines(o)) {
          const d = theirs - mine
          if (Math.abs(d) <= tol && (b == null || Math.abs(d) < Math.abs(b))) b = d
        }
    return b
  }
  const dx = best(xLines)
  const dy = best(yLines)
  // Kayan nokta artığı (63.999…) kaydedilmesin.
  const tidy = (v) => Math.round(v * 100) / 100
  const x = dx != null ? tidy(rect.x + dx) : snap(rect.x)
  const y = dy != null ? tidy(rect.y + dy) : snap(rect.y)
  const placed = { x, y, w: rect.w, h: rect.h }
  const guides = []
  const collect = (axis, lines) => {
    for (const v of lines(placed)) {
      const span = (others || []).filter((o) => lines(o).some((w) => Math.abs(w - v) < 0.5))
      if (!span.length) continue
      const all = [placed, ...span]
      const lo = (r) => (axis === 'x' ? r.y : r.x)
      const hi = (r) => (axis === 'x' ? r.y + r.h : r.x + r.w)
      // Kılavuz çizgisi hizalanan bütün blokları kapsar.
      guides.push({
        axis,
        at: v,
        from: Math.min(...all.map(lo)) - 12,
        to: Math.max(...all.map(hi)) + 12,
      })
    }
  }
  if (dx != null) collect('x', xLines)
  if (dy != null) collect('y', yLines)
  return { x, y, guides }
}

// --- Dokunmatik ---------------------------------------------------------------------------

export const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
export const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/**
 * İki parmak kıstırma: başlangıçta iki parmağın ortasındaki dünya noktası, şimdiki ortanın altında
 * kalır; ölçek parmak arası uzaklık oranıyla değişir ([MIN_ZOOM, MAX_ZOOM]).
 */
export function pinchView(startView, a0, b0, a1, b1, minZoom = MIN_ZOOM) {
  const d0 = distance(a0, b0)
  const d1 = distance(a1, b1)
  const k0 = startView.k || 1
  const k = clamp(d0 > 0 ? k0 * (d1 / d0) : k0, minZoom, MAX_ZOOM)
  const m0 = midpoint(a0, b0)
  const m1 = midpoint(a1, b1)
  const wx = (m0.x - startView.x) / k0
  const wy = (m0.y - startView.y) / k0
  return { x: m1.x - wx * k, y: m1.y - wy * k, k }
}

// --- Süzgeç (adres sorgusunda saklanır) ------------------------------------------------------

export const FILTER_KEYS = { kinds: 'dmHideKinds', statuses: 'dmHideStatus' }
const splitList = (v) =>
  new Set(
    String(v || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )

/** Adres sorgusundan gizlenen bağ türleri ve belge durumları. */
export function parseFilter(params) {
  const get = (k) => (params && typeof params.get === 'function' ? params.get(k) : null)
  return {
    kinds: splitList(get(FILTER_KEYS.kinds)),
    statuses: splitList(get(FILTER_KEYS.statuses)),
  }
}

/** Süzgeci adres sorgusuna yazar (boşsa anahtar kalkar). Yeni URLSearchParams döner. */
export function writeFilter(params, filter) {
  const p = new URLSearchParams(params || undefined)
  for (const [field, key] of Object.entries(FILTER_KEYS)) {
    const list = [...(filter?.[field] || [])].sort()
    if (list.length) p.set(key, list.join(','))
    else p.delete(key)
  }
  return p
}

export const filterActive = (f) => Boolean(f && (f.kinds?.size || f.statuses?.size))

// --- Haritada bul -----------------------------------------------------------------------------

/** Kod / kısa kod / başlığında aranan metin geçen belgeler, `order` sırasıyla. */
export function searchMatches(documents, order, q) {
  const needle = foldLoose(q).trim()
  if (!needle) return []
  const hit = new Set(
    (documents || [])
      .filter((d) => [d.code, d.shortCode, d.title].some((v) => foldLoose(v).includes(needle)))
      .map((d) => d.id),
  )
  return (order || []).filter((id) => hit.has(id))
}

// --- Bağ listesi ------------------------------------------------------------------------------

/**
 * Bağ satırlarını sıralar. Satır: { from, kind, to, coverage(sayı|null), suspect, rules }.
 * Kapsamı olmayanlar her yönde sonda. Eşitlikte kaynak adı.
 */
export function sortLinkRows(rows, key = 'from', dir = 'asc') {
  const sign = dir === 'desc' ? -1 : 1
  const text = (v) => String(v || '').toLocaleLowerCase('tr-TR')
  return [...(rows || [])].sort((a, b) => {
    let c
    if (key === 'coverage' || key === 'suspect') {
      const av = a[key]
      const bv = b[key]
      if (av == null && bv == null) c = 0
      else if (av == null) return 1
      else if (bv == null) return -1
      else c = (av - bv) * sign
    } else c = text(a[key]).localeCompare(text(b[key]), 'tr') * sign
    return c || text(a.from).localeCompare(text(b.from), 'tr')
  })
}

// --- Not / çerçeve -----------------------------------------------------------------------------

/** Ölçüyü sunucu aralığına kenetler ve ızgaraya yaslar. */
export function clampSize(v) {
  return clamp(snap(fin(v) ? v : ANN_MIN), ANN_MIN, ANN_MAX)
}

/** Köşe tutamacıyla yeniden boyut: dünya farkı = ekran farkı / k. */
export function resizedAnn(start, startScreen, nowScreen, k, direction = 'se') {
  const kk = fin(k) && k > 0 ? k : 1
  const dx = (nowScreen.x - startScreen.x) / kk
  const dy = (nowScreen.y - startScreen.y) / kk
  const next = {}
  if (direction.includes('e')) next.w = clampSize(start.w + dx)
  if (direction.includes('s')) next.h = clampSize(start.h + dy)
  if (direction.includes('w')) {
    next.w = clampSize(start.w - dx)
    next.x = start.x + start.w - next.w
  }
  if (direction.includes('n')) {
    next.h = clampSize(start.h - dy)
    next.y = start.y + start.h - next.h
  }
  return next
}

export function drawFrameRect(from, to) {
  const w = clampSize(Math.abs(to.x - from.x))
  const h = clampSize(Math.abs(to.y - from.y))
  return {
    x: snap(from.x) - (to.x < from.x ? w : 0),
    y: snap(from.y) - (to.y < from.y ? h : 0),
    w,
    h,
  }
}

// Containment is geometric. Moving a card out removes it from the group;
// resizing the frame or reloading the map needs no extra membership data.
export function frameMembers(frame, positions) {
  const members = new Map()
  for (const [id, p] of positions) {
    if (
      p.x >= frame.x &&
      p.y >= frame.y &&
      p.x + NODE_W <= frame.x + frame.w &&
      p.y + NODE_H <= frame.y + frame.h &&
      !p.outsideFrames?.includes(frame.id)
    )
      members.set(id, p)
  }
  return members
}

// --- Klasör gibi çerçeve ------------------------------------------------------------------------
//  Üyelik kartın yerinden çıkar. Tek istisna `outsideFrames`: kart, katlı bir çerçevenin gizli
//  alanına bırakıldıysa o çerçevenin kimliği karta yazılır ve kart dışarıda kalır.

const overFrame = (p, frame) => rectsOverlap({ x: p.x, y: p.y, w: NODE_W, h: NODE_H }, frame)

/** Kartın üstüne bindiği çerçevelerin kimlikleri. */
export const framesUnder = (p, frames) => frames.filter((f) => overFrame(p, f)).map((f) => f.id)

const BESIDE_STEPS = 12
/** Çerçevenin dört yanında, karta en yakın boş yer (başka karta ve çerçeveye binmez). */
function besideFrame(p, frame, frames, others) {
  const spots = []
  for (let n = 0; n < BESIDE_STEPS; n++) {
    const dx = GRID + n * (NODE_W + GRID)
    const dy = GRID + n * (NODE_H + GRID)
    spots.push(
      { x: frame.x + frame.w + dx, y: p.y },
      { x: frame.x - NODE_W - dx, y: p.y },
      { x: p.x, y: frame.y + frame.h + dy },
      { x: p.x, y: frame.y - NODE_H - dy },
    )
  }
  const far = (s) => Math.hypot(s.x - p.x, s.y - p.y)
  spots.sort((a, b) => far(a) - far(b))
  return spots.find((s) => !framesUnder(s, frames).length && !overlapsAny(s, others)) || spots[0]
}

/**
 * Açık çerçevenin alanında duran yabancı kartları yanına çeker (yalnız görünüm). Çerçeve
 * katlanınca kart kendi yerinde görünür. Çekilecek kart yoksa aynı harita döner.
 */
export function settleOutside(positions, frames, folded) {
  let next = null
  for (const [id, p] of positions) {
    if (!p.outsideFrames?.length) continue
    const frame = frames.find(
      (f) =>
        p.outsideFrames.includes(f.id) &&
        overFrame(p, f) &&
        !(folded.has(f.id) && frameMembers(f, positions).size),
    )
    if (!frame) continue
    next ??= new Map(positions)
    const others = [...next].filter(([key]) => key !== id).map(([, o]) => o)
    const spot = besideFrame(p, frame, frames, others)
    next.set(id, {
      ...spot,
      outsideFrames: [...new Set([...p.outsideFrames, ...framesUnder(spot, frames)])],
    })
  }
  return next || positions
}

const SLOT_TOP = 3 * GRID
/**
 * Katlı çerçevenin üstüne bırakılan kartlara çerçevenin içinde boş yer bulur; sığmazsa çerçeve
 * aşağı doğru uzar. @returns {{ placed: Map, h: number }}
 */
export function slotsInFrame(frame, ids, positions) {
  const own = new Set(ids)
  const taken = [...frameMembers(frame, positions)].filter(([id]) => !own.has(id)).map(([, p]) => p)
  const x0 = frame.w >= NODE_W + 2 * GRID ? frame.x + GRID : frame.x
  const cols = Math.max(1, Math.floor((frame.x + frame.w - x0 + GRID) / (NODE_W + GRID)))
  const rows = Math.floor((ANN_MAX - SLOT_TOP) / (NODE_H + GRID))
  const placed = new Map()
  let h = frame.h
  for (const id of ids) {
    let spot = { x: x0, y: frame.y + SLOT_TOP }
    for (let i = 0; i < rows * cols; i++) {
      const s = {
        x: x0 + (i % cols) * (NODE_W + GRID),
        y: frame.y + SLOT_TOP + Math.floor(i / cols) * (NODE_H + GRID),
      }
      if (overlapsAny(s, taken)) continue
      spot = s
      break
    }
    placed.set(id, spot)
    taken.push(spot)
    h = Math.max(h, spot.y + NODE_H + GRID - frame.y)
  }
  return { placed, h: Math.min(h, ANN_MAX) }
}

/** Notu / çerçeveyi taşı (ızgaraya yaslı). */
export function movedAnn(start, startScreen, nowScreen, k) {
  const kk = fin(k) && k > 0 ? k : 1
  return {
    x: snap(start.x + (nowScreen.x - startScreen.x) / kk),
    y: snap(start.y + (nowScreen.y - startScreen.y) / kk),
  }
}

/** Yeni not / çerçeve: tıklanan dünya noktası sol-üst köşe olur. */
export function newAnnotation(kind, world, text = '') {
  const size = ANN_DEFAULT[kind] || ANN_DEFAULT.note
  return { kind, x: snap(world.x), y: snap(world.y), w: size.w, h: size.h, text, color: '' }
}

// --- Geçmiş (geri al / yinele) -----------------------------------------------------------------

export const emptyHistory = () => ({ past: [], future: [] })

/**
 * Yeni adım: geleceği siler, en çok `limit` adım tutar. Aynı `merge` anahtarlı taşıma adımı
 * MERGE_MS içinde gelirse öncekiyle birleşir (ilk "önce", son "sonra").
 */
export function pushStep(h, step, limit = HISTORY_LIMIT, now = Date.now()) {
  const last = h.past[h.past.length - 1]
  if (step.merge && last && last.merge === step.merge && now - (last.at || 0) < MERGE_MS) {
    const merged = { ...last, after: step.after, at: now }
    return { past: [...h.past.slice(0, -1), merged], future: [] }
  }
  return { past: [...h.past, { ...step, at: now }].slice(-limit), future: [] }
}

/** Geri alınacak adımı yığından alır (adım çalıştırılınca `settle` ile yerine konur). */
export function takeUndo(h) {
  if (!h.past.length) return null
  return {
    step: h.past[h.past.length - 1],
    history: { past: h.past.slice(0, -1), future: h.future },
  }
}

export function takeRedo(h) {
  if (!h.future.length) return null
  return { step: h.future[0], history: { past: h.past, future: h.future.slice(1) } }
}

/**
 * Adım çalıştıktan sonra: başarılıysa karşı yığına geçer; sunucu reddettiyse geldiği yığına geri
 * döner (ekran zaten geri alınmıştır).
 */
export function settle(h, step, dir, ok) {
  const toPast = dir === 'undo' ? !ok : ok
  const s = { ...step, merge: null }
  return toPast
    ? { past: [...h.past, s].slice(-HISTORY_LIMIT), future: h.future }
    : { past: h.past, future: [s, ...h.future] }
}

// --- Dışa aktarma ------------------------------------------------------------------------------

/** Dosya adına uygun sade metin (Türkçe harfler ASCII'ye). */
export function slugify(s) {
  const map = {
    ç: 'c',
    ğ: 'g',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    ş: 's',
    ü: 'u',
    Ç: 'c',
    Ğ: 'g',
    Ö: 'o',
    Ş: 's',
    Ü: 'u',
  }
  return (
    String(s || '')
      .replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => map[c])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'proje'
  )
}

/** `<proje>-belge-haritasi-<yyyy-mm-dd>` */
export function exportFileName(project, date = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${p2(date.getMonth() + 1)}-${p2(date.getDate())}`
  return `${slugify(project)}-belge-haritasi-${day}`
}

/** Izgara adımı (dışarıdan da kullanılır). */
export const STEP = GRID
