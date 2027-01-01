// ============================================================================
//  iconMotion.js — Simgenin anlamına uygun hareketi (styles/motion-rail.css). Hangi parçanın nasıl
//  oynadığını simge kendi söyler: ya `rg-…` sınıfı taşır ya da `data-move` ile sırayla yazar
//  ("- up up:1": ilk çizgi durur, öbürleri sırayla yükselir). Bilgisi olmayan simge yaylanır.
//  Ortak simgeler tüm temalarda aynı hareketi kullanır. Diğerleri özgün hareketlerini korur.
// ============================================================================
import { canMove } from './navigationMotion.js'
import { subscribeMotion } from './motion.js'
import { oa6Play, oa6Stop } from './sharedIconMotion.js'

const CONTROL =
  '.gx-frame-search, button, a[href], summary, [role="button"], [role^="menuitem"], [role="tab"], [role="radio"], [role="option"]'
const MENU = '.gx-rail-button, .gx-rail-toggle, .gx-pin-page, .gx-admin-rail button'
// olcu.css `--ot-simge-sure`; değişken okunamazsa aynı değer.
const menuDuration = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ot-simge-sure')) || 720
const STANDALONE = ':is(.gx-prefs-head h1,.gx-palette-bar,.gx-page-bar h1) > svg[data-oa6]'
const MAX = 26

function dress(svg) {
  const parts = svg.dataset.move?.split(' ') ?? []
  const added = []
  for (const [i, el] of [...svg.children].entries()) {
    const [name, order = 0] = (parts[i] ?? '-').split(':')
    if (name !== '-') {
      el.classList.add(`rg-${name}`)
      el.style.setProperty('--n', order)
      added.push([el, `rg-${name}`])
    }
    // Çizilen parça kendi uzunluğu kadar kesiklenir; uzun çizgide boşluk kalmaz.
    if (el.classList.contains('rg-draw') && el.getTotalLength)
      el.style.setProperty('--len', Math.ceil(el.getTotalLength()) + 1)
  }
  return () => {
    for (const [el, name] of added) {
      el.classList.remove(name)
      el.style.removeProperty('--n')
      if (!el.classList.length) el.removeAttribute('class')
    }
    for (const el of svg.children) {
      el.style.removeProperty('--len')
      if (!el.style.length) el.removeAttribute('style')
    }
  }
}

/** Simge bir kez ve sonuna kadar oynar: fare erken çekilse de parça yarı yolda sıçramaz. */
function legacyPlay(svg) {
  if (svg?.hasAttribute('data-oa6')) return
  if (!svg?.getAnimations || 'play' in svg.dataset || 'modernPlay' in svg.dataset) return
  const shared =
    document.documentElement.dataset.palette === 'modern' &&
    (svg.dataset.modernGlyph || svg.dataset.iconAction)
  const flag = shared ? 'modernPlay' : 'play'
  const undress = shared ? null : dress(svg)
  svg.dataset[flag] = ''
  // Simgenin kendi sürekli hareketi beklenmez; yoksa işaret hiç kalkmazdı.
  const runs = svg
    .getAnimations({ subtree: true })
    .filter((a) => a.animationName?.startsWith(shared ? 'mg-' : 'rg-'))
  Promise.allSettled(runs.map((run) => run.finished)).then(() => {
    delete svg.dataset[flag]
    undress?.()
  })
}

// Never borrow an icon from a nested action (e.g. the favourite inside a
// search option), a trailing menu check or the application's own scene.
const BLOCKED = [
  ':disabled',
  '[aria-disabled=true]',
  '[aria-busy=true]',
  '[hidden]',
  '[inert]',
  '[data-still]',
  '[data-dragging]',
  '[data-lifted]',
  '[data-action-state=pending]',
  '.gx-leaving',
  '.animate-spin',
  '.eclipse-control',
  '.gx-brand-project',
  '.gx-action-mark:not([data-state=idle])',
  '.ProseMirror',
].join(',')

function iconOf(control) {
  if (control.matches(STANDALONE)) return control
  for (const el of control.querySelectorAll('svg')) {
    if (el.closest(CONTROL) !== control) continue
    if (!el.clientWidth || el.clientWidth > MAX) continue
    if (el.closest(BLOCKED) || el.classList.contains('gx-brand-mark')) return
    if (el.dataset.toolbarIcon === 'check' && control.querySelector('.gx-palette-mini')) return
    return el
  }
}

function keyOf(control, svg) {
  if (!svg.dataset.oa6) return
  if (control.dataset.oa6Command) return control.dataset.oa6Command
  if (control.dataset.displayTool === 'full' && control.getAttribute('aria-pressed') === 'true')
    return 'restore'
  if (svg.dataset.oa6 === 'forward') {
    if (svg.classList.contains('rotate-90')) return 'mode'
    if (svg.classList.contains('-rotate-90')) return 'up'
    if (svg.classList.contains('rotate-180')) return 'back'
  }
  return svg.dataset.oa6
}

