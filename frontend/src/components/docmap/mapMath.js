// ============================================================================
//  mapMath.js — Belge haritası arayüzünün saf yardımcıları (React/DOM yok; jsdom'da düzen
//  olmadığından işaretçi hesapları buradan geçer ve ayrı sınanır). Motor: ./engine.
// ============================================================================
import {
  boundsOf,
  GRID,
  MAX_ZOOM,
  NODE_H,
  NODE_W,
  fitView,
  isStructuralKind,
  neighbours,
  screenToWorld,
  snap,
  wouldCycle,
} from './engine/index.js'
import { formatPercent } from '../../utils/percent.js'
import { bowPath, cubicAt } from './engine/geometry.js'

import { LINK_KINDS as KINDS } from '../../utils/documentRelations.js'
export { KINDS }

const narrativePurposes = ['structured', 'text', 'design', 'analysis', 'cloud']

// Match the creation guard in documentLinkRules.js. Counts, names and a
// single purpose label cannot establish that the opposite kind is excluded.
function onlyItemKind(doc, purpose, kind, other) {
  const kinds = doc?.contentKinds
  return (
    !doc?.cloudUrl &&
    (doc?.authoringPurpose == null || doc.authoringPurpose === purpose) &&
    Array.isArray(kinds) &&
    kinds.includes(kind) &&
    !kinds.includes(other)
  )
}

export function reversedVerification(from, to) {
  return (
    onlyItemKind(from, 'requirement', 'requirement', 'testItem') &&
    onlyItemKind(to, 'test', 'testItem', 'requirement')
  )
}

// Older document types only specify which kinds of nodes can be inserted.
// A zero count alone tells us nothing about a document's purpose.
export function mapPurpose(doc) {
  if (doc.cloudUrl) return 'cloud'
  const purpose = doc.authoringPurpose
  if (purpose === 'requirement' || purpose === 'test' || narrativePurposes.includes(purpose))
    return purpose
  const kinds = Array.isArray(doc.contentKinds) ? doc.contentKinds : []
  const req = kinds.includes('requirement')
  const test = kinds.includes('testItem')
  if (req !== test) return req ? 'requirement' : 'test'
  if (doc.commentOnly) return 'text'
  if (!req && kinds.includes('text')) return 'prose'
  return 'other'
}

export function mapCaption(doc, t) {
  const purpose = mapPurpose(doc)
  if (purpose === 'text' && doc.officeFormat === 'xlsx') {
    const type = t('spec.new.content.text') + ' · Excel'
    return { purpose, type, count: '', label: type }
  }
  const hasItems = purpose === 'requirement' || purpose === 'test' || purpose === 'other'
  const type =
    purpose === 'other' || purpose === 'prose'
      ? doc.typeName && doc.typeName !== doc.title
        ? doc.typeName
        : t('dmap.node.' + purpose)
      : t('spec.new.content.' + purpose)
  const count = hasItems && doc.itemCount > 0 ? t('dmap.node.items', { n: doc.itemCount }) : ''
  return { purpose, type, count, label: [type, count].filter(Boolean).join(' · ') }
}
/** Konum kaydı bekleme süresi (ms): sürükleme/ok tuşu dizisi tek istekte toplanır. */
export const SAVE_DEBOUNCE_MS = 600
/** Sürükleme eşiği (ekran px): altı tıklamadır. */
export const DRAG_THRESHOLD = 4
/** Parmak basılıyken titrer: dokunmada eşik daha geniştir. */
export const TOUCH_DRAG_THRESHOLD = 10

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

/** İşaretçi olayının tuval öğesine göre ekran noktası. */
export function localPoint(evt, rect) {
  const r = rect || { left: 0, top: 0 }
  return {
    x: (Number(evt?.clientX) || 0) - (r.left || 0),
    y: (Number(evt?.clientY) || 0) - (r.top || 0),
  }
}

/** Fare tekerleği -> yakınlaştırma çarpanı (satır/sayfa kipleri piksele çevrilir). */
export function wheelFactor(deltaY, deltaMode = 0) {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1
  const dy = (Number(deltaY) || 0) * unit
  return Math.min(2, Math.max(0.5, Math.exp(-dy * 0.0015)))
}

/** Ctrl / ⌘ + tekerlek (dokunmatik yüzeyde iki parmak kıstırma da ctrlKey gönderir) yakınlaştırır. */
export const isZoomWheel = (e) => Boolean(e?.ctrlKey || e?.metaKey)

/** Sürüklerken haritayı kaydıran kenar şeridi (px) ve en yüksek hız (px / 16 ms). */
export const EDGE_PAN = 36
const EDGE_SPEED = 14

/**
 * Sürüklenen işaretçi kenar şeridindeyse haritanın kayacağı miktar. Yalnız başladığı noktadan o
 * kenara doğru gidildiyse kayar (kenarda duran kartı tutmak haritayı oynatmaz).
 */
export function edgePan(start, pt, vp) {
  const axis = (from, at, size) => {
    const low = EDGE_PAN - at
    const high = at - (size - EDGE_PAN)
    if (low > 0 && at < from) return -Math.min(1, low / EDGE_PAN) * EDGE_SPEED
    if (high > 0 && at > from) return Math.min(1, high / EDGE_PAN) * EDGE_SPEED
    return 0
  }
  return { x: axis(start.x, pt.x, vp.w), y: axis(start.y, pt.y, vp.h) }
}

/**
 * Düz tekerlek / dokunmatik yüzey -> görünüm kaydırması (ekran px; iki eksen). Shift + dikey tekerlek
 * yatay kaydırır (yalnız dikey teker olan farelerde).
 */
export function wheelPan(e) {
  const unit = e?.deltaMode === 1 ? 16 : e?.deltaMode === 2 ? 400 : 1
  let dx = (Number(e?.deltaX) || 0) * unit
  let dy = (Number(e?.deltaY) || 0) * unit
  if (e?.shiftKey && !dx) {
    dx = dy
    dy = 0
  }
  return { x: -dx, y: -dy }
}

/** Sürüklenen düğümün yeni (ızgaraya yaslı) konumu. */
export function dragPosition(startPos, startScreen, nowScreen, k) {
  const kk = finite(k) && k > 0 ? k : 1
  return {
    x: snap(startPos.x + (nowScreen.x - startScreen.x) / kk),
    y: snap(startPos.y + (nowScreen.y - startScreen.y) / kk),
  }
}

