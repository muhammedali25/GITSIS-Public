// ============================================================================
//  Popover.jsx — Düğmeyle açılan, serbest içerikli küçük panel (bildirimler gibi).
//  Esc ya da dışarı tıklama kapatır; odak düğmeye iade edilir.
// ============================================================================
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLeavingRef } from '../../utils/glassMotion.js'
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
  testId,
  iconOnly = false,
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const panel = useRef(null)
  const panelLeaving = useLeavingRef(panel)
  const btn = useRef(null)
  const keyboard = useRef(false)
  useViewportPopup(open, btn, panel)
  // Portal sekme sırasında düğmeyi izlemeyebilir. Klavyeyle açınca odağı içeri taşı.
  useLayoutEffect(() => {
    if (open && keyboard.current) panel.current?.focus({ preventScroll: true })
  }, [open])
  usePopupDismiss(open, btn, panel, (restore) => {
    setOpen(false)
    if (restore) btn.current?.focus({ preventScroll: true })
  })
  const button = (
    <button
      ref={btn}
      type="button"
      aria-label={label}
      data-testid={testId}
      data-icon-only={iconOnly ? '' : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onClick={(event) => {
        keyboard.current = event.detail === 0
        setOpen((o) => !o)
      }}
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
            ref={panelLeaving}
            id={id}
            role="dialog"
            tabIndex={-1}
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