// One event path for the app shell and its portals. The older navigation
// effects remain available only to SVGs without an OA-06 motion recipe.
export function watchIcons(glass = true) {
  const active = new Map()
  const contrast = window.matchMedia?.('(forced-colors: active)')
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let pending, timer
  const allowed = () => canMove() && !contrast?.matches
  const find = (target) => {
    const el = target?.closest?.(CONTROL) || target?.closest?.(STANDALONE)
    return el && !el.closest(BLOCKED) ? el : null
  }
  const interactive = (svg, control) =>
    svg.isConnected &&
    control.contains(svg) &&
    !svg.closest(BLOCKED) &&
    svg.clientWidth &&
    getComputedStyle(svg).visibility === 'visible'
  function clear(svg) {
    oa6Stop(svg)
    active.delete(svg)
    if (!active.size) observer?.disconnect()
  }
  // Observe removals and pending states only while an animation is playing.
  const observer =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          for (const [svg, job] of active) {
            if (
              !svg.isConnected ||
              !job.control.contains(svg) ||
              svg.closest(BLOCKED) ||
              job.key !== keyOf(job.control, svg)
            )
              clear(svg)
          }
        })
      : null
  function cancel() {
    clearTimeout(timer)
    pending = null
  }
  function reset() {
    cancel()
    for (const svg of active.keys()) clear(svg)
  }
  function run(control, svg, pointerId) {
    if (!allowed() || !interactive(svg, control)) return
    const key = keyOf(control, svg)
    if (!key) {
      if (glass || control.matches('.gx-rail-button')) legacyPlay(svg)
      return
    }
    if (active.has(svg)) return
    const shared = document.documentElement.dataset.palette === 'modern' && control.matches(MENU)
    const done = oa6Play(svg, key, shared ? menuDuration() : undefined)
    if (!done) return
    if (!active.size)
      observer?.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: [
          'hidden',
          'inert',
          'disabled',
          'aria-disabled',
          'aria-busy',
          'aria-pressed',
          'data-action-state',
          'data-state',
          'data-oa6',
          'data-oa6-command',
          'class',
        ],
      })
    const job = { control, pointerId, key }
    active.set(svg, job)
    done.then(() => {
      if (active.get(svg) === job) clear(svg)
    })
  }
  function over(event) {
    if (event.pointerType === 'touch' || event.buttons || !allowed()) return
    const el = find(event.target)
    if (!el || el === find(event.relatedTarget)) return
    cancel()
    const svg = iconOf(el)
    if (!svg || active.has(svg)) return
    const common = svg.hasAttribute('data-oa6')
    if (!common && !glass) {
      if (el.matches('.gx-rail-button')) run(el, svg)
      return
    }
    pending = el
    timer = setTimeout(
      () => {
        if (pending === el && find(el) === el && iconOf(el) === svg) run(el, svg, event.pointerId)
        pending = null
      },
      common ? 60 : 68,
    )
  }
  function out(event) {
    if (pending && pending !== find(event.relatedTarget)) cancel()
  }
  function start(event) {
    const el = find(event.target)
    if (event.type === 'pointerdown' && event.pointerType !== 'touch') {
      if (pending !== el) cancel()
      return
    }
    if (!el || !allowed()) return
    if (event.type === 'focusin' && !event.target.matches(':focus-visible')) return
    cancel()
    const svg = iconOf(el)
    if (svg) run(el, svg, event.pointerId)
  }
  function abort(event) {
    cancel()
    for (const [svg, job] of active) if (job.pointerId === event.pointerId) clear(svg)
  }
  const listeners = {
    pointerover: over,
    pointerout: out,
    pointerdown: start,
    focusin: start,
    pointercancel: abort,
  }
  for (const [name, fn] of Object.entries(listeners))
    document.addEventListener(name, fn, { passive: true })
  const unsubscribe = subscribeMotion(reset)
  for (const media of [contrast, reduce]) media?.addEventListener?.('change', reset)
  window.addEventListener('blur', reset)
  window.addEventListener('pagehide', reset)
  document.addEventListener('visibilitychange', reset)
  document.addEventListener('scroll', cancel, true)
  return () => {
    reset()
    unsubscribe()
    for (const media of [contrast, reduce]) media?.removeEventListener?.('change', reset)
    for (const [name, fn] of Object.entries(listeners)) document.removeEventListener(name, fn)
    window.removeEventListener('blur', reset)
    window.removeEventListener('pagehide', reset)
    document.removeEventListener('visibilitychange', reset)
    document.removeEventListener('scroll', cancel, true)
  }
}
