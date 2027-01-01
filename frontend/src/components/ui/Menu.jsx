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
import { actionOrigin, isMenuKey } from './actionContext.js'
import ContextIcon, { hasIcon } from '../common/ContextIcon.jsx'
import { IconCheck } from '../common/Icons.jsx'
import { useMenuLabel } from '../common/Mark.jsx'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { contextGroups } from './contextGroups.js'
import './contextActions.css'
import Tooltip from './Tooltip.jsx'
import '../../styles/motion-shell.css'
import { useLeavingRef } from '../../utils/glassMotion.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'

function menuHost(button) {
  const dialog = button?.closest('[role="dialog"],dialog[open]')
  const fullscreen = document.fullscreenElement
  return dialog && (!fullscreen || fullscreen.contains(dialog))
    ? dialog
    : fullscreen || document.body
}

// A command can remove its own row (e.g. a draft step). Only move focus
// if the browser has dropped it and no dialog or other control took over.
function preserveRowFocus(button) {
  const row = button?.closest('[data-context-target]')
  if (!row || typeof requestAnimationFrame !== 'function') return
  const siblings = [row.nextElementSibling, row.previousElementSibling]
  const route = window.location.href
  requestAnimationFrame(() => {
    if (
      button.isConnected ||
      document.activeElement !== document.body ||
      route !== window.location.href
    )
      return
    const next = siblings.find(
      (el) =>
        el?.isConnected && el.matches('[data-context-target]') && !el.closest('[inert],[hidden]'),
    )
    const target = next?.matches('[tabindex]')
      ? next
      : next?.querySelector('button[data-action-menu]:not(:disabled)')
    target?.focus({ preventScroll: true })
  })
}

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
  panelWidth,
  panelName,
  context = false,
  onOpen,
}) {
  const id = useId()
  const btnRef = useRef(null)
  const origin = useRef(null)
  const pending = useRef(new Set())
  const listRef = useRef(null)
  const listLeaving = useLeavingRef(listRef)
  const [open, setOpen] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const [more, setMore] = useState(false)
  const enabled = items.filter((i) => i && !i.hidden)
  const en = typeof document !== 'undefined' && document.documentElement.lang.startsWith('en')
  const groups = contextGroups(enabled, context)
  // Menü satırı simge + yazıdır; simgesi olmayan satırın yazısı da aynı hizada başlar.
  const { glyphs } = useThemeTraits()
  const menuLabel = useMenuLabel()
  const checked = (item) => glyphs && String(item.label).startsWith('✓ ')
  const iconColumn =
    panelName !== 'presentation' &&
    glyphs &&
    enabled.some((item) => item.icon || hasIcon(item) || checked(item))
  const grouped = groups.more.length > 0
  const visible = !grouped
    ? [...groups.first, ...groups.last]
    : more
      ? [{ key: '__back', label: en ? '‹ Back' : '‹ Geri', branch: false }, ...groups.more]
      : [
          ...groups.first,
          {
            key: '__more',
            label: en ? 'More actions ›' : 'Diğer işlemler ›',
            branch: true,
            separatorBefore: true,
          },
          ...groups.last,
        ]
  const shown = open && enabled.length > 0
  const show = () => {
    if (!open) onOpen?.()
    setOpen(true)
  }

  const close = useCallback((refocus = true) => {
    setAnchor(null)
    setOpen(false)
    setMore(false)
    const target = origin.current?.focus
    origin.current = null
    if (refocus)
      (target?.isConnected && !target.disabled ? target : btnRef.current)?.focus({
        preventScroll: true,
      })
  }, [])

  useViewportPopup(shown, btnRef, listRef, {
    align: anchor ? 'start' : align,
    anchor,
    minWidth: panelWidth || 224,
    gap: panelName === 'presentation' ? 10 : panelWidth ? 8 : 4,
  })
  usePopupDismiss(shown, btnRef, listRef, (restore) => {
    if (restore && more) setMore(false)
    else close(restore)
  })

  useEffect(() => {
    if (!open) return
    if (!shown || (more && !grouped)) {
      close(false)
      return
    }
    const menu = listRef.current?.firstElementChild
    if (menu) menu.scrollTop = 0
    const first =
      (panelName === 'presentation' &&
        menu?.querySelector('[role="menuitem"][aria-current="true"]')) ||
      menu?.querySelector('[role="menuitem"]:not([aria-disabled="true"])') ||
      menu?.querySelector('[role="menuitem"]')
    first?.focus({ preventScroll: true })
    if (panelName === 'presentation') first?.scrollIntoView?.({ block: 'nearest' })
    const onRoute = () => close(false)
    window.addEventListener('popstate', onRoute)
    window.addEventListener('hashchange', onRoute)
    document.addEventListener('fullscreenchange', onRoute)
    const trigger = origin.current?.root || btnRef.current
    const activeRow = trigger?.closest('[data-context-target]')
    if (activeRow) activeRow.setAttribute('data-context-active', id)
    const visibility =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(([entry]) => {
            if (entry && !entry.isIntersecting) close(false)
          })
        : null
    if (trigger) visibility?.observe(trigger.getClientRects().length ? trigger : btnRef.current)
    const onScroll = (e) => {
      if (!e.composedPath().includes(menu)) close(false)
    }
    window.addEventListener('scroll', onScroll, true)
    const onResize = () => close(false)
    window.addEventListener('resize', onResize)
    return () => {
      visibility?.disconnect()
      if (activeRow?.getAttribute('data-context-active') === id)
        activeRow.removeAttribute('data-context-active')
      window.removeEventListener('popstate', onRoute)
      window.removeEventListener('hashchange', onRoute)
      document.removeEventListener('fullscreenchange', onRoute)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, shown, close, more, grouped, id, panelName])

  const focusables = () => [
    ...(listRef.current?.querySelectorAll(
      context ? '[role="menuitem"]' : '[role="menuitem"]:not([aria-disabled="true"])',
    ) || []),
  ]
  const onKeyDown = (e) => {
    if (
      panelName === 'help' &&
      !e.altKey &&
      !e.nativeEvent.isComposing &&
      (e.key === 'F1' || e.key === '?' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))
    ) {
      close()
      return
    }
    if (e.key !== 'Tab') e.stopPropagation()
    const list = focusables()
    const i = list.indexOf(document.activeElement)
    if ((e.key === 'Enter' || e.key === ' ') && i >= 0) {
      e.preventDefault()
      if (!e.repeat) list[i].click()
    } else if (e.key === 'ArrowDown') {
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
    } else if (e.key === 'ArrowRight' && grouped && !more) {
      e.preventDefault()
      setMore(true)
    } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && more) {
      e.preventDefault()
      setMore(false)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') {
      close()
    } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const locale = en ? 'en' : 'tr'
      const char = e.key.toLocaleLowerCase(locale)
      const next = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((el) =>
        el.textContent.trim().toLocaleLowerCase(locale).startsWith(char),
      )
      if (next) {
        e.preventDefault()
        next.focus()
      }
    }
  }
  const select = (item) => {
    if (item.disabled || pending.current.has(item.key)) return
    if (item.branch != null) {
      setMore(item.branch)
      return
    }
    if (context) preserveRowFocus(btnRef.current)
    close()
    const result = item.onSelect?.()
    if (result && typeof result.then === 'function') {
      const key = item.key
      const running = pending.current
      running.add(key)
      const release = () => running.delete(key)
      result.then(release, release)
    }
  }

  const btn = (
    <button
      ref={btnRef}
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      aria-keyshortcuts="Shift+F10 ContextMenu"
      data-action-menu=""
      onContextMenu={(event) => {
        if (event.shiftKey || event.defaultPrevented || !enabled.length) return
        origin.current = event.nativeEvent[actionOrigin] || null
        const rect = origin.current?.focus?.getBoundingClientRect()
        setMore(false)
        event.preventDefault()
        event.stopPropagation()
        setAnchor(
          event.clientX || event.clientY
            ? { left: event.clientX, top: event.clientY, bottom: event.clientY }
            : rect
              ? {
                  left: rect.left,
                  width: Math.min(44, rect.width),
                  top: rect.top,
                  bottom: rect.bottom,
                }
              : null,
        )
        show()
      }}
      aria-expanded={shown}
      aria-controls={shown ? id : undefined}
      title={context ? label : undefined}
      onPointerDown={context ? (e) => e.stopPropagation() : undefined}
      onClick={(e) => {
        if (context) e.stopPropagation()
        if (open) close()
        else if (enabled.length) {
          setAnchor(null)
          show()
        }
      }}
      onKeyDown={(e) => {
        if (context && (e.key === 'Enter' || e.key === ' ')) e.stopPropagation()
        if ((isMenuKey(e) || e.key === 'ArrowDown') && !open && enabled.length) {
          e.stopPropagation()
          e.preventDefault()
          show()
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
      {shown &&
        createPortal(
          <div
            ref={listLeaving}
            data-menu-frame=""
            data-tool-menu={panelWidth}
            data-shell-menu={panelName}
            data-context-panel={context || anchor ? '' : undefined}
            style={{
              top: 0,
              left: 0,
              visibility: 'hidden',
              '--tool-width': panelWidth ? panelWidth + 'px' : undefined,
            }}
            className="fixed z-[60] w-max"
          >
            <div
              id={id}
              role="menu"
              aria-label={label}
              onKeyDown={onKeyDown}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => {
                e.stopPropagation()
                if (!e.shiftKey) e.preventDefault()
              }}
              className="gx-menu-surface overflow-y-auto rounded-lg border border-ui-line bg-ui-surface py-1 text-[13px] shadow-e2 ring-1 ring-black/5"
            >
              {(header || anchor) && (
                <p
                  aria-hidden="true"
                  data-testid="menu-header"
                  className="max-w-[320px] border-b border-ui-line px-3 pb-1.5 pt-1 text-xs font-semibold text-ui-text-2 whitespace-normal break-words"
                >
                  {header || label}
                </p>
              )}
              {visible.map((item) => (
                <div key={item.key}>
                  {item.separatorBefore && (
                    <div role="separator" className="my-1 border-t border-ui-line" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    aria-disabled={item.disabled || undefined}
                    data-shortcut={item.shortcut || undefined}
                    aria-current={item.selected || undefined}
                    data-shell-row={panelName ? item.key : undefined}
                    data-oa6-command={typeof item.motion === 'string' ? item.motion : undefined}
                    title={(item.disabled && item.reason) || item.description || undefined}
                    aria-description={
                      (item.disabled && item.reason) || item.description || undefined
                    }
                    aria-haspopup={item.branch === true ? 'menu' : undefined}
                    onClick={(e) => {
                      e.stopPropagation()
                      select(item)
                    }}
                    data-testid={item.testId}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left outline-none focus-visible:bg-ui-surface-3 ${
                      item.disabled
                        ? 'cursor-not-allowed text-ui-text-3 opacity-60'
                        : item.danger
                          ? 'text-ui-err hover:bg-ui-err-bg focus-visible:bg-ui-err-bg'
                          : 'text-ui-text hover:bg-ui-surface-3'
                    }`}
                  >
                    {(item.icon || context || iconColumn) && (
                      <span
                        aria-hidden="true"
                        className={iconColumn ? 'gx-menu-icon' : 'shrink-0 text-ui-text-3'}
                      >
                        {checked(item) ? (
                          <IconCheck size={14} />
                        ) : (
                          item.icon || ((context || hasIcon(item)) && <ContextIcon item={item} />)
                        )}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">
                      {checked(item) && <span className="sr-only">✓ </span>}
                      {menuLabel(checked(item) ? item.label.slice(2) : item.label)[0]}
                      {item.disabled && (item.reason || item.description) && (
                        <span className="block text-xs font-normal">
                          {item.reason || item.description}
                        </span>
                      )}
                    </span>
                    {menuLabel(item.label)[1]}
                    {item.trailing}
                    {item.shortcut && <kbd className="ui-kbd shrink-0">{item.shortcut}</kbd>}
                  </button>
                </div>
              ))}
            </div>
          </div>,
          menuHost(btnRef.current),
        )}
    </>
  )
}
