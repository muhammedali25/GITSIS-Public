import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useLayoutEffect, useRef } from 'react'
import { themeTraits } from '../../utils/themeTraits.js'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'

// A critically damped spring keeps its velocity when the destination changes.
// Integrate elapsed seconds directly so a slow frame does not change the path.
function advance(position, velocity, target, seconds) {
  const rate = themeTraits().glass ? 32 : 17
  const decay = Math.exp(-rate * seconds)
  let moving = false
  for (const key of Object.keys(target)) {
    const distance = position[key] - target[key]
    const slope = velocity[key] + rate * distance
    const offset = (distance + slope * seconds) * decay
    velocity[key] = (velocity[key] - rate * slope * seconds) * decay
    position[key] = target[key] + offset
    if (Math.abs(offset) > 0.05 || Math.abs(velocity[key]) > 0.5) moving = true
  }
  return moving
}

export default function RailTrack({ children }) {
  const track = useRef(null)
  const cursor = useRef(null)

  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return
    const root = track.current
    const indicator = cursor.current
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let selected, target, position, velocity, frame, lastTime, started

    function paint() {
      const { x, y, width, height } = position
      indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`
      indicator.style.width = width + 'px'
      indicator.style.height = height + 'px'
    }

    function settle() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = null
      velocity = { x: 0, y: 0, width: 0, height: 0 }
      position = target && { ...target }
      if (position) paint()
    }

    function tick(time) {
      const elapsed = Math.max(0, time - lastTime) / sure(motionDuration(1000))
      lastTime = time
      if (themeTraits().glass && time - started >= sure(motionDuration(240))) return settle()
      if (!advance(position, velocity, target, elapsed)) return settle()
      paint()
      frame = requestAnimationFrame(tick)
    }

    function measure() {
      const previous = selected
      selected =
        root.querySelector('.gx-rail-button[aria-current="page"]:not(.gx-rail-list[inert] *)') ||
        root.querySelector('.gx-rail-button[data-rail-active][aria-expanded]')
      const row = selected?.getBoundingClientRect()
      if (!row?.width || !row.height || prefersReducedMotion()) {
        root.removeAttribute('data-tracking')
        target = null
        return settle()
      }
      const bounds = root.getBoundingClientRect()
      const list = selected.closest('.gx-rail-list')
      // A newly opened child can still be below the expanding clip edge.
      const top = list
        ? Math.min(row.top, list.getBoundingClientRect().bottom - row.height)
        : row.top
      target = {
        x: row.left - bounds.left,
        y: top - bounds.top,
        width: row.width,
        height: row.height,
      }
      root.setAttribute('data-tracking', '')
      if (frame != null) return
      if (!position || previous === selected || document.hidden) return settle()
      started = lastTime = performance.now()
      frame = requestAnimationFrame(tick)
    }

    // The track scrolls with the rows. Only changes to the menu or its layout
    // require measurements, never a scroll listener or a document-wide overlay.
    const sizes = new ResizeObserver(measure)
    function watchRows() {
      sizes.disconnect()
      sizes.observe(root)
      root
        .querySelectorAll('.gx-rail-list, .gx-rail-button, .gx-rail-action')
        .forEach((node) => sizes.observe(node))
    }
    const changes = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList')) watchRows()
      measure()
    })
    changes.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-current', 'data-rail-active', 'inert'],
    })
    watchRows()
    measure()
    const unsubscribe = subscribeMotion(measure)
    motion?.addEventListener?.('change', measure)
    return () => {
      sizes.disconnect()
      changes.disconnect()
      unsubscribe()
      motion?.removeEventListener?.('change', measure)
      if (frame != null) cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div ref={track} className="gx-rail-track relative flex min-h-full shrink-0 flex-col">
      <div className="pointer-events-none absolute inset-0 overflow-clip" aria-hidden="true">
        <div ref={cursor} className="gx-rail-cursor" />
      </div>
      {children}
    </div>
  )
}
