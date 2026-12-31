// ============================================================================
//  glassRuntime.js — Modern temada tek yerden çalışan cam altyapısı: kırılma, kare süresi
//  bekçisi ve sürüklenebilir seçim merceği. Öbür temalarda hiçbir dinleyici kurulmaz.
// ============================================================================
import { useLayoutEffect } from 'react'
import { liftLens } from './glassMotion.js'
import { watchFlow } from './morph.js'
import { canMove } from './navigationMotion.js'
import { watchTips } from './glassTips.js'
import { watchIcons } from './iconMotion.js'
import { watchFrames, watchGlass } from './refraction.js'
import { useThemeTraits } from './themeTraits.js'

const ACTIVE =
  '[role="tablist"] > [role="tab"][aria-selected="true"], ' +
  '[role="radiogroup"].inline-flex > [role="radio"][aria-checked="true"], ' +
  '.gx-subnav > button[aria-current="page"]'

/** Seçili parça tutulup sürüklenir; bırakıldığı yere en yakın parça tıklanmış sayılır. */
function watchDrag() {
  let drag = null
  let ignore = null
  let timer
  const preventRepeat = (event) => {
    if (event.detail && ignore?.contains(event.target)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      ignore = null
    }
  }
  const items = (track) =>
    [...track.children].filter(
      (el) =>
        el.matches('button:not(:disabled,[aria-disabled=true],[aria-haspopup])') && el.offsetWidth,
    )
  const lift = () => {
    if (!drag || drag.lens) return
    drag.lens = liftLens(drag.item.getBoundingClientRect())
    if (!drag.lens) end()
    else drag.item.setAttribute('data-lifted', '')
  }
  const end = () => {
    if (!drag) return
    clearTimeout(drag.hold)
    drag.lens?.drop()
    drag.item.removeAttribute('data-lifted')
    drag = null
  }
  const down = (event) => {
    const item = event.button === 0 && event.target.closest?.(ACTIVE)
    if (
      drag ||
      !item ||
      item.matches(':disabled,[aria-disabled=true],[aria-busy=true]') ||
      !canMove()
    )
      return
    const track = item.parentElement
    if (getComputedStyle(track).flexDirection !== 'row') return
    drag = { item, track, x: event.clientX, id: event.pointerId, hold: setTimeout(lift, 200) }
  }
  const move = (event) => {
    if (!drag || event.pointerId !== drag.id) return
    const shift = event.clientX - drag.x
    if (!drag.lens && Math.abs(shift) >= 5) lift()
    if (!drag?.lens) return
    const box = drag.track.getBoundingClientRect()
    const own = drag.item.getBoundingClientRect()
    drag.at = Math.min(
      box.right - own.width / 2,
      Math.max(box.left + own.width / 2, own.left + own.width / 2 + shift),
    )
    drag.lens.move(drag.at - own.left - own.width / 2)
  }
  const up = (event) => {
    if (!drag || event.pointerId !== drag.id) return
    const { at, track, item } = drag
    const near =
      at == null
        ? item
        : items(track).reduce((best, el) => {
            const gap = (node) => {
              const box = node.getBoundingClientRect()
              return Math.abs(box.left + box.width / 2 - at)
            }
            return gap(el) < gap(best) ? el : best
          }, item)
    end()
    if (at != null) {
      ignore = track
      clearTimeout(timer)
      timer = setTimeout(() => {
        ignore = null
      }, 0)
      if (near !== item && near.isConnected && !near.matches(':disabled,[aria-disabled=true]'))
        near.click()
    }
  }
  const escape = (event) => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault()
      event.stopPropagation()
      end()
    }
  }
  document.addEventListener('click', preventRepeat, true)
  document.addEventListener('keydown', escape, true)
  window.addEventListener('blur', end)
  document.addEventListener('pointerdown', down)
  document.addEventListener('pointermove', move, { passive: true })
  document.addEventListener('pointerup', up)
  document.addEventListener('pointercancel', end)
  return () => {
    end()
    clearTimeout(timer)
    document.removeEventListener('click', preventRepeat, true)
    document.removeEventListener('keydown', escape, true)
    window.removeEventListener('blur', end)
    document.removeEventListener('pointerdown', down)
    document.removeEventListener('pointermove', move)
    document.removeEventListener('pointerup', up)
    document.removeEventListener('pointercancel', end)
  }
}

export default function useGlassRuntime() {
  const { glass } = useThemeTraits()
  useLayoutEffect(() => {
    const stopIcons = watchIcons(glass)
    if (!glass || typeof ResizeObserver !== 'function') return stopIcons
    const stops = [watchFrames(), watchGlass(), watchDrag(), watchFlow(), watchTips(), stopIcons]
    return () => stops.forEach((stop) => stop())
  }, [glass])
}
