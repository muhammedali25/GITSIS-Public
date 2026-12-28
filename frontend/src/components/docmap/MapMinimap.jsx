// ============================================================================
//  MapMinimap.jsx — Sağ altta küçük genel bakış: bloklar + görünen alan çerçevesi. Tıklamak ya
//  da sürüklemek o noktayı ortaya getirir. Yalnız işaretçi kolaylığıdır (klavyede yakınlaştırma
//  grubu ve ok tuşları var); 4'ten az belgede çizilmez. Yerini ve bu kararı çağıran verir.
// ============================================================================
import { useRef } from 'react'
import { NODE_H, NODE_W, boundsOf } from './engine/index.js'
import {
  MINIMAP_H,
  MINIMAP_W,
  centerOn,
  localPoint,
  minimapFrame,
  minimapToWorld,
  unionBox,
  viewportWorld,
} from './mapMath.js'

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
  // Haritanın bütünü görünürken çerçeve bir şey söylemez, çizilmez.
  const whole = nodes.every(
    ({ x, y }) =>
      x >= vpBox.x &&
      y >= vpBox.y &&
      x + NODE_W <= vpBox.x + vpBox.w &&
      y + NODE_H <= vpBox.y + vpBox.h,
  )

  const go = (e) => {
    const rect = ref.current?.getBoundingClientRect()
    const at = minimapToWorld(f, localPoint(e, rect))
    // Dışarı sürüklenince harita kartların bittiği yerde durur, boşluğa gitmez.
    const b = boundsOf(nodes)
    const world = {
      x: Math.min(b.x + b.w, Math.max(b.x, at.x)),
      y: Math.min(b.y + b.h, Math.max(b.y, at.y)),
    }
    onView(centerOn(view, world, viewport))
  }

  return (
    <svg
      ref={ref}
      width={MINIMAP_W}
      height={MINIMAP_H}
      viewBox={`0 0 ${MINIMAP_W} ${MINIMAP_H}`}
      aria-label={label}
      role="img"
      data-testid="dm-minimap"
      data-dm-overlay=""
      className="gx-map-mini pointer-events-auto rounded-lg border border-ui-line bg-ui-surface shadow-e2"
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
        rx={4}
        fill="rgb(var(--ui-accent) / 0.08)"
        stroke="rgb(var(--ui-accent) / 0.8)"
        strokeWidth={1}
        opacity={whole ? 0 : 1}
      />
    </svg>
  )
}
