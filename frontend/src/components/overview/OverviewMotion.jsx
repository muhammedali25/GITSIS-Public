import { motionDuration } from '../../utils/motionTempo.js'
import { useLayoutEffect, useRef } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import FlowNumber from './FlowNumber.jsx'
import './overview-motion.css'

import { useMotionValue, useReducedMotion } from '../../hooks/useMotionValue.js'
import { formatPercent } from '../../utils/percent.js'
export { useReducedMotion }

export function useOverviewLayoutMotion(ref) {
  const reduced = useReducedMotion(ref)
  const previous = useRef(null)
  const movement = useRef(null)
  const measure = useRef(null)

  useLayoutEffect(() => {
    measure.current = () => {
      const el = ref.current
      const host = el?.closest('.ov-widget-host') || el
      if (!host?.isConnected) return
      // Layout offsets exclude animation transforms and scroll positions, so an
      // observer notification during FLIP cannot animate the same movement again.
      const point = { x: 0, y: 0 }
      for (let node = host; node; node = node.offsetParent) {
        point.x += node.offsetLeft
        point.y += node.offsetTop
      }
      const last = previous.current
      previous.current = point
      const noMotion = reduced || el.closest('.ov-dashboard')?.dataset.motion === 'reduced'
      const current = movement.current
      if (noMotion) {
        current?.animation.cancel()
        movement.current = null
        return
      }
      if (!last || (last.x === point.x && last.y === point.y) || !el.animate) return

      // Retarget a quick second move from the card's visible position.
      const progress = current?.animation.effect?.getComputedTiming().progress
      const remaining = progress == null ? 0 : 1 - progress
      let dx = last.x - point.x + (current?.dx ?? 0) * remaining
      let dy = last.y - point.y + (current?.dy ?? 0) * remaining
      current?.animation.cancel()
      // Expanding a whole panel should not slide every card across the new content.
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 192) {
        const scale = 12 / Math.hypot(dx, dy)
        dx *= scale
        dy *= scale
      }
      movement.current = {
        dx,
        dy,
        animation: el.animate(
          [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
          { duration: motionDuration(180), easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' },
        ),
      }
    }
    measure.current()
  })

  useLayoutEffect(() => {
    const host = ref.current?.closest('.ov-widget-host') || ref.current
    const parent = host?.parentElement
    if (!parent) return
    let frame = null
    const schedule = () => {
      if (!window.requestAnimationFrame) return measure.current?.()
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        measure.current?.()
      })
    }
    const resize = window.ResizeObserver ? new window.ResizeObserver(schedule) : null
    const observe = () => {
      resize?.disconnect()
      // A sibling's collapse can move this card without resizing the card itself.
      for (const node of [parent, ...parent.children]) resize?.observe(node)
      schedule()
    }
    const children = new MutationObserver(observe)
    children.observe(parent, { childList: true })
    window.addEventListener('resize', schedule)
    observe()
    return () => {
      resize?.disconnect()
      children.disconnect()
      window.removeEventListener('resize', schedule)
      if (frame !== null) window.cancelAnimationFrame(frame)
      movement.current?.animation.cancel()
      movement.current = null
      previous.current = null
    }
  }, [ref])
}

function NumericFallback({ value, display }) {
  const node = useRef(null)
  const shown = useMotionValue(node, value)
  return (
    <span ref={node}>
      <span aria-hidden="true">{display(shown)}</span>
      <span className="sr-only">{display(value)}</span>
    </span>
  )
}

export function AnimatedNumber({ value, percent = false }) {
  const lang = useLangOptional()?.lang || 'tr'
  const format = { maximumFractionDigits: percent || Number.isInteger(value) ? 0 : 2 }
  const prefix = percent && lang === 'tr' ? '%' : ''
  const suffix = percent && lang !== 'tr' ? '%' : ''
  const formatter = new Intl.NumberFormat(lang, format)
  const display = (n) => (Number.isFinite(n) ? prefix + formatter.format(n) + suffix : '—')
  return (
    <span className="ov-number">
      <FlowNumber
        value={value}
        text={display(value)}
        locale={lang}
        format={format}
        prefix={prefix}
        suffix={suffix}
      >
        <NumericFallback value={value} display={display} />
      </FlowNumber>
    </span>
  )
}

