import { forwardRef, useImperativeHandle, useState } from 'react'
import { edgePath, edgePathToPoint, nodeRect, worldToScreen } from './engine/index.js'
import { inwardAngle } from './mapMath.js'

const ARROW = 'M 0 0 L -11 -6 L -8 0 L -11 6 Z'

function arrowAt(tip, angle) {
  const x = tip.x + Math.cos(angle) * 3
  const y = tip.y + Math.sin(angle) * 3
  return `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})`
}

// A free pointer updates just this preview, not every document and connection.
// The map only needs a render when the hovered card or captured port changes.
const MapRubber = forwardRef(function MapRubber(
  { linking, picker, display, targets, obstacles, canCreate, view, newLabel },
  ref,
) {
  const [cursor, setCursor] = useState(null)
  useImperativeHandle(ref, () => ({ move: (point) => setCursor({ linking, point }) }), [linking])
  const rect = (id) => nodeRect(display.get(id))
  let ep
  let arrow
  let ghost
  if (linking) {
    const { fromId, keyboard, candidateId, hoverId, port, blocked } = linking
    const target = keyboard ? candidateId : hoverId
    if (!targets) return null
    const option = targets.get(target)
    if (option?.valid && !option.reverseOnly) {
      ep = edgePath(rect(fromId), rect(target), obstacles, {
        fromPort: linking.fromPort,
        toPort: port,
      })
      arrow = 'to'
    } else {
      if (keyboard) return null
      const point = cursor?.linking === linking ? cursor.point : linking.point
      ep = edgePathToPoint(rect(fromId), point, linking.fromPort)
      if (!target && !blocked && canCreate) {
        arrow = 'from'
        ghost = point
      }
    }
  } else if (picker?.mode === 'link') {
    ep = edgePath(rect(picker.fromId), rect(picker.toId), obstacles, {
      fromPort: picker.fromPort,
      toPort: picker.port,
    })
    arrow = 'to'
  } else if (picker?.mode === 'create') {
    ep = edgePathToPoint(rect(picker.fromId), picker.world, picker.fromPort)
    arrow = picker.reverse ? 'to' : 'from'
    ghost = picker.world
  } else return null

  const ghostAt = ghost && worldToScreen(view, ghost)
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <g
          transform={`translate(${view.x} ${view.y}) scale(${view.k})`}
          className="text-ui-accent"
          data-testid="dm-rubber"
          data-arrow={arrow}
        >
          <path
            className="dm-rubber"
            d={ep.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
          />
          {arrow ? (
            <path
              d={ARROW}
              transform={
                arrow === 'to'
                  ? arrowAt(ep.to, ep.angle)
                  : arrowAt(ep.from, inwardAngle(ep.fromPort))
              }
              fill="currentColor"
            />
          ) : (
            <circle cx={ep.to.x} cy={ep.to.y} r={4} fill="currentColor" />
          )}
        </g>
      </svg>
      {ghostAt && (
        <div
          aria-hidden="true"
          data-testid="dm-ghost"
          className="dm-ghost pointer-events-none absolute left-0 top-0 z-10 rounded-lg border-2 border-dashed border-ui-accent bg-ui-surface px-3 py-1.5 text-xs font-semibold text-ui-accent-soft-fg shadow-e2"
          style={{ transform: `translate(${ghostAt.x}px, ${ghostAt.y}px) translate(-50%, -50%)` }}
        >
          {newLabel}
        </div>
      )}
    </>
  )
})

export default MapRubber