/** Ekran noktası eşikten uzaklaştı mı (tıklama / sürükleme ayrımı). */
export function pastThreshold(a, b, threshold = DRAG_THRESHOLD) {
  return Math.hypot(b.x - a.x, b.y - a.y) >= threshold
}

const ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
export const isArrowKey = (key) => Object.prototype.hasOwnProperty.call(ARROWS, key)

/** Ok tuşu bir ızgara adımı (Shift: 4) taşır; ok değilse null. */
export function moveByKey(pos, key, shift = false) {
  const d = ARROWS[key]
  if (!d) return null
  const step = GRID * (shift ? 4 : 1)
  return { x: snap((pos?.x || 0) + d[0] * step), y: snap((pos?.y || 0) + d[1] * step) }
}

/**
 * Klavye sırası: yukarıdan aşağıya satırlar (yarım düğüm yüksekliği kadar fark aynı satır sayılır),
 * satır içinde soldan sağa; eşitlikte kod.
 */
export function focusOrder(documents, positions) {
  const rows = (documents || []).map((d) => {
    const p = positions?.get?.(d.id) || { x: 0, y: 0 }
    return { id: d.id, code: String(d.code || ''), x: p.x, y: p.y }
  })
  const band = NODE_H / 2
  rows.sort(
    (a, b) =>
      Math.floor(a.y / band) - Math.floor(b.y / band) ||
      a.x - b.x ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
  )
  return rows.map((r) => r.id)
}

/**
 * from -> to için hangi bağ türleri kurulabilir. Her tür için engel nedeni ya da null:
 * 'self' | 'duplicate' | 'cycle'. `except`: düzenlenen bağın id'si (döngü denetiminden çıkar).
 * @returns {{kinds: Record<string,string|null>, valid: boolean, reason: string|null}}
 */
export function linkOptions(links, fromId, toId, except = null) {
  const kinds = {}
  const list = (links || []).filter((l) => l.id !== except)
  for (const kind of KINDS) {
    if (fromId === toId) kinds[kind] = 'self'
    else if (
      list.some((l) => l.fromDocumentId === fromId && l.toDocumentId === toId && l.kind === kind)
    )
      kinds[kind] = 'duplicate'
    else if (wouldCycle(list, fromId, toId, kind)) kinds[kind] = 'cycle'
    else kinds[kind] = null
  }
  const open = KINDS.filter((k) => !kinds[k])
  // Tümü kapalıysa en anlamlı neden: kendine > döngü > zaten var.
  const reasons = KINDS.map((k) => kinds[k])
  const reason = open.length
    ? null
    : reasons.includes('self')
      ? 'self'
      : reasons.includes('cycle')
        ? 'cycle'
        : 'duplicate'
  return { kinds, valid: open.length > 0, reason }
}

const anyDocument = () => true

// Bir yönde tüm türler doluysa ya da kişi o yönün kaynağı olamıyorsa ters yönde bağ kurulabilir.
export function dropOptions(links, from, to, canBeSource = anyDocument) {
  const options = canBeSource(from) ? linkOptions(links, from, to) : null
  if (options?.valid) return options
  const reverse = canBeSource(to) ? linkOptions(links, to, from) : null
  if (reverse?.valid) return { ...reverse, reverseOnly: true }
  return options || reverse || { kinds: {}, valid: false, reason: 'owner' }
}

// Only the preview needs a yes/no result. If any non-structural kind is free,
// it cannot close a cycle. The actual drop still checks the latest graph.
const nonStructural = new Set(KINDS.filter((kind) => !isStructuralKind(kind)))
const availableTarget = Object.freeze({ valid: true })
export function linkTargets(links, from, order, canBeSource = anyDocument) {
  const occupied = new Map()
  for (const link of links) {
    if (link.fromDocumentId !== from || !nonStructural.has(link.kind)) continue
    const to = link.toDocumentId
    if (!occupied.has(to)) occupied.set(to, new Set())
    occupied.get(to).add(link.kind)
  }
  const targets = new Map()
  const forward = canBeSource(from)
  for (const id of order) {
    if (id === from) continue
    const free = forward && (occupied.get(id)?.size ?? 0) < nonStructural.size
    targets.set(id, free ? availableTarget : dropOptions(links, from, id, canBeSource))
  }
  return targets
}

/** Seçili düğümün komşuları: { ids:Set (kendisi dahil), linkIds:Set } ya da null. */
export function focusSet(selectedId, links) {
  if (!selectedId) return null
  const n = neighbours(selectedId, links)
  return { ids: new Set([selectedId, ...n.upstream, ...n.downstream]), linkIds: n.linkIds }
}

/** Üst dokümanın sayısı: kaç maddesi karşılandı (ya da doğrulandı). */
function upperStatus(link) {
  const { covered, total } = link.coverage
  const name = link.kind === 'verifies' ? 'tested' : 'covered'
  return covered >= total
    ? { key: `dmap.status.${name}All`, short: `dmap.short.${name}All`, tone: 'ok' }
    : {
        key: `dmap.status.${name}`,
        short: `dmap.short.${name}`,
        params: { covered, total },
        tone: 'info',
      }
}

/**
 * Bloğun TEK durum satırı (öncelik sırasıyla): şüpheli bağ > bu dokümanın karşılanan ya da
 * doğrulanan maddeleri (gelen bağlardan kapsamı en düşük olan) > bu dokümanın karşıladığı ya da
 * doğruladığı maddeler (giden bağlardan en düşük olan) > madde yok > bağ yok > bağlantısı var.
 * Çağıran bu bilginin başına dokümanın onay durumunu yazar (DocumentMap.jsx `statuses`). Kartta `short`
 * yazar, ipucunda `key` cümlesi okunur.
 * @returns {{key:string|null, short?:string, params?:object, tone:'warn'|'info'|'muted'|'ok'}}
 */