// Preserve missing observations as gaps, including at the start/end of the series.
export function sparkSegments(values = []) {
  const numbers = values.filter(Number.isFinite)
  if (!numbers.length) return []
  const min = Math.min(...numbers),
    max = Math.max(...numbers)
  const segments = []
  let part = []
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) {
      part = []
      return
    }
    if (!part.length) segments.push(part)
    const x = values.length === 1 ? 50 : 2 + (96 * i) / (values.length - 1)
    const y = max === min ? 14 : 26 - (24 * (v - min)) / (max - min)
    part.push([x, y])
  })
  return segments
}

export function Sparkline({ values = [], label }) {
  const segments = sparkSegments(values)
  const series = values.map((n) => (Number.isFinite(n) ? n : '—')).join(', ') || '—'
  return (
    <svg
      className="ov-spark"
      role="img"
      aria-label={label ? label + ' · ' + series : series}
      viewBox="0 0 100 28"
    >
      <title>
        {label} {series}
      </title>
      {segments.map((points, i) =>
        points.length === 1 ? (
          <circle key={i} cx={points[0][0]} cy={points[0][1]} r="2" fill="currentColor" />
        ) : (
          <polyline
            key={i}
            className="ov-line"
            points={points.map((p) => p.join(',')).join(' ')}
            pathLength="1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        ),
      )}
    </svg>
  )
}

export function Progress({ value, label }) {
  const percent = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null
  const shown = percent === null ? '—' : formatPercent(Math.round(percent))
  return (
    <span
      className="ov-progress"
      role="img"
      aria-label={[label, shown].filter(Boolean).join(' · ')}
    >
      <svg aria-hidden="true" viewBox="0 0 40 40">
        <circle
          cx="20"
          cy="20"
          r="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          opacity=".25"
        />
        {percent !== null && (
          <circle
            className="ov-ring"
            cx="20"
            cy="20"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - percent}
            transform="rotate(-90 20 20)"
          />
        )}
      </svg>
      <span>{shown}</span>
    </span>
  )
}

const defaultSkeletonWidgets = [{ id: 'overview' }]
const skeletonSlots = { metrics: 5, coverage: 2, traceability: 3, distributions: 3 }
const skeletonHeight = (value, fallback) =>
  Number.isFinite(value) && value > 0 ? value + 'px' : fallback

// Per-kind CSS minima reserve approximate section space. Callers can supply
// measured minimum heights in CSS pixels for their actual layout.
export function OverviewSkeleton({ label, widgets = defaultSkeletonWidgets }) {
  const language = useLangOptional()
  const english = language?.lang === 'en'
  const status = label || (english ? 'Loading overview' : 'Genel bakış yükleniyor')
  return (
    <div className="ov-section-skeleton" role="status" aria-label={status} aria-busy="true">
      <span className="ov-sr-only">{status}</span>
      {widgets.map(
        ({ id, label: name, collapsed = false, minHeight, narrowMinHeight, columns }) => {
          const key = 'ov50.workspace.section.' + id
          const translated = language?.t(key)
          const title = name || (translated !== key ? translated : '')
          const slots = Math.max(
            1,
            Math.min(6, Number.isInteger(columns) ? columns : skeletonSlots[id] || 1),
          )
          return (
            <div
              key={id}
              className="ov-widget ov-skeleton-section"
              aria-hidden="true"
              data-ov-skeleton-section={id}
              data-collapsed={collapsed}
              style={{
                '--ov-skeleton-height': skeletonHeight(minHeight),
                '--ov-skeleton-narrow-height': skeletonHeight(
                  narrowMinHeight,
                  skeletonHeight(minHeight),
                ),
                '--ov-skeleton-columns': slots,
              }}
            >
              <div className="ov-widget-head">{title ? <h2>{title}</h2> : <i />}</div>
              {!collapsed && (
                <div className="ov-skeleton-content">
                  {Array.from({ length: slots }, (_, i) => (
                    <div className="ov-skeleton-lines" key={i}>
                      <i />
                      <i />
                      <i />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        },
      )}
    </div>
  )
}
