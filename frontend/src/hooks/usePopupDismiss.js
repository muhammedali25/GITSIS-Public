import { useEffect, useRef } from 'react'
import useWindowDismiss, { eventInside } from './useWindowDismiss.js'
import { useDocumentWindow } from '../context/DocumentWindow.jsx'

// A panel may contain another popup. Only the topmost layer owns Escape.
const layers = []

// Do not steal focus from the user's next target. Escape alone restores it.
export default function usePopupDismiss(open, trigger, panel, onClose) {
  const { paused } = useDocumentWindow()
  const close = useRef(onClose)
  close.current = onClose
  useWindowDismiss(open, () => close.current(false))
  useEffect(() => {
    if (!open) return
    if (paused) {
      close.current(false)
      return
    }
    const layer = { panel, trigger }
    layers.push(layer)
    const outside = (e) => {
      if (eventInside(e, trigger.current) || eventInside(e, panel.current)) return
      if (
        layers.some(
          (child) =>
            panel.current?.contains(child.trigger.current) && eventInside(e, child.panel.current),
        )
      )
        return
      close.current(false)
    }
    const escape = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || layers.at(-1) !== layer) return
      e.preventDefault()
      e.stopPropagation()
      close.current(true)
    }
    for (const event of ['pointerdown', 'mousedown', 'contextmenu', 'focusin'])
      document.addEventListener(event, outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      const index = layers.indexOf(layer)
      if (index !== -1) layers.splice(index, 1)
      for (const event of ['pointerdown', 'mousedown', 'contextmenu', 'focusin'])
        document.removeEventListener(event, outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, paused, trigger, panel])
}
