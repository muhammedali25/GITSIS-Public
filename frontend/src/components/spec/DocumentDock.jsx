import { motionDuration } from '../../utils/motionTempo.js'
import useShelfDrag from './useShelfDrag.js'
import '../../styles/interactionDetails.css'
import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import { motionLimited, subscribeMotion } from '../../utils/motion.js'
import { useLang } from '../../context/LanguageContext.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import MapContextMenu from '../docmap/MapContextMenu.jsx'
import { isMenuKey } from '../ui/actionContext.js'
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconClose, IconList } from '../common/Icons.jsx'
import useMediaQuery from '../ui/useMediaQuery.js'

const labels = {
  tr: {
    window: 'Doküman penceresi',
    backToPair: 'Yan yana çalışmaya dön',
    pairHint: 'Yan yana çalış içinden Düzenle ile açılan dokümanlarda kullanılır.',
    minimize: 'Dokümanı küçült',
    close: 'Dokümanı kapat',
    restore: 'Dokümanı geri yükle',
    dock: 'Küçültülmüş dokümanlar',
    pin: 'Rafta başa sabitle',
    unpin: 'Sabitlemeyi kaldır',
    more: 'Diğer küçültülmüş dokümanlar',
    order: 'Rafı sırala',
    list: 'Tam adı göster',
    up: 'Bir sıra yukarı taşı',
    down: 'Bir sıra aşağı taşı',
    group: 'Sabitlenen dokümanlar başta kalır.',
    dirty: 'Kaydedilmemiş değişiklikler',
  },
  en: {
    window: 'Document window',
    backToPair: 'Back to side by side',
    pairHint: 'Available when editing from side by side.',
    minimize: 'Minimize document',
    close: 'Close document',
    restore: 'Restore document',
    dock: 'Minimized documents',
    pin: 'Pin to front',
    unpin: 'Unpin',
    more: 'More minimized documents',
    order: 'Arrange shelf',
    list: 'Show full name',
    up: 'Move up one position',
    down: 'Move down one position',
    group: 'Pinned documents stay first.',
    dirty: 'Unsaved changes',
  },
}

const useLabels = () => labels[useLang().lang] || labels.tr
const iconButton =
  'ui-focus inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ui-text-2 motion-safe:transition-colors'
const closeButton = iconButton + ' hover:bg-ui-err-bg hover:text-ui-err'

function WindowIcon({ minimize = false }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d={minimize ? 'M5 12h14' : 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5'} />
    </svg>
  )
}

export function DocumentWindowControls({ onMinimize, onClose, onReturn }) {
  const t = useLabels()
  return (
    <div
      role="group"
      aria-label={t.window}
      className="inline-flex shrink-0 items-center rounded-lg border border-ui-line bg-ui-surface"
    >
      <button
        type="button"
        data-testid="doc-parallel-return"
        data-icon-only=""
        disabled={!onReturn}
        title={onReturn ? t.backToPair : t.pairHint}
        aria-label={t.backToPair}
        className="ui-focus gx-pair-back inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium leading-normal text-ui-text-2 enabled:hover:bg-ui-accent-soft disabled:opacity-50"
        onClick={onReturn}
      >
        <IconArrowLeft size={16} />
        <span>{t.backToPair}</span>
      </button>
      <span aria-hidden="true" className="h-4 border-l border-ui-line" />
      <button
        type="button"
        data-testid="doc-minimize"
        data-icon-only=""
        title={t.minimize}
        aria-label={t.minimize}
        className={iconButton + ' hover:bg-ui-surface-3 hover:text-ui-text'}
        onClick={() => onMinimize()}
      >
        <WindowIcon minimize />
      </button>
      <span aria-hidden="true" className="h-4 border-l border-ui-line" />
      <button
        type="button"
        data-testid="doc-close"
        data-icon-only=""
        title={t.close}
        aria-label={t.close}
        className={closeButton}
        onClick={() => onClose()}
      >
        <IconClose size={16} />
      </button>
    </div>
  )
}

