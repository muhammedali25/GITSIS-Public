import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { prefersReducedMotion } from '../../utils/motion.js'
import { motionDuration } from '../../utils/motionTempo.js'
import '../../styles/interactionDetails.css'

// The same panel stays mounted throughout the drag, including the discussion draft.
export default function PanelDock({ children, enabled, narrow, width, handle }) {
  const lang = useLangOptional()?.lang || 'tr'
  const [position, setPosition] = useState(null)
  const host = useRef(null)
  const drag = useRef(null)
  const moved = useRef(false)
  const from = useRef(null)
  const active = enabled && !narrow
  const floating = active && position != null
  const setMode = (point) => {
    from.current = host.current.getBoundingClientRect()
    setPosition(point)
  }
  useLayoutEffect(() => {
    if (!active) {
      setPosition(null)
      from.current = null
      drag.current = null
      host.current.style.removeProperty('translate')
      delete host.current.dataset.join
    }
    if (!from.current) return
    const before = from.current
    from.current = null
    const after = host.current.getBoundingClientRect()
    if (prefersReducedMotion()) return
    const distance = before.left - after.left
    const animation = host.current.animate?.(
      [
        {
          transform:
            'translate(' + (before.left - after.left) + 'px,' + (before.top - after.top) + 'px)',
        },
        { transform: 'translateX(' + distance * 0.055 + 'px)', offset: 0.64 },
        { transform: 'none' },
      ],
      { duration: motionDuration(218), easing: 'cubic-bezier(.24,.62,.25,1)' },
    )
    return () => animation?.cancel()
  }, [active, position])
  useEffect(() => {
    if (!floating || typeof ResizeObserver !== 'function') return
    const parent = host.current.parentElement
    const observer = new ResizeObserver(() => {
      setPosition((old) => {
        if (!old) return old
        const left = Math.max(0, Math.min(old.left, parent.clientWidth - width))
        return left === old.left ? old : { ...old, left }
      })
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [width, floating])
  const start = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    moved.current = false
    const el = host.current
    const bounds = el.parentElement.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      left: rect.left - bounds.left,
      end: Math.max(0, bounds.width - rect.width),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event) => {
    const d = drag.current
    if (!d || event.pointerId !== d.id) return
    const delta = event.clientX - d.x
    if (!moved.current && Math.abs(delta) < 5) return
    moved.current = true
    d.next = Math.min(d.end, Math.max(0, d.left + delta))
    const el = host.current
    const gap = d.end - d.next
    const join = gap <= (el.dataset.join === 'true' ? 64 : 52)
    // Approach the guide gently. Leave enough of it visible behind the card.
    const pull = prefersReducedMotion() ? 0 : Math.max(0, 1 - gap / 84) * gap * 0.45
    el.style.translate = d.next - d.left + pull + 'px 0'
    el.dataset.join = String(join)
  }
  const end = (event) => {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    drag.current = null
    const el = host.current
    if (moved.current) {
      const dock = event.type !== 'pointerup' ? !floating : el.dataset.join === 'true'
      if (dock && !floating) {
        const delta =
          el.getBoundingClientRect().left - el.parentElement.getBoundingClientRect().left - d.left
        if (!prefersReducedMotion())
          el.animate?.([{ transform: 'translateX(' + delta + 'px)' }, { transform: 'none' }], {
            duration: motionDuration(170),
            easing: 'ease-out',
          })
      } else {
        setMode(dock ? null : { left: event.type === 'pointerup' ? d.next : d.left })
      }
    }
    el.style.removeProperty('translate')
    delete el.dataset.join
  }
  const action = floating
    ? lang === 'en'
      ? 'Dock panel on the right'
      : 'Paneli sağa sabitle'
    : lang === 'en'
      ? 'Float panel · drag to position'
      : 'Paneli ayır · sürükleyerek konumlandır'
  return (
    <>
      {!narrow && !floating && handle}
      {active && <div aria-hidden="true" className="gx-dock-preview" style={{ width }} />}
      <div
        ref={host}
        data-testid="split-side"
        data-mode={narrow ? 'overlay' : floating ? 'floating' : 'docked'}
        style={{
          width: narrow ? Math.min(width, 520) : width,
          left: floating ? position.left : undefined,
        }}
        className={
          'gx-split-side flex shrink-0 flex-col border-l border-ui-line bg-ui-surface ' +
          (narrow
            ? 'absolute inset-y-0 right-0 z-10 max-w-full shadow-e3 max-sm:fixed max-sm:inset-0 max-sm:z-[45] max-sm:!w-full max-sm:border-l-0'
            : floating
              ? 'gx-dock-floating absolute inset-y-2 z-10 max-w-full rounded-xl border shadow-e3'
              : active
                ? 'relative'
                : '')
        }
      >
        {active && (
          <button
            type="button"
            className="gx-panel-grip ui-focus"
            aria-label={action}
            title={action}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && drag.current) {
                event.preventDefault()
                event.stopPropagation()
                moved.current = true
                end({ pointerId: drag.current.id })
              }
            }}
            onClick={(event) => {
              if (event.detail && moved.current) return
              setMode(
                floating
                  ? null
                  : { left: Math.max(0, host.current.parentElement.clientWidth - width - 96) },
              )
            }}
          >
            <span aria-hidden="true" />
          </button>
        )}
        {children}
      </div>
    </>
  )
}
