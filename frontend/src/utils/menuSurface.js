import { canMove } from './navigationMotion.js'
import { subscribeMotion, themeMs } from './motion.js'
import { themeTraits } from './themeTraits.js'
import { raise } from './topLayer.js'

const quiet =
  '(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)'
const openSurfaces = new WeakMap()
const allowed = () => canMove() && !window.matchMedia?.(quiet)?.matches
const timing = {
  button: { show: 430, hide: 240, delay: 145, text: 175 },
  point: { show: 230, hide: 135, delay: 60, text: 100 },
}

// A detached, inert copy is the only surface alive during exit. Never block
// the following click, even if preferences change while it is closing.
function watch(tracks, finish) {
  const query = window.matchMedia?.(quiet)
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    if (query?.removeEventListener) query.removeEventListener('change', stop)
    else query?.removeListener?.(stop)
    document.removeEventListener('visibilitychange', stop)
    unsubscribe()
    for (const track of tracks) track.cancel()
    finish?.()
  }
  const unsubscribe = subscribeMotion(stop)
  if (query?.addEventListener) query.addEventListener('change', stop)
  else query?.addListener?.(stop)
  document.addEventListener('visibilitychange', stop)
  tracks[0].onfinish = tracks[0].oncancel = stop
  return stop
}

export function openMenuSurface(frame, anchor, context) {
  const surface = frame?.firstElementChild
  const glass = themeTraits().glass
  if (!glass || !frame?.hasAttribute('data-menu-frame') || !surface || openSurfaces.has(frame))
    return
  const point = context && anchor.bottom === anchor.top
  const key = context ? 'point' : 'button'
  const box = frame.getBoundingClientRect()
  if (!box.width || !box.height) return
  // All origins are in viewport CSS pixels, including after scroll/zoom.
  const down = box.top + box.height / 2 >= (anchor.top + anchor.bottom) / 2
  const x = anchor.left + (point ? 0 : (anchor.width || 0) / 2) - box.left
  const y = (point ? anchor.top : down ? anchor.bottom : anchor.top) - box.top
  surface.style.transformOrigin = x + 'px ' + y + 'px'
  const record = { key }
  openSurfaces.set(frame, record)
  if (!allowed()) return
  let { show, delay, text } = timing[key]
  // Düğmeden açılan menü ortak menü süresini kullanır.
  if (key === 'button') {
    const rate = themeMs('--ot-sure-menu', show) / show
    show *= rate
    delay *= rate
    text *= rate
  }
  const tracks = [
    surface.animate(
      [
        { opacity: 0, transform: 'scale(.09,.035)', borderRadius: '60px' },
        { opacity: 1, transform: 'scale(.41,.24)', borderRadius: '44px', offset: 0.23 },
        { transform: 'scale(.985,1.018)', borderRadius: '20px', offset: 0.72 },
        { transform: 'scale(1.008,.997)', borderRadius: '18px', offset: 0.88 },
        { opacity: 1, transform: 'none', borderRadius: '18px' },
      ],
      { duration: show, easing: 'cubic-bezier(.2,.65,.32,1)' },
    ),
  ]
  for (const row of surface.children)
    tracks.push(
      row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: text, delay, fill: 'backwards' }),
    )
  record.stop = watch(tracks)
}

export function leaveMenuSurface(frame) {
  const original = frame.firstElementChild
  const data = openSurfaces.get(frame)
  openSurfaces.delete(frame)
  if (!data || !original) return
  const box = frame.getBoundingClientRect()
  const prior = getComputedStyle(original)
  const start = { transform: prior.transform, opacity: prior.opacity }
  data.stop?.()
  if (!allowed() || !box.width || !box.height || frame.style.visibility === 'hidden') return
  const clone = frame.cloneNode(true)
  clone.classList.add('gx-leaving')
  clone.setAttribute('inert', '')
  clone.setAttribute('aria-hidden', 'true')
  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of [
      'id',
      'role',
      'aria-controls',
      'name',
      'data-testid',
      'tabindex',
      'autofocus',
      'for',
      'data-panel-lens',
      'data-context-panel',
      'data-tip',
    ])
      el.removeAttribute(attr)
    el.style.removeProperty('--panel-lens')
    el.style.pointerEvents = 'none'
  }
  Object.assign(clone.style, {
    left: box.left + 'px',
    top: box.top + 'px',
    bottom: 'auto',
    right: 'auto',
    width: box.width + 'px',
    height: box.height + 'px',
  })
  const surface = clone.firstElementChild
  frame.parentElement?.append(clone)
  if (!clone.isConnected) return
  if (clone.hasAttribute('popover')) raise(clone)
  surface.scrollTop = original.scrollTop
  const duration = timing[data.key].hide
  const tracks = [
    surface.animate([start, { opacity: 0, transform: 'scale(.09,.045)', borderRadius: '48px' }], {
      duration,
      easing: 'cubic-bezier(.46,.02,.82,.5)',
      fill: 'forwards',
    }),
  ]
  for (const row of surface.children)
    tracks.push(
      row.animate([{ opacity: getComputedStyle(row).opacity }, { opacity: 0 }], {
        duration: duration * 0.43,
        fill: 'forwards',
      }),
    )
  watch(tracks, () => clone.remove())
}