export function statusLine(doc, links, byId) {
  const mine = (links || []).filter((l) => l.fromDocumentId === doc.id || l.toDocumentId === doc.id)
  const suspect = mine.reduce((s, l) => s + (Number(l.suspect) || 0), 0)
  if (suspect > 0)
    return {
      key: 'dmap.status.suspect',
      short: 'dmap.shortSuspect',
      params: { n: suspect },
      tone: 'warn',
    }
  const purpose = mapPurpose(doc)
  if (purpose === 'prose' || narrativePurposes.includes(purpose)) {
    return mine.length
      ? { key: 'dmap.status.references', params: { n: mine.length }, tone: 'muted' }
      : { key: null, tone: 'muted' }
  }
  let upper = null
  let lower = null
  for (const l of mine) {
    // Maddesi olmayan üst dokümanda oran yoktur (percent null gelir).
    if (!isStructuralKind(l.kind) || l.coverage?.percent == null || !l.coverage.total) continue
    if (l.toDocumentId === doc.id) {
      if (!upper || l.coverage.percent < upper.coverage.percent) upper = l
    } else if (!lower || l.coverage.percent < lower.coverage.percent) lower = l
  }
  if (upper) return upperStatus(upper)
  if (lower) {
    const to = byId?.get?.(lower.toDocumentId)
    const name = lower.kind === 'verifies' ? 'checks' : 'serves'
    return {
      key: `dmap.status.${name}`,
      short: `dmap.short.${name}`,
      params: { n: lower.coverage.covered, doc: to?.shortCode || to?.code || '' },
      tone: 'info',
    }
  }
  if (!doc.itemCount) return { key: 'dmap.status.noItems', tone: 'muted' }
  if (mine.length === 0) return { key: 'dmap.status.noLinks', tone: 'muted' }
  return { key: 'dmap.status.ok', tone: 'ok' }
}

/** Kapsam yüzdesi -> çizgi kalınlığı (dünya birimi). Kapsam yoksa ince. */
export function strokeWidthFor(coverage) {
  const p = coverage && finite(coverage.percent) ? coverage.percent : null
  if (p == null) return 1.5
  return Math.round((1.5 + Math.min(100, Math.max(0, p)) / 100) * 100) / 100
}

// --- Bağlantı etiketi ---------------------------------------------------------------------------
/** Etiketin yüksekliği ve karta en yakın durduğu yer (dünya birimi; açılış ölçeğinde 8 pikselden çok). */
export const LABEL_H = 22
export const LABEL_GAP = 12
const LABEL_APART = 6
/** İki kart arasında ortada durmak yeter: bundan geniş boşluk yer değiştirmeye değmez. */
const LABEL_EASE = 36
const LABEL_STEPS = 20
const LABEL_NUDGE = [0, 5, -5, 10, -10]

/** Etiketin yaklaşık genişliği (SVG metin ölçümü olmadan). */
export const pillWidth = (text, marked = false) =>
  24 + textWidth(String(text)) + (marked ? MARK_ROOM : 0)
/** Şüpheli bağın etiketinde yazıdan önceki noktanın yeri: 8 piksellik nokta ve 6 piksel ara. */
export const MARK_ROOM = 14

// Etiketin yazısı tarayıcıda ölçülür: her etiketin iki yanında aynı boşluk kalır. Rakamlar eşit
// enlidir (tabular-nums), ölçerken hepsi sıfır sayılır. Tuval yoksa harf sayısından kestirilir.
const widths = new Map()
let pen
function textWidth(text) {
  const key = text.replace(/\d/g, '0')
  if (widths.has(key)) return widths.get(key)
  pen ??= typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1).getContext('2d') : false
  if (!pen) return key.length * 7.5 - 10
  const font = `600 13px ${getComputedStyle(document.body).fontFamily}`
  pen.font = font
  const width = Math.ceil(pen.measureText(key).width)
  // Yazı tipi gelmeden alınan ölçü saklanmaz.
  if (document.fonts.check(font, key)) widths.set(key, width)
  return width
}

/** Etiketin yazısı: ilişki adı ve kapsam. `percent` dar yere sığan kısa hâlidir. */
export function linkLabel(link, kindLabel = '', lang = 'tr') {
  const value = finite(link?.coverage?.percent) ? link.coverage.percent : null
  const name = [...kindLabel].length > 18 ? [...kindLabel].slice(0, 17).join('') + '…' : kindLabel
  const percent = value == null ? '' : formatPercent(value, lang)
  return { value, name, percent, text: [name, percent].filter(Boolean).join(' · ') }
}

/** Çizginin `t` payındaki nokta; `nudge` onu çizgiye dik yönde kaydırır. */
export function labelPoint(ep, t = 0.5, nudge = 0) {
  const { from, c1, c2, to } = ep
  const p = cubicAt(from, c1, c2, to, t)
  if (!nudge) return p
  const u = 1 - t
  const slope = (axis) =>
    u * u * (c1[axis] - from[axis]) +
    2 * u * t * (c2[axis] - c1[axis]) +
    t * t * (to[axis] - c2[axis])
  const dx = slope('x')
  const dy = slope('y')
  const length = Math.hypot(dx, dy) || 1
  return { x: p.x - (dy / length) * nudge, y: p.y + (dx / length) * nudge }
}

/** İki kutunun arası; üst üste biniyorlarsa eksi. */
function gapBetween(a, b) {
  const dx = Math.max(a.x - b.x - b.w, b.x - a.x - a.w)
  const dy = Math.max(a.y - b.y - b.h, b.y - a.y - a.h)
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy)
}
const roomAround = (box, boxes) =>
  boxes.reduce((least, other) => Math.min(least, gapBetween(box, other)), Infinity)

/**
 * Bağlantı etiketlerinin yeri. Çizginin ortası boşsa etiket oradadır. Orada bir karta ya da başka bir
 * etikete değecekse aynı çizgi üzerinde ortaya en yakın ferah yere kayar; ad sığmıyorsa yüzde kalır.
 * Kartlar dururken hesaplanır, sürüklerken `labelPoint` aynı payı yeni çizgiye taşır.
 * @param {{id:string, ep:object, w:number, short?:number, left?:number}[]} items `w` etiketin eni,
 *   `short` yalnız yüzdenin eni, `left` solundaki uyarı işaretinin yeri
 * @param {{x:number,y:number,w:number,h:number}[]} cards
 * @returns {Map<string, {x:number,y:number,t:number,nudge:number,w:number,short:boolean,ep:object}>}
 */
