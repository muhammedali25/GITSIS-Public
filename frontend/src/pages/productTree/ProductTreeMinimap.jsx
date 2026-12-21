// ============================================================================
//  ProductTreeMinimap.jsx — Sağ alt köşedeki küçük harita. Bütün kartlar TEK bir <path> olarak
//  çizilir (2000 kartta da hafif); görünüm çerçevesi tuval tarafından doğrudan (React'siz)
//  güncellenir: `api.current.setViewport(rect)`. Tıkla / sürükle: görünüm o noktaya gider.
// ============================================================================
import { useImperativeHandle, useMemo, useRef } from 'react'
import { minimapFrame, minimapToWorld, MINIMAP_BOX } from '../../components/docmap/mapMath.js'
import { CARD_H, NODE_W } from './treeLayout.js'

const W = MINIMAP_BOX.w - 14
const H = MINIMAP_BOX.h - 14

export default function ProductTreeMinimap({ layout, selectedId, apiRef, onJump, label }) {
  const rectRef = useRef(null)
  const frame = useMemo(() => minimapFrame(layout.bounds, W, H, 6), [layout.bounds])
  const frameRef = useRef(frame)
  frameRef.current = frame

  const d = useMemo(() => {
    const s = frame.scale
    const w = Math.max(1, NODE_W * s)
    const h = Math.max(1, CARD_H * s)
    let out = ''
    for (const id of layout.order) {
      const n = layout.nodes.get(id)
      const x = n.x * s + frame.ox
      const y = n.y * s + frame.oy
      out += `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`
    }
    return out
  }, [layout, frame])

  const sel = selectedId ? layout.nodes.get(selectedId) : null

  useImperativeHandle(
    apiRef,
    () => ({
      setViewport(r) {
        const el = rectRef.current
        const f = frameRef.current
        if (!el || !r) return
        const s = f.scale
        el.setAttribute('x', (r.x * s + f.ox).toFixed(1))
        el.setAttribute('y', (r.y * s + f.oy).toFixed(1))
        el.setAttribute('width', Math.max(2, r.w * s).toFixed(1))
        el.setAttribute('height', Math.max(2, r.h * s).toFixed(1))
      },
    }),
    [],
  )

  const jump = (e) => {
    const svg = e.currentTarget
    const r = svg.getBoundingClientRect()
    if (!r.width || !r.height) return
    const pt = minimapToWorld(frameRef.current, {
      x: ((e.clientX - r.left) * W) / r.width,
      y: ((e.clientY - r.top) * H) / r.height,
    })
    onJump?.(pt)
  }

  return (
    <div
      className="rounded-lg border border-ui-line bg-ui-surface p-1.5 shadow-e2"
      data-testid="pt-minimap"
    >
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="block h-auto max-w-full cursor-pointer"
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture?.(e.pointerId)
          jump(e)
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) jump(e)
        }}
      >
        <path d={d} fill="rgb(var(--ui-text-3) / 0.45)" />
        {sel && (
          <rect
            x={sel.x * frame.scale + frame.ox}
            y={sel.y * frame.scale + frame.oy}
            width={Math.max(2, NODE_W * frame.scale)}
            height={Math.max(2, CARD_H * frame.scale)}
            fill="rgb(var(--ui-accent))"
          />
        )}
        <rect
          ref={rectRef}
          x="0"
          y="0"
          width="0"
          height="0"
          rx="2"
          fill="rgb(var(--ui-accent) / 0.08)"
          stroke="rgb(var(--ui-accent))"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  )
}
