// ============================================================================
//  MapContextMenu.jsx — Haritanın bağlam menüsü (madde 5): sağ tık, Shift+F10 / menü tuşu ya da
//  dokunmatik uzun basma ile açılır. role=menu + menuitem / menuitemradio (renk), ↑ ↓ Home End
//  gezinir, Enter / Boşluk seçer, Esc ve Tab kapatır; dışarı tıklama kapatır; kapanınca odak açan
//  öğeye döner. Gövdeye taşınır (portal) ve pencereye göre konumlanır (MapPopover ile aynı hesap).
//  items: [{ key, label, onSelect, disabled?, danger?, checked? (radyo), color? (renk noktası),
//           keep? (seçince menü açık kalır; ör. "Renk" alt listesine geçiş), separatorBefore? }]
// ============================================================================
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { placePopover } from './mapMath.js'

const ITEM = '[role^="menuitem"]:not([aria-disabled="true"])'

export default function MapContextMenu({ anchor, containerRef, label, items, onClose, testId }) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [pos, setPos] = useState({ x: -9999, y: -9999 })
  const ax = anchor?.x ?? 0
  const ay = anchor?.y ?? 0

  useLayoutEffect(() => {
    const host = containerRef?.current?.getBoundingClientRect?.()
    const el = ref.current
    const size = { w: el?.offsetWidth || 220, h: el?.offsetHeight || items.length * 32 + 8 }
    const win = { w: window.innerWidth || 0, h: window.innerHeight || 0 }
    setPos(
      placePopover({ x: (host?.left || 0) + ax, y: (host?.top || 0) + ay }, size, win, {
        flipGap: 4,
      }),
    )
  }, [ax, ay, containerRef, items.length])

  // Odak menüye taşınmadan önce açan öğeyi sakla.
  useLayoutEffect(() => {
    const opener = document.activeElement
    return () => {
      if (opener && typeof opener.focus === 'function' && document.contains(opener))
        opener.focus({ preventScroll: true })
    }
  }, [])

  // Açılınca ilk etkin öğe; öğeler değişince (alt liste) yine ilk öğe.
  const sig = items.map((i) => i.key).join('|')
  useLayoutEffect(() => {
    ref.current?.querySelector(ITEM)?.focus({ preventScroll: true })
  }, [sig])

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) closeRef.current?.()
    }
    const onBlurWin = () => closeRef.current?.()
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', onBlurWin)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', onBlurWin)
    }
  }, [])

  const select = (item) => {
    if (item.disabled) return
    if (!item.keep) onClose?.()
    item.onSelect?.()
  }

  const onKeyDown = (e) => {
    e.stopPropagation()
    const list = [...(ref.current?.querySelectorAll(ITEM) || [])]
    const i = list.indexOf(document.activeElement)
    const go = (n) => {
      e.preventDefault()
      list[(n + list.length) % list.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      onClose?.()
    }
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-testid={testId}
      data-dm-overlay=""
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.x, top: pos.y }}
      className="dm-pop fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-auto min-w-[min(200px,95vw)] rounded-lg border border-ui-line bg-ui-surface py-1 text-[13px] shadow-e3"
    >
      {items.map((item) => (
        <div key={item.key}>
          {item.separatorBefore && (
            <div role="separator" className="my-1 border-t border-ui-line" />
          )}
          <button
            type="button"
            role={item.checked == null ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked == null ? undefined : Boolean(item.checked)}
            aria-disabled={item.disabled || undefined}
            aria-haspopup={item.keep ? 'menu' : undefined}
            tabIndex={-1}
            title={item.disabled && item.reason ? item.reason : undefined}
            onClick={() => select(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.stopPropagation()
                select(item)
              }
            }}
            data-testid={item.testId}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left outline-none focus:bg-ui-surface-3 ${
              item.disabled
                ? 'cursor-not-allowed text-ui-text-3 opacity-60'
                : item.danger
                  ? 'text-ui-err hover:bg-ui-err-bg focus:bg-ui-err-bg'
                  : 'text-ui-text hover:bg-ui-surface-3'
            }`}
          >
            {item.color != null && (
              <span className="dm-swatch" data-color={item.color} aria-hidden="true">
                <span className="dm-swatch-dot" />
              </span>
            )}
            <span className="min-w-0 flex-1">{item.label}</span>
            {item.checked && <span aria-hidden="true">✓</span>}
            {item.keep && <span aria-hidden="true">›</span>}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}
