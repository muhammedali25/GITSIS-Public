import { motionDuration, sure } from '../../../utils/motionTempo.js'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { WIDTH, HEIGHT } from './diagramModel.js'
import { useDiagramText } from './useDiagramText.js'
import { prefersReducedMotion } from '../../../utils/motion.js'
import { flowGeometry, tipTransform } from './diagramFlow.js'

const TRAVEL_MS = motionDuration(670)
const HOLD_MS = motionDuration(280)

function FlowStep({ branches, mask, advance }) {
  const group = useRef(null)
  const paths = useMemo(() => branches.map(flowGeometry), [branches])
  useLayoutEffect(() => {
    const showStatic = () => {
      const timer = window.setTimeout(advance, TRAVEL_MS + HOLD_MS)
      return () => window.clearTimeout(timer)
    }
    if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') return showStatic()
    const tracks = Array.from(group.current.children, (branch, i) => {
      const [line, head] = branch.children
      return { ...paths[i], line, head, distance: line.getTotalLength?.() }
    }).filter(({ distance, line }) => distance > 0 && line.getPointAtLength)
    if (!tracks.length) return showStatic()
    let frame
    let hold
    let fade
    const settle = () => {
      for (const { line, head, rest } of tracks) {
        line.removeAttribute('stroke-dashoffset')
        head.setAttribute('transform', rest)
      }
    }
    const start = performance.now()
    const draw = (now) => {
      const elapsed = Math.max(0, (now - start) / sure(TRAVEL_MS))
      if (elapsed >= 1 || prefersReducedMotion()) {
        frame = null
        settle()
        // Even a late frame must leave the completed connection readable.
        if (!prefersReducedMotion()) {
          fade = group.current.animate?.([{ opacity: 1 }, { opacity: 0 }], {
            delay: HOLD_MS / 2,
            duration: HOLD_MS / 2,
            fill: 'forwards',
          })
        }
        hold = window.setTimeout(advance, sure(HOLD_MS))
        return
      }
      // One clock for shaft and head. Slow gently into the exact final tangent.
      const progress = elapsed * (1 + elapsed - elapsed * elapsed)
      // Read all path positions before updating any SVG attributes.
      for (const track of tracks) {
        const { line, distance, size } = track
        const d = distance * progress
        const tip = line.getPointAtLength(d)
        const before = line.getPointAtLength(Math.max(0, d - 0.4))
        const scale = d < size ? ` scale(${d / size})` : ''
        track.transform = tipTransform(tip, before) + scale
      }
      for (const { line, head, shaft, transform } of tracks) {
        line.setAttribute('stroke-dashoffset', shaft * (1 - progress))
        head.setAttribute('transform', transform)
      }
      frame = requestAnimationFrame(draw)
    }
    draw(start)
    return () => {
      if (frame != null) cancelAnimationFrame(frame)
      window.clearTimeout(hold)
      fade?.cancel()
      settle()
    }
  }, [paths, advance])

  return (
    <g ref={group} mask={mask}>
      {branches.map((branch, i) => {
        const { path, head, rest, length, shaft } = paths[i]
        return (
          <g key={branch.id + '-' + branch.from}>
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth={branch.weight + 1}
              strokeLinejoin="round"
              pathLength={length || 1}
              strokeDasharray={`${shaft} ${length}`}
            />
            <path d={head} fill="currentColor" transform={rest} />
          </g>
        )
      })}
    </g>
  )
}

export default function DiagramPlayback({ flow, stop }) {
  const { stage, steps, limited, white, gaps } = flow
  const t = useDiagramText()
  const [index, setIndex] = useState(0)
  const mask = useId()
  const current = steps[index]

  const advance = useCallback(() => {
    if (index + 1 === steps.length) stop()
    else setIndex(index + 1)
  }, [index, steps.length, stop])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [stop])

  return (
    <>
      {createPortal(
        <svg
          className="diagram-flow"
          data-white={white}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            {gaps && (
              <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width={WIDTH} height={HEIGHT}>
                <rect width={WIDTH} height={HEIGHT} fill="white" />
                <path d={gaps} fill="black" />
              </mask>
            )}
          </defs>
          <FlowStep
            key={index}
            branches={current}
            mask={gaps ? `url(#${mask})` : undefined}
            advance={advance}
          />
        </svg>,
        stage,
      )}
      <span className="diagram-flow-status" role="status" aria-atomic="true">
        <strong>
          {t('flowStep')} {index + 1}/{steps.length}
        </strong>
        {limited && ' · ' + t('flowLimit')}
        {' · '}
        {current
          .map(({ from, to, label }) => (label ? label + ' ' : '') + '#' + from + ' → #' + to)
          .join('  ·  ')}
      </span>
    </>
  )
}
