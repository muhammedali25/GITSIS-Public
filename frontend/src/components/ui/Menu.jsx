// ============================================================================
//  Menu.jsx — Açılır menü (role=menu). Tetikleyici bir duğmedir; menü gövdeye
//  taşınır (kaydırılabilir tablo kabı tarafından kırpılmaz). Klavye: ↑ ↓ Home
//  End, Enter/Boşluk seçer, Esc kapatır ve odağı tetikleyiciye iade eder.
//    <Menu label="Diğer eylemler" trigger={<MoreIcon/>} items={[{key,label,onSelect,
//      icon?,shortcut?,danger?,disabled?,description?,separatorBefore?}]} />
//  `description`: öğenin üzerinde (title) ve ekran okuyucuda (aria-description) okunan açıklama;
//  ör. devre dışı öğenin nedeni.
//  `header`: menünün başında seçilemeyen kısa açıklama (düğmenin adında da söylenmeli).
// ============================================================================
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import Tooltip from './Tooltip.jsx'
import '../../styles/motion-shell.css'
import useViewportPopup from '../../hooks/useViewportPopup.js'

export default function Menu({
  label,
  trigger,
  items,
  align = 'end',
  buttonClassName = '',
  triggerClassName = '',
  buttonProps = {},
  tooltip = true,
  header = null,
}) {
  const id = useId()
  const btnRef = useRef(null)
  const listRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const enabled = items.filter((i) => !i.hidden)

  const close = useCallback((refocus = true) => {
    setAnchor(null)
    setOpen(false)
    if (refocus) btnRef.current?.focus({ preventScroll: true })
  }, [])

  useViewportPopup(open, btnRef, listRef, {
    align: anchor ? 'start' : align,
    anchor,
    minWidth: 224,
  })
  usePopupDismiss(open, btnRef, listRef, close)

  useEffect(() => {
    if (!open) return undefined
    listRef.current?.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus()
    const onScroll = (e) => {
      if (!listRef.current?.contains(e.target)) close(false)
    }
    window.addEventListener('scroll', onScroll, true)
    const onResize = () => close(false)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, close])

  const focusables = () => [
    ...(listRef.current?.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])') || []),
  ]
  const onKeyDown = (e) => {
    const list = focusables()
    const i = list.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      list[(i + 1) % list.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      list[(i - 1 + list.length) % list.length]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      list[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      list[list.length - 1]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') {
      close(false)
    }
  }
  const select = (item) => {
    if (item.disabled) return
    close()
    item.onSelect?.()
  }

  const btn = (
    <button
      ref={btnRef}
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      data-action-menu=""
      onContextMenu={(event) => {
        if (!enabled.length) return
        event.preventDefault()
        event.stopPropagation()
        setAnchor(
          event.clientX || event.clientY
            ? { left: event.clientX, top: event.clientY, bottom: event.clientY }
            : null,
        )
        setOpen(true)
      }}
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      onClick={() => setOpen((o) => !o)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' && !open) {
          e.preventDefault()
          setOpen(true)
        }
      }}
      {...buttonProps}
      className={
        triggerClassName ||
        `ui-focus inline-flex h-8 w-8 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text ${buttonClassName}`
      }
    >
      {trigger}
    </button>
  )
  return (
    <>
      {tooltip ? (
        <Tooltip label={label} disabled={open}>
          {btn}
        </Tooltip>
      ) : (
        btn
      )}
      {open &&
        createPortal(
          <div
            ref={listRef}
            id={id}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            style={{ top: 0, left: 0, visibility: 'hidden' }}
            className="fixed z-[60] w-max overflow-y-auto rounded-lg border border-ui-line bg-ui-surface py-1 text-[13px] shadow-e2 ring-1 ring-black/5"
          >
            {header && (
              <p
                aria-hidden="true"
                data-testid="menu-header"
                className="max-w-[320px] border-b border-ui-line px-3 pb-1.5 pt-1 text-[11px] text-ui-text-3"
              >
                {header}
              </p>
            )}
            {enabled.map((item) => (
              <div key={item.key}>
                {item.separatorBefore && (
                  <div role="separator" className="my-1 border-t border-ui-line" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={item.disabled || undefined}
                  title={item.description || undefined}
                  aria-description={item.description || undefined}
                  onClick={() => select(item)}
                  data-testid={item.testId}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left outline-none focus:bg-ui-surface-3 ${
                    item.disabled
                      ? 'cursor-not-allowed text-ui-text-3 opacity-60'
                      : item.danger
                        ? 'text-ui-err hover:bg-ui-err-bg focus:bg-ui-err-bg'
                        : 'text-ui-text hover:bg-ui-surface-3'
                  }`}
                >
                  {item.icon && (
                    <span aria-hidden="true" className="shrink-0 text-ui-text-3">
                      {item.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.label}</span>
                  {item.shortcut && <kbd className="ui-kbd shrink-0">{item.shortcut}</kbd>}
                </button>
              </div>
            ))}
          </div>,
          document.fullscreenElement || document.body,
        )}
    </>
  )
}
