// ============================================================================
//  Tooltip.jsx — 400 ms gecikmeli ipucu (hover + odak); role=tooltip. Yalnız
//  yardimcidir: onemli bilgi tooltip'e KONMAZ (aria-label ayri verilir).
// ============================================================================
import { cloneElement, useCallback, useEffect, useId, useRef, useState } from 'react'
import { onWindowDismiss } from '../../hooks/useWindowDismiss.js'
import { createPortal } from 'react-dom'
import { themeTraits } from '../../utils/themeTraits.js'
import { focusedByKey, tipClosed, tipDelay } from '../../utils/glassTips.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'

export default function Tooltip({
  label,
  shortcut = null,
  children,
  delay = 400,
  disabled = false,
}) {
  const id = useId()
  const { paused } = useDocumentWindow()
  const [open, setOpen] = useState(false)
  const timer = useRef(null)
  const trigger = useRef(null)
  const popup = useRef(null)
  const visible = open && !paused && !disabled && Boolean(label)
  useViewportPopup(visible, trigger, popup, { align: 'center', gap: 6, passThrough: true })
  const stop = useRef(null)
  const show = (e) => {
    if (disabled || paused) return
    trigger.current = e.currentTarget
    clearTimeout(timer.current)
    stop.current?.()
    stop.current = onWindowDismiss(hide)
    timer.current = setTimeout(() => setOpen(true), tipDelay(delay))
  }
  const hide = useCallback(() => {
    stop.current?.()
    stop.current = null
    clearTimeout(timer.current)
    setOpen(false)
  }, [])
  useEffect(
    () => () => {
      stop.current?.()
      clearTimeout(timer.current)
    },
    [],
  )
  useEffect(() => (visible ? tipClosed : undefined), [visible])
  useEffect(() => {
    if (paused || disabled || !label) hide()
  }, [paused, disabled, label, hide])
  useEffect(() => {
    if (!visible) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Odak ipucunun düğmesindeyse ilk Esc yalnızca ipucunu kapatır.
      if (trigger.current?.contains(e.target)) {
        e.preventDefault()
        e.stopPropagation()
      }
      hide()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [visible, hide])
  if (!label) return children
  const description = children.props['aria-describedby']
  const child = cloneElement(children, {
    onMouseEnter: (e) => {
      children.props.onMouseEnter?.(e)
      // Camlı temada satır kayınca farenin altına gelen düğme ipucu açmaz.
      if (themeTraits().glass && !e.movementX && !e.movementY) return
      show(e)
    },
    onMouseLeave: (e) => {
      children.props.onMouseLeave?.(e)
      if (e.relatedTarget instanceof Node && popup.current?.contains(e.relatedTarget)) return
      hide()
    },
    onFocus: (e) => {
      children.props.onFocus?.(e)
      if (themeTraits().glass && !focusedByKey()) return
      show(e)
    },
    onBlur: (e) => {
      children.props.onBlur?.(e)
      hide()
    },
    'aria-describedby': visible ? [description, id].filter(Boolean).join(' ') : description,
    'aria-keyshortcuts':
      children.props['aria-keyshortcuts'] ??
      (typeof shortcut === 'string' ? shortcut.replace(/^Ctrl\+/i, 'Control+') : undefined),
  })
  return (
    <>
      {child}
      {visible &&
        createPortal(
          <span
            ref={popup}
            role="tooltip"
            id={id}
            onMouseLeave={hide}
            style={{ top: 0, left: 0, visibility: 'hidden' }}
            className="fixed z-[110] w-max overflow-y-auto overscroll-contain whitespace-normal rounded-md bg-ui-text px-2 py-1 text-[11px] font-medium text-ui-surface shadow-e2 [overflow-wrap:anywhere]"
          >
            <span className="block max-w-sm">
              {label}
              {shortcut && <span className="ml-1.5 opacity-70">{shortcut}</span>}
            </span>
          </span>,
          document.fullscreenElement || document.body,
        )}
    </>
  )
}