const DockItem = memo(function DockItem({
  entry,
  index,
  previewOwner,
  onRestore,
  onPin,
  onMove,
  canMoveUp,
  canMoveDown,
  onClose,
  duplicate,
}) {
  const t = useLabels()
  const { id, code, title, dirty } = entry
  const name = [code, title].filter(Boolean).join(' · ') || id
  const description = dirty ? `${name} · ${t.dirty}` : name
  const item = useRef(null)
  const inList = index === undefined
  const prefix = duplicate ? 'doc-list' : 'doc'
  const [peek, setPeek] = useState(null)
  const timer = useRef()
  const peekId = useId()
  const viewport = useRef(null)
  useLayoutEffect(() => {
    if (peek?.display && viewport.current)
      return peek.display(viewport.current.getBoundingClientRect())
  }, [peek])
  const hide = useCallback(
    function hidePreview() {
      clearTimeout(timer.current)
      if (previewOwner.current === hidePreview) previewOwner.current = null
      setPeek(null)
    },
    [previewOwner],
  )
  const show = () => {
    clearTimeout(timer.current)
    if (peek || !entry.preview || duplicate) return
    // Keyboard focus can stay on another button while the pointer hovers here.
    // Only one live editor (or pending preview) may occupy this shelf.
    if (previewOwner.current !== hide) previewOwner.current?.()
    previewOwner.current = hide
    timer.current = setTimeout(() => {
      const host = item.current
      if (!host || host.closest('[inert]') || previewOwner.current !== hide) return
      const rect = host.getBoundingClientRect()
      const preview = entry.preview()
      if (!preview) return
      const below = rect.top < 220 && window.innerHeight - rect.bottom > rect.top
      const available = below ? window.innerHeight - rect.bottom : rect.top
      if (available < 145) return
      const ratio = preview.width / preview.height
      const width = preview.display
        ? Math.min(460, window.innerWidth - 20, (available - 72) * ratio + 18, preview.width + 18)
        : 256
      setPeek({
        ...preview,
        style: {
          width,
          left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 10)),
          ...(below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 }),
        },
      })
    }, 310)
  }
  useLayoutEffect(
    () => () => {
      clearTimeout(timer.current)
      if (previewOwner.current === hide) previewOwner.current = null
    },
    [previewOwner, hide],
  )
  useLayoutEffect(() => {
    if (!peek) return
    const dismiss = (event) => {
      // Focus can move from the map into this restore button on pointerdown.
      // Its own onBlur handles leaving the button.
      if (event.type === 'blur' && event.target !== window) return
      if (
        event.type === 'pointerdown' &&
        peek.display &&
        item.current?.querySelector('button')?.contains(event.target)
      ) {
        return
      }
      if (event.type === 'scroll' && event.target?.closest?.('[data-window-peek]')) return
      if (event.type !== 'keydown' || event.key === 'Escape') hide()
    }
    const events = ['scroll', 'resize', 'keydown', 'pointerdown', 'blur']
    events.forEach((type) => window.addEventListener(type, dismiss, true))
    return () => events.forEach((type) => window.removeEventListener(type, dismiss, true))
  }, [peek, hide])

  return (
    <div
      ref={item}
      data-shelf-id={id}
      data-dock-doc={duplicate ? undefined : id}
      data-dock-slot={index}
      data-testid={`${prefix}-dock-item-${id}`}
      className={
        'pointer-events-auto flex min-w-0 items-center rounded-lg pr-1 motion-safe:transition-colors ' +
        (inList
          ? 'gx-shelf-list-item hover:bg-ui-surface-2'
          : 'w-52 origin-bottom-left border border-ui-line bg-ui-surface shadow-e2 hover:border-ui-accent/60')
      }
    >
      <button
        type="button"
        data-testid={`${prefix}-restore-${id}`}
        title={!inList && !entry.preview ? description : undefined}
        aria-describedby={peek ? peekId : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') show()
        }}
        onPointerLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-label={`${t.restore} · ${description}`}
        className="ui-focus group flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left hover:bg-ui-accent-soft motion-safe:transition-colors"
        onClick={() => {
          if (!peek?.display) hide()
          onRestore(id)
        }}
      >
        <span className="shrink-0 text-ui-accent-soft-fg motion-safe:transition-transform motion-safe:group-hover:scale-110">
          <WindowIcon />
        </span>
        <span className="min-w-0 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-ui-text">
            <span className={inList ? 'gx-shelf-full-name' : 'truncate'}>
              {code || title || id}
            </span>
            {dirty && (
              <span
                data-testid={`${prefix}-dirty-${id}`}
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-ui-warn"
              />
            )}
          </span>
          {code && title && (
            <span className={`block text-ui-text-2 ${inList ? 'gx-shelf-full-name' : 'truncate'}`}>
              {title}
            </span>
          )}
        </span>
      </button>
      {peek &&
        createPortal(
          <div
            role="tooltip"
            id={peekId}
            className="gx-doc-peek"
            data-viewport={peek.display ? true : undefined}
            style={peek.style}
          >
            {peek.display && (
              <div
                className="gx-peek-viewport"
                aria-hidden="true"
                ref={viewport}
                style={{ aspectRatio: peek.width + ' / ' + peek.height }}
              />
            )}
            <div className="flex min-w-0 items-center gap-2">
              <div className="truncate font-mono text-xs font-bold text-ui-accent-soft-fg">
                {peek.code || code}
              </div>
              <div className="min-w-0 line-clamp-2 font-semibold [overflow-wrap:anywhere]">
                {peek.title || title}
              </div>
            </div>
            {peek.summary && <div className="mt-1 line-clamp-3 text-ui-text-2">{peek.summary}</div>}
            {dirty && <div className="mt-1 text-xs text-ui-warn">{t.dirty}</div>}
          </div>,
          peek.layer || document.body,
        )}
      {(onPin || entry.pinned) && (
        <button
          type="button"
          data-testid={`${prefix}-pin-${id}`}
          aria-pressed={Boolean(entry.pinned)}
          aria-label={`${entry.pinned ? t.unpin : t.pin} · ${name}`}
          title={entry.pinned ? t.unpin : t.pin}
          className={iconButton + ' hover:bg-ui-accent-soft aria-pressed:text-ui-accent'}
          onClick={() => onPin?.(id)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill={entry.pinned ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 3l6 6-3 1-4 5v4l-9-9h4l5-4zM9.5 14.5L3 21" />
          </svg>
        </button>
      )}
      {onMove && (
        <>
          {[
            [-1, canMoveUp, t.up, IconArrowUp],
            [1, canMoveDown, t.down, IconArrowDown],
          ].map(([direction, enabled, label, Icon]) => (
            <button
              key={direction}
              type="button"
              data-testid={`doc-move-${direction < 0 ? 'up' : 'down'}-${id}`}
              aria-label={`${label} · ${name}`}
              aria-disabled={!enabled}
              title={label}
              className={iconButton + ' hover:bg-ui-accent-soft aria-disabled:opacity-40'}
              onClick={(event) => {
                if (enabled) onMove(id, direction, event.currentTarget)
              }}
            >
              <Icon size={16} />
            </button>
          ))}
        </>
      )}
      <button
        type="button"
        data-testid={`${prefix}-dock-close-${id}`}
        title={`${t.close} · ${description}`}
        aria-label={`${t.close} · ${description}`}
        className={closeButton}
        onClick={() => onClose(id)}
      >
        <IconClose size={15} />
      </button>
    </div>
  )
})

