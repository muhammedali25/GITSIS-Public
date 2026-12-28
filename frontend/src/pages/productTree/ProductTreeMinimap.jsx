// ============================================================================
//  ProductTreeMinimap.jsx — Sağ alt köşedeki küçük harita (Doküman Haritası'ndakiyle aynı ölçü ve
//  bakış). Bütün kartlar TEK bir <path> olarak çizilir (2000 kartta da hafif); görünüm değişince
//  tuval çerçeveyi ve ölçeği doğrudan (React'siz) günceller: `api.current.setViewport(rect)`.
//  Tıkla / sürükle: görünüm o noktaya gider. Ağacın bütünü görünürken çerçeve çizilmez.
// ============================================================================
import { useImperativeHandle, useMemo, useRef } from 'react'
import {
  MINIMAP_H as H,
  MINIMAP_W as W,
  minimapFrame,
  minimapToWorld,
  unionBox,
} from '../../components/docmap/mapMath.js'

/** Köşe yarıçapı; çok küçük kartta köşe çizilmez. */
const R = 2
const card = (x, y, w, h) => {
  const n = (v) => +v.toFixed(1)
  if (h < 3 * R) return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`
  const turn = (dx, dy) => `a${R} ${R} 0 0 1 ${dx} ${dy}`
  return (
    `M${n(x + R)} ${n(y)}h${n(w - 2 * R)}${turn(R, R)}v${n(h - 2 * R)}${turn(-R, R)}` +
    `h${n(2 * R - w)}${turn(-R, -R)}v${n(2 * R - h)}${turn(R, -R)}z`
  )
}

export default function ProductTreeMinimap({ layout, selectedId, apiRef, onJump, label }) {
  const cardsRef = useRef(null)
  const rectRef = useRef(null)
  // Kartlar bir kez, ağacın kendi kutusuna göre çizilir; görünüm taşınca yalnız ölçekleri değişir.
  const base = useMemo(() => minimapFrame(layout.bounds, W, H), [layout.bounds])
  const baseRef = useRef(base)
  baseRef.current = base
  const frameRef = useRef(base)
  const viewRef = useRef(null)
  // Sürüklerken ölçek sabit kalır, işaretçinin altındaki nokta kaymaz.
  const held = useRef(false)

  const d = useMemo(() => {
    const { scale: s, ox, oy } = base
    let out = ''
    for (const id of layout.order) {
      const n = layout.nodes.get(id)
      out += card(n.x * s + ox, n.y * s + oy, Math.max(1, n.w * s), Math.max(1, n.h * s))
    }
    return out
  }, [layout, base])

  const sel = selectedId ? layout.nodes.get(selectedId) : null

  const setViewport = (r) => {
    const el = rectRef.current
    const box = baseRef.current.bounds
    if (!el || !r || !box) return
    viewRef.current = r
    const from = baseRef.current
    const f = held.current ? frameRef.current : minimapFrame(unionBox(box, r), W, H)
    frameRef.current = f
    const q = f.scale / from.scale
    cardsRef.current?.setAttribute(
      'transform',
      `translate(${f.ox - from.ox * q} ${f.oy - from.oy * q}) scale(${q})`,
    )
    const whole =
      box.x >= r.x && box.y >= r.y && box.x + box.w <= r.x + r.w && box.y + box.h <= r.y + r.h
    el.setAttribute('x', (r.x * f.scale + f.ox).toFixed(1))
    el.setAttribute('y', (r.y * f.scale + f.oy).toFixed(1))
    el.setAttribute('width', Math.max(4, r.w * f.scale).toFixed(1))
    el.setAttribute('height', Math.max(4, r.h * f.scale).toFixed(1))
    el.setAttribute('opacity', whole ? 0 : 1)
  }
  useImperativeHandle(apiRef, () => ({ setViewport }))

  const jump = (e) => {
    const at = e.currentTarget.getBoundingClientRect()
    const box = baseRef.current.bounds
    if (!at.width || !at.height || !box) return
    const pt = minimapToWorld(frameRef.current, {
      x: ((e.clientX - at.left) * W) / at.width,
      y: ((e.clientY - at.top) * H) / at.height,
    })
    // Dışarı sürüklenince görünüm kartların bittiği yerde durur, boşluğa gitmez.
    onJump?.({
      x: Math.min(box.x + box.w, Math.max(box.x, pt.x)),
      y: Math.min(box.y + box.h, Math.max(box.y, pt.y)),
    })
  }
  const release = () => {
    held.current = false
    setViewport(viewRef.current)
  }

  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      data-testid="pt-minimap"
      className="gx-map-mini pointer-events-auto block cursor-pointer rounded-lg border border-ui-line bg-ui-surface shadow-e2"
      onPointerDown={(e) => {
        e.stopPropagation()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        held.current = true
        jump(e)
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) jump(e)
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <g ref={cardsRef}>
        <path d={d} fill="rgb(var(--ui-text-3) / 0.45)" />
        {sel && (
          <path
            d={card(
              sel.x * base.scale + base.ox,
              sel.y * base.scale + base.oy,
              Math.max(2, sel.w * base.scale),
              Math.max(2, sel.h * base.scale),
            )}
            fill="rgb(var(--ui-accent))"
          />
        )}
      </g>
      <rect
        ref={rectRef}
        x="0"
        y="0"
        width="0"
        height="0"
        rx="4"
        fill="rgb(var(--ui-accent) / 0.08)"
        stroke="rgb(var(--ui-accent) / 0.8)"
        strokeWidth="1"
      />
    </svg>
  )
}
