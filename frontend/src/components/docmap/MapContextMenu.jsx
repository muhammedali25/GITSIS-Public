import useWindowDismiss, { eventInside } from '../../hooks/useWindowDismiss.js'
import { openMenuSurface } from '../../utils/menuSurface.js'
// ============================================================================
//  MapContextMenu.jsx — Haritanın bağlam menüsü (madde 5): sağ tık, Shift+F10 / menü tuşu ya da
//  dokunmatik uzun basma ile açılır. role=menu + menuitem / menuitemradio (renk), ↑ ↓ Home End
//  gezinir, Enter / Boşluk seçer, Esc ve Tab kapatır; dışarı tıklama kapatır; kapanınca odak açan
//  öğeye döner. Gövdeye taşınır (portal) ve pencereye göre konumlanır (MapPopover ile aynı hesap).
//  items: [{ key, label, onSelect, disabled?, danger?, checked? (radyo), color? (renk noktası),
//           keep? (seçince menü açık kalır; ör. "Renk" alt listesine geçiş), separatorBefore? }]
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ContextIcon from '../common/ContextIcon.jsx'
import { contextGroups } from '../ui/contextGroups.js'
import '../ui/contextActions.css'
import { useLeavingRef } from '../../utils/glassMotion.js'
import { placePopover } from './mapMath.js'

const ITEM = '[role^="menuitem"]:not([aria-disabled="true"])'

export default function MapContextMenu({
  anchor,
  containerRef,
  label,
  items,
  onClose,
  testId,
  portalTarget,
}) {
  const ref = useRef(null)
  const leaving = useLeavingRef(ref)
  const [branch, setBranch] = useState(null)
  const en = document.documentElement.lang.startsWith('en')
  // A colour chooser already owns the secondary level.
  const groups = contextGroups(items, !items.some((i) => i.keep || i.checked != null))
  const grouped = groups.more.length > 0
  const inMore = grouped && branch === label
  const visible = !grouped
    ? [...groups.first, ...groups.last]
    : inMore
      ? [{ key: '__back', label: en ? '‹ Back' : '‹ Geri', back: true }, ...groups.more]
      : [
          ...groups.first,
          {
            key: '__more',
            label: en ? 'More actions' : 'Diğer işlemler',
            keep: true,
            branch: true,
            separatorBefore: true,
          },
          ...groups.last,
        ]
  const restore = useRef(true)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [pos, setPos] = useState({ x: -9999, y: -9999 })
  const ax = anchor?.x ?? 0
  const ay = anchor?.y ?? 0
  const flipGap = anchor?.flipGap ?? 4

  useLayoutEffect(() => {
    const host = containerRef?.current?.getBoundingClientRect?.()
    const el = ref.current
    const size = { w: el?.offsetWidth || 220, h: el?.offsetHeight || visible.length * 32 + 8 }
    const win = { w: window.innerWidth || 0, h: window.innerHeight || 0 }
    setPos(
      placePopover({ x: (host?.left || 0) + ax, y: (host?.top || 0) + ay }, size, win, {
        flipGap,
      }),
    )
  }, [ax, ay, flipGap, containerRef, visible.length, inMore, label])

  useLayoutEffect(() => {
    if (pos.x === -9999) return
    const host = containerRef?.current?.getBoundingClientRect()
    const y = (host?.top || 0) + ay
    openMenuSurface(ref.current, { left: (host?.left || 0) + ax, top: y, bottom: y }, true)
  }, [pos, ax, ay, containerRef])

  // Odak menüye taşınmadan önce açan öğeyi sakla.
  useLayoutEffect(() => {
    const opener = document.activeElement
    return () => {
      if (
        restore.current &&
        opener &&
        typeof opener.focus === 'function' &&
        document.contains(opener)
      )
        opener.focus({ preventScroll: true })
    }
  }, [])

  // Açılınca ilk etkin öğe; öğeler değişince (alt liste) yine ilk öğe.
  const sig = visible.map((i) => i.key).join('|')
  useLayoutEffect(() => {
    const root = ref.current?.firstElementChild
    if (root) root.scrollTop = 0
    ;(root?.querySelector(ITEM) || root?.querySelector('[role^=menuitem]') || root)?.focus({
      preventScroll: true,
    })
  }, [sig])

  useWindowDismiss(true, () => {
    restore.current = false
    closeRef.current?.()
  })
  useEffect(() => {
    const onBlurWin = () => {
      restore.current = false
      closeRef.current?.()
    }
    const onDown = (e) => {
      if (ref.current && !eventInside(e, ref.current)) onBlurWin()
    }
    const onScroll = (e) => {
      if (e.target === window || !ref.current?.contains(e.target)) onBlurWin()
    }
    document.addEventListener('contextmenu', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    for (const type of ['popstate', 'hashchange']) window.addEventListener(type, onBlurWin)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', onBlurWin)
    return () => {
      document.removeEventListener('contextmenu', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      for (const type of ['popstate', 'hashchange']) window.removeEventListener(type, onBlurWin)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', onBlurWin)
    }
  }, [])

  const select = (item) => {
    if (item.disabled) return
    if (item.branch || item.back) {
      setBranch(item.branch ? label : null)
      return
    }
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
    if (inMore && (e.key === 'Escape' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      setBranch(null)
    } else if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'ArrowRight' && list[i]?.getAttribute('aria-haspopup') === 'menu') {
      e.preventDefault()
      list[i].click()
    } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const locale = document.documentElement.lang.startsWith('en') ? 'en' : 'tr'
      const char = e.key.toLocaleLowerCase(locale)
      const next = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((el) =>
        el.textContent.trim().toLocaleLowerCase(locale).startsWith(char),
      )
      if (next) {
        e.preventDefault()
        next.focus()
      }
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault()
      onClose?.()
    }
  }

  return createPortal(
    <div
      ref={leaving}
      data-menu-frame=""
      data-dm-overlay=""
      data-context-panel=""
      onClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.stopPropagation()
        if (!e.shiftKey) e.preventDefault()
      }}
      style={
        window.innerWidth <= 540
          ? {
              left: 8,
              top: 'auto',
              bottom: 'max(8px, env(safe-area-inset-bottom))',
              maxHeight: '68dvh',
            }
          : { left: pos.x, top: pos.y }
      }
      className="fixed z-[60] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] w-max min-w-[min(200px,95vw)]"
    >
      <div
        role="menu"
        aria-label={label}
        tabIndex={-1}
        data-testid={testId}
        className="gx-menu-surface overflow-auto rounded-lg border border-ui-line bg-ui-surface py-1 text-[13px] shadow-e3"
      >
        {label && (
          <div
            aria-hidden="true"
            className="max-w-xs border-b border-ui-line px-3 py-1.5 text-xs font-semibold text-ui-text-2 break-words"
          >
            {label}
          </div>
        )}
        {visible.map((item) => (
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
                  if (!e.repeat) select(item)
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
              {item.color == null && (item.icon || <ContextIcon item={item} />)}
              {item.color != null && (
                <span className="dm-swatch" data-color={item.color} aria-hidden="true">
                  <span className="dm-swatch-dot" />
                </span>
              )}
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {item.label}
                {item.disabled && item.reason && (
                  <span className="block text-xs">{item.reason}</span>
                )}
              </span>
              {item.checked && <span aria-hidden="true">✓</span>}
              {item.keep && (
                <span aria-hidden="true">
                  <Mark>›</Mark>
                </span>
              )}
            </button>
          </div>
        ))}
      </div>
    </div>,
    portalTarget || document.fullscreenElement || document.body,
  )
}
