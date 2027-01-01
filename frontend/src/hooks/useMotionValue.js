import { motionDuration, sure } from '../utils/motionTempo.js'
import { useLayoutEffect, useRef, useState } from 'react'
import { motionLimited, subscribeMotion } from '../utils/motion.js'

export function useReducedMotion(ref) {
  const [reduced, setReduced] = useState(true)
  useLayoutEffect(() => {
    const root = ref.current?.closest('.ov-dashboard')
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const update = () =>
      setReduced(Boolean(motionLimited() || media?.matches || root?.dataset.motion === 'reduced'))
    const unsubscribe = subscribeMotion(update)
    update()
    const observer = root ? new MutationObserver(update) : null
    if (root) observer.observe(root, { attributes: true, attributeFilter: ['data-motion'] })
    if (media?.addEventListener) media.addEventListener('change', update)
    else media?.addListener?.(update)
    return () => {
      observer?.disconnect()
      unsubscribe()
      if (media?.removeEventListener) media.removeEventListener('change', update)
      else media?.removeListener?.(update)
    }
  }, [ref])
  return reduced
}

export function useMotionValue(node, value, duration = 260) {
  const reduced = useReducedMotion(node)
  const current = useRef(value)
  const [shown, setShown] = useState(value)
  useLayoutEffect(() => {
    const from = current.current
    if (
      reduced ||
      !Number.isFinite(value) ||
      !Number.isFinite(from) ||
      from === value ||
      !window.requestAnimationFrame
    ) {
      current.current = value
      setShown(value)
      return
    }
    const start = performance.now()
    let frame
    const draw = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / sure(motionDuration(duration))))
      const next = t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3)
      current.current = next
      setShown(next)
      if (t < 1) frame = window.requestAnimationFrame(draw)
    }
    frame = window.requestAnimationFrame(draw)
    return () => window.cancelAnimationFrame(frame)
  }, [value, reduced, duration])
  return reduced || !Number.isFinite(value) ? value : shown
}