export function placeLabels(items, cards) {
  const out = new Map()
  const taken = []
  const boxAt = ({ left = 0 }, p, w) => ({
    x: p.x - w / 2 - left,
    y: p.y - LABEL_H / 2,
    w: w + left,
    h: LABEL_H,
  })
  const put = (item, spot, box) => {
    taken.push(box)
    out.set(item.id, { nudge: 0, short: false, w: item.w, ...spot, ep: item.ep })
  }
  const moved = items.filter((item) => {
    const box = boxAt(item, item.ep.mid, item.w)
    if (roomAround(box, cards) < LABEL_GAP || roomAround(box, taken) < LABEL_APART) return true
    put(item, { ...item.ep.mid, t: 0.5 }, box)
    return false
  })
  for (const item of moved) {
    const { from, c1, c2, to } = item.ep
    const reach = item.w + LABEL_EASE
    const hull = (axis) => {
      const all = [from[axis], c1[axis], c2[axis], to[axis]]
      return [Math.min(...all) - reach, Math.max(...all) + reach]
    }
    const [x0, x1] = hull('x')
    const [y0, y1] = hull('y')
    const inHull = (r) => r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0
    const nearCards = cards.filter(inHull)
    const nearLabels = taken.filter(inHull)
    let best = null
    const consider = (t, nudge, w) => {
      const p = labelPoint(item.ep, t, nudge)
      const box = boxAt(item, p, w)
      const card = roomAround(box, nearCards)
      const cost =
        (w < item.w ? 30 : 0) +
        100 * Math.abs(t - 0.5) +
        Math.abs(nudge) +
        10 * Math.max(0, LABEL_GAP - card) +
        6 * Math.max(0, LABEL_APART - roomAround(box, nearLabels)) -
        Math.min(card, LABEL_EASE)
      if (!best || cost < best.cost)
        best = { cost, box, spot: { ...p, t, nudge, w, short: w < item.w } }
    }
    for (const w of item.short ? [item.w, item.short] : [item.w])
      for (let i = 0; i <= LABEL_STEPS * 2; i++) {
        // Ortadan iki uca doğru: 0,5 · 0,52 · 0,48 … 0,9 · 0,1.
        const away = (Math.ceil(i / 2) * 0.4) / LABEL_STEPS
        // Daha uzaktaki hiçbir yer eldekinden iyi olamaz.
        if (best && (w < item.w ? 30 : 0) + 100 * away - LABEL_EASE >= best.cost) break
        for (const nudge of LABEL_NUDGE) consider(0.5 + (i % 2 ? away : -away), nudge, w)
      }
    // Bulunan yerin çevresinde ince ayar: etiket boşluğun tam ortasına oturur.
    const { t, nudge, w } = best.spot
    for (let step = -9; step <= 9; step++) consider(t + step * 0.002, nudge, w)
    put(item, best.spot, best.box)
  }
  return out
}

// --- Yandan dolanan bağlar ----------------------------------------------------------------------
const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const BOW_LEAST = 72
const BOW_STEPS = [0, 24, 56, 104, 168, 248]
/** Aynı yandan dolanan iki çizgi birbirine bundan çok yaklaşmaz. */
const BOW_APART = 16
const BOW_POINTS = 32

/** Yolun noktaları, etiketinin kutusu ve kapladığı alan. */
function traceBow(ep, w) {
  const line = Array.from({ length: BOW_POINTS + 1 }, (_, i) =>
    cubicAt(ep.from, ep.c1, ep.c2, ep.to, i / BOW_POINTS),
  )
  const label = { x: ep.mid.x - w / 2, y: ep.mid.y - LABEL_H / 2, w, h: LABEL_H }
  const xs = [...line.map((p) => p.x), label.x, label.x + label.w]
  const ys = [...line.map((p) => p.y), label.y, label.y + label.h]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { line, label, area: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } }
}

function toSegment(p, a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

function bowsTouch(a, b) {
  if (gapBetween(a.area, b.area) > BOW_APART) return false
  if (gapBetween(a.label, b.label) < LABEL_APART) return true
  const crosses =
    ({ x, y, w, h }) =>
    (p) =>
      p.x > x - 4 && p.x < x + w + 4 && p.y > y - 4 && p.y < y + h + 4
  if (a.line.some(crosses(b.label)) || b.line.some(crosses(a.label))) return true
  // Uçlar aynı karta giriyor olabilir; yalnız yolun ortasına bakılır.
  return a.line
    .slice(BOW_POINTS * 0.2, BOW_POINTS * 0.8)
    .some((p) => b.line.some((q, i) => i && toSegment(p, b.line[i - 1], q) < BOW_APART))
}

/**
 * Araya kart girdiği için yandan dolanan bağlar üst üste binmez: kısa olandan başlayarak iki yana
 * dağılır, aynı yanda kalan öbürünün dışından geçer. Etiketi yanındaki kartlara değmeyecek kadar açılır.
 * @param {{id:string, ep:object, from:object, to:object, lane?:number, w?:number}[]} items `ep` bağın
 *   edgePath sonucu, `from`/`to` uçlarının dikdörtgenleri, `w` etiketin eni
 * @param {{x:number,y:number,w:number,h:number}[]} cards
 * @returns {Map<string, {side:string, off:number, lane:number}>} bowPath seçenekleri
 */
export function spreadBows(items, cards) {
  const out = new Map()
  const placed = []
  const span = ({ ep }) => Math.hypot(ep.to.x - ep.from.x, ep.to.y - ep.from.y)
  const bows = items.filter((item) => item.ep.fromPort === item.ep.toPort && span(item) >= GRID)
  for (const { id, ep, from, to, lane = 0, w = 0 } of bows.sort((a, b) => span(a) - span(b))) {
    const home = ep.fromPort
    const half = (home === 'left' || home === 'right' ? w : LABEL_H) / 2
    const least = Math.max(BOW_LEAST, Math.ceil((half + LABEL_GAP) / 0.75 / 8) * 8)
    const offs = [...BOW_STEPS.map((step) => least + step), BOW_LEAST]
    const ends = [from, to].map(({ x, y }) => `${x},${y}`).sort()
    let best = null
    for (const side of [home, OPPOSITE[home]])
      for (const off of offs) {
        const reach = off + (side === home ? 0 : 4)
        if (best && reach >= best.cost) continue
        // Aynı iki kartın aynı yandaki ikinci bağı kenarda da ayrı durur.
        const twin = placed.some((p) => p.side === side && p.ends === ends.join())
        const bow = { side, off, lane: twin ? lane * 2 : 0 }
        const route = bowPath(from, to, cards, bow)
        if (!route) continue
        const trace = traceBow(route, w)
        // Etiketin rahat sığdığı açıklık yeğlenir: iki yandaki yaylar eşit açılır.
        const cost =
          reach +
          (off < least ? 40 : 0) +
          (w && roomAround(trace.label, [...cards, from, to]) < LABEL_GAP ? 60 : 0) +
          (placed.some((p) => bowsTouch(trace, p)) ? 400 : 0)
        if (!best || cost < best.cost) best = { cost, bow, trace }
      }
    if (!best) continue
    out.set(id, best.bow)
    placed.push({ ...best.trace, side: best.bow.side, ends: ends.join() })
  }
  return out
}

/** Nokta ızgarası deseni: aralık yakınlaştırmayla ölçeklenir; çok uzakta soluklaşır. */
export function gridPattern(view) {
  const k = finite(view?.k) ? view.k : 1
  const size = GRID * 2 * k
  return {
    size,
    x: ((view?.x || 0) % size) + 0,
    y: ((view?.y || 0) % size) + 0,
    opacity: Math.min(1, Math.max(0.25, k)),
  }
}

/** Mini harita çerçevesi: dünya kutusunu w×h içine sığdırır. */
export function minimapFrame(bounds, w, h, pad = 8) {
  if (!bounds) return { scale: 1, ox: 0, oy: 0, bounds: null }
  const bw = Math.max(1, bounds.w)
  const bh = Math.max(1, bounds.h)
  const scale = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh)
  const ox = pad + (w - 2 * pad - bw * scale) / 2 - bounds.x * scale
  const oy = pad + (h - 2 * pad - bh * scale) / 2 - bounds.y * scale
  return { scale, ox, oy, bounds }
}

