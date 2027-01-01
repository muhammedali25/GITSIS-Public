// ============================================================================
//  treeMotion.js — Ürün ağacı tuvalinin yerleşim canlandırması (FLIP; React durumu YOK).
//  Kartlar ve bağlar AYNI karede, aynı ilerlemeyle güncellenir: kart `transform`/`opacity`
//  DOM'a doğrudan yazılır, bağın yolu (`d`) iki ucun o anki konumundan yeniden hesaplanır —
//  çizgi geride kalmaz, sıçramaz. React her zaman SON konumu çizer; canlandırma bittiğinde DOM'a
//  React'in yazdığıyla aynı değer yazılır (ara çizimler bir şeyi bozmaz).
//  Hareket kapalıysa (prefers-reduced-motion / requestAnimationFrame yok) her şey anında biter.
// ============================================================================
import { motionScale, sure } from '../../utils/motionTempo.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { CARD_H, edgePath } from './treeLayout.js'

/** Görünüm, tek kart ve ilk giriş süreleri (ms). */
export const GLIDE_MS = 220
export const ENTER_MS = 200
export const EXIT_MS = 160
export const FILTER_MS = 620
/** İlk açılışın seviye seviye çizilişi en çok bu kadar sürer. */
export const INTRO_TOTAL_MS = 320

/** CSS cubic-bezier(x1, y1, x2, y2) eşdeğeri (Newton + ikiye bölme). */
export function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sx = (t) => ((ax * t + bx) * t + cx) * t
  const sy = (t) => ((ay * t + by) * t + cy) * t
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 6; i += 1) {
      const e = sx(t) - x
      const d = dx(t)
      if (Math.abs(e) < 1e-5) return sy(t)
      if (Math.abs(d) < 1e-6) break
      t -= e / d
    }
    let lo = 0
    let hi = 1
    t = x
    for (let i = 0; i < 20; i += 1) {
      const v = sx(t)
      if (Math.abs(v - x) < 1e-5) break
      if (v < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return sy(t)
  }
}
/** motion-docmap.css düğüm girişiyle aynı eğri. */
export const EASE_OUT = cubicBezier(0.2, 0.8, 0.2, 1)
export const EASE_IN = cubicBezier(0.4, 0, 0.3, 1)
const unfold = cubicBezier(0.28, 0.05, 0.22, 1)
const fold = cubicBezier(0.35, 0, 0.45, 1)
const spread = cubicBezier(0.32, 0, 0.22, 1)

// Fade small parts in their own slots first. Surviving branches share one
// easing curve so their edges and siblings keep their spacing as gaps close.
export function filterTrack(from, to, narrowing, returning) {
  if (!to) {
    return {
      from,
      to: { ...from, y: from.y - 10, s: 0.78, o: 0 },
      dur: 240,
      ease: EASE_IN,
      exit: true,
    }
  }
  if (!from) {
    return {
      from: returning || { ...to, y: to.y - 10, s: 0.78, o: 0 },
      to,
      delay: returning ? 0 : 270,
      dur: 350,
      ease: EASE_OUT,
    }
  }
  const delay = narrowing ? 140 : 0
  return { from, to, delay, dur: FILTER_MS - delay, ease: spread }
}

const bottom = (p) => p.y + (p.h ?? CARD_H) * (p.s ?? 1)
const foldedAt = (p, offset = 0) => ({
  x: p.x + offset * (p.s ?? 1),
  y: bottom(p),
  w: p.w,
  h: p.h,
  s: 0.12,
  o: 0,
})

// Yerleşim üstten alta sıralı. Her çocuk yalnız kendi üstüne göre açılıp kapanır.
// Önce üst satır, satırda önce dıştaki kardeşler yer açar. Kapanışta sıra tersine döner,
// yapraklar önce toplanır.
export function branchTrack({
  parent,
  start,
  end,
  from,
  to,
  level,
  siblings,
  closing,
  groupOffset,
}) {
  const [i, count, line = 0] = siblings || [1, 1]
  const side = count > 1 ? (2 * i - count - 1) / (count - 1) : 0
  const wave =
    (count > 1 ? 54 * (1 - Math.abs(side)) + 14 * (side + 1) : 0) + 18 * Math.min(line, 4)
  return {
    from: from || foldedAt(start, groupOffset),
    to: to || foldedAt(end, groupOffset),
    follow: { parent, start, end },
    level,
    delay: 96 * Math.log2(level + 1) + wave / (level + 1),
    dur: closing ? 350 : 400,
    ease: closing ? fold : unfold,
    exit: closing,
  }
}

