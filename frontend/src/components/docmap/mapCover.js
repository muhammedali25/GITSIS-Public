// ============================================================================
//  mapCover.js — Saydam kartın altında yazı ya da çizgi var mı? (DESIGN_SYSTEM.md §4.5)
//  Harita kartları camdır. Altında başka bir kart, not, çerçeve adı, bağlantı etiketi ya da
//  bağlantı çizgisi kalan kart dolu çizilir; alttaki yazı kartın içinden okunmaz.
// ============================================================================
import { NODE_H, NODE_W } from './engine/index.js'

// Kenara değen kart örtmüş sayılmaz; yazı ve çizgi yalnız kartın yazı bölgesine girince sayılır.
const EDGE = 4
const TEXT = 12
const FRAME_NAME = { inset: 8, w: 260, h: 26 }
const SAMPLES = 24

const touch = (p, r, inset = TEXT) =>
  p.x + inset < r.x + r.w &&
  p.x + NODE_W - inset > r.x &&
  p.y + inset < r.y + r.h &&
  p.y + NODE_H - inset > r.y

const at = (a, b, c, d, t) => {
  const u = 1 - t
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
}

function crosses(p, ep) {
  const { from, c1, c2, to } = ep
  if (!from || !c1 || !c2 || !to) return false
  const xs = [from.x, c1.x, c2.x, to.x]
  const ys = [from.y, c1.y, c2.y, to.y]
  const box = { x: Math.min(...xs), y: Math.min(...ys) }
  if (!touch(p, { ...box, w: Math.max(...xs) - box.x, h: Math.max(...ys) - box.y })) return false
  for (let i = 1; i < SAMPLES; i++) {
    const t = i / SAMPLES
    const x = at(from.x, c1.x, c2.x, to.x, t)
    const y = at(from.y, c1.y, c2.y, to.y, t)
    if (touch(p, { x, y, w: 0, h: 0 })) return true
  }
  return false
}

/**
 * @param {string[]} order çizim sırası; sonra gelen üsttedir
 * @param {Map<string,{x:number,y:number}>} positions
 * @param {{annotations?:Array, lines?:Array}} [under] lines: edgePath sonucu ve `label` dikdörtgeni
 * @returns {Set<string>} dolu çizilecek kartlar
 */
export function coveringCards(order, positions, { annotations = [], lines = [] } = {}) {
  const out = new Set()
  // Notun kendisi, çerçevenin adı ve dört kenarı.
  const rects = annotations.flatMap((a) =>
    a.kind === 'frame'
      ? [
          {
            x: a.x + FRAME_NAME.inset,
            y: a.y + FRAME_NAME.inset,
            w: Math.min(FRAME_NAME.w, a.w - 2 * FRAME_NAME.inset),
            h: FRAME_NAME.h,
          },
          { x: a.x, y: a.y, w: a.w, h: 1 },
          { x: a.x, y: a.y + a.h, w: a.w, h: 1 },
          { x: a.x, y: a.y, w: 1, h: a.h },
          { x: a.x + a.w, y: a.y, w: 1, h: a.h },
        ]
      : [a],
  )
  for (const { label } of lines) if (label) rects.push(label)
  const cards = []
  for (const id of order) {
    const p = positions.get(id)
    if (!p) continue
    if (
      cards.some((r) => touch(p, r, EDGE)) ||
      rects.some((r) => touch(p, r)) ||
      lines.some((ep) => crosses(p, ep))
    )
      out.add(id)
    cards.push({ x: p.x, y: p.y, w: NODE_W, h: NODE_H })
  }
  return out
}
