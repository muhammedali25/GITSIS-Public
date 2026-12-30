import { useEffect, useRef } from 'react'

// Move only rendered shelf labels. The editor windows themselves stay in their slots.
export default function useShelfDrag(dock, entries, onMove, previewOwner, positions) {
  const session = useRef(null)
  const suppressClick = useRef(null)
  const reset = () => {
    const drag = session.current
    session.current = null
    if (!drag) return
    for (const { item } of drag.cards) {
      item.style.removeProperty('translate')
      item.style.removeProperty('--gx-peel')
      delete item.dataset.shelfMoving
    }
    if (drag.handle.hasPointerCapture?.(drag.pointer))
      drag.handle.releasePointerCapture(drag.pointer)
  }
  useEffect(() => {
    const cancel = (event) => {
      if (event.type !== 'keydown' || event.key === 'Escape') reset()
    }
    window.addEventListener('keydown', cancel)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', cancel)
      window.removeEventListener('blur', cancel)
      reset()
    }
  }, [entries])
  if (!onMove) return {}
  return {
    onPointerDownCapture(event) {
      suppressClick.current = null
      const handle = event.target.closest('button')
      const item = handle?.closest('[data-dock-slot]')
      if (
        !item ||
        item.querySelector('button') !== handle ||
        event.button !== 0 ||
        !event.isPrimary
      )
        return
      const start = Number(item.dataset.dockSlot)
      const group = Boolean(entries[start]?.pinned)
      const cards = [...dock.current.querySelectorAll('[data-dock-slot]')]
        .map((el, index) => {
          const { left, width } = el.getBoundingClientRect()
          return { item: el, index, left, center: left + width / 2 }
        })
        .filter(({ index }) => Boolean(entries[index]?.pinned) === group)
      if (cards.length < 2) return
      session.current = {
        cards,
        start,
        at: start,
        handle,
        item,
        pointer: event.pointerId,
        x: event.clientX,
      }
      handle.setPointerCapture(event.pointerId)
    },
    onPointerMove(event) {
      const d = session.current
      if (!d || event.pointerId !== d.pointer) return
      const offset = event.clientX - d.x
      if (!d.moved && Math.abs(offset) < 6) return
      event.preventDefault()
      if (!d.moved) {
        previewOwner.current?.()
        d.moved = true
        suppressClick.current = d.handle
      }
      const origin = d.cards.find((card) => card.item === d.item)
      const target = d.cards.reduce((best, card) =>
        Math.abs(card.center - origin.center - offset) <
        Math.abs(best.center - origin.center - offset)
          ? card
          : best,
      )
      d.at = target.index
      const x = Math.max(
        d.cards[0].left - origin.left,
        Math.min(d.cards.at(-1).left - origin.left, offset),
      )
      for (const [slot, { item, index, left }] of d.cards.entries()) {
        if (item === d.item) {
          item.dataset.shelfMoving = 'held'
          const lift = Math.min(1, Math.abs(offset) / 72)
          item.style.setProperty('--gx-peel', String(lift))
          item.style.translate = x + 'px ' + -6 * lift + 'px'
        } else {
          const shift =
            index < d.start && index >= d.at ? 1 : index > d.start && index <= d.at ? -1 : 0
          item.dataset.shelfMoving = 'slot'
          item.style.translate = d.cards[slot + shift].left - left + 'px 0'
        }
      }
    },
    onPointerUp(event) {
      const d = session.current
      if (!d || event.pointerId !== d.pointer) return
      // Hand the rendered drop positions to FLIP before reset removes the translations.
      // A neighbouring card can still be partway through its CSS transition.
      if (d.moved && d.start !== d.at) {
        for (const { item, index } of d.cards) {
          if (index < Math.min(d.start, d.at) || index > Math.max(d.start, d.at)) continue
          const old = positions.current.get(item)
          if (!old) continue
          const [x, y] = getComputedStyle(item).translate.split(' ').map(parseFloat)
          old.left = item.offsetLeft + (x || 0)
          old.lift = y || 0
        }
      }
      reset()
      if (d.moved && d.start !== d.at) onMove(entries[d.start].id, d.at - d.start)
    },
    onPointerCancel: reset,
    onLostPointerCapture: reset,
    onClickCapture(event) {
      if (event.detail && suppressClick.current?.contains(event.target)) {
        event.preventDefault()
        event.stopPropagation()
        suppressClick.current = null
      }
    },
  }
}