export function sequenceBranches(tracks) {
  let opening = false
  let closing = false
  let interrupted = false
  let last = 0
  for (const tr of tracks.values()) {
    if (!tr.follow) continue
    if (tr.exit) {
      closing = true
      if ((tr.from.o ?? 1) < 1) interrupted = true
      last = Math.max(last, tr.delay)
    } else opening = true
  }
  if (!opening && !closing) return
  for (const tr of tracks.values()) {
    if (tr.follow) {
      // Yön değiştirilen kart ilk kareden itibaren bulunduğu yerden geri döner.
      const alpha = tr.from.o ?? 1
      if (alpha < 1 && (tr.exit || alpha > 0)) tr.delay = 0
      else tr.delay = tr.exit ? last - tr.delay : 58 + tr.delay
    } else if (!tr.exit) {
      // Aynı sıradaki komşular aynı hız eğrisinde kalarak aralarındaki boşluğu korur.
      // Açılış yarıda iptal edilmişse henüz açılmamış yaprakları bekleme.
      tr.delay = closing && !opening && !interrupted ? last + 92 : 0
      tr.dur = 430
      tr.ease = spread
    }
  }
}

/** React'in yazdığı (ve canlandırma sonunda yazılan) dönüşüm. */
export const restTransform = (p) => `translate(${p.x}px, ${p.y}px)`
const frameTransform = (s) =>
  s.s === 1 || s.s == null
    ? `translate(${s.x}px, ${s.y}px)`
    : `translate(${s.x}px, ${s.y}px) scale(${s.s})`

const lerp = (a, b, e) => a + (b - a) * e
const opacity = (o = 1) => (o >= 0.999 ? '' : String(Math.max(0, Math.round(o * 1000) / 1000)))
const mix = (from, to, e) => ({
  x: lerp(from.x, to.x, e),
  y: lerp(from.y, to.y, e),
  w: to.w ?? from.w,
  h: to.h ?? from.h,
  s: lerp(from.s ?? 1, to.s ?? 1, e),
  o: lerp(from.o ?? 1, to.o ?? 1, e),
})

function framePose(tr, e, position) {
  const s = mix(tr.from, tr.to, e)
  if (!tr.follow) return s
  const { parent, start, end } = tr.follow
  const p = position(parent)
  // Üst kartın kendi zamanlamasını ve ölçeğini çocuğa da taşı. Böylece farklı
  // gecikmelerde dahi katlanmış bir dal, hareket eden kartın alt ortasında kalır.
  s.x += p.x - lerp(start.x, end.x, e)
  s.y += bottom(p) - lerp(bottom(start), bottom(end), e)
  return s
}

export const motionAllowed = () =>
  !prefersReducedMotion() && typeof requestAnimationFrame === 'function'

/**
 * Canlandırıcı. `nodeEl(key)`, `edgeEl(childKey)`: DOM öğesi (çizilmiyorsa null — atlanır).
 * run({ tracks, edges, rest, parentOf, onDone, continueLayout }):
 *   tracks: Map(key -> { from, to, delay?, dur?, ease? })  ({x,y,w,h,s?,o?} dünya birimi)
 *   edges : [{ parent, child }]  (anahtarlar) — en az bir ucu hareket eden bağlar
 *   rest  : (key) => {x,y} | null  hareket etmeyen ucun yeri
 *   parentOf: (key) => key | null  önceki hareket kesildiğinde çocuğun güncel üstü
 *   continueLayout: sürükleme iptalinde aynı yerleşimin hareketine dönüşü ekle
 * onMotion(sürüyor): hareket başlarken ve son kare yazılırken çağrılır.
 */
