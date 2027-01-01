import { motionDuration } from './motionTempo.js'
import { flushSync } from 'react-dom'
import { prefersReducedMotion, subscribeMotion } from './motion.js'

export const canMove = () =>
  typeof document !== 'undefined' &&
  !document.hidden &&
  typeof Element.prototype.animate === 'function' &&
  !prefersReducedMotion()

export const easeOut = 'cubic-bezier(.2,.76,.24,1)'

function interruptOnMotionChange(stop) {
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const unsubscribe = subscribeMotion(stop)
  media?.addEventListener?.('change', stop)
  return () => {
    unsubscribe()
    media?.removeEventListener?.('change', stop)
  }
}

export function visibleRect(element) {
  const rect = element?.getBoundingClientRect?.()
  return rect?.width &&
    rect.height &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight
    ? rect
    : null
}

// A single, content-free surface. Never clone interactive controls, drafts or document IDs.
export function bridge(from, to, kind = 'page', duration = 320) {
  if (!from || !to || !canMove()) return
  const ghost = document.createElement('span')
  ghost.className = 'gx-motion-bridge gx-flight-' + kind
  ghost.setAttribute('aria-hidden', 'true')
  const width = Math.max(from.width, to.width)
  const height = Math.max(from.height, to.height)
  Object.assign(ghost.style, { width: width + 'px', height: height + 'px' })
  const position = (r) =>
    'translate(' +
    r.left +
    'px,' +
    r.top +
    'px) scale(' +
    r.width / width +
    ',' +
    r.height / height +
    ')'
  document.body.append(ghost)
  let animation
  let unsubscribe
  // Deleting the last visible row can scroll its list as the modal closes.
  // The departure is fixed. Only a moving destination invalidates the flight.
  const captureScroll = kind !== 'page' && kind !== 'bin'
  const targetRail = kind === 'bin' ? document.querySelector('.gx-rail') : null
  const stop = () => {
    unsubscribe?.()
    window.removeEventListener('scroll', stop, captureScroll)
    targetRail?.removeEventListener('scroll', stop)
    window.removeEventListener('resize', stop)
    ghost.remove()
  }
  try {
    animation = ghost.animate(
      [
        { transform: position(from), opacity: 0.74 },
        kind === 'bin' ? { opacity: 1, offset: 0.82 } : { opacity: 0.42, offset: 0.6 },
        { transform: position(to), opacity: 0 },
      ],
      {
        duration: motionDuration(duration),
        easing:
          kind === 'bin'
            ? 'cubic-bezier(.35,.05,.3,1)'
            : kind === 'rail'
              ? 'cubic-bezier(.24,.85,.35,1.09)'
              : easeOut,
      },
    )
    animation.onfinish = animation.oncancel = stop
    unsubscribe = interruptOnMotionChange(stop)
    window.addEventListener('scroll', stop, captureScroll)
    targetRail?.addEventListener('scroll', stop)
    window.addEventListener('resize', stop)
    return () => {
      animation.cancel()
      stop()
    }
  } catch {
    // Optional motion must never turn a successful server response into an error.
    stop()
  }
}

let transition

// Invoke only after the server has accepted the operation.
export function moveToBin(id, restore = false, file = false) {
  if (!canMove() || !/^[\w-]+$/.test(id)) return
  const docs = file ? 'subnav-document-library' : 'subnav-spec-documents'
  const destination = restore ? docs : 'rail-trash'
  const panel = document.querySelector('.gx-rail')
  const button = (panel || document).querySelector('[data-testid="' + destination + '"]')
  if (!button || button.closest('[inert], [hidden], [aria-hidden="true"]')) return
  const icon = visibleRect(button.querySelector('.gx-rail-icon') || button)
  if (!icon) return
  const x = icon.left + icon.width / 2
  const y = icon.top + icon.height / 2
  for (const viewport of [panel, button.closest('.gx-rail-list')]) {
    if (!viewport) continue
    const bounds = viewport.getBoundingClientRect()
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return
  }
  const row = Array.from(document.querySelectorAll('[data-motion-doc="' + id + '"]'))
    .map(visibleRect)
    .find(Boolean)
  if (!row) return
  const stamp = (cx, cy, size) => ({
    left: cx - size / 2,
    top: cy - size * 0.6,
    width: size,
    height: size * 1.2,
  })
  const left = Math.max(0, row.left)
  const width = Math.min(window.innerWidth, row.right) - left
  const start = stamp(left + Math.min(104, width / 2), row.top + row.height / 2, restore ? 23 : 38)
  bridge(start, stamp(x, y, 14), 'bin', 540)
}