// Keep the action column even when pin and reorder controls are present.
function moveFocus(event) {
  const row = event.target.closest('li')
  if (!row) return
  const buttons = [...row.querySelectorAll('button')]
  const column = buttons.indexOf(event.target)
  if (column < 0) return
  const list = row.parentElement
  const next = {
    ArrowDown: row.nextElementSibling || list.firstElementChild,
    ArrowUp: row.previousElementSibling || list.lastElementChild,
    ArrowLeft: row,
    ArrowRight: row,
    Home: list.firstElementChild,
    End: list.lastElementChild,
  }[event.key]
  if (!next) return
  event.preventDefault()
  event.stopPropagation()
  const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
  const nextButtons = next.querySelectorAll('button')
  const target = Math.max(0, Math.min(column + offset, nextButtons.length - 1))
  nextButtons[target]?.focus()
}

function MoreDocuments({ entries, limit, previewOwner, onRestore, onPin, onMove, onClose }) {
  const t = useLabels()
  const id = useId()
  const trigger = useRef(null)
  const panel = useRef(null)
  const moved = useRef(null)
  const hidden = Math.max(0, entries.length - limit)
  const rows = onMove ? entries : entries.slice(limit)
  const label = !onMove ? t.more : rows.length > 1 ? t.order : t.list
  const [open, setOpen] = useState(false)
  const dismiss = (refocus) => {
    setOpen(false)
    if (refocus) trigger.current?.focus({ preventScroll: true })
  }
  usePopupDismiss(open, trigger, panel, dismiss)
  useViewportPopup(open, trigger, panel, { gap: 8 })
  useLayoutEffect(() => {
    if (!open) return
    const target =
      panel.current.querySelector('[data-overflow-start] button') ||
      panel.current.querySelector('button')
    target?.focus()
  }, [open])
  useLayoutEffect(() => {
    const button = moved.current
    moved.current = null
    if (!open || !button?.isConnected) return
    button.focus({ preventScroll: true })
    button.scrollIntoView?.({ block: 'nearest' })
  }, [open, entries])

  function move(key, direction, button) {
    previewOwner.current?.()
    moved.current = button
    onMove(key, direction)
  }

  function select(action, entryId) {
    // Measure the actual overflow row / preview before blur dismisses it.
    action(entryId)
    dismiss(true)
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-testid={hidden ? 'doc-dock-more' : 'doc-dock-order'}
        data-icon-only={hidden ? undefined : ''}
        className="ui-focus pointer-events-auto inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-ui-line bg-ui-surface px-2 text-sm font-semibold tabular-nums text-ui-text shadow-e2 hover:bg-ui-accent-soft motion-safe:transition-colors"
        aria-label={hidden ? `${t.more} (+${hidden})${onMove ? ' · ' + label : ''}` : label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          if (open) panel.current.querySelector('button')?.focus()
          else setOpen(true)
        }}
      >
        {onMove && <IconList size={16} />}
        {onMove && !hidden && entries.length > 1 && (
          <span className="hidden text-xs sm:inline">{t.order}</span>
        )}
        {hidden > 0 && `+${hidden}`}
      </button>
      {open && (
        <div
          id={id}
          ref={panel}
          role="dialog"
          aria-label={label}
          data-testid="doc-dock-popup"
          className="gx-shelf-list pointer-events-auto fixed z-10 overflow-y-auto rounded-xl border border-ui-line bg-ui-surface p-1 shadow-e3 motion-safe:animate-fade-in"
          onKeyDown={moveFocus}
        >
          <p className="px-2 py-1.5 text-xs font-semibold text-ui-text-2">
            {label}
            {onMove && rows.length > 1 && rows[0]?.pinned && (
              <span className="block font-normal">{t.group}</span>
            )}
          </p>
          <ul className="max-h-[min(46vh,20rem)] overflow-y-auto overscroll-contain p-1">
            {rows.map((entry, i) => (
              <li key={entry.id} data-overflow-start={onMove && i === limit ? '' : undefined}>
                <DockItem
                  entry={entry}
                  duplicate={onMove && i < limit}
                  previewOwner={previewOwner}
                  onRestore={(id) => select(onRestore, id)}
                  onPin={onPin && ((id) => select(onPin, id))}
                  onMove={onMove && rows.length > 1 ? move : undefined}
                  canMoveUp={i > 0 && !!entry.pinned === !!rows[i - 1].pinned}
                  canMoveDown={i + 1 < rows.length && !!entry.pinned === !!rows[i + 1].pinned}
                  onClose={(id) => select(onClose, id)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

const DocumentDock = memo(function DocumentDock(props) {
  if (!props.entries?.length) return null
  return <DockRow {...props} />
})

export default DocumentDock

function DockRow({ entries, backdrop, onRestore, onPin, onMove, onClose, reading }) {
  const t = useLabels()
  const mobile = useMediaQuery('(max-width: 479px)')
  const compact = useMediaQuery('(max-width: 719px)')
  const hasReading = Boolean(reading?.shelfAction)
  const limitMotion = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)') || limitMotion
  const dock = useRef(null)
  const previewOwner = useRef(null)
  const positions = useRef(new Map())
  const shelfDrag = useShelfDrag(dock, entries, !backdrop && onMove, previewOwner, positions)
  const [menu, setMenu] = useState(null)
  const action = reading?.shelfAction
  const contextEntry = menu && entries.find((entry) => entry.id === menu.id)
  const contextAction = contextEntry && reading?.action(contextEntry.id)
  function showContext(event) {
    const keyboard = event.type === 'keydown'
    if (!reading || backdrop || (keyboard && !isMenuKey(event))) return
    const row = event.target.closest('[data-shelf-id]')
    if (!row || !reading.action(row.dataset.shelfId)) return
    event.preventDefault()
    event.stopPropagation()
    const rect = row.getBoundingClientRect()
    const trigger = row.closest('[role="dialog"]')
      ? dock.current.querySelector('[aria-haspopup="dialog"][aria-expanded="true"]')
      : row.querySelector('button')
    trigger?.focus({ preventScroll: true })
    previewOwner.current?.()
    setMenu({
      id: row.dataset.shelfId,
      anchor: keyboard ? { x: rect.left, y: rect.top } : { x: event.clientX, y: event.clientY },
    })
  }
  const [capacity, setCapacity] = useState(null)
  const limit = capacity ?? (mobile ? 1 : compact ? 2 : 3)
  useLayoutEffect(() => {
    // The origin has been measured. Release the live preview and any pending
    // hover before the editor starts moving, even if a different row had focus.
    if (backdrop) previewOwner.current?.()
  }, [backdrop])
  useLayoutEffect(() => {
    const host = dock.current?.parentElement
    if (!host || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => {
      // The first row hasn't moved. Record its offsets after normal layout,
      // without forcing the newly mounted map to lay out inside React.
      for (const [node, position] of positions.current) position.left = node.offsetLeft
      const width = entry.contentRect.width
      const usable = width - (hasReading ? (compact ? 52 : 118) : 0)
      setCapacity(width ? (usable < 416 ? 1 : usable < 610 ? 2 : 3) : null)
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [hasReading, compact])

  useLayoutEffect(() => {
    const row = dock.current
    const previous = positions.current
    const cards = [...row.querySelectorAll('[data-dock-slot]')]
    const skipMotion = reduced || backdrop
    if (
      !skipMotion &&
      cards.length === previous.size &&
      cards.every((node, index) => previous.get(node)?.index === index)
    ) {
      return
    }
    const landing = row.closest('[data-window-landing]')?.dataset.windowLanding
    const measure = !skipMotion && (previous.size > 0 || typeof ResizeObserver !== 'function')
    const next = new Map()
    // Collect all positions first. A dirty badge update alone never restarts
    // a card's arrival or changes its slot.
    for (const node of cards) {
      next.set(node, { index: next.size, left: measure ? node.offsetLeft : null })
    }
    for (const [node, old] of previous) {
      if (skipMotion || next.get(node)?.index !== old.index) old.player?.cancel()
    }
    for (const [node, position] of next) {
      const old = previous.get(node)
      if (skipMotion || !node.animate || landing === node.dataset.dockDoc) continue
      if (old?.index === position.index) {
        position.player = old.player
        continue
      }
      const entering = !old
      const start = entering
        ? { transform: 'translate(16px, -28px) scale(1.08)', opacity: 0 }
        : {
            transform:
              `translateX(${(old.left ?? position.left) - position.left}px)` +
              (old.lift ? ` translateY(${old.lift}px)` : ''),
            opacity: 1,
          }
      position.player = node.animate([start, { transform: 'none', opacity: 1 }], {
        duration: motionDuration(entering ? 410 : 320),
        delay: entering ? position.index * motionDuration(36) : 0,
        easing: 'cubic-bezier(.2,.8,.2,1)',
        fill: 'backwards',
      })
    }
    positions.current = next
  }, [entries, limit, reduced, backdrop])
  useLayoutEffect(
    () => () => {
      for (const { player } of positions.current.values()) player?.cancel()
      positions.current.clear()
    },
    [],
  )
  const focused = useRef(null)

  // A confirmed close or a resize can remove the focused button, including +N.
  // Leave focus alone when navigation or a confirmation dialog already took it.
  useLayoutEffect(() => {
    const last = focused.current
    if (!last || last.button.isConnected) return
    focused.current = null
    if (!dock.current || document.activeElement !== document.body) return
    const cards = dock.current.querySelectorAll('[data-dock-slot]')
    const next = cards[last.slot] || cards[cards.length - 1]
    next?.querySelector('button')?.focus({ preventScroll: true })
  })

  return (
    <div
      ref={dock}
      role="group"
      aria-label={t.dock}
      data-testid="doc-dock"
      {...shelfDrag}
      onContextMenu={showContext}
      onKeyDown={showContext}
      className="gx-document-dock pointer-events-none relative flex w-fit min-w-0 max-w-full items-center gap-1.5"
      onFocusCapture={(event) => {
        // The popup handles its own dismissal. An outside click must not refocus the row.
        const popup = event.target.closest('[role="dialog"]')
        if (popup && event.currentTarget.contains(popup)) {
          focused.current = null
          return
        }
        const slot = event.target.closest('[data-dock-slot]')?.dataset.dockSlot
        focused.current = { button: event.target, slot }
      }}
      onBlurCapture={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          focused.current = null
        }
      }}
    >
      {entries.slice(0, limit).map((entry, index) => (
        <DockItem
          key={entry.id}
          entry={entry}
          index={index}
          onPin={onPin}
          previewOwner={previewOwner}
          onRestore={onRestore}
          onClose={onClose}
        />
      ))}
      {action && (
        <button
          type="button"
          title={action.label}
          aria-label={action.label}
          aria-haspopup="dialog"
          data-testid="dock-parallel"
          data-icon-only=""
          className="ui-focus pointer-events-auto inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-ui-line bg-ui-surface px-2 text-xs font-semibold text-ui-text shadow-e2 hover:bg-ui-accent-soft motion-safe:transition-colors"
          onClick={() => {
            previewOwner.current?.()
            action.onSelect()
          }}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            data-move="join-l join-r"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="8" height="16" rx="1.5" />
            <rect x="14" y="4" width="8" height="16" rx="1.5" />
          </svg>
          {!compact && <span>{action.label}</span>}
        </button>
      )}
      {contextAction && (
        <MapContextMenu
          label={[contextEntry.code, contextEntry.title].filter(Boolean).join(' · ')}
          anchor={menu.anchor}
          items={[contextAction]}
          onClose={() => setMenu(null)}
          testId="dock-context"
        />
      )}
      {(entries.length > limit || onMove) && (
        <MoreDocuments
          entries={entries}
          limit={limit}
          onMove={onMove}
          onPin={onPin}
          previewOwner={previewOwner}
          onRestore={onRestore}
          onClose={onClose}
        />
      )}
    </div>
  )
}
