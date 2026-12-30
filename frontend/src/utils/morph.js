// ============================================================================
//  morph.js — Camlı temada satırdan satıra kayan vurgu ve yerinde açılan sayfa bölümü
//  (DESIGN_SYSTEM.md §9.3). Açılan yüzey içeriğiyle birlikte gelir: önden giden ya da geride
//  kalan boş cam katmanı yoktur. Menü, kutu ve paletin açılışı theme-modern-glass.css içindedir.
// ============================================================================
import { motionDuration } from './motionTempo.js'
import { useLayoutEffect, useRef } from 'react'
import { canMove } from './navigationMotion.js'
import { spring } from './glassMotion.js'
import { themeTraits } from './themeTraits.js'

const OPEN_MS = motionDuration(260)
const live = () => themeTraits().glass && canMove()

const FLOWS = [
  ['[role="menu"]', '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]', true],
  ['.gx-map-zoom, .gx-group', 'button', false],
]
/**
 * Vurgu kapsülü satırdan satıra akar: fare ve ok tuşu aynı göstergeyi taşır. Fareyle açılan menüde
 * odak ilk satırdadır ama vurgu, fare bir satırın üstüne gelince belirir.
 */
export function watchFlow() {
  const move = (target, byFocus) => {
    for (const [track, item, disabledToo] of FLOWS) {
      const row = target.closest?.(item)
      const box = row?.closest(track)
      if (!box) continue
      if (byFocus && !row.matches(':focus-visible')) return
      let flow = box.querySelector(':scope > .gx-flow')
      const first = !flow || flow.style.opacity !== '1'
      if (!flow) {
        flow = document.createElement('span')
        flow.className = 'gx-flow'
        flow.setAttribute('role', 'presentation')
        box.append(flow)
        box.setAttribute('data-flow', '')
      }
      if (row.matches(':disabled, [aria-disabled="true"]') && !disabledToo) return
      let left = 0
      let top = 0
      for (let el = row; el && el !== box; el = el.offsetParent) {
        left += el.offsetLeft
        top += el.offsetTop
      }
      flow.style.transitionDuration = first ? '0ms' : ''
      Object.assign(flow.style, {
        width: `${row.offsetWidth}px`,
        height: `${row.offsetHeight}px`,
        translate: `${left}px ${top}px`,
        opacity: '1',
      })
      flow.toggleAttribute('data-danger', row.matches('.text-ui-err'))
      return
    }
  }
  const put = (event) => move(event.target, event.type === 'focusin')
  const leave = (event) => {
    const box = event.target.closest?.('[data-flow]')
    if (!box || box.contains(event.relatedTarget)) return
    const focused = event.type === 'pointerout' && box.querySelector(':focus-visible')
    if (focused) move(focused, true)
    else box.querySelector(':scope > .gx-flow')?.style.setProperty('opacity', '0')
  }
  document.addEventListener('pointerover', put, { passive: true })
  document.addEventListener('focusin', put)
  document.addEventListener('pointerout', leave, { passive: true })
  document.addEventListener('focusout', leave)
  return () => {
    document.removeEventListener('pointerover', put)
    document.removeEventListener('focusin', put)
    document.removeEventListener('pointerout', leave)
    document.removeEventListener('focusout', leave)
    document.querySelectorAll('.gx-flow').forEach((el) => el.remove())
    document.querySelectorAll('[data-flow]').forEach((el) => el.removeAttribute('data-flow'))
  }
}

/**
 * Sayfadaki bölüm açılınca yerinde, içeriğiyle birlikte yükselir; kapanınca kapsülü hemen yerindedir.
 * Bölümün üstünde duran harita denetimleri yeni yerlerine kayar.
 */
const CONTROLS = '.gx-map-zoom, .gx-map-mini'
export function useGrow(open) {
  const ref = useRef(null)
  const last = useRef(null)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel || typeof ResizeObserver !== 'function') return undefined
    const note = () => {
      const controls = [...panel.parentElement.querySelectorAll(CONTROLS)]
      last.current = { open, tops: controls.map((el) => [el, el.getBoundingClientRect().top]) }
    }
    const before = last.current
    if (before && before.open !== open && live()) {
      const move = { duration: OPEN_MS, easing: spring('--ui-spring-soft') }
      for (const [el, top] of before.tops) {
        const shift = top - el.getBoundingClientRect().top
        if (el.isConnected && shift)
          el.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], move)
      }
      if (open) panel.animate([{ translate: '0 18px' }, { translate: '0 0' }], move)
    }
    note()
    const sizes = new ResizeObserver(note)
    sizes.observe(panel)
    sizes.observe(document.documentElement)
    return () => sizes.disconnect()
  }, [open])
  return ref
}