/**
 * Yüzen araç çubuğunun tuvalde kapladığı üst şerit (ekran px): `top-3` (12) + kenarlık (2) +
 * iç boşluk (2×4) + düğme (32). Sığdırma bu şeridin ALTINA yerleştirir.
 */
export const TOOLBAR_BAND = 54
/** Mini haritanın dış ölçüsü; Ürün Ağacı da aynısını kullanır. */
export const MINIMAP_W = 176
export const MINIMAP_H = 108
/** Mini haritanın sağ alt köşede kapladığı alan (ekran px), 12 kenar boşluğuyla. */
export const MINIMAP_BOX = { w: MINIMAP_W + 12, h: MINIMAP_H + 12 }
/** Dar kadran, yüzde ve sığdırma düğmesi, kenar payı dahil. */
export const ZOOM_BOX = { w: 72, h: 234 }
/** Küçük haritanın yanında 44 px kadran ve 8 px aralık. */
export const CORNER_BOX = { w: MINIMAP_BOX.w + 52, h: MINIMAP_BOX.h + 46 }

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/**
 * Yüzen öğeleri hesaba katan "sığdır": içerik üstte araç çubuğu şeridinin altına (arada `pad`)
 * yerleşir; mini harita gösteriliyorsa içerik onunla çakışmaz — önce yalnız üst şerit ayrılır,
 * içerik mini haritaya değiyorsa alt şerit ya da sağ şerit ayrılır (daha büyük ölçek veren seçilir).
 * @param {{x:number,y:number,w:number,h:number}|null} bounds dünya kutusu
 * @param {{w:number,h:number}} viewport tuval ölçüsü
 * @param {{top?:number, minimap?:{w:number,h:number}|null, pad?:number}} [opts]
 * @returns {{x:number,y:number,k:number}}
 */
export function fitViewSafe(bounds, viewport, opts = {}) {
  const vw = Number(viewport?.w ?? viewport?.width) || 0
  const vh = Number(viewport?.h ?? viewport?.height) || 0
  const top = Math.max(0, Number(opts.top ?? TOOLBAR_BAND) || 0)
  const pad = Math.max(0, Number(opts.pad ?? 32) || 0)
  const mm = opts.minimap || null
  const within = ({ t = 0, r = 0, b = 0 }) => {
    // Ayrılan şerit tuvali yutacaksa (çok küçük tuval) o şerit yok sayılır.
    const tt = vh - t - b > 2 * pad + 40 ? t : 0
    const bb = vh - tt - b > 2 * pad + 40 ? b : 0
    const rr = vw - r > 2 * pad + 40 ? r : 0
    const v = fitView(bounds, { w: vw - rr, h: vh - tt - bb }, pad, opts.minZoom)
    return { x: v.x, y: v.y + tt, k: v.k }
  }
  const plain = within({ t: top })
  if (!mm || !bounds) return plain
  const screen = (v) => ({
    x: bounds.x * v.k + v.x,
    y: bounds.y * v.k + v.y,
    w: Math.max(1, bounds.w) * v.k,
    h: Math.max(1, bounds.h) * v.k,
  })
  const box = { x: vw - mm.w, y: vh - mm.h, w: mm.w, h: mm.h }
  if (!rectsOverlap(screen(plain), box)) return plain
  const below = within({ t: top, b: mm.h })
  const beside = within({ t: top, r: mm.w })
  return beside.k > below.k ? beside : below
}

/** Kartların üstünde duran kısa yazının yeri: kart örtmeyen ilk aday, yoksa en az örteni. */
export function leastCovering(spots, cards) {
  let best = null
  for (const spot of spots) {
    const cover = cards.reduce((sum, c) => {
      const w = Math.min(spot.x + spot.w, c.x + c.w) - Math.max(spot.x, c.x)
      const h = Math.min(spot.y + spot.h, c.y + c.h) - Math.max(spot.y, c.y)
      return w > 0 && h > 0 ? sum + w * h : sum
    }, 0)
    if (!best || cover < best.cover) best = { cover, spot }
    if (!cover) break
  }
  return best?.spot || null
}

