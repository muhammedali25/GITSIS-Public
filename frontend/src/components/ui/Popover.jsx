// ============================================================================
//  Popover.jsx — Düğmeyle açılan, serbest içerikli küçük panel (bildirimler gibi).
//  Esc ya da dışarı tıklama kapatır; odak düğmeye iade edilir.
// ============================================================================
import { useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import Tooltip from './Tooltip.jsx'

export default function Popover({
  label,
  trigger,
  children,
  width = 320,
  buttonClassName = '',
  badge = null,
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const panel = useRef(null)
  const btn = useRef(null)
  useViewportPopup(open, btn, panel)
  usePopupDismiss(open, btn, panel, (restore) => {
    setOpen(false)
    if (restore) btn.current?.focus({ preventScroll: true })
  })
  const button = (
    <button
      ref={btn}
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onClick={() => setOpen((o) => !o)}
      className={`ui-focus relative inline-flex h-8 w-8 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text ${buttonClassName}`}
    >
      {trigger}
      {badge}
    </button>
  )
  return (
    <span className="relative inline-flex">
      <Tooltip label={label} disabled={open}>
        {button}
      </Tooltip>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="dialog"
            aria-label={label}
            style={{ width, visibility: 'hidden' }}
            className="fixed z-[100] overflow-auto max-w-[calc(100vw-1rem)] rounded-lg border border-ui-line bg-ui-surface text-ui-text shadow-e2"
          >
            {children}
          </div>,
          document.fullscreenElement || document.body,
        )}
    </span>
  )
}