export function createAnimator({ nodeEl, edgeEl, onMotion }) {
  let raf = 0
  let run = null
  const current = new Map() // key -> {x,y,s,o} (son yazılan ara değer)

  const write = (key, s, final) => {
    const el = nodeEl(key)
    if (!el) return
    // Açılış sırasını bekleyen görünmez kart üstteki aç/kapa düğmesini örtmesin.
    el.style.pointerEvents = !final && s.o === 0 ? 'none' : ''
    if (final) {
      el.style.transform = restTransform(s)
      el.style.opacity = ''
    } else {
      el.style.transform = frameTransform(s)
      el.style.opacity = opacity(s.o)
    }
  }
  const writeEdge = (e, pos) => {
    const el = edgeEl(e.child)
    if (!el) return
    const p = pos(e.parent)
    const c = pos(e.child)
    if (!p || !c) return
    el.setAttribute('d', edgePath(p, c))
    // Arama solukluğu CSS opacity ile kalır. Çizginin kendisi iki uçla aynı karede solar.
    el.style.strokeOpacity = opacity(Math.min(p.o ?? 1, c.o ?? 1))
  }

  const position = (key) => current.get(key) || run.rest(key)
  // Budama sınırından geçen veya kapanışta geçici olarak kurulan DOM öğeleri de
  // boyamadan önce, aynı ara kareyi alır.
  const sync = () => {
    if (!run) return
    for (const [key, s] of current) write(key, s, false)
    for (const e of run.edges) writeEdge(e, position)
  }

  const finish = (r) => {
    for (const [key, tr] of r.tracks) {
      current.delete(key)
      write(key, tr.to, !tr.exit)
    }
    const pos = (key) => r.tracks.get(key)?.to || r.rest(key)
    for (const e of r.edges) writeEdge(e, pos)
    onMotion?.(false)
    r.onDone?.()
  }

  const stop = (snap = true) => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
    raf = 0
    const r = run
    run = null
    if (r && snap) finish(r)
    else {
      current.clear()
      onMotion?.(false)
    }
  }

  return {
    /** Kalemin şu anki (canlandırma içindeyse ara) konumu. */
    positionOf: (key) => current.get(key) || null,
    busy: () => Boolean(run),
    sync,
    stop,
    run({ tracks, edges = [], rest = () => null, parentOf, onDone, continueLayout = false }) {
      // Üstünde beklenen dal hâlâ açılıyorsa Esc yalnız sürüklenen kartı geri
      // döndürür. Diğer kartların saatini, bağlantılarını ve bitişini koru.
      if (continueLayout && run && motionAllowed()) {
        const merged = new Map(run.tracks)
        for (const [key, tr] of tracks) {
          merged.set(key, { ...tr, delay: run.elapsed })
          current.set(key, tr.from)
        }
        run.tracks = merged
        const drawn = new Set(run.edges.map((e) => e.child))
        run.edges = run.edges.concat(edges.filter((e) => !drawn.has(e.child)))
        sync()
        return
      }
      // Önceki koşu: yeni koşuda olmayan kalemler son yerine oturur (yarıda donmaz).
      if (run) {
        const prev = run
        run = null
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
        raf = 0
        for (const [key, tr] of prev.tracks)
          if (!tracks.has(key)) {
            current.delete(key)
            if (!tr.exit) write(key, rest(key) || tr.to, true)
          }
        // Taşınan ya da geçiş dışında kalan bağları güncel üstlerine yerleştir.
        for (const e of prev.edges) {
          const el = edgeEl(e.child)
          if (!el) continue
          el.style.strokeOpacity = ''
          const p = rest(parentOf ? parentOf(e.child) : e.parent)
          const c = rest(e.child)
          if (p && c) el.setAttribute('d', edgePath(p, c))
        }
        prev.onDone?.()
      }
      const r = { tracks, edges, rest, onDone, start: null, elapsed: 0 }
      if (!motionAllowed() || !tracks.size) {
        finish(r)
        return
      }
      run = r
      onMotion?.(true)
      // İlk kare hemen (boyamadan önce): başlangıç konumları.
      for (const [key, tr] of tracks) current.set(key, tr.from)
      sync()
      const step = (now) => {
        if (run !== r) return
        if (r.start == null) r.start = now
        r.elapsed = (now - r.start) / sure(motionScale)
        let done = true
        for (const [key, tr] of r.tracks) {
          const dur = tr.dur ?? GLIDE_MS
          const p = Math.min(1, Math.max(0, (r.elapsed - (tr.delay || 0)) / dur))
          if (p < 1) done = false
          current.set(key, framePose(tr, (tr.ease || EASE_OUT)(p), position))
        }
        if (done || !motionAllowed()) {
          run = null
          raf = 0
          finish(r)
          return
        }
        sync()
        raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    },
  }
}
