import { onWindowDismiss } from '../hooks/useWindowDismiss.js'
import { raise } from './topLayer.js'
// ============================================================================
//  glassTips.js — Modern temanın ipuçları. Yalnız simge olan düğme ve `title` taşıyan her öğe
//  için tek yerden çalışır: fare ve klavye odağıyla ~400 ms sonra, öğeler arasında gezerken
//  beklemeden, dokunmatikte uzun basınca açılır. Tarayıcının kendi `title` balonu aynı anda
//  çıkmasın diye `title` ipucu açıkken kenara alınır. Kendi ipucusu olan düğmeye
//  (ui/Tooltip.jsx) karışmaz; bekleme süresini onunla paylaşır.
// ============================================================================
import { themeTraits } from './themeTraits.js'

const DELAY = 400
const WARM = 500
const HOLD = 500
let closedAt = -Infinity
// Odakla ipucu yalnız klavyeyle gezerken açılır. Menü kapanınca odağın geri dönmesi gezinme değildir.
const MOVES = /^(Tab|Home|End|Arrow(Up|Down|Left|Right))$/
let byKey = false
export const focusedByKey = () => byKey

/** Az önce başka bir ipucu kapandıysa beklenmez. */
export const tipDelay = (delay) =>
  themeTraits().glass && performance.now() - closedAt < WARM ? 0 : delay
export const tipClosed = () => {
  closedAt = performance.now()
}

const CONTROL = 'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]'
// `data-icon-only`: yazısı DOM'da durur ama bu temada görünmez.
const iconOnly = (el) =>
  el.matches('[data-icon-only]') ||
  (!el.innerText?.trim() && Boolean(el.getAttribute('aria-label')))
const nameOf = (el) => el.getAttribute('aria-label') || el.textContent.trim()

// Üç noktayla kesilen yazı: içindeki düğme ya da bağlantı odaklanınca tamamı okunur.
function cutText(control) {
  const cut = []
  for (const node of [control, ...control.querySelectorAll('*')]) {
    const wide = node.scrollWidth > node.clientWidth
    const tall = node.scrollHeight > node.clientHeight + 1
    if (!wide && !tall) continue
    const style = getComputedStyle(node)
    if ((wide && style.textOverflow === 'ellipsis') || (tall && Number(style.webkitLineClamp) > 0))
      cut.push(node.textContent.trim())
  }
  return cut.join(' · ')
}

function findTip(node) {
  if (!(node instanceof Element)) return null
  const control = node.closest(CONTROL)
  const titled = node.closest('[title]')
  const named = node.closest('[data-tip]')
  if (named?.dataset.tip) return { el: named, text: named.dataset.tip }
  if (titled && !titled.matches('iframe, embed') && titled.getAttribute('title')) {
    const title = titled.getAttribute('title')
    // Yazısı görünmeyen düğmede önce ad, sonra varsa açıklama okunur.
    const name = titled.matches('[data-icon-only]') ? nameOf(titled) : ''
    return { el: titled, text: name && !title.includes(name) ? `${name} · ${title}` : title }
  }
  if (control && iconOnly(control)) return { el: control, text: nameOf(control) }
  const cut = control && cutText(control)
  if (cut) return { el: control, text: cut }
  return null
}

