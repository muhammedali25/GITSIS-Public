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
  if (!svg?.getAnimations || 'play' in svg.dataset) return
  const undress = dress(svg)
  svg.dataset.play = ''
  // Simgenin kendi sürekli hareketi beklenmez; yoksa işaret hiç kalkmazdı.
  const runs = svg
    .getAnimations({ subtree: true })
    .filter((a) => a.animationName?.startsWith('rg-'))
  Promise.allSettled(runs.map((run) => run.finished)).then(() => {
    delete svg.dataset.play
    undress()
  })
}

/** Fare bir düğmenin üstüne gelince ya da klavye odağı ona geçince simgesi oynar. */
export function watchIcons() {
  const find = (event) => {
    const control = event.target.closest?.(CONTROL)
    return control && !control.matches(':disabled, [aria-disabled="true"]') ? control : null
  }
  const over = (event) => {
    if (event.pointerType === 'touch' || event.buttons) return
    const control = find(event)
    if (control && !control.contains(event.relatedTarget)) playIcon(control)
  }
  const focus = (event) => {
    const control = find(event)
    if (control?.matches(':focus-visible')) playIcon(control)
  }
  document.addEventListener('pointerover', over, { passive: true })
  document.addEventListener('focusin', focus)
  return () => {
    document.removeEventListener('pointerover', over)
    document.removeEventListener('focusin', focus)
  }
}
