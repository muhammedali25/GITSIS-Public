import { openMenuSurface } from '../utils/menuSurface.js'
import { useLayoutEffect } from 'react'
import { setOrigin } from '../utils/glassMotion.js'
import { themeTraits } from '../utils/themeTraits.js'
import { lower, raise } from '../utils/topLayer.js'

const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

/**
 * Açılır katmanı üst katmana alır, tetikleyiciye göre yerleştirir ve ekranda tutar. `below`: katman
 * düğmenin altında kalır, sığmazsa kısalıp kayar.
 */
export default function useViewportPopup(
  open,
  triggerRef,
  popupRef,
  {
    align = 'end',
    gap = 4,
    minWidth = 0,
    anchor: point = null,
    passThrough = false,
    below: under = false,
  } = {},
) {
  useLayoutEffect(() => {
    const popup = popupRef.current
    if (!open || !popup) return undefined
    raise(popup)
    return () => lower(popup)
  }, [open, popupRef])

  useLayoutEffect(() => {
    const trigger = triggerRef.current
    const popup = popupRef.current
    if (!open || !trigger || !popup) return undefined

    // Üst çubuk menüleri kenardan daha içeride durur ve düğmenin altına sığar.
    const barMenu =
      popup.hasAttribute('data-shell-menu') || popup.hasAttribute('data-bar-menu') || under
    const inset = barMenu ? 12 : 8
    const viewport = window.visualViewport
    function position() {
      const width = viewport?.width || document.documentElement.clientWidth || window.innerWidth
      const height = viewport?.height || document.documentElement.clientHeight || window.innerHeight
      const startX = (viewport?.offsetLeft ?? 0) + Math.min(inset, width / 2)
      const startY = (viewport?.offsetTop ?? 0) + Math.min(inset, height / 2)
      const availableWidth = Math.max(0, width - 2 * inset)
      const availableHeight = Math.max(0, height - 2 * inset)
      const endX = startX + availableWidth
      const endY = startY + availableHeight

      popup.style.minWidth = `${Math.min(minWidth, availableWidth)}px`
      popup.style.maxWidth = `${availableWidth}px`
      popup.style.maxHeight = `${availableHeight}px`

      if (popup.hasAttribute('data-context-panel') && width <= 540) {
        popup.style.left = startX + 'px'
        popup.style.top = 'auto'
        popup.style.bottom = Math.max(inset, window.innerHeight - endY) + 'px'
        popup.style.maxHeight = Math.min(availableHeight, Math.floor(height * 0.68)) + 'px'
        popup.style.visibility = 'visible'
        openMenuSurface(popup, point || trigger.getBoundingClientRect(), Boolean(point))
        return
      }
      popup.style.bottom = ''
      const anchor = point || trigger.getBoundingClientRect()
      // Büyüyerek açılan katmanın ölçüsü dönüşümden etkilenmesin.
      const { glass } = themeTraits()
      if (barMenu) {
        popup.style.maxHeight = Math.max(0, endY - anchor.bottom - gap) + 'px'
      }
      const panel = glass
        ? { width: popup.offsetWidth, height: popup.offsetHeight }
        : popup.getBoundingClientRect()
      const left =
        align === 'viewport-center'
          ? startX + (availableWidth - panel.width) / 2
          : align === 'center'
            ? anchor.left + (anchor.width - panel.width) / 2
            : align === 'start'
              ? anchor.left
              : anchor.right - panel.width
      const below = anchor.bottom + gap
      const above = anchor.top - gap - panel.height
      const spaceBelow = endY - below
      const spaceAbove = anchor.top - gap - startY
      const top = spaceBelow >= panel.height || spaceBelow >= spaceAbove ? below : above

      // İpucu tetikleyiciyi örtse bile tıklamayı engellemez. Taşarsa kaydırılabilir.
      if (passThrough)
        popup.style.pointerEvents = popup.scrollHeight > popup.clientHeight ? 'auto' : 'none'
      const x = clamp(left, startX, endX - panel.width)
      const y = clamp(top, startY, endY - panel.height)
      popup.style.left = `${x}px`
      popup.style.top = `${y}px`
      if (glass) {
        setOrigin(popup, anchor, x, y)
        openMenuSurface(popup, anchor, Boolean(point))
      }
      popup.style.visibility = 'visible'
    }

    position()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null
    observer?.observe(trigger)
    observer?.observe(popup)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [open, triggerRef, popupRef, align, gap, minWidth, passThrough, point, under])
}