/** Bu ölçeğin altında 13 piksellik kart yazısı ekranda 10,5 pikselin altına iner. */
export const READABLE_ZOOM = 10.5 / 13
/** Kartların çevresinde kalan boşluk (ekran px). Üst ve alt dardır ki yazı büyük kalsın. */
const FIT_X = 24
const FIT_Y = 12
/** Etiketin tuval kenarına en yakın durduğu yer. */
const LABEL_EDGE = 8
// Kapalı alt kapsül ile altındaki ve üstündeki 12 piksel boşluk.
const FLOOR_BAND = 60
/** Kapsülün üst kenarından görünen alanın altına. */
const FLOOR_TOP = 48
/** Son kart kapsülün altında kalıyorsa inilebilen ölçek: kart yazısı ekranda 11 piksel kalır. */
export const CAPSULE_ZOOM = 11 / 13

/**
 * Kartların yanından taşan etiketleri de gösterir: harita önce `smallest` ölçeğine kadar küçülür, sonra
 * kart kenardan çıkmayacak kadar yana kayar.
 */
function showLabels(view, bounds, labels, width, smallest = READABLE_ZOOM) {
  if (!labels || !bounds) return view
  const least = (width - 2 * LABEL_EDGE) / unionBox(bounds, labels).w
  const k = Math.min(view.k, Math.max(least, smallest))
  const middle = (axis, size) => (bounds[axis] + bounds[size] / 2) * (view.k - k) + view[axis]
  const at = { x: middle('x', 'w'), y: middle('y', 'h'), k }
  const end = (box) => (box.x + box.w) * k + at.x
  const start = (box) => box.x * k + at.x
  // İki yandaki etiketler birlikte sığmıyorsa pay iki kenara eşit bölünür.
  const even = { ...at, x: (width - labels.w * k) / 2 - labels.x * k }
  if (
    labels.w * k > width - 2 * LABEL_EDGE &&
    bounds.x * k + even.x >= LABEL_EDGE &&
    (bounds.x + bounds.w) * k + even.x <= width - LABEL_EDGE
  )
    return even
  const over = Math.min(end(labels) - (width - LABEL_EDGE), start(bounds) - LABEL_EDGE)
  if (over > 0) return { ...at, x: at.x - over }
  const under = Math.min(LABEL_EDGE - start(labels), width - LABEL_EDGE - end(bounds))
  return under > 0 ? { ...at, x: at.x + under } : at
}

/**
 * "Tümünü Göster" ve açılış: bütün kartlar görünür.
 * @param {{x:number,y:number,w:number,h:number}|null} bounds kartların, çerçevelerin ve notların kutusu
 * @param {{w:number,h:number}} viewport tuval ölçüsü
 * @param {object} [opts]
 * @param {number} [opts.top] yüzen araç çubuğu şeridi
 * @param {number} [opts.start] ilk kartın üstünde kalan boşluk; kutusu çizilmeyen tuvalde (cam düzen) 0
 * @param {{w:number,h:number}|null} [opts.corner] sağ alttaki yakınlaştırma ve mini harita
 * @param {number} [opts.spill] tuvalin altında kartların görünmeye devam ettiği şerit (cam düzen)
 * @param {number} [opts.floor] o şeridin solunda yüzen satırın bittiği yer; kart ona değecekse şerit
 *   kullanılmaz
 * @param {{x:number,y:number,w:number,h:number}|null} [opts.labels] etiketlerin kutusu
 */
export function fitCards(
  bounds,
  viewport,
  { top, start = FIT_Y, corner, spill = 0, floor = 0, labels } = {},
) {
  const within = (extra) => {
    const view = fitViewSafe(
      bounds,
      { w: viewport.w - 2 * FIT_X, h: viewport.h + extra - start - FIT_Y },
      { top, pad: 0, minimap: corner && { w: corner.w - FIT_X, h: corner.h + extra - FIT_Y } },
    )
    return { ...view, x: view.x + FIT_X, y: view.y + start }
  }
  let view = within(spill)
  if (!bounds) return view
  const bottom = (bounds.y + bounds.h) * view.k + view.y
  if (spill && bottom > viewport.h && bounds.x * view.k + view.x < floor + LABEL_EDGE)
    view = within(0)
  return liftView(
    showLabels(view, bounds, labels, viewport.w),
    bounds,
    viewport,
    top + start,
    floor,
  )
}

/** Mini haritadaki noktanın dünya karşılığı. */
export function minimapToWorld(frame, pt) {
  const s = frame.scale || 1
  return { x: (pt.x - frame.ox) / s, y: (pt.y - frame.oy) / s }
}

/** Dünya noktasını görünüm alanının ortasına getiren görünüm (k korunur). */
export function centerOn(view, world, viewport) {
  const k = view.k || 1
  return { x: (viewport.w || 0) / 2 - world.x * k, y: (viewport.h || 0) / 2 - world.y * k, k }
}

/** Görünüm alanının dünya kutusu. */
export function viewportWorld(view, viewport) {
  const a = screenToWorld(view, { x: 0, y: 0 })
  const k = view.k || 1
  return { x: a.x, y: a.y, w: (viewport.w || 0) / k, h: (viewport.h || 0) / k }
}

/** Bütünü okunur boyda sığmayan haritanın açılış ölçeği; kenarda yarım kart kalıyorsa büyür. */
export const OPENING_ZOOM = 0.85

/** Kişinin baktığı yer: tuvalin ortasındaki dünya noktası ve ölçek. */
export function viewPlace(view, viewport) {
  const p = screenToWorld(view, { x: viewport.w / 2, y: viewport.h / 2 })
  return { x: Math.round(p.x), y: Math.round(p.y), k: Math.round(view.k * 1000) / 1000 }
}

/**
 * `at` noktasının çevresinde kenarda en az yarım kart bırakan görünüm. Ölçek OPENING_ZOOM ile 1
 * arasında, kayma en çok bir kart boyudur; `keep` verilirse o kart bütün görünür.
 */
