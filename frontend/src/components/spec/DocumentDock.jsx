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
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import { IconClose } from '../common/Icons.jsx'
import useMediaQuery from '../ui/useMediaQuery.js'

const labels = {
  tr: {
    window: 'Doküman penceresi',
    minimize: 'Dokümanı küçült',
    close: 'Dokümanı kapat',
    restore: 'Dokümanı geri yükle',
    dock: 'Küçültülmüş dokümanlar',
    more: 'Diğer küçültülmüş dokümanlar',
    dirty: 'Kaydedilmemiş değişiklikler',
  },
  en: {
    window: 'Document window',
    minimize: 'Minimize document',
    close: 'Close document',
    restore: 'Restore document',
    dock: 'Minimized documents',
    more: 'More minimized documents',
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
      <path d={minimize ? 'M4 14h16' : 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5'} />
    </svg>
  )
}

export function DocumentWindowControls({ onMinimize, onClose }) {
  const t = useLabels()
  return (
    <div
      role="group"
      aria-label={t.window}
      className="inline-flex shrink-0 items-center rounded-lg border border-ui-line bg-ui-surface"
    >
      <button
        type="button"
        data-testid="doc-minimize"
        title={t.minimize}
        aria-label={t.minimize}
        className={iconButton + ' hover:bg-ui-accent-soft hover:text-ui-accent-soft-fg'}
        onClick={() => onMinimize()}
      >
        <WindowIcon minimize />
      </button>
      <span aria-hidden="true" className="h-4 border-l border-ui-line" />
      <button
        type="button"
        data-testid="doc-close"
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

const DockItem = memo(function DockItem({ entry, index, previewOwner, onRestore, onClose }) {
  const t = useLabels()
  const { id, code, title, dirty } = entry
  const name = [code, title].filter(Boolean).join(' · ') || id
  const description = dirty ? `${name} · ${t.dirty}` : name
  const item = useRef(null)
  const inList = index === undefined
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
    if (peek || !entry.preview) return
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
      data-dock-doc={id}
      data-dock-slot={index}
      data-testid={`doc-dock-item-${id}`}
      className={
        'pointer-events-auto flex min-w-0 items-center rounded-lg pr-1 motion-safe:transition-colors ' +
        (inList
          ? 'hover:bg-ui-surface-2'
          : 'w-52 origin-bottom-left border border-ui-line bg-ui-surface shadow-e2 hover:border-ui-accent/60')
      }
    >
      <button
        type="button"
        data-testid={`doc-restore-${id}`}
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
            <span className="truncate">{code || title || id}</span>
            {dirty && (
              <span
                data-testid={`doc-dirty-${id}`}
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-ui-warn"
              />
            )}
          </span>
          {code && title && <span className="block truncate text-ui-text-2">{title}</span>}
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
              <div className="truncate font-semibold">{peek.title || title}</div>
            </div>
            {peek.summary && <div className="mt-1 line-clamp-3 text-ui-text-2">{peek.summary}</div>}
            {dirty && <div className="mt-1 text-xs text-ui-warn">{t.dirty}</div>}
          </div>,
          peek.layer || document.body,
        )}
      <button
        type="button"
        data-testid={`doc-dock-close-${id}`}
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

// Each row has two native buttons. Up/down stay in the same action column.
function moveFocus(event) {
  const buttons = [...event.currentTarget.querySelectorAll('button')]
  const i = buttons.indexOf(event.target)
  if (i < 0) return
  const next = {
    ArrowDown: (i + 2) % buttons.length,
    ArrowUp: (i + buttons.length - 2) % buttons.length,
    ArrowLeft: i - (i % 2),
    ArrowRight: i - (i % 2) + 1,
    Home: i % 2,
    End: buttons.length - 2 + (i % 2),
  }[event.key]
  if (typeof next !== 'number') return
  event.preventDefault()
  event.stopPropagation()
  buttons[next].focus()
}

function MoreDocuments({ entries, previewOwner, onRestore, onClose }) {
  const t = useLabels()
  const id = useId()
  const trigger = useRef(null)
  const panel = useRef(null)
  const [open, setOpen] = useState(false)
  const dismiss = (refocus) => {
    setOpen(false)
    if (refocus) trigger.current?.focus({ preventScroll: true })
  }
  usePopupDismiss(open, trigger, panel, dismiss)
  useLayoutEffect(() => {
    if (open) panel.current.querySelector('button')?.focus()
  }, [open])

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
        data-testid="doc-dock-more"
        className="ui-focus pointer-events-auto h-11 min-w-11 shrink-0 rounded-lg border border-ui-line bg-ui-surface px-2 text-sm font-semibold tabular-nums text-ui-text shadow-e2 hover:bg-ui-accent-soft motion-safe:transition-colors"
        aria-label={`${t.more} (+${entries.length})`}
        title={t.more}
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
        +{entries.length}
      </button>
      {open && (
        <div
          id={id}
          ref={panel}
          role="dialog"
          aria-label={t.more}
          data-testid="doc-dock-popup"
          className="pointer-events-auto absolute bottom-full right-0 z-10 mb-2 w-80 max-w-full rounded-xl border border-ui-line bg-ui-surface p-1 shadow-e3 motion-safe:animate-fade-in"
          onKeyDown={moveFocus}
        >
          <p className="px-2 py-1.5 text-xs font-semibold text-ui-text-2">{t.more}</p>
          <ul className="max-h-[min(46vh,20rem)] overflow-y-auto overscroll-contain p-1">
            {entries.map((entry) => (
              <li key={entry.id}>
                <DockItem
                  entry={entry}
                  previewOwner={previewOwner}
                  onRestore={(id) => select(onRestore, id)}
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

const DocumentDock = memo(function DocumentDock({ entries, backdrop, onRestore, onClose }) {
  if (!entries?.length) return null
  return <DockRow entries={entries} backdrop={backdrop} onRestore={onRestore} onClose={onClose} />
})

export default DocumentDock

function DockRow({ entries, backdrop, onRestore, onClose }) {
  const t = useLabels()
  const mobile = useMediaQuery('(max-width: 479px)')
  const compact = useMediaQuery('(max-width: 719px)')
  const limitMotion = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)') || limitMotion
  const dock = useRef(null)
  const previewOwner = useRef(null)
  const positions = useRef(new Map())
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
      setCapacity(width ? (width < 416 ? 1 : width < 610 ? 2 : 3) : null)
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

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
        : { transform: `translateX(${(old.left ?? position.left) - position.left}px)`, opacity: 1 }
      position.player = node.animate([start, { transform: 'none', opacity: 1 }], {
        duration: entering ? 410 : 320,
        delay: entering ? position.index * 36 : 0,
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
      className="pointer-events-none relative flex w-fit min-w-0 max-w-full items-center gap-1.5"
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
          previewOwner={previewOwner}
          onRestore={onRestore}
          onClose={onClose}
        />
      ))}
      {entries.length > limit && (
        <MoreDocuments
          entries={entries.slice(limit)}
          previewOwner={previewOwner}
          onRestore={onRestore}
          onClose={onClose}
        />
      )}
    </div>
  )
}
