// ============================================================================
//  OutlineDrawer.jsx — 1024px altında içindekiler (ana hat), "Belgede ara…" ve Değiştir'i soldan
//  açılan çekmecede gösterir (U27). role=dialog + aria-modal; odak çekmecede döner
//  (Tab / Shift+Tab), Esc kapatır, kapanınca odak açan düğmeye döner.
// ============================================================================
import { useEffect, useId, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { IconClose } from '../common/Icons.jsx'

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export default function OutlineDrawer({ open, onClose, returnFocusRef, onOpened, children }) {
  const { t } = useLang()
  const { paused } = useDocumentWindow()
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const titleId = useId()
  const panelRef = useRef(null)
  const onOpenedRef = useRef(onOpened)
  onOpenedRef.current = onOpened

  useEffect(() => {
    if (!open || paused) return undefined
    const trigger = returnFocusRef?.current || document.activeElement
    // Açılışta odak çekmeceye; çağıran (Ctrl+F / Ctrl+H) kendi hedefine taşıyabilir.
    const panel = panelRef.current
    const first = panel?.querySelector(FOCUSABLE)
    first?.focus()
    onOpenedRef.current?.()
    return () => {
      // Kapanınca odak açan öğeye döner (başka bir öğeye taşınmadıysa).
      if (pausedRef.current) return
      const active = document.activeElement
      if (!active || active === document.body || panel?.contains(active)) trigger?.focus?.()
    }
  }, [open, paused, returnFocusRef])

  if (!open) return null
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const items = [...(panelRef.current?.querySelectorAll(FOCUSABLE) || [])].filter(
      (el) => !el.closest('[hidden]'),
    )
    if (!items.length) return
    const first = items[0]
    const last = items[items.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  return (
    <div className="fixed inset-0 z-[80] flex" data-testid="outline-drawer">
      <div className="ui-scrim absolute inset-0" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={paused ? undefined : 'true'}
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="relative flex h-full w-[min(20rem,88vw)] flex-col border-r border-ui-line bg-ui-surface shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ui-line px-3 py-2">
          <h2 id={titleId} className="text-sm font-bold text-ui-text">
            {t('spec.outline.drawer')}
          </h2>
          <button
            type="button"
            className="ui-focus rounded p-1.5 text-ui-text-3 hover:bg-ui-surface-2"
            aria-label={t('common.close')}
            onClick={onClose}
            data-testid="outline-drawer-close"
          >
            <IconClose size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
