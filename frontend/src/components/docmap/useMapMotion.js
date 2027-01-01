import { motionDuration, sure } from '../../utils/motionTempo.js'
import { createRef, useLayoutEffect, useRef, useState } from 'react'
import { animate } from 'animejs/animation'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import { isPendingLink } from './mapMath.js'

// Include the last light or arrival ring and one paint margin before removal.
const SIGNAL_MS = motionDuration(610)
const RELEASE_MS = motionDuration(160)
const WAVE_MS = motionDuration(520)
const PAINT_MARGIN = 60

function pulse(uid, index, delay, duration) {
  return {
    id: `dm-beam-${uid}-${index}`,
    delay,
    duration,
    trail: createRef(),
    head: createRef(),
  }
}

// One Anime clock drives the whole selection. Both layers use pathLength=1:
// the trail grows from the starting port and a .002 dash stays centred on
// its leading edge, including the two clipped half-dashes at the ports.
function playPulses(paths, reverse) {
  const layers = new Map()
  for (const step of paths.values()) {
    if (!step.trail.current || !step.head.current) continue
    layers.set(step.trail.current, step)
    layers.set(step.head.current, step)
  }
  if (!layers.size) return
  return animate([...layers.keys()], {
    // Preserve the delayed opacity keyframes even above Anime's large-batch cutoff.
    composition: 'replace',
    'stroke-dashoffset': (el) => {
      if (el === layers.get(el).trail.current) return reverse ? [-1, 0] : [1, 0]
      return reverse ? [-0.999, 0.001] : [0.001, -0.999]
    },
    delay: (el) => sure(layers.get(el).delay),
    duration: (el) => sure(layers.get(el).duration),
    ease: 'inOutSine',
    opacity: [
      { from: 0, to: 1, duration: 1 },
      {
        to: 0,
        delay: (el) => sure(layers.get(el).duration) - 1,
        duration: sure(RELEASE_MS),
        ease: 'outQuad',
      },
    ],
  })
}

function canAnimate(link, faded) {
  return (
    !isPendingLink(link) &&
    !faded.links.has(link.id) &&
    !faded.docs.has(link.fromDocumentId) &&
    !faded.docs.has(link.toDocumentId)
  )
}

// Follow all visible levels, grouping siblings into the same burst regardless
// of fan-out. Selection follows the recorded arrow.
function lightsFor(origin, links, chain, faded, uid) {
  if (faded.docs.has(origin)) return null
  const lights = new Map()
  const reached = new Set([origin])
  const levels = new Map()
  for (const link of links) {
    const depth = chain.links.get(link.id)
    if (!depth || !canAnimate(link, faded)) continue
    if (!levels.has(depth)) levels.set(depth, [])
    levels.get(depth).push(link)
  }
  let lastDelay = 0
  for (let depth = 1; levels.has(depth); depth++) {
    const siblings = levels.get(depth)
    for (const [rank, link] of siblings.entries()) {
      if (!reached.has(link.fromDocumentId) && !reached.has(link.toDocumentId)) continue
      reached.add(link.fromDocumentId)
      reached.add(link.toDocumentId)
      const delay = motionDuration((depth - 1) * 175 + Math.round((rank * 120) / siblings.length))
      lastDelay = Math.max(lastDelay, delay)
      lights.set(link.id, pulse(uid, lights.size, delay, SIGNAL_MS))
    }
  }
  // DocumentMap draws paths as <use> above all pills. Keep lights for its
  // hover/tooltip guard so raising a neighbouring edge can't cover a pulse.
  return lights.size ? { lights, paths: lights, end: lastDelay + SIGNAL_MS + RELEASE_MS } : null
}

function impactFor(origin, links, trace, faded, uid) {
  if (faded.docs.has(origin)) return null
  const visible = new Set()
  const branches = new Map()
  for (const link of links) {
    if (!trace.steps.has(link.id) || !canAnimate(link, faded)) continue
    visible.add(link.id)
    const source = link[trace.source]
    branches.set(source, (branches.get(source) || 0) + 1)
  }
  const waves = new Map([[origin, 0]])
  const paths = new Map()
  let lastArrival = 0
  for (const [id, { link }] of trace.steps) {
    const source = link[trace.source]
    if (!visible.has(id) || !waves.has(source)) continue
    // Give the arrival ring a head start before a card fans out.
    const delay =
      waves.get(source) + (source !== origin && branches.get(source) > 1 ? motionDuration(120) : 0)
    const duration = motionDuration(trace.duration)
    const arrival = delay + duration
    paths.set(id, pulse(uid, paths.size, delay, duration))
    waves.set(link[trace.target], arrival)
    lastArrival = Math.max(lastArrival, arrival)
  }
  return paths.size ? { waves, paths, end: lastArrival + WAVE_MS } : null
}

// A single deadline removes the decorative paths, rings and inline delays.
// Camera, filter and hover changes cannot start another run for this selection.
export function useMapMotion(selectedId, trace, chain, links, faded, blocked, uid) {
  const [run, setRun] = useState(null)
  const previous = useRef({})
  useLayoutEffect(() => {
    const trigger = trace
      ? trace.steps.size && trace !== previous.current.trace
      : selectedId && selectedId !== previous.current.selectedId
    // A new request can arrive during auto-layout. Consume it only once the
    // real ports are ready. An interrupted run must not replay on release.
    if (trace && trigger && blocked && !prefersReducedMotion()) {
      setRun(null)
      return
    }
    previous.current = { selectedId, trace }
    if (!trigger || blocked || !chain || prefersReducedMotion()) {
      setRun(null)
      return
    }
    const plan = trace
      ? impactFor(selectedId, links, trace, faded, uid)
      : lightsFor(selectedId, links, chain, faded, uid)
    setRun(plan ? { selectedId, trace, plan } : null)
  }, [blocked, selectedId, trace, chain, links, faded, uid])

  useLayoutEffect(() => {
    if (!run) return
    const animation = playPulses(run.plan.paths, run.trace?.direction === 'down')
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const stop = () => setRun(null)
    const timeout = setTimeout(stop, sure(run.plan.end) + PAINT_MARGIN)
    media?.addEventListener?.('change', stop)
    document.addEventListener('visibilitychange', stop)
    const unsubscribe = subscribeMotion(stop)
    return () => {
      animation?.cancel()
      clearTimeout(timeout)
      media?.removeEventListener?.('change', stop)
      document.removeEventListener('visibilitychange', stop)
      unsubscribe()
    }
  }, [run])

  if (!run || blocked || run.selectedId !== selectedId || run.trace !== trace) return null
  return run.plan
}