// Take the new snapshot in its final palette. Finishing only paint transitions
// leaves an in-progress drag, a panel opening and other layout motion intact.
function settlePalette() {
  if (typeof document.getAnimations !== 'function') return
  // Read the complete set before finishing any of them so style reads and
  // writes don't alternate for every card in the map.
  const paint = document.getAnimations().filter((effect) => {
    const property = effect.transitionProperty
    return (
      property &&
      /(?:color|shadow)$|^(?:fill|stroke)$/.test(property) &&
      effect.playState === 'running' &&
      effect.playbackRate > 0
    )
  })
  for (const effect of paint) effect.finish()
}

let swap

/** Gece / gündüz geçişi sürerken `ready` sözü; mercek aynı karede başlasın diye. */
export const themeSwap = () => swap

// Modern gece / gündüz: sayfanın tamamı düğmedeki mercekle aynı 1800 ms ve eğriyle geçer
// (motion-feedback.css data-ot-gece). Animasyon hızı ayarı bunu değiştirmez. İlk basış, tuş ya da
// kaydırma geçişi hemen tamamlar; basış altındaki öğeye iletilir, yazarken odak yerinde kalır.
export function swapTheme(apply) {
  swap?.skipTransition()
  const root = document.documentElement
  if (
    !document.startViewTransition ||
    root.dataset.palette !== 'modern' ||
    !canMove() ||
    transition
  )
    return apply()
  root.dataset.otGece = ''
  let view
  try {
    view = swap = document.startViewTransition(() => {
      flushSync(apply)
      settlePalette()
    })
  } catch {
    delete root.dataset.otGece
    return apply()
  }
  const events = ['pointerdown', 'keydown', 'wheel']
  const options = { capture: true, passive: false }
  // Geçiş sırasında basış <html>'e düşer.
  const finish = (event) => {
    if (event.type === 'pointerdown' && event.target === root) event.preventDefault()
    view.skipTransition()
  }
  const forward = (event) => {
    if (event.target !== root || !event.isTrusted) return
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    if (!hit || hit === root) return
    const target =
      hit.closest('input, select, textarea, button, a, [tabindex], [contenteditable="true"]') || hit
    target.focus?.({ preventScroll: true })
    target.click?.()
  }
  view.ready.then(
    () => {
      for (const type of events) document.addEventListener(type, finish, options)
      document.addEventListener('click', forward, true)
    },
    () => {},
  )
  const unsubscribe = interruptOnMotionChange(() => view.skipTransition())
  const end = () => {
    unsubscribe()
    for (const type of events) document.removeEventListener(type, finish, options)
    // Geçişi kesen basışın tıklaması geçiş bittikten sonra gelir.
    setTimeout(() => document.removeEventListener('click', forward, true), 600)
    if (swap !== view) return
    swap = undefined
    delete root.dataset.otGece
  }
  view.finished.then(end, end)
}

