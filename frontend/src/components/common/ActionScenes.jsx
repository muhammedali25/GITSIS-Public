import { useLayoutEffect, useRef, useState } from 'react'
import { formatPercent } from '../../utils/percent.js'
import oa11Motion from '../../utils/oa11Motion.js'
import { quiet, untilQuiet } from '../../utils/buttonMotion.js'

export const scenes = oa11Motion(quiet)

// Subscribe only during a transition. Release even if a second gesture
// interrupts the first, without cancelling the newer animation.
function watch(nodes, done) {
  const tracks = nodes
    .flatMap((node) => node?.getAnimations?.() || [])
    .filter((a) => a.pending || a.playState === 'running')
  if (!tracks.length) {
    done?.()
    return () => {}
  }
  let active = true
  const release = untilQuiet(() => {
    tracks.forEach((a) => a.cancel())
    if (active) done?.()
  })
  Promise.allSettled(tracks.map((a) => a.finished)).then(release)
  return () => {
    active = false
    release()
  }
}

export function Printer({ serial }) {
  const last = useRef(null),
    paper = useRef(null),
    led = useRef(null)
  const [outgoing, setOutgoing] = useState(null)
  const previous = useRef(serial)
  useLayoutEffect(() => {
    const prior = previous.current
    previous.current = serial
    if (serial !== prior) setOutgoing(quiet() ? null : prior)
  }, [serial])
  useLayoutEffect(() => {
    if (outgoing === null) return
    const nodes = [last.current, paper.current, led.current]
    scenes.printer(...nodes)
    return watch(nodes, () => setOutgoing(null))
  }, [outgoing])
  if (outgoing === null)
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        aria-hidden="true"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 8V3h12v5M6 18H3V8h18v10h-3M6 14h12v7H6zM16 11h2" />
      </svg>
    )
  return (
    <span aria-hidden="true" className="oa11-printer">
      <span className="oa11-machine">
        <span className="oa11-slip-window">
          <span ref={paper} className="oa11-slip">
            <i className="oa11-paper-lines" />
          </span>
          {outgoing !== null && (
            <span ref={last} className="oa11-slip oa11-last">
              <i className="oa11-paper-lines" />
            </span>
          )}
        </span>
        <span className="oa11-printer-body">
          <i className="oa11-led" ref={led} />
          <i className="oa11-vents" />
        </span>
      </span>
    </span>
  )
}

// The real form advances receipt only on a successful write.
export function PlaneButton({ receipt, children, sent, className = '', ...props }) {
  const plane = useRef(null)
  const [confirmed, setConfirmed] = useState(false)
  const [flying, setFlying] = useState(false)
  useLayoutEffect(() => {
    if (!receipt) {
      setConfirmed(false)
      setFlying(false)
      return
    }
    setConfirmed(true)
    const el = plane.current
    const bounds = el.closest('button').getBoundingClientRect()
    const room = Math.min(innerWidth - (bounds.x + bounds.width / 2) - 12, 84)
    const factor = Math.max(0.16, Math.min(1, room / 165, (bounds.top + 8) / 92))
    el.parentElement.style.setProperty('--flight-factor', String(factor))
    const animation = scenes.plane(el, factor)
    setFlying(Boolean(animation))
    const release = watch([el], () => setFlying(false))
    const timer = setTimeout(() => setConfirmed(false), 1400)
    return () => {
      release()
      clearTimeout(timer)
    }
  }, [receipt])
  return (
    <button {...props} className={'oa11-send ' + className} data-flying={flying || undefined}>
      <span className="oa11-send-copy" aria-live="polite">
        <span aria-hidden={confirmed}>{children}</span>
        <span aria-hidden={!confirmed}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            aria-hidden="true"
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
          >
            <path d="M5 12l4 4L19 6" />
          </svg>
          {sent}
        </span>
      </span>
      {flying && (
        <svg aria-hidden="true" className="oa11-trail" width="112" height="70" viewBox="0 0 112 70">
          <path
            d="M2 62Q102 64 94 20C82 -15 36 26 60 38Q77 49 110 18"
            fill="none"
            stroke="currentColor"
            strokeDasharray="4 5"
            strokeWidth="1.5"
          />
        </svg>
      )}
      <span
        ref={plane}
        className="oa11-plane"
        aria-hidden="true"
        data-landed={(confirmed && !flying) || undefined}
      >
        <svg
          width={16}
          height={16}
          viewBox="0 0 24 24"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 10 22 2l-8 20-3-9zM11 13 22 2" />
        </svg>
      </span>
    </button>
  )
}

export function RollButton({ className = '', children, ...props }) {
  const fill = useRef(null),
    strip = useRef(null),
    arrow = useRef(null)
  const inside = useRef(false)
  const stop = useRef(null)
  useLayoutEffect(() => () => stop.current?.(), [])
  function show(active) {
    if (inside.current === active) return
    inside.current = active
    const elements = [fill.current, strip.current, arrow.current]
    const before = elements.map((el) => getComputedStyle(el).transform)
    stop.current?.()
    const after = active
      ? ['translateY(0)', 'translateY(-100%)', 'rotate(45deg)']
      : ['translateY(104%)', 'translateY(0)', 'rotate(0deg)']
    elements.forEach((el, i) => {
      el.style.transform = after[i]
      scenes.roll(el, before[i], after[i], i === 0)
    })
    stop.current = watch(elements)
  }
  return (
    <button
      type="button"
      {...props}
      className={'oa11-roll ' + className}
      onPointerEnter={() => show(true)}
      onPointerLeave={(e) => show(e.currentTarget.matches(':focus-visible'))}
      onFocus={() => show(true)}
      onBlur={(e) => show(e.currentTarget.matches(':hover'))}
    >
      <i ref={fill} aria-hidden="true" />
      <span className="oa11-mask">
        <span ref={strip}>
          {children}
          <span aria-hidden="true">{children}</span>
        </span>
      </span>
      <svg
        ref={arrow}
        aria-hidden="true"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        viewBox="0 0 24 24"
      >
        <path d="M5 19 19 5M6 5h13v13" />
      </svg>
    </button>
  )
}

export function usePreview(value) {
  const element = useRef(null)
  const prev = useRef(value)
  useLayoutEffect(() => {
    if (value === prev.current || !element.current) return
    prev.current = value
    scenes.preview(element.current)
    return watch([element.current])
  }, [value])
  return element
}

export function Wave({ percent, size = 72 }) {
  const group = useRef(null),
    current = useRef(null)
  const value = Math.min(100, Math.max(0, Number(percent) || 0))
  const target = 'translateY(' + (76 - value * 0.8) + 'px)'
  useLayoutEffect(() => {
    const node = group.current
    const from = current.current || getComputedStyle(node).transform
    const first = !node.style.transform
    node.style.transform = target
    if (first) return
    const paths = [...node.children]
    scenes.wave(node, from, target, paths)
    const release = watch([node, ...paths])
    return () => {
      current.current = getComputedStyle(node).transform
      release()
    }
  }, [target])
  return (
    <span className="oa11-wave" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 0 72 72" width="100%" height="100%">
        <g ref={group}>
          {[0, 1].map((n) => (
            <path
              key={n}
              opacity={n ? 0.39 : 0.23}
              fill="currentColor"
              d={
                'M-72 ' +
                (n ? 0 : 2) +
                ('q18 ' + (n ? '-8' : '8') + ' 36 0t36 0').repeat(3) +
                'v100h-216Z'
              }
            />
          ))}
        </g>
      </svg>
      <span>{formatPercent(Math.round(value))}</span>
    </span>
  )
}