function tidyView(cards, at, area, keep, least = OPENING_ZOOM, most = 1) {
  const { w, h, top, start, floor, side = 0, band = FLOOR_BAND } = area
  const axes = {
    x: { size: NODE_W, start: FIT_X, end: w - FIT_X },
    y: { size: NODE_H, start: top + start, end: h - FIT_Y },
  }
  let best = null
  for (let k = least; k <= most + 1e-6; k = Math.round(k * 100 + 1) / 100) {
    // Kart kenarda yarım mı? Görünmeyen kart ve bütün görünen kart sayılmaz.
    const cut = (c, x, y) => {
      const left = c.x * k + x
      const up = c.y * k + y
      const right = left + NODE_W * k
      const down = up + NODE_H * k
      if (right <= 1 || left >= w - 1 || down <= top + 1 || up >= h - 1) return null
      return left < 0 || right > w || up < top || down > h
    }
    // Sol alttaki kapsülün altına düşen kart, kesik karttan da kötü okunur.
    const under = (c, x, y) => underCapsule(c, { x, y, k }, area, band)
    // Yan menünün altına yarım giren kart en kötü yerdir; bütünüyle altında kalan da camdan bulanık
    // görünür. Tuval menüden FIT_Y kadar sonra başlar.
    const behind = (c, x, y) => {
      const right = (c.x + NODE_W) * k + x
      const up = c.y * k + y
      if (c.x * k + x >= 0 || right <= -side || up >= h || up + NODE_H * k <= top) return 0
      return right > -FIT_Y ? 100 : 10
    }
    const places = (axis) => {
      const { size, start, end: last } = axes[axis]
      const end = axis === 'y' && floor ? h - band : last
      const all = cards.map((c) => c[axis])
      const low = end - (Math.max(...all) + size) * k
      const high = start - Math.min(...all) * k
      if (low >= high) return [(low + high) / 2]
      // Yanda menü varsa tuval bir sütunun başından başlar, taşan kart sağdan kesilir.
      if (side && axis === 'x') return [...new Set(all.map((v) => start - v * k))]
      const hold = (v) => Math.min(high, Math.max(low, v))
      const base = hold((start + end) / 2 - at[axis] * k)
      const near = all
        .flatMap((v) => [start - v * k, end - (v + size) * k, last - (v + size) * k])
        .map(hold)
        .filter((v) => Math.abs(v - base) <= size * k)
      return [...new Set([base, ...near])]
    }
    const [xs, ys] = [places('x'), places('y')]
    const near = side && xs.length > 1 ? w / 2 - at.x * k : xs[0]
    let own = { cost: Infinity, view: { x: xs[0], y: ys[0], k } }
    const consider = (x, y) => {
      if (keep && cut(keep, x, y) !== false) return
      const cost =
        cards.filter((c) => cut(c, x, y)).length +
        3 * (floor ? cards.filter((c) => under(c, x, y)).length : 0) +
        (side ? cards.reduce((sum, c) => sum + behind(c, x, y), 0) : 0) +
        10 * (k - OPENING_ZOOM) +
        (Math.abs(x - near) + Math.abs(y - ys[0])) / 1000
      if (cost < own.cost) own = { cost, view: { x, y, k } }
    }
    if (side) for (const x of xs) for (const y of ys) consider(x, y)
    else {
      for (const y of ys) consider(xs[0], y)
      for (const x of xs) consider(x, own.view.y)
    }
    if (own.cost < (best?.cost ?? Infinity)) best = own
  }
  return best?.view
}

/** Kart, sol alttaki kapsülün üst kenarını `band` ile verilen çizgiden aşağı geçiyor mu? */
function underCapsule(card, { x, y, k }, { h, floor }, band) {
  const left = card.x * k + x
  const up = card.y * k + y
  const beside = left >= floor + LABEL_EDGE || left + NODE_W * k <= 0
  return !beside && up < h && up + NODE_H * k > h - band
}

/**
 * Kapsül için yer açılır, harita bu yüzden küçülmez. Yalnız bir kart yine de kapsülün altında
 * kalıyorsa ölçek onu açıkta bırakan ilk değere, en çok CAPSULE_ZOOM'a iner.
 */
function roomyView(cards, at, area, keep) {
  const open = { ...area, side: 0 }
  const plain = tidyView(cards, at, { ...open, floor: 0 }, keep)
  if (!plain) return plain
  let room = (area.floor && tidyView(cards, at, open, keep, plain.k)) || plain
  // Yan menü yalnız yeri değiştirir, ölçeği değil.
  if (area.side) room = tidyView(cards, at, area, keep, room.k, room.k) || room
  if (!area.floor) return room
  const covered = (view) => cards.some((c) => underCapsule(c, view, area, FLOOR_TOP))
  if (!covered(room)) return room
  for (let k = room.k; k > CAPSULE_ZOOM;) {
    k = Math.max(CAPSULE_ZOOM, k - 0.01)
    const view = tidyView(cards, at, { ...area, band: FLOOR_TOP }, keep, k, k)
    if (view && !covered(view)) return view
  }
  return room
}

/** Son kart alt kapsüle değiyorsa harita, üstteki boşluk kadar yukarı kayar. */
function liftView(view, bounds, viewport, top, floor) {
  const over = (bounds.y + bounds.h) * view.k + view.y - viewport.h
  const slack = bounds.y * view.k + view.y - top
  const apart = bounds.x * view.k + view.x >= floor + LABEL_EDGE
  return !floor || apart || over <= 0
    ? view
    : { ...view, y: view.y - Math.min(over, Math.max(0, slack)) }
}

/**
 * Haritanın açılış görünümü. Bütünü okunur sığıyorsa sığdırılmış görünüm. Sığmıyorsa kişinin son
 * baktığı yer (`last`) aynen açılır; okunmayacak kadar uzaktan bakmışsa o yerin çevresi okunur boyda
 * gelir. O yer yoksa ya da orada kart kalmadıysa harita ilk karttan (`first`) başlar.
 * @param {{x:number,y:number,k:number}} fitted sığdırılmış görünüm
 * @param {{id:string,x:number,y:number}[]} cards
 * @param {{w:number,h:number}} viewport tuval ölçüsü; `start`, `spill`, `labels`: bkz. `fitCards`;
 *   `side` tuvalin solunda yan menünün kapladığı genişlik (cam düzen)
 */
