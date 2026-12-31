import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import useWindowDismiss, { eventInside } from '../../hooks/useWindowDismiss.js'

export const PEEK_IN = 120
export const PEEK_OUT = 135
const layers = '[aria-modal="true"], dialog[open], [role="menu"], [role="listbox"]'
export function hasOpenLayer() {
  return Boolean(document.querySelector(layers))
}
function selecting() {
  const selection = document.getSelection()
  return selection && !selection.isCollapsed
}

// Pointer coordinates only. The first twelve pixels always belong to the
// page underneath, including scroll bars, map panning and text selection.
export default function useEdgeRail(mode, route, rail) {
  const [open, setOpen] = useState(false)
  const pending = useRef(null)
  const cancel = useCallback(() => {
    clearTimeout(pending.current)
    pending.current = null
  }, [])
  const close = useCallback(() => {
    cancel()
    setOpen(false)
  }, [cancel])
  useWindowDismiss(Boolean(mode), close)
  useLayoutEffect(() => {
    close()
    return cancel
  }, [mode, route, close, cancel])
  useLayoutEffect(() => {
    if (!mode) return
    function leave() {
      if (!open) return cancel()
      if (pending.current !== null) return
      pending.current = setTimeout(() => {
        pending.current = null
        if (!rail.current?.querySelector(':focus-visible') && !hasOpenLayer()) close()
      }, PEEK_OUT)
    }
    function move(event) {
      if (event.pointerType !== 'mouse' || event.buttons) return cancel()
      const { clientX: x, clientY: y } = event
      const inEdge = x >= 0 && x <= 12 && y >= 58 && y < window.innerHeight - 12
      if (open) {
        if (inEdge || eventInside(event, rail.current)) cancel()
        else leave()
        return
      }
      if (!inEdge) return cancel()
      if (pending.current !== null || hasOpenLayer() || selecting()) return
      pending.current = setTimeout(() => {
        pending.current = null
        if (!document.hidden && !hasOpenLayer() && !selecting()) setOpen(true)
      }, PEEK_IN)
    }
    function outside(event) {
      cancel()
      if (!eventInside(event, rail.current) && !hasOpenLayer()) close()
    }
    function focusOut(event) {
      if (
        open &&
        !eventInside(event, rail.current) &&
        !hasOpenLayer() &&
        !rail.current?.matches(':hover')
      )
        close()
    }
    function viewportLeave(event) {
      if (!event.relatedTarget) leave()
    }
    document.addEventListener('pointermove', move, { passive: true, capture: true })
    document.addEventListener('pointerout', viewportLeave, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('dragstart', cancel, true)
    document.addEventListener('focusin', focusOut, true)
    window.addEventListener('resize', close)
    return () => {
      cancel()
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerout', viewportLeave, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('dragstart', cancel, true)
      document.removeEventListener('focusin', focusOut, true)
      window.removeEventListener('resize', close)
    }
  }, [mode, rail, open, cancel, close])
  return { open: Boolean(mode && open), close }
}
