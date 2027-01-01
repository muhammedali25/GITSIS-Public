import { themeTraits } from './themeTraits.js'
import { prefersReducedMotion } from './motion.js'
import { createRefraction } from './glassLens.js'
import { watchPanelGlass } from './panelGlass.js'
import { normalizeGlass, OPAQUE_GLASS_QUERY, supportsRefraction } from './modernGlass.js'

// The runtime owns a single SVG host. Dropping it also releases the cached maps.
let optics
export const refracts = () =>
  themeTraits().glass &&
  supportsRefraction() &&
  !window.matchMedia?.(OPAQUE_GLASS_QUERY)?.matches &&
  document.documentElement.dataset.glass !== 'soft'

export function applySelection(el) {
  if (!prefersReducedMotion() && refracts()) optics?.apply(el, 'selection')
}

export function watchGlass() {
  const root = document.documentElement
  const queries = [OPAQUE_GLASS_QUERY, '(prefers-reduced-motion: reduce)'].map((q) =>
    window.matchMedia?.(q),
  )
  let stop
  function clear() {
    stop?.()
    stop = undefined
    optics?.remove()
    optics = undefined
  }
  function update() {
    const settings = normalizeGlass({
      refraction: Number(root.dataset.refraction ?? NaN),
      sharpness: Number(root.dataset.sharpness),
      blur: Number(root.dataset.blur),
    })
    // Kırılma 0 ise süzgeç hiç kurulmaz; CSS'in düz bulanıklığı kalır.
    if (!refracts() || settings.refraction === 0) return clear()
    optics ??= createRefraction()
    optics.setSettings(settings)
    stop ??= watchPanelGlass(optics)
  }
  const observer = new MutationObserver(update)
  observer.observe(root, {
    attributeFilter: [
      'data-glass',
      'data-motion',
      'data-refraction',
      'data-sharpness',
      'data-blur',
    ],
  })
  queries.forEach((q) => q?.addEventListener?.('change', update))
  update()
  return () => {
    observer.disconnect()
    queries.forEach((q) => q?.removeEventListener?.('change', update))
    clear()
  }
}

// A slow scrolling session only reduces the lens temporarily. Do not carry a
// hardware measurement across tabs or sessions, or override accessibility.
export const retryGlass = () => window.dispatchEvent(new Event('gitsis:retry-glass'))
export function watchFrames() {
  const root = document.documentElement
  let last = 0,
    frame = 0,
    slow = 0,
    timer = 0,
    cooldown = 45000
  let gaps = []
  function reset() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    last = frame = slow = 0
    gaps = []
    delete root.dataset.glass
  }
  function tick(now) {
    if (document.hidden || !refracts()) return reset()
    if (last) gaps.push(now - last)
    last = now
    if (gaps.length < 24) {
      frame = requestAnimationFrame(tick)
      return
    }
    frame = last = 0
    const middle = gaps.sort((a, b) => a - b)[12]
    gaps = []
    slow = middle > 24 ? slow + 1 : 0
    if (slow < 3) return
    root.dataset.glass = 'soft'
    timer = window.setTimeout(reset, cooldown)
    cooldown = Math.min(300000, cooldown * 2)
  }
  function onScroll() {
    if (!frame && refracts() && !document.hidden) frame = requestAnimationFrame(tick)
  }
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('gitsis:retry-glass', reset)
  return () => {
    window.removeEventListener('scroll', onScroll, { capture: true })
    window.removeEventListener('gitsis:retry-glass', reset)
    reset()
  }
}
