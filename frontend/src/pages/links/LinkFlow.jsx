import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { flowEnds } from '../../components/links/linkFlow.js'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import './linkFlow.css'

function rowBox(row, clip, origin) {
  if (!row) return null
  const box = row.getBoundingClientRect()
  const top = Math.max(0, box.top, clip.top)
  const bottom = Math.min(window.innerHeight, box.bottom, clip.bottom)
  const left = Math.max(0, box.left, clip.left)
  const right = Math.min(window.innerWidth, box.right, clip.right)
  if (bottom - top < 14 || right - left < 48) return null
  return {
    x: left - origin.left + 2,
    y: top - origin.top + 2,
    width: right - left - 4,
    height: bottom - top - 4,
  }
}

// Read only the window already rendered. Never reveal, scroll to or focus an endpoint.
function measure(root, pairs) {
  const panes = [...root.querySelectorAll('[data-lw-scroll]')]
  if (panes.length !== 2) return null
  const rows = panes.map(
    (pane) =>
      new Map([...pane.querySelectorAll('tr[data-row-id]')].map((el) => [el.dataset.rowId, el])),
  )
  const origin = root.getBoundingClientRect()
  const clips = panes.map((pane) => {
    const rect = pane.getBoundingClientRect()
    const left = rect.left + pane.clientLeft
    const top = rect.top + pane.clientTop
    return { left, top, right: left + pane.clientWidth, bottom: top + pane.clientHeight }
  })
  for (const { from, to, fromLeft } of pairs) {
    const left = rowBox(rows[0].get(fromLeft ? from : to), clips[0], origin)
    if (!left) continue
    const right = rowBox(rows[1].get(fromLeft ? to : from), clips[1], origin)
    if (!right) continue
    const stacked = right.y >= left.y + left.height && right.x < left.x + left.width
    const a = [left.x + left.width - 16, left.y + left.height / 2]
    const b = [stacked ? right.x + right.width - 16 : right.x + 16, right.y + right.height / 2]
    const bend = stacked ? Math.min(origin.width - 4, Math.max(a[0], b[0]) + 36) : (a[0] + b[0]) / 2
    const [start, end] = fromLeft ? [a, b] : [b, a]
    const distance = Math.hypot(end[0] - start[0], end[1] - start[1])
    return {
      source: fromLeft ? left : right,
      target: fromLeft ? right : left,
      drawMs: motionDuration(Math.min(520, 320 + Math.round(distance * 0.45))),
      path: `M${start} C${bend},${start[1]} ${bend},${end[1]} ${end}`,
    }
  }
  return null
}

