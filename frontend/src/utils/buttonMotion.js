import oa09Motion from './oa09Motion.js'
import { prefersReducedMotion, subscribeMotion } from './motion.js'

export const quiet = () => prefersReducedMotion() || document.hidden
export const motion = oa09Motion(quiet)

// Only active work subscribes. A hidden tab or a change in motion settings
// must also dispose of decorations that outlive their React owner.
const disposers = new Set()
let unsubscribe
export function untilQuiet(dispose) {
  if (!disposers.size) {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const change = () => {
      if (quiet()) for (const stop of [...disposers]) stop()
    }
    const off = subscribeMotion(change)
    if (media?.addEventListener) media.addEventListener('change', change)
    else media?.addListener?.(change)
    document.addEventListener('visibilitychange', change)
    window.addEventListener('pagehide', clear)
    unsubscribe = () => {
      off()
      if (media?.removeEventListener) media.removeEventListener('change', change)
      else media?.removeListener?.(change)
      document.removeEventListener('visibilitychange', change)
      window.removeEventListener('pagehide', clear)
    }
  }
  function stop() {
    if (!disposers.delete(stop)) return
    if (!disposers.size) unsubscribe()
    dispose()
  }
  disposers.add(stop)
  return stop
}
function clear() {
  for (const stop of [...disposers]) stop()
}

const tracksByNode = new WeakMap()
export function watchMotion(elements, cleanup) {
  const targets = elements.filter(Boolean)
  const tracks = targets
    .flatMap((el) => el.getAnimations?.() || [])
    .filter((a) => a.playState === 'running' || a.pending)
  const stop = untilQuiet(() => {
    for (const el of targets) {
      if (tracksByNode.get(el) !== stop) continue
      tracksByNode.delete(el)
      motion.stop(el)
    }
    cleanup?.()
  })
  for (const el of targets) tracksByNode.set(el, stop)
  Promise.allSettled(tracks.map((a) => a.finished)).then(stop)
  return stop
}

// Detach a non-interactive impression only for actions that can leave a route.
// Keep the original in layout and hide its paint until the impression ends.
const impressions = new WeakMap()
function impression(source, child, className) {
  impressions.get(source)?.()
  const b = source.getBoundingClientRect()
  const s = getComputedStyle(source)
  const mark = document.createElement('span')
  mark.setAttribute('aria-hidden', 'true')
  mark.inert = true
  mark.className = 'oa9-impression ' + className
  Object.assign(mark.style, {
    left: b.left + 'px',
    top: b.top + 'px',
    width: b.width + 'px',
    height: b.height + 'px',
    color: s.color,
    font: s.font,
    borderRadius: s.borderRadius,
  })
  mark.append(child)
  const dialog = source.closest('dialog[open]')
  ;(dialog || document.body).append(mark)
  source.setAttribute('data-oa9-print', '')
  const remove = () => {
    mark.remove()
    source.removeAttribute('data-oa9-print')
    impressions.delete(source)
  }
  impressions.set(source, remove)
  return { mark, remove }
}

export function stamp(button) {
  if (quiet() || !button.animate) return
  const glyph = button.querySelector('svg').cloneNode(true)
  const { mark, remove } = impression(button, glyph, 'oa9-seal')
  const css = getComputedStyle(button)
  mark.style.background = css.backgroundColor
  mark.style.setProperty('--oa9-ring', css.backgroundColor)
  const ring = document.createElement('i')
  mark.append(button.textContent, ring)
  const path = glyph.querySelector('path')
  path.setAttribute('pathLength', '1')
  let disposed = false
  const stop = untilQuiet(() => {
    disposed = true
    ;[mark, path, ring].forEach((el) => motion.stop(el))
    remove()
  })
  impressions.set(button, stop)
  motion.press(mark).finished.then(() => {
    if (disposed) return
    const end = motion.done(mark, path, ring)
    if (end) end.finished.then(stop, stop)
    else stop()
  }, stop)
}

export function tunnel(button) {
  const arrow = button.querySelector('[data-oa9-arrow]')
  if (!arrow || quiet() || !arrow.animate) return
  const image = arrow.firstElementChild.cloneNode(true)
  const { remove } = impression(arrow, image, 'oa9-tunnel')
  motion.arrow(image)
  impressions.set(arrow, watchMotion([image], remove))
}

export function point(el) {
  if (!el?.isConnected) return null
  const b = el.getBoundingClientRect()
  const x = b.left + b.width / 2,
    y = b.top + b.height / 2
  if (!b.width || !b.height || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null
  const scroll = el.closest('.gx-rail-scroll,.gx-palette-scroll')
  const bounds = scroll?.getBoundingClientRect()
  if (bounds && (y < bounds.top || y > bounds.bottom)) return null
  return { x, y }
}

const flights = new WeakMap()
export function flyTo(origin, target, glyph, reverse, arrive, owner = target) {
  if (!owner) return
  flights.get(owner)?.()
  const end = point(target)
  const pop = () => {
    arrive?.()
    if (target?.isConnected && !quiet()) {
      motion.pulse(target)
      return watchMotion([target])
    }
  }
  if (quiet() || !origin || !end || !glyph || Math.hypot(origin.x - end.x, origin.y - end.y) < 6)
    return pop()
  const copy = glyph.cloneNode(true)
  copy.setAttribute('width', '20')
  copy.setAttribute('height', '20')
  copy.removeAttribute('data-oa6')
  const layer = document.createElement('span')
  layer.className = 'oa9-flight'
  layer.setAttribute('aria-hidden', 'true')
  layer.inert = true
  layer.append(copy)
  ;(target.closest('dialog[open]') || document.body).append(layer)
  const dx = end.x - origin.x,
    dy = end.y - origin.y
  const lift = Math.max(0, Math.min(43, Math.abs(dx) * 0.35, Math.min(origin.y, end.y) - 15))
  let completed = false
  const stop = untilQuiet(() => {
    motion.stop(layer)
    layer.remove()
    flights.delete(owner)
    if (completed) pop()
    else if (quiet()) arrive?.()
  })
  flights.set(owner, stop)
  const animation = motion.fly(layer, origin.x - 10, origin.y - 10, dx, dy, lift, reverse ? -1 : 1)
  function finish() {
    completed = true
    stop()
  }
  if (animation) animation.finished.then(finish, stop)
  else finish()
  return stop
}
export function cancelFlight(owner) {
  flights.get(owner)?.()
}
