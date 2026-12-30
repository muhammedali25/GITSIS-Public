import { useLayoutEffect, useRef, useState } from 'react'
import { motionDuration } from '../../utils/motionTempo.js'
import { motionEvent, prefersReducedMotion } from '../../utils/motion.js'

// The inner element keeps its natural height. If async data arrives during
// a transition, re-target from the visible height rather than the previous goal.
export function useMeasuredHeight(host, active, selector, { open = true, onClosed } = {}) {
  const last = useRef(null)
  const close = useRef(onClosed)
  close.current = onClosed
  useLayoutEffect(() => {
    const root = host.current
    const box = selector ? root?.querySelector(selector) : root
    const content = box?.firstElementChild
    if (!active || !content) {
      last.current = null
      return
    }
    let player
    let width = box.clientWidth
    const measure = () => {
      const start = player
        ? box.offsetHeight
        : (last.current ?? (close.current ? 0 : box.offsetHeight))
      const resize = width !== box.clientWidth
      const reduce = prefersReducedMotion()
      // Avoid cancelling on the observer's initial delivery.
      const height = content.offsetHeight
      if (height === lastContent && !resize && !reduce) return
      lastContent = height
      player?.cancel()
      player = null
      const goal = open ? box.offsetHeight : 0
      width = box.clientWidth
      last.current = goal
      if (resize || reduce || Math.abs(goal - start) < 3 || !box.animate) {
        if (!open) close.current?.()
        return
      }
      const next = box.animate(
        [
          { height: start + 'px', overflowY: 'hidden' },
          { height: goal + 'px', overflowY: 'hidden' },
        ],
        {
          duration: motionDuration(open ? 210 : 155),
          easing: 'cubic-bezier(.24,.76,.24,1)',
          fill: 'both',
        },
      )
      player = next
      next.onfinish = () => {
        if (next !== player) return
        if (!open) close.current?.()
        else {
          next.cancel()
          player = null
        }
      }
    }
    let lastContent
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(content)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const settle = () => {
      if (prefersReducedMotion()) player?.finish?.()
    }
    media?.addEventListener?.('change', settle)
    window.addEventListener(motionEvent, settle)
    return () => {
      observer?.disconnect()
      window.removeEventListener(motionEvent, settle)
      media?.removeEventListener?.('change', settle)
      if (player) {
        last.current = box.offsetHeight
        player.onfinish = null
        player.cancel()
      }
    }
  }, [host, selector, active, open])
}

export default function MeasuredReveal({ open, children, onExit }) {
  const ref = useRef(null)
  const [present, setPresent] = useState(open)
  useLayoutEffect(() => {
    if (open) setPresent(true)
  }, [open])
  useMeasuredHeight(ref, open || present, null, {
    open,
    onClosed: () => {
      setPresent(false)
      onExit?.()
    },
  })
  if (!present && !open) return null
  return (
    <div className="gx-measured-reveal" ref={ref} aria-hidden={!open || undefined}>
      <div>{children}</div>
    </div>
  )
}
