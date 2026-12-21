import { useEffect, useRef } from 'react'
import { useDocumentWindow } from '../context/DocumentWindow.jsx'

// A panel may contain another popup. Only the topmost layer owns Escape.
const layers = []

// Do not steal focus from the user's next target. Escape alone restores it.
export default function usePopupDismiss(open, trigger, panel, onClose) {
  const { paused } = useDocumentWindow()
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    if (paused) {
      close.current(false)
      return
    }
    const layer = { panel, trigger }
    layers.push(layer)
    const outside = (e) => {
      if (trigger.current?.contains(e.target) || panel.current?.contains(e.target)) return
      if (
        layers.some(
          (child) =>
            panel.current?.contains(child.trigger.current) &&
            child.panel.current?.contains(e.target),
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
    const blur = () => close.current(false)
    for (const event of ['pointerdown', 'mousedown', 'contextmenu', 'focusin'])
      document.addEventListener(event, outside, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('blur', blur)
    return () => {
      const index = layers.indexOf(layer)
      if (index !== -1) layers.splice(index, 1)
      for (const event of ['pointerdown', 'mousedown', 'contextmenu', 'focusin'])
        document.removeEventListener(event, outside, true)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', blur)
    }
  }, [open, paused, trigger, panel])
}
