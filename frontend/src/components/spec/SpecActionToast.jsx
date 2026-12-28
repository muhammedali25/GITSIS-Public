// ============================================================================
//  SpecActionToast.jsx — Belge düzenleyicinin eylem bildirimi (U7 + U8). Genel
//  ToastHost'tan farkı: bir bağlantı (ör. "Belgesiz maddeleri açın") ve bir
//  "Geri al" eylemi taşıyabilir. Odak çalmaz; klavyeyle Tab ile ulaşılır.
//  notice: { id, text, link?: { label, onClick }, undo?: () => Promise|void }
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconClose } from '../common/Icons.jsx'

export const ACTION_TOAST_MS = 8000

export default function SpecActionToast({ notice, onClose }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const hovered = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Yeni bildirim süreyi baştan başlatır; fare ya da odak üstündeyken kapanmaz.
  // K1-F5: fareyle kapatılan bildirim mouseleave almadan DOM'dan çıkar; "üstünde" bilgisi her yeni
  // bildirimde sıfırlanır, yoksa sonraki bildirimler hiç kendiliğinden kapanmazdı.
  useEffect(() => {
    hovered.current = false
    if (!notice) return undefined
    setBusy(false)
    const timer = setInterval(() => {
      if (!hovered.current) onCloseRef.current?.()
    }, ACTION_TOAST_MS)
    return () => clearInterval(timer)
  }, [notice])

  if (!notice) return null
  const runUndo = async () => {
    if (busy) return
    setBusy(true)
    try {
      await notice.undo()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-6 z-[90] flex justify-center px-4"
      data-testid="spec-action-toast"
    >
      <div
        role="status"
        aria-live="polite"
        className="gx-toast pointer-events-auto flex max-w-lg items-center gap-3 rounded-lg border border-ui-line bg-ui-surface px-4 py-2.5 text-sm text-ui-text shadow-lg"
        onMouseEnter={() => (hovered.current = true)}
        onMouseLeave={() => (hovered.current = false)}
        onFocus={() => (hovered.current = true)}
        onBlur={() => (hovered.current = false)}
      >
        <p className="min-w-0 flex-1">
          {notice.text}{' '}
          {notice.link && (
            <button
              type="button"
              className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline underline-offset-2"
              onClick={() => {
                onClose?.()
                notice.link.onClick()
              }}
              data-testid="spec-action-toast-link"
            >
              {notice.link.label}
            </button>
          )}
        </p>
        {notice.undo && (
          <button
            type="button"
            disabled={busy}
            className="ui-focus shrink-0 rounded-md border border-ui-field px-2.5 py-1 text-sm font-semibold text-ui-text hover:bg-ui-surface-2 disabled:opacity-50"
            onClick={runUndo}
            data-testid="spec-action-toast-undo"
            aria-keyshortcuts="Control+Z Meta+Z"
            title="Ctrl+Z / ⌘Z"
          >
            {t('spec.toast.undo')}
          </button>
        )}
        <button
          type="button"
          className="ui-focus -mr-1 shrink-0 rounded p-1 text-ui-text-3 hover:bg-ui-surface-2"
          aria-label={t('spec.toast.close')}
          onClick={() => onClose?.()}
        >
          <IconClose size={14} />
        </button>
      </div>
    </div>
  )
}
