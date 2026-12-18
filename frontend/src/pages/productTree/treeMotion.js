// ============================================================================
//  treeMotion.js — Ürün ağacı tuvalinin yerleşim canlandırması (FLIP; React durumu YOK).
//  Kartlar ve bağlar AYNI karede, aynı ilerlemeyle güncellenir: kart `transform`/`opacity`
//  DOM'a doğrudan yazılır, bağın yolu (`d`) iki ucun o anki konumundan yeniden hesaplanır —
//  çizgi geride kalmaz, sıçramaz. React her zaman SON konumu çizer; canlandırma bittiğinde DOM'a
//  React'in yazdığıyla aynı değer yazılır (ara çizimler bir şeyi bozmaz).
//  Hareket kapalıysa (prefers-reduced-motion / requestAnimationFrame yok) her şey anında biter.
// ============================================================================
import { prefersReducedMotion } from '../../utils/motion.js'
import { edgePath } from './treeLayout.js'

/** Hareket süreleri (ms) — motion-docmap.css ile aynı aralık (120–320). */
export const GLIDE_MS = 260
export const ENTER_MS = 240
export const EXIT_MS = 180
export const COLLAPSE_MS = 150
export const STAGGER_MS = 30
/** İlk açılışın seviye seviye çizilişi en çok bu kadar sürer. */
export const INTRO_TOTAL_MS = 600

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
export const EASE_IN = cubicBezier(0.4, 0, 1, 1)

/** React'in yazdığı (ve canlandırma sonunda yazılan) dönüşüm. */
export const restTransform = (p) => `translate(${p.x}px, ${p.y}px)`
const frameTransform = (s) =>
  s.s === 1 || s.s == null
    ? `translate(${s.x}px, ${s.y}px)`
    : `translate(${s.x}px, ${s.y}px) scale(${Math.round(s.s * 1000) / 1000})`

const lerp = (a, b, e) => a + (b - a) * e
const mix = (from, to, e) => ({
  x: lerp(from.x, to.x, e),
  y: lerp(from.y, to.y, e),
  s: lerp(from.s ?? 1, to.s ?? 1, e),
  o: lerp(from.o ?? 1, to.o ?? 1, e),
})

export const motionAllowed = () =>
  !prefersReducedMotion() && typeof requestAnimationFrame === 'function'

/**
 * Canlandırıcı. `nodeEl(key)`, `edgeEl(childKey)`: DOM öğesi (çizilmiyorsa null — atlanır).
 * run({ tracks, edges, rest, onDone }):
 *   tracks: Map(key -> { from, to, delay?, dur?, ease? })  ({x,y,s?,o?} dünya birimi)
 *   edges : [{ parent, child }]  (anahtarlar) — en az bir ucu hareket eden bağlar
 *   rest  : (key) => {x,y} | null  hareket etmeyen ucun yeri
 */
export function createAnimator({ nodeEl, edgeEl }) {
  let raf = 0
  let run = null
  const current = new Map() // key -> {x,y,s,o} (son yazılan ara değer)

  const write = (key, s, final) => {
    const el = nodeEl(key)
    if (!el) return
    if (final) {
      el.style.transform = restTransform(s)
      el.style.opacity = ''
    } else {
      el.style.transform = frameTransform(s)
      el.style.opacity = s.o >= 0.999 ? '' : String(Math.max(0, Math.round(s.o * 1000) / 1000))
    }
  }
  const writeEdge = (e, pos, final) => {
    const el = edgeEl(e.child)
    if (!el) return
    const p = pos(e.parent)
    const c = pos(e.child)
    if (!p || !c) return
    el.setAttribute('d', edgePath(p, c))
    const o = final ? 1 : (c.o ?? 1)
    el.style.opacity = o >= 0.999 ? '' : String(Math.max(0, Math.round(o * 1000) / 1000))
  }

  const finish = (r) => {
    for (const [key, tr] of r.tracks) {
      current.delete(key)
      if (!tr.exit) write(key, tr.to, true)
    }
    const pos = (key) => r.tracks.get(key)?.to || r.rest(key)
    for (const e of r.edges) writeEdge(e, pos, true)
    r.onDone?.()
  }

  const stop = (snap = true) => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
    raf = 0
    const r = run
    run = null
    if (r && snap) finish(r)
  }

  return {
    /** Kalemin şu anki (canlandırma içindeyse ara) konumu. */
    positionOf: (key) => current.get(key) || null,
    busy: () => Boolean(run),
    stop,
    run({ tracks, edges = [], rest = () => null, onDone }) {
      // Önceki koşu: yeni koşuda olmayan kalemler son yerine oturur (yarıda donmaz).
      if (run) {
        const prev = run
        run = null
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
        raf = 0
        for (const [key, tr] of prev.tracks)
          if (!tracks.has(key)) {
            current.delete(key)
            if (!tr.exit) write(key, tr.to, true)
          }
        prev.onDone?.()
      }
      const r = { tracks, edges, rest, onDone, start: null }
      if (!motionAllowed() || !tracks.size) {
        finish(r)
        return
      }
      run = r
      // İlk kare hemen (boyamadan önce): başlangıç konumları.
      for (const [key, tr] of tracks) {
        current.set(key, { ...tr.from })
        write(key, tr.from, false)
      }
      const pos0 = (key) => current.get(key) || rest(key)
      for (const e of edges) writeEdge(e, pos0, false)
      const step = (now) => {
        if (run !== r) return
        if (r.start == null) r.start = now
        const el = now - r.start
        let done = true
        for (const [key, tr] of tracks) {
          const dur = tr.dur ?? GLIDE_MS
          const p = Math.min(1, Math.max(0, (el - (tr.delay || 0)) / dur))
          if (p < 1) done = false
          const s = mix(tr.from, tr.to, (tr.ease || EASE_OUT)(p))
          current.set(key, s)
          write(key, s, false)
        }
        const pos = (key) => current.get(key) || rest(key)
        for (const e of edges) writeEdge(e, pos, false)
        if (done) {
          run = null
          raf = 0
          finish(r)
          return
        }
        raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    },
  }
}
