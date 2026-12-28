import Mark from '../common/Mark.jsx'
import { useId, useLayoutEffect, useRef } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { useOverviewLayoutMotion } from './OverviewMotion.jsx'

const labels = {
  en: {
    pin: 'Pin',
    move: 'Reorder',
    up: 'Move up',
    down: 'Move down',
    collapse: 'Collapse',
    expand: 'Expand',
    hint: 'Drag or use the up and down arrow keys.',
    position: 'Position',
  },
  tr: {
    pin: 'Sabitle',
    move: 'Sırala',
    up: 'Yukarı taşı',
    down: 'Aşağı taşı',
    collapse: 'Daralt',
    expand: 'Genişlet',
    hint: 'Sürükleyin veya yukarı ve aşağı ok tuşlarını kullanın.',
    position: 'Sıra',
  },
}
const dragType = 'application/x-overview-widget'
const activeDrag = new WeakMap()
const dashboardOf = (node) => node?.closest('.ov-dashboard')

export default function OverviewWidget({
  id,
  title,
  pinned = false,
  collapsed = false,
  onPin,
  onCollapse,
  onMove,
  onDrop,
  children,
  index,
  canMoveUp = true,
  canMoveDown = true,
}) {
  const uid = useId()
  const root = useRef(null)
  const focusAfterMove = useRef(null)
  useOverviewLayoutMotion(root)
  const l = labels[useLangOptional()?.lang] || labels.tr
  const announcement = useRef(null)
  const up = useRef(null)
  const down = useRef(null)
  const position = () => {
    const host = root.current?.closest('.ov-widget-host') || root.current
    const siblings = host?.parentElement?.children || []
    const widgets = Array.from(siblings).filter((el) =>
      el.matches('.ov-widget-host,[data-ov-widget]'),
    )
    return { host, at: widgets.indexOf(host), count: widgets.length }
  }

  useLayoutEffect(() => {
    const el = root.current
    const { at, count } = position()
    up.current?.setAttribute('aria-disabled', String(!canMoveUp || at <= 0))
    down.current?.setAttribute('aria-disabled', String(!canMoveDown || at >= count - 1))
    el.style.setProperty('--ov-index', String(Number.isInteger(index) ? index : Math.max(0, at)))
    if (focusAfterMove.current) {
      focusAfterMove.current.focus({ preventScroll: true })
      focusAfterMove.current = null
      announcement.current.textContent = l.position + ' ' + (at + 1) + ' / ' + count
    }
  })

  const move = (dir, button) => {
    const { at, count } = position()
    if (!onMove || (dir === 'up' ? !canMoveUp || at <= 0 : !canMoveDown || at >= count - 1)) return
    focusAfterMove.current = button
    onMove(id, dir)
  }
  const dragAllowed = (e) => {
    const dash = dashboardOf(root.current)
    const source = dash && activeDrag.get(dash)
    return (
      onDrop &&
      source &&
      source !== root.current &&
      source.isConnected &&
      dashboardOf(source) === dash &&
      Array.from(e.dataTransfer?.types || []).includes(dragType)
    )
  }
  const name = (action) => (typeof title === 'string' ? action + ' · ' + title : action)
  return (
    <section
      ref={root}
      data-ov-widget={id}
      data-pinned={pinned}
      className="ov-widget ov-enter"
      aria-labelledby={uid + '-title'}
      onDragOver={(e) => {
        if (dragAllowed(e)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
      }}
      onDrop={(e) => {
        if (!dragAllowed(e)) return
        e.preventDefault()
        const dash = dashboardOf(root.current)
        const source = activeDrag.get(dash)
        activeDrag.delete(dash)
        if (e.dataTransfer.getData(dragType) === source.dataset.ovWidget)
          onDrop(source.dataset.ovWidget, id)
      }}
    >
      <header className="ov-widget-head">
        <h2 id={uid + '-title'}>{title}</h2>
        <div className="ov-widget-actions" data-ov-export-exclude="">
          {onMove && (
            <button
              type="button"
              className="ov-grip"
              draggable={Boolean(onDrop)}
              aria-label={name(l.move)}
              aria-describedby={uid + '-hint'}
              title={l.hint}
              onDragStart={(e) => {
                const dash = dashboardOf(root.current)
                if (!dash || !onDrop) return e.preventDefault()
                e.dataTransfer.setData(dragType, id)
                e.dataTransfer.effectAllowed = 'move'
                activeDrag.set(dash, root.current)
              }}
              onDragEnd={() => {
                const dash = dashboardOf(root.current)
                if (dash) activeDrag.delete(dash)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  move(e.key === 'ArrowUp' ? 'up' : 'down', e.currentTarget)
                }
              }}
            >
              ⠿
            </button>
          )}
          {onMove && (
            <>
              <button
                type="button"
                aria-label={name(l.up)}
                ref={up}
                disabled={!canMoveUp}
                title={l.up}
                onClick={(e) => move('up', e.currentTarget)}
              >
                <Mark>↑</Mark>
              </button>
              <button
                type="button"
                aria-label={name(l.down)}
                ref={down}
                disabled={!canMoveDown}
                title={l.down}
                onClick={(e) => move('down', e.currentTarget)}
              >
                <Mark>↓</Mark>
              </button>
            </>
          )}
          {onPin && (
            <button
              type="button"
              aria-pressed={pinned}
              aria-label={name(l.pin)}
              title={l.pin}
              onClick={(e) => {
                focusAfterMove.current = e.currentTarget
                onPin(id)
              }}
            >
              {pinned ? '★' : '☆'}
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-controls={uid + '-body'}
              aria-label={name(collapsed ? l.expand : l.collapse)}
              title={collapsed ? l.expand : l.collapse}
              onClick={() => onCollapse(id)}
            >
              {collapsed ? '＋' : '−'}
            </button>
          )}
        </div>
      </header>
      <span id={uid + '-hint'} className="ov-sr-only" data-ov-export-exclude="">
        {l.hint}
      </span>
      <span role="status" className="ov-sr-only" data-ov-export-exclude="" ref={announcement} />
      <div id={uid + '-body'} className="ov-widget-body" hidden={collapsed}>
        {!collapsed && children}
      </div>
    </section>
  )
}
export { OverviewWidget }
