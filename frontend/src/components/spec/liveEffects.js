import { motionDuration, sure } from '../../utils/motionTempo.js'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import './liveEffects.css'

export const motionOff = () =>
  typeof document === 'undefined' || document.hidden || prefersReducedMotion()

// Finish the current gesture once. Restoring visibility or motion must not replay it.
export function onMotionStop(stop) {
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const check = () => {
    if (motionOff()) stop()
  }
  const unsubscribe = subscribeMotion(check)
  media?.addEventListener?.('change', check)
  document.addEventListener('visibilitychange', check)
  return () => {
    unsubscribe()
    media?.removeEventListener?.('change', check)
    document.removeEventListener('visibilitychange', check)
  }
}

export function visibleBlock(block) {
  if (!block?.isConnected || block.closest('[hidden]')) return false
  if (block.checkVisibility?.({ contentVisibilityAuto: true }) === false) return false
  const rect = block.getBoundingClientRect()
  const bounds = block.closest('[data-window-scroll]')?.getBoundingClientRect()
  return rect.bottom > (bounds?.top ?? 0) && rect.top < (bounds?.bottom ?? window.innerHeight)
}

// Only measure the requested element. A clipped, covered or background tab is not a target.
export function visibleBox(element) {
  if (!element?.isConnected || document.hidden || !document.elementFromPoint) return null
  const box = element.getBoundingClientRect()
  if (!box.width || !box.height) return null
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return hit && element.contains(hit) ? box : null
}

// A decorative layer contains no names, comments or copies of document content.
export function flyMarker(source, destination, shape, color, onInterrupt) {
  if (!source || !destination || motionOff()) return
  const marker = document.createElement('span')
  marker.className = 'gs-flight gs-flight-' + shape
  marker.setAttribute('aria-hidden', 'true')
  const dx = source.left + source.width / 2 - destination.left - destination.width / 2
  const dy = source.top + source.height / 2 - destination.top - destination.height / 2
  Object.assign(marker.style, {
    top: destination.top + destination.height / 2 + 'px',
    left: destination.left + destination.width / 2 + 'px',
    color,
  })
  marker.style.setProperty('--gs-dx', dx + 'px')
  marker.style.setProperty('--gs-dy', dy + 'px')
  marker.style.setProperty('--gs-width', Math.min(source.width, 360) + 'px')
  marker.style.setProperty('--gs-height', Math.min(source.height, 240) + 'px')
  let removed = false
  function remove() {
    if (removed) return
    removed = true
    clearTimeout(timer)
    unsubscribe()
    marker.removeEventListener('animationend', remove)
    marker.removeEventListener('animationcancel', interrupt)
    marker.remove()
    window.removeEventListener('scroll', interrupt, true)
    window.removeEventListener('resize', interrupt)
    document.removeEventListener('fullscreenchange', interrupt)
  }
  function interrupt() {
    remove()
    onInterrupt?.()
  }
  const unsubscribe = onMotionStop(interrupt)
  const timer = setTimeout(remove, sure(motionDuration(700)))
  marker.addEventListener('animationend', remove)
  marker.addEventListener('animationcancel', interrupt)
  window.addEventListener('scroll', interrupt, true)
  window.addEventListener('resize', interrupt)
  document.addEventListener('fullscreenchange', interrupt)
  const host = document.fullscreenElement || document.body
  host.appendChild(marker)
  return remove
}