export function openingView(
  fitted,
  cards,
  viewport,
  { last, first, top = TOOLBAR_BAND, start = FIT_Y, spill = 0, floor = 0, side = 0, labels } = {},
) {
  if (fitted.k >= READABLE_ZOOM || !cards.length) return fitted
  const area = { w: viewport.w, h: viewport.h + spill, top, start, floor, side }
  if ([last?.x, last?.y, last?.k].every(Number.isFinite)) {
    const readable = last.k >= READABLE_ZOOM
    const view = centerOn(
      { k: Math.min(MAX_ZOOM, readable ? last.k : OPENING_ZOOM) },
      last,
      viewport,
    )
    const seen = viewportWorld(view, viewport)
    const inside = (c) =>
      c.x >= seen.x && c.y >= seen.y && c.x <= seen.x + seen.w && c.y <= seen.y + seen.h
    if (cards.some((c) => inside(centerOf(c))))
      return (!readable && roomyView(cards, last, area)) || view
  }
  const card = cards.find((c) => c.id === first) || cards[0]
  const view =
    roomyView(cards, centerOf(card), area, card) || roomyView(cards, centerOf(card), area)
  const xs = cards.map((c) => c.x)
  const x = Math.min(...xs)
  const box = { x, y: card.y, w: Math.max(...xs) + NODE_W - x, h: NODE_H }
  // Yandaki etiket kesilmesin diye ölçek, yazı okunur kaldıkça biraz küçülür.
  if (box.w * view.k > viewport.w) return view
  const whole = boundsOf(cards)
  return liftView(showLabels(view, box, labels, viewport.w), whole, viewport, top + start, floor)
}

/** İki kutunun birleşimi (biri null olabilir). */
export function unionBox(a, b) {
  if (!a) return b || null
  if (!b) return a
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/**
 * Açılır panelin pencere (fixed) konumu: çapa noktasının altına; altta yer yoksa çapanın üstüne
 * döner (`flipGap`: çapa ile panel arası, üstte), sonra pencere içine kenetlenir.
 * @param {{x:number,y:number}} anchor pencere koordinatı
 * @param {{w:number,h:number}} size panelin ölçüsü
 * @param {{w:number,h:number}} win pencere ölçüsü
 */
export function placePopover(anchor, size, win, { margin = 8, flipGap = 28 } = {}) {
  const vw = win?.w || 0
  const vh = win?.h || 0
  let x = anchor.x
  let y = anchor.y
  if (vh && y + size.h + margin > vh) {
    const above = anchor.y - flipGap - size.h
    if (above >= margin) y = above
  }
  if (vw) x = Math.min(Math.max(margin, x), Math.max(margin, vw - size.w - margin))
  if (vh) y = Math.min(Math.max(margin, y), Math.max(margin, vh - size.h - margin))
  return { x, y }
}

/**
 * Paralel bağların şeritleri: aynı iki belge arasındaki (yönü ne olursa olsun) bağlar ±0.5, ±1 …
 * şeritlere dağılır; tek bağın şeridi 0. Sıra kararlıdır (id).
 * @returns {Map<string, number>} linkId -> şerit
 */
export function laneMap(links) {
  const groups = new Map()
  for (const l of links || []) {
    const a = l.fromDocumentId
    const b = l.toDocumentId
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(l)
  }
  const out = new Map()
  for (const list of groups.values()) {
    const sorted = [...list].sort((x, y) => (String(x.id) < String(y.id) ? -1 : 1))
    sorted.forEach((l, i) => out.set(l.id, i - (sorted.length - 1) / 2))
  }
  return out
}

/** Porttan bloğun İÇİNE bakan ok açısı (radyan): yeni belge -> bu blok yönü için. */
export function inwardAngle(port) {
  return { top: Math.PI / 2, bottom: -Math.PI / 2, left: 0, right: Math.PI }[port] ?? 0
}

// Ok başını kartın kenarına 3 birim sok, çizgi ucunu ört.
export function arrowTransform({ to, angle }) {
  const x = to.x + Math.cos(angle) * 3
  const y = to.y + Math.sin(angle) * 3
  return `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`
}

/** Geçici (sunucu yanıtı beklenen) bağ mı? */
export const isPendingLink = (link) => String(link?.id || '').startsWith('tmp-')

/** Açılır paneli tuval içinde tutar (görünüm ölçüsü bilinmiyorsa dokunmaz). */
export function clampPopover(pt, size, viewport, margin = 8) {
  const vw = viewport?.w || 0
  const vh = viewport?.h || 0
  if (!vw || !vh) return { x: pt.x, y: pt.y }
  return {
    x: Math.min(Math.max(margin, pt.x), Math.max(margin, vw - size.w - margin)),
    y: Math.min(Math.max(margin, pt.y), Math.max(margin, vh - size.h - margin)),
  }
}

/** Yumuşak geçiş eğrisi (easeInOutCubic). */
export function ease(t) {
  const x = Math.min(1, Math.max(0, t))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

/** İki konum haritası arasında ara kare (yalnız iki uçta da olan id'ler kayar). */
export function interpolatePositions(from, to, t) {
  const e = ease(t)
  const out = new Map()
  for (const [id, b] of to) {
    const a = from.get(id)
    out.set(id, a ? { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e } : b)
  }
  return out
}

/** Konum haritaları farklı mı (kayıt/geri alma kararı için). */
export function samePositions(a, b) {
  if (a.size !== b.size) return false
  for (const [id, p] of a) {
    const q = b.get(id)
    if (!q || q.x !== p.x || q.y !== p.y) return false
  }
  return true
}

/** Düğümün dünya merkezi. */
export const centerOf = (pos) => ({ x: pos.x + NODE_W / 2, y: pos.y + NODE_H / 2 })

/**
 * docLinkTargets'tan gelen hedefi onNavigate'e geçirir. Kabul edilen biçimler:
 * ['page', 'query'] | { page, query|search|params } | 'page'.
 */
export function navigateTo(onNavigate, target) {
  if (!target || typeof onNavigate !== 'function') return false
  if (Array.isArray(target)) onNavigate(...target)
  else if (typeof target === 'string') onNavigate(target)
  else if (target.page) {
    const q = target.query ?? target.search ?? target.params
    if (q == null) onNavigate(target.page)
    else onNavigate(target.page, q instanceof URLSearchParams ? q.toString() : q)
  } else return false
  return true
}

/** Klavye bağ kipinde sıradaki aday (kaynak atlanır). dir: +1 / -1. */
export function nextCandidate(order, fromId, currentId, dir = 1) {
  const list = order.filter((id) => id !== fromId)
  if (!list.length) return null
  const i = list.indexOf(currentId)
  if (i < 0) return dir > 0 ? list[0] : list[list.length - 1]
  return list[(i + dir + list.length) % list.length]
}
