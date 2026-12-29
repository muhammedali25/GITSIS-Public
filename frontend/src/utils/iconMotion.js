// ============================================================================
//  iconMotion.js — Simgenin anlamına uygun hareketi (styles/motion-rail.css). Hangi parçanın nasıl
//  oynadığını simge kendi söyler: ya `rg-…` sınıfı taşır ya da `data-move` ile sırayla yazar
//  ("- up up:1": ilk çizgi durur, öbürleri sırayla yükselir). Bilgisi olmayan simge yaylanır.
//  Sol panelde her temada, uygulamanın geri kalanında yalnız Modern temada çalışır.
// ============================================================================
import { canMove } from './navigationMotion.js'

const CONTROL =
  'button, a[href], summary, [role^="menuitem"], [role="tab"], [role="radio"], [role="option"]'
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
export function playIcon(control) {
  if (!canMove()) return
  const svg = [...control.querySelectorAll('svg')].find(
    (el) => el.clientWidth && el.clientWidth <= MAX && !el.closest('[data-still], .animate-spin'),
  )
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

/** Fare bir düğmenin üstüne gelince ya da klavye odağı ona geçince simgesi oynar. */
export function watchIcons() {
  let pending, timer
  const find = (event) => {
    const el = event.target.closest?.(CONTROL)
    return el &&
      !el.closest(
        ':disabled,[aria-disabled=true],[aria-busy=true],[data-dragging],[data-lifted],[data-action-state=pending], [inert]',
      )
      ? el
      : null
  }
  function cancel() {
    clearTimeout(timer)
    pending = null
  }
  function over(event) {
    if (event.pointerType === 'touch' || event.buttons || !canMove()) return
    const el = find(event)
    if (!el || el.contains(event.relatedTarget)) return
    cancel()
    pending = el
    timer = setTimeout(() => {
      if (el.isConnected && el === pending && find(event) === el) playIcon(el)
      pending = null
    }, 68)
  }
  function out(event) {
    if (pending && !pending.contains(event.relatedTarget)) cancel()
  }
  function start(event) {
    cancel()
    const el = find(event)
    if (
      el &&
      (event.pointerType === 'touch' || (event.type === 'focusin' && el.matches(':focus-visible')))
    )
      playIcon(el)
  }
  const listeners = {
    pointerover: over,
    pointerout: out,
    pointerdown: start,
    focusin: start,
    pointercancel: cancel,
  }
  for (const [name, fn] of Object.entries(listeners))
    document.addEventListener(name, fn, { passive: true })
  window.addEventListener('blur', cancel)
  document.addEventListener('scroll', cancel, true)
  return () => {
    cancel()
    for (const [name, fn] of Object.entries(listeners)) document.removeEventListener(name, fn)
    window.removeEventListener('blur', cancel)
    document.removeEventListener('scroll', cancel, true)
  }
}