export function revealTheme(event, apply) {
  // Modern'de geçişi swapTheme yapar (useColorMode); iki görünüm geçişi üst üste binmez.
  if (document.documentElement.dataset.palette === 'modern') return apply()
  if (!document.startViewTransition || !canMove()) return apply()
  if (transition) {
    transition.skipTransition()
    return apply()
  }
  const root = document.documentElement
  const rect =
    visibleRect(event?.currentTarget) ||
    (document.activeElement !== document.body && visibleRect(document.activeElement))
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth - 32
  const y = rect ? rect.top + rect.height / 2 : 24
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  const origin = x + 'px ' + y + 'px'
  const extent = Math.ceil(radius) + 'px'
  const nativeClip =
    typeof KeyframeEffect !== 'undefined' && 'pseudoElement' in KeyframeEffect.prototype
  let unsubscribe
  let wave
  let applied = false
  const end = () => {
    unsubscribe?.()
    wave?.cancel()
    transition = undefined
    delete root.dataset.themeReveal
    if (!nativeClip) {
      root.style.removeProperty('--gx-origin')
      root.style.removeProperty('--gx-radius')
    }
  }
  try {
    transition = document.startViewTransition(() => {
      // Batch the reveal marker with the actual theme change, after the old
      // snapshot. Never propagate per-click geometry through the map tree.
      root.dataset.themeReveal = nativeClip ? 'native' : 'css'
      if (!nativeClip) {
        root.style.setProperty('--gx-origin', origin)
        root.style.setProperty('--gx-radius', extent)
      }
      applied = true
      flushSync(apply)
      settlePalette()
    })
    const active = transition
    const interrupt = () => {
      wave?.cancel()
      active.skipTransition()
    }
    unsubscribe = interruptOnMotionChange(interrupt)
    active.ready
      .then(() => {
        if (!nativeClip || transition !== active || !canMove()) return
        // Tema sade geçiş istiyorsa (--ui-theme-fade, ms) daire yerine yalnız solma.
        const fade = parseFloat(getComputedStyle(root).getPropertyValue('--ui-theme-fade'))
        wave = root.animate(
          fade
            ? { opacity: [0, 1] }
            : { clipPath: [`circle(0px at ${origin})`, `circle(${extent} at ${origin})`] },
          {
            id: 'gx-theme-wave',
            pseudoElement: '::view-transition-new(root)',
            duration: motionDuration(fade || 720),
            easing: 'cubic-bezier(0.36, 0.08, 0.22, 1)',
          },
        )
      })
      .catch(() => {})
    transition.finished.then(end, end)
  } catch {
    end()
    if (!applied) apply()
  }
}

let paletteSource
export function rememberCommand(option) {
  if (!canMove()) return
  paletteSource = { rect: visibleRect(option), time: performance.now() }
}

export function arriveAtHeading(heading, previous) {
  const command = paletteSource
  paletteSource = null
  if (!heading || !canMove() || (!previous && !command?.rect)) return
  // Breadcrumbs are secondary to the document. Read their position after the
  // new page has laid out, not halfway through mounting a full editor or map.
  if (typeof ResizeObserver !== 'function') return showArrival(heading, previous, command)
  let dispose
  let active = true
  const observer = new ResizeObserver(() => {
    observer.disconnect()
    if (!active || !heading.isConnected || !canMove()) return
    dispose = showArrival(heading, previous, command)
  })
  observer.observe(heading)
  return () => {
    active = false
    observer.disconnect()
    dispose?.()
  }
}

function showArrival(heading, previous, command) {
  const destination = visibleRect(heading)
  if (!destination) return
  if (command?.rect && performance.now() - command.time < 700) {
    const stop = bridge(command.rect, destination, 'command', 420)
    const settle = heading.animate([{ opacity: 0.5 }, { opacity: 1 }], {
      duration: motionDuration(330),
      delay: motionDuration(120),
      fill: 'backwards',
    })
    const unsubscribe = interruptOnMotionChange(() => settle.cancel())
    settle.onfinish = settle.oncancel = unsubscribe
    return () => {
      unsubscribe()
      stop?.()
      settle.cancel()
    }
  }
  // Stay within the unused part of the breadcrumb, never over the work surface.
  const nav = visibleRect(heading.closest('nav'))
  if (!previous || !nav || nav.right - destination.right < 112) return
  const trace = document.createElement('span')
  trace.className = 'gx-back-trace'
  trace.setAttribute('aria-hidden', 'true')
  trace.textContent = '↶  ' + previous
  trace.style.left = destination.right + 12 + 'px'
  trace.style.maxWidth = Math.min(200, nav.right - destination.right - 16) + 'px'
  trace.style.top = (destination.top + destination.bottom) / 2 - 12 + 'px'
  document.body.append(trace)
  const motion = trace.animate(
    [
      { opacity: 0, transform: 'translateY(-3px)' },
      { opacity: 1, transform: 'none', offset: 0.16 },
      { opacity: 1, offset: 0.68 },
      { opacity: 0, transform: 'translateY(-3px)' },
    ],
    { duration: motionDuration(1150) },
  )
  const stop = () => {
    unsubscribe()
    window.removeEventListener('resize', stop)
    trace.remove()
  }
  const unsubscribe = interruptOnMotionChange(stop)
  window.addEventListener('resize', stop)
  motion.onfinish = motion.oncancel = stop
  return () => {
    motion.cancel()
    stop()
  }
}
