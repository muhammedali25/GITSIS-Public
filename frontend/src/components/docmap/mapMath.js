// ============================================================================
//  mapMath.js — Belge haritası arayüzünün saf yardımcıları (React/DOM yok; jsdom'da düzen
//  olmadığından işaretçi hesapları buradan geçer ve ayrı sınanır). Motor: ./engine.
// ============================================================================
import {
  GRID,
  NODE_H,
  NODE_W,
  fitView,
  isStructuralKind,
  neighbours,
  screenToWorld,
  snap,
  wouldCycle,
} from './engine/index.js'

import { LINK_KINDS as KINDS } from '../../utils/documentRelations.js'
export { KINDS }

const narrativePurposes = ['structured', 'text', 'design', 'analysis']

// Older document types only specify which kinds of nodes can be inserted.
// A zero count alone tells us nothing about a document's purpose.
export function mapPurpose(doc) {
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

// Bir yönde tüm türler doluysa seçim penceresinden ters yönde bağ kurulabilir.
export function dropOptions(links, from, to) {
  const options = linkOptions(links, from, to)
  if (options.valid) return options
  const reverse = linkOptions(links, to, from)
  return reverse.valid ? { ...reverse, reverseOnly: true } : options
}

// Only the preview needs a yes/no result. If any non-structural kind is free,
// it cannot close a cycle. The actual drop still checks the latest graph.
const nonStructural = new Set(KINDS.filter((kind) => !isStructuralKind(kind)))
const availableTarget = Object.freeze({ valid: true })
export function linkTargets(links, from, order) {
  const occupied = new Map()
  for (const link of links) {
    if (link.fromDocumentId !== from || !nonStructural.has(link.kind)) continue
    const to = link.toDocumentId
    if (!occupied.has(to)) occupied.set(to, new Set())
    occupied.get(to).add(link.kind)
  }
  const targets = new Map()
  for (const id of order) {
    if (id === from) continue
    const free = (occupied.get(id)?.size ?? 0) < nonStructural.size
    targets.set(id, free ? availableTarget : dropOptions(links, from, id))
  }
  return targets
}

/** Seçili düğümün komşuları: { ids:Set (kendisi dahil), linkIds:Set } ya da null. */
export function focusSet(selectedId, links) {
  if (!selectedId) return null
  const n = neighbours(selectedId, links)
  return { ids: new Set([selectedId, ...n.upstream, ...n.downstream]), linkIds: n.linkIds }
}

/**
 * Bloğun TEK durum satırı (öncelik sırasıyla): şüpheli bağ > eksik kapsam (bu belgenin
 * karşıladığı/doğruladığı belgeye göre en düşük) > madde yok > bağ yok > tamam.
 * @returns {{key:string|null, params?:object, tone:'warn'|'info'|'muted'|'ok'}}
 */
export function statusLine(doc, links, byId) {
  const mine = (links || []).filter((l) => l.fromDocumentId === doc.id || l.toDocumentId === doc.id)
  const suspect = mine.reduce((s, l) => s + (Number(l.suspect) || 0), 0)
  if (suspect > 0) return { key: 'dmap.status.suspect', params: { n: suspect }, tone: 'warn' }
  const purpose = mapPurpose(doc)
  if (purpose === 'prose' || narrativePurposes.includes(purpose)) {
    return mine.length
      ? { key: 'dmap.status.references', params: { n: mine.length }, tone: 'muted' }
      : { key: null, tone: 'muted' }
  }
  let low = null
  for (const l of mine) {
    if (!isStructuralKind(l.kind) || l.fromDocumentId !== doc.id || l.coverage?.percent == null)
      continue
    if (l.coverage.percent >= 100) continue
    if (!low || l.coverage.percent < low.coverage.percent) low = l
  }
  if (low) {
    const to = byId?.get?.(low.toDocumentId)
    return {
      key: low.kind === 'verifies' ? 'dmap.status.verifies' : 'dmap.status.satisfies',
      params: { n: low.coverage.percent, doc: to?.shortCode || to?.code || '' },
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
  return Math.round((1.5 + (Math.min(100, Math.max(0, p)) / 100) * 2) * 100) / 100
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
/** Mini haritanın sağ alt köşede kapladığı alan (ekran px): 12 kenar boşluğu + kenarlık + 176×112. */
export const MINIMAP_BOX = { w: 190, h: 126 }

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
