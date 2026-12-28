// ============================================================================
//  SplitPane.jsx — Ana alan + sağ yan panel (05 §2.1, §3.3). Panel `side`
//  doluysa açıktır. Geniş ekranda yanında, `overlayBelow` px altında ana alanın
//  ÜSTÜNE biner (slide-over; arka plan etkileşimli kalır); telefonda (640 px
//  altı) bütün ekranı kaplar. Ayırıcı fareyle
//  sürüklenir, klavyeyle ←/→ (Shift = büyük adım) ayarlanır; genişlik
//  `onWidthChange` ile üst bileşene (kullanıcı başına saklama) bildirilir.
// ============================================================================
import { useEffect, useRef } from 'react'
import useMediaQuery from './useMediaQuery.js'

export const SIDE_MIN = 320
export const SIDE_MAX = 640
export const SIDE_DEFAULT = 372

export const clampSide = (w) =>
  Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(Number(w) || SIDE_DEFAULT)))

export function PaneResizeHandle({
  width,
  onWidthChange,
  min = SIDE_MIN,
  max = SIDE_MAX,
  defaultWidth = SIDE_DEFAULT,
  leftPane = false,
  label,
  testId = 'split-handle',
}) {
  const stopDrag = useRef(null)
  useEffect(() => () => stopDrag.current?.(), [min, max])
  const direction = leftPane ? 1 : -1
  const change = (value) => onWidthChange?.(Math.max(min, Math.min(max, Math.round(value))))
  const onPointerDown = (e) => {
    if (e.button > 0 || (e.pointerType === 'touch' && !e.isPrimary)) return
    e.preventDefault()
    stopDrag.current?.()
    const { clientX: start, pointerId } = e
    const otherPointer = (ev) =>
      ev?.pointerId != null && pointerId != null && ev.pointerId !== pointerId
    const move = (ev) => {
      if (!otherPointer(ev)) change(width + direction * (ev.clientX - start))
    }
    const stop = (ev) => {
      if (otherPointer(ev)) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      stopDrag.current = null
    }
    stopDrag.current = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
  }
  const onKeyDown = (e) => {
    const step = direction * (e.shiftKey ? 48 : 16)
    const next = { ArrowLeft: width - step, ArrowRight: width + step, Home: min, End: max }
    if (!Object.hasOwn(next, e.key)) return
    e.preventDefault()
    change(next[e.key])
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      title={label}
      tabIndex={0}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onDoubleClick={() => change(defaultWidth)}
      onKeyDown={onKeyDown}
      className="ui-focus group relative z-[1] -mx-px w-3 shrink-0 touch-none cursor-col-resize before:absolute before:inset-y-0 before:-right-3 before:left-0"
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-ui-line group-hover:w-0.5 group-hover:bg-ui-accent group-focus-visible:w-0.5 group-focus-visible:bg-ui-accent" />
      <span className="absolute left-1/2 top-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ui-field group-hover:bg-ui-accent group-focus-visible:bg-ui-accent" />
    </div>
  )
}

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
            <PaneResizeHandle width={w} onWidthChange={onWidthChange} label={resizeLabel} />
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