export default function LinkFlow({ host, event, links, blocked }) {
  const [flow, setFlow] = useState(null)
  const artwork = useRef(null)
  const played = useRef(null)
  const sequence = useRef(0)
  const marker = useId().replace(/:/g, '')

  useEffect(() => {
    const root = host.current
    if (!root || blocked) return
    let dwell
    const cancelPreview = (e) => {
      const chip = e?.target.closest?.('[data-lw-link]')
      if (chip && e.relatedTarget instanceof Node && chip.contains(e.relatedTarget)) return
      clearTimeout(dwell)
    }
    const show = (pairs, chip = null) => {
      if (prefersReducedMotion() || !root.isConnected || (chip && !root.contains(chip))) return
      const trace = measure(root, pairs)
      const next = trace && { ...trace, pairs, chip, key: ++sequence.current }
      const fading = artwork.current?.hasAttribute('data-fading')
      setFlow((current) => (chip && !fading && current?.chip === chip ? current : next))
    }
    const preview = (e) => {
      if (e.pointerType === 'touch' || e.buttons) return
      const chip = e.target.closest?.('[data-lw-link]')
      if (!chip || (e.relatedTarget instanceof Node && chip.contains(e.relatedTarget))) return
      const link = links.get(chip.dataset.lwLink)
      if (!link) return
      const [from, to] = flowEnds(link)
      const onLeft = chip.closest('[data-side]')?.dataset.side === 'source'
      const row = chip.closest('[data-row-id]')?.dataset.rowId
      const pairs = [{ from, to, fromLeft: onLeft === (from === row) }]
      cancelPreview()
      if (e.type === 'focusin') show(pairs, chip)
      else dwell = setTimeout(() => show(pairs, chip), 50)
    }
    // The result dialog can remain open for undo. Only play once it has closed.
    let frame
    if (
      event?.pairs &&
      played.current !== event.key &&
      typeof requestAnimationFrame === 'function'
    ) {
      frame = requestAnimationFrame(() => {
        played.current = event.key
        show(event.pairs)
      })
    }
    root.addEventListener('pointerover', preview)
    root.addEventListener('pointerout', cancelPreview)
    root.addEventListener('pointerdown', cancelPreview)
    root.addEventListener('focusin', preview)
    root.addEventListener('keydown', cancelPreview)
    window.addEventListener('blur', cancelPreview)
    return () => {
      cancelPreview()
      if (frame != null) cancelAnimationFrame(frame)
      root.removeEventListener('pointerover', preview)
      root.removeEventListener('pointerout', cancelPreview)
      root.removeEventListener('pointerdown', cancelPreview)
      root.removeEventListener('focusin', preview)
      root.removeEventListener('keydown', cancelPreview)
      window.removeEventListener('blur', cancelPreview)
      setFlow(null)
    }
  }, [host, event, links, blocked])

  // Remeasuring the same path must not cancel its arrival or restart the hold timer.
  const { key, chip, pairs } = flow || {}
  useLayoutEffect(() => {
    const svg = artwork.current
    if (!pairs || !svg) return
    const clear = () => setFlow((current) => (current?.key === key ? null : current))
    // A hover preview belongs to its chip. A saved relationship plays once.
    let hold
    const fade = () => {
      clearTimeout(hold)
      svg.dataset.fading = ''
    }
    const finish = (e) => {
      if (e.target === svg) clear()
      else if (!chip && e.target.classList.contains('lw-head')) hold = setTimeout(fade, sure(540))
    }
    // Fallback for interrupted CSS animations.
    const timer = chip ? undefined : setTimeout(clear, sure(2000))
    svg.addEventListener('animationend', finish)
    chip?.addEventListener('pointerleave', fade)
    chip?.addEventListener('blur', fade)
    const unsubscribe = subscribeMotion(clear)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', clear)
    const root = host.current
    const scroll = (e) => {
      if (e.target === window || e.target?.contains?.(root) || root?.contains(e.target)) clear()
    }
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', clear)
    window.addEventListener('blur', clear)
    root?.addEventListener('pointerdown', clear, { once: true })
    root?.addEventListener('keydown', clear, { once: true })
    // Async suggestions can change pane height without a window resize.
    let width = root?.clientWidth
    let height = root?.clientHeight
    const observer =
      typeof ResizeObserver === 'function' && root
        ? new ResizeObserver(() => {
            if (root.clientWidth === width && root.clientHeight === height) return
            width = root.clientWidth
            height = root.clientHeight
            const updated = measure(root, pairs)
            if (!updated || (chip && !root.contains(chip))) return clear()
            setFlow((current) =>
              current?.key === key ? { ...current, ...updated, drawMs: current.drawMs } : current,
            )
          })
        : null
    observer?.observe(root)
    return () => {
      clearTimeout(hold)
      clearTimeout(timer)
      svg.removeEventListener('animationend', finish)
      chip?.removeEventListener('pointerleave', fade)
      chip?.removeEventListener('blur', fade)
      unsubscribe()
      media?.removeEventListener?.('change', clear)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', clear)
      window.removeEventListener('blur', clear)
      root?.removeEventListener('pointerdown', clear)
      root?.removeEventListener('keydown', clear)
      observer?.disconnect()
    }
  }, [key, chip, pairs, host])

  if (!flow || blocked) return null
  return (
    <svg
      key={flow.key}
      ref={artwork}
      aria-hidden="true"
      className={`lw-flow ${flow.chip ? 'text-ui-accent' : 'text-ui-ok'}`}
      style={{ '--lw-draw': `${flow.drawMs}ms` }}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <defs>
        <marker
          id={marker}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M0 0 10 5 0 10 2 5Z" stroke="none" fill="currentColor" />
        </marker>
      </defs>
      <rect {...flow.source} rx="6" className="lw-start" />
      <rect {...flow.target} rx="6" className="lw-end" />
      <path d={flow.path} pathLength="1" className="lw-curve" />
      <path d={flow.path} pathLength="1" className="lw-tip" strokeLinecap="round" strokeWidth="5" />
      <path d={flow.path} stroke="transparent" markerEnd={`url(#${marker})`} className="lw-head" />
    </svg>
  )
}
