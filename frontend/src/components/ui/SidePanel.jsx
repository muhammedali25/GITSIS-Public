// ============================================================================
//  SidePanel.jsx — Sağ yan panelin gövdesi (modal DEĞİL: arkadaki liste
//  etkileşimli kalır). Üst: başlık + eylemler (önceki/sonraki/kapat). Esc
//  paneli kapatır (odak panelin içindeyken; metin alanında da çalışır).
// ============================================================================
import { useId, useLayoutEffect, useRef } from 'react'
import { arriveFromRow } from '../../utils/arriveFrom.js'
import '../../styles/motion-shell.css'

export default function SidePanel({
  title,
  eyebrow = null,
  actions = null,
  onClose,
  closeLabel = 'Close',
  children,
  footer = null,
  testId = 'side-panel',
}) {
  const id = useId()
  const panel = useRef(null)
  useLayoutEffect(() => arriveFromRow(panel.current), [])
  return (
    <aside
      ref={panel}
      aria-labelledby={`${id}-title`}
      data-testid={testId}
      onKeyDown={(e) => {
        // Panelin içinden açılan bir pencere (modal) açıksa Esc yalnız onu kapatır; panel açık kalır.
        if (
          e.key === 'Escape' &&
          !e.defaultPrevented &&
          !e.target?.closest?.('[aria-modal="true"]')
        ) {
          e.stopPropagation()
          onClose?.()
        }
      }}
      className="sx-panel-in flex min-h-0 flex-1 flex-col"
    >
      <header className="flex items-start gap-2 border-b border-ui-line px-3 py-2.5">
        <div className="min-w-0 flex-1">
          {eyebrow && <div className="mb-0.5 flex flex-wrap items-center gap-1.5">{eyebrow}</div>}
          <h2
            id={`${id}-title`}
            className="line-clamp-2 text-[13px] font-semibold leading-5 text-ui-text"
          >
            {title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {actions}
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
            data-testid="side-panel-close"
            className="ui-focus inline-flex h-7 w-7 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3"
          >
            <svg
              data-oa6="close"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer && <footer className="border-t border-ui-line px-3 py-2">{footer}</footer>}
    </aside>
  )
}