export function watchTips() {
  let tip = null
  let el = null
  let timer = 0
  let held = false

  const restore = () => {
    if (!el) return
    if (el.dataset.gxTitle != null) {
      if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.gxTitle)
      delete el.dataset.gxTitle
    }
    if (el.dataset.gxNamed != null) {
      el.removeAttribute('aria-label')
      delete el.dataset.gxNamed
    }
    const rest = (el.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter((id) => id && id !== 'gx-tip')
    if (rest.length) el.setAttribute('aria-describedby', rest.join(' '))
    else el.removeAttribute('aria-describedby')
  }
  const hide = () => {
    clearTimeout(timer)
    restore()
    el = null
    if (!tip) return
    tip.remove()
    tip = null
    tipClosed()
  }
  const open = (text) => {
    // Aynı düğmenin bileşen ipucusu açıldıysa ikincisi gösterilmez.
    if (!el?.isConnected || document.querySelector('[role="tooltip"]:not(.gx-tip)')) return
    tip = document.createElement('span')
    tip.id = 'gx-tip'
    tip.className = 'gx-tip'
    tip.setAttribute('role', 'tooltip')
    const right = el.dataset.tipSide === 'right'
    if (right) tip.dataset.tipSide = 'right'
    const keys = el.getAttribute('aria-keyshortcuts')?.split(' ')[0].replace('Control', 'Ctrl')
    tip.textContent = text
    if (
      keys &&
      !el.hasAttribute('data-tip-side') &&
      !text.includes('(') &&
      !el.hasAttribute('aria-haspopup')
    ) {
      const mark = document.createElement('span')
      mark.style.cssText = 'margin-inline-start: 0.5rem; opacity: 0.75'
      mark.textContent = keys
      tip.append(mark)
    }
    ;(document.fullscreenElement || document.body).append(tip)
    raise(tip)
    const box = el.getBoundingClientRect()
    const size = tip.getBoundingClientRect()
    const beside = right && box.right + 6 + size.width <= innerWidth - 8
    const left = beside ? box.right + 6 : box.left + (box.width - size.width) / 2
    const below = box.bottom + 8
    const top = beside
      ? Math.min(innerHeight - size.height - 8, box.top + (box.height - size.height) / 2)
      : below + size.height > innerHeight - 8
        ? box.top - size.height - 8
        : below
    tip.style.left = `${Math.max(8, Math.min(innerWidth - size.width - 8, left))}px`
    tip.style.top = `${Math.max(8, top)}px`
    el.setAttribute(
      'aria-describedby',
      [el.getAttribute('aria-describedby'), 'gx-tip'].filter(Boolean).join(' '),
    )
  }
  const arm = (node, delay) => {
    const next = findTip(node)
    if (next && next.el === el) return
    if (!next) {
      // Aynı öğenin içinde gezerken (title kenardayken) ipucu kapanmaz.
      if (el?.contains(node)) return
      hide()
      return
    }
    hide()
    el = next.el
    if (el.hasAttribute('title')) {
      if (el.matches(CONTROL) && iconOnly(el) === false && !el.innerText?.trim()) {
        el.setAttribute('aria-label', next.text)
        el.dataset.gxNamed = ''
      }
      el.dataset.gxTitle = el.getAttribute('title')
      el.removeAttribute('title')
    }
    // Bileşen ipucusuna bir adım öncelik: aynı anda ikisi açılmaz.
    const wait =
      el.dataset.tipSide === 'right' ? tipDelay(Math.min(delay, 300)) : tipDelay(delay) + 20
    timer = setTimeout(() => open(next.text), wait)
  }

  // Sayfa kayınca tarayıcı farenin altındaki yeni düğmeye "üzerine gelindi" der. İpucu yalnız fare
  // gerçekten hareket edince açılır.
  let at = null
  const over = (event) => {
    if (event.pointerType === 'touch') return
    const still = at && at.x === event.clientX && at.y === event.clientY
    const same = at?.target === event.target && at.armed
    if (still || same) return
    at = { x: event.clientX, y: event.clientY, target: event.target, armed: true }
    arm(event.target, DELAY)
  }
  const focus = (event) => {
    if (byKey && event.target.matches?.(':focus-visible')) arm(event.target, DELAY)
  }
  const down = (event) => {
    held = false
    byKey = false
    if (event.pointerType !== 'touch') {
      clearTimeout(timer)
      hide()
      at = { x: event.clientX, y: event.clientY, target: event.target, armed: true }
      return
    }
    hide()
    const target = event.target
    const control = target.closest?.(CONTROL)
    if (!control || !iconOnly(control)) return
    timer = setTimeout(() => {
      held = true
      arm(target, 0)
    }, HOLD)
  }
  const up = (event) => {
    if (event.pointerType !== 'touch') return
    clearTimeout(timer)
    if (held) timer = setTimeout(hide, 1200)
  }
  // Uzun basış yalnız adı okutur; parmak kalkınca işlem başlamaz.
  const click = (event) => {
    if (!held) return
    held = false
    event.preventDefault()
    event.stopPropagation()
  }
  const key = (event) => {
    byKey = MOVES.test(event.key)
    if (event.key === 'Escape' && tip) hide()
  }
  const all = [
    ['pointermove', over],
    ['pointerdown', down],
    ['pointerup', up],
    ['pointercancel', hide],
    ['focusin', focus],
    ['focusout', hide],
    ['click', click],
    ['keydown', key],
    ['scroll', hide],
  ]
  for (const [type, run] of all)
    document.addEventListener(type, run, { capture: true, passive: type !== 'click' })
  const stopDismiss = onWindowDismiss(hide)
  document.documentElement.addEventListener('pointerleave', hide)
  return () => {
    stopDismiss()
    hide()
    for (const [type, run] of all) document.removeEventListener(type, run, true)
    document.documentElement.removeEventListener('pointerleave', hide)
  }
}
