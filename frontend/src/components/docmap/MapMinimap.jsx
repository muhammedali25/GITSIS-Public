// ============================================================================
//  MapMinimap.jsx — Sağ altta küçük genel bakış: bloklar + görünen alan çerçevesi. Tıklamak ya
//  da sürüklemek o noktayı ortaya getirir. Yalnız işaretçi kolaylığıdır (klavyede araç kümesi ve
//  ok tuşları var); 4'ten az belgede çizilmez (çağıran karar verir).
// ============================================================================
import { useRef } from 'react'
import { NODE_H, NODE_W, boundsOf } from './engine/index.js'
import {
  centerOn,
  localPoint,
  minimapFrame,
  minimapToWorld,
  unionBox,
  viewportWorld,
} from './mapMath.js'

export const MINIMAP_W = 176
export const MINIMAP_H = 112

export default function MapMinimap({ positions, view, viewport, onView, label, selectedId }) {
  const ref = useRef(null)
  const drag = useRef(false)
  // Sürükleme boyunca çerçeve sabit kalır (görünüm değiştikçe ölçek kaymasın).
  const frozen = useRef(null)
  const nodes = [...positions.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y }))
  const vpBox = viewportWorld(view, viewport)
  const frame = minimapFrame(unionBox(boundsOf(nodes), vpBox), MINIMAP_W, MINIMAP_H)
  const f = frozen.current || frame
  const s = f.scale

  const go = (e) => {
    const rect = ref.current?.getBoundingClientRect()
    const world = minimapToWorld(f, localPoint(e, rect))
    onView(centerOn(view, world, viewport))
  }

  return (
    <svg
      ref={ref}
      width={MINIMAP_W}
      height={MINIMAP_H}
      aria-label={label}
      role="img"
      data-testid="dm-minimap"
      data-dm-overlay=""
      className="absolute bottom-3 right-3 z-10 rounded-lg border border-ui-line bg-ui-surface shadow-e2"
      onPointerDown={(e) => {
        e.stopPropagation()
        drag.current = true
        frozen.current = frame
        e.currentTarget.setPointerCapture?.(e.pointerId)
        go(e)
      }}
      onPointerMove={(e) => drag.current && go(e)}
      onPointerUp={(e) => {
        drag.current = false
        frozen.current = null
        e.currentTarget.releasePointerCapture?.(e.pointerId)
      }}
      onPointerCancel={() => {
        drag.current = false
        frozen.current = null
      }}
    >
      {nodes.map((n) => (
        <rect
          key={n.id}
          x={n.x * s + f.ox}
          y={n.y * s + f.oy}
          width={Math.max(2, NODE_W * s)}
          height={Math.max(2, NODE_H * s)}
          rx={2}
          fill={n.id === selectedId ? 'rgb(var(--ui-accent))' : 'rgb(var(--ui-text-3) / 0.75)'}
        />
      ))}
      <rect
        x={vpBox.x * s + f.ox}
        y={vpBox.y * s + f.oy}
        width={Math.max(4, vpBox.w * s)}
        height={Math.max(4, vpBox.h * s)}
        rx={3}
        fill="rgb(var(--ui-accent) / 0.08)"
        stroke="rgb(var(--ui-accent))"
        strokeWidth={1.5}
      />
    </svg>
  )
}
