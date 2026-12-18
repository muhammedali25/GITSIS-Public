// ============================================================================
//  SplitPane.jsx — Ana alan + sağ yan panel (05 §2.1, §3.3). Panel `side`
//  doluysa açıktır. Geniş ekranda yanında, `overlayBelow` px altında ana alanın
//  ÜSTÜNE biner (slide-over; arka plan etkileşimli kalır); telefonda (640 px
//  altı) bütün ekranı kaplar. Ayırıcı fareyle
//  sürüklenir, klavyeyle ←/→ (Shift = büyük adım) ayarlanır; genişlik
//  `onWidthChange` ile üst bileşene (kullanıcı başına saklama) bildirilir.
// ============================================================================
import { useCallback, useRef } from 'react'
import useMediaQuery from './useMediaQuery.js'

export const SIDE_MIN = 320
export const SIDE_MAX = 640
export const SIDE_DEFAULT = 372

export const clampSide = (w) =>
  Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(Number(w) || SIDE_DEFAULT)))

export default function SplitPane({
  children,
  side = null,
  width = SIDE_DEFAULT,
  onWidthChange,
  overlayBelow = 1100,
  resizeLabel = 'Resize',
  className = '',
}) {
  const narrow = useMediaQuery(`(max-width: ${overlayBelow - 1}px)`)
  const w = clampSide(width)
  const drag = useRef(null)

  const onPointerDown = useCallback(
    (e) => {
      e.preventDefault()
      drag.current = { x: e.clientX, w }
      const move = (ev) => {
        if (!drag.current) return
        onWidthChange?.(clampSide(drag.current.w + (drag.current.x - ev.clientX)))
      }
      const up = () => {
        drag.current = null
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    },
    [w, onWidthChange],
  )
  const onKeyDown = (e) => {
    const step = e.shiftKey ? 48 : 16
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onWidthChange?.(clampSide(w + step))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      onWidthChange?.(clampSide(w - step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onWidthChange?.(SIDE_MIN)
    } else if (e.key === 'End') {
      e.preventDefault()
      onWidthChange?.(SIDE_MAX)
    }
  }

  return (
    <div className={`relative flex min-h-0 min-w-0 flex-1 ${className}`} data-testid="split-pane">
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-testid="split-main"
      >
        {children}
      </div>
      {side &&
        (narrow ? (
          <div
            data-testid="split-side"
            data-mode="overlay"
            style={{ width: Math.min(w, 520) }}
            // Telefonda tam ekran: rayın ve araç sütununun (z-40) üstünde, pencerenin (z-50) altında.
            className="absolute inset-y-0 right-0 z-10 flex max-w-full flex-col border-l border-ui-line bg-ui-surface shadow-e3 max-sm:fixed max-sm:inset-0 max-sm:z-[45] max-sm:!w-full max-sm:border-l-0"
          >
            {side}
          </div>
        ) : (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={resizeLabel}
              aria-valuenow={w}
              aria-valuemin={SIDE_MIN}
              aria-valuemax={SIDE_MAX}
              tabIndex={0}
              data-testid="split-handle"
              onPointerDown={onPointerDown}
              onDoubleClick={() => onWidthChange?.(SIDE_DEFAULT)}
              onKeyDown={onKeyDown}
              // Çizgi ince kalır; ::before ile tutma alanı 24 px olur (yan panelin iç boşluğuna
              // taşar, ana alanın kaydırma çubuğunu örtmez).
              className="ui-focus group relative z-[1] -mx-px w-3 shrink-0 cursor-col-resize before:absolute before:inset-y-0 before:-right-3 before:left-0"
            >
              <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-ui-line group-hover:w-0.5 group-hover:bg-ui-accent group-focus-visible:w-0.5 group-focus-visible:bg-ui-accent" />
            </div>
            <div
              data-testid="split-side"
              data-mode="docked"
              style={{ width: w }}
              className="flex shrink-0 flex-col border-l border-ui-line bg-ui-surface"
            >
              {side}
            </div>
          </>
        ))}
    </div>
  )
}
