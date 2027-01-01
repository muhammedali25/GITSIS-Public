import { motionScale, sure } from '../../utils/motionTempo.js'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import { frameTracks } from './frameMotion.js'
import { NODE_H, NODE_W } from './engine/index.js'

const copy = {
  tr: {
    fold: 'Katla',
    expand: 'Aç',
    documents: (n) => `${n} Doküman`,
    links: (n) => `${n} iç bağlantı`,
    warnings: (n) => `${n} şüpheli bağlantı`,
  },
  en: {
    fold: 'Collapse',
    expand: 'Expand',
    documents: (n) => `${n} Document${n === 1 ? '' : 's'}`,
    links: (n) => `${n} internal link${n === 1 ? '' : 's'}`,
    warnings: (n) => `${n} suspect link${n === 1 ? '' : 's'}`,
  },
}

// Open cards stay mounted while the playhead runs in either direction.
// A second click changes only its sign. Escape always heads to the starting end.
function startMove(root, group, closing, previewFold, onDirection, onEnd) {
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') return null
  const tracks = frameTracks(root, group, previewFold)
  if (!tracks) return null
  const wasFolded = !closing
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const events = new AbortController()
  const { signal } = events
  let position = wasFolded ? tracks.duration : 0
  let last
  let raf
  let done = false
  const stop = (fold) => {
    if (done) return
    done = true
    cancelAnimationFrame(raf)
    events.abort()
    unsubscribe()
    media?.removeEventListener?.('change', finish)
    tracks.reset()
    onEnd(fold)
  }
  const finish = () => stop(closing)
  const cancel = () => stop(false)
  const play = (towardDeck) => {
    closing = towardDeck
    if (prefersReducedMotion() || position === (closing ? tracks.duration : 0)) return finish()
    onDirection({ cover: tracks.cover, closing })
  }
  const tick = (now) => {
    if (done) return
    const elapsed = last == null ? 0 : (now - last) / sure(motionScale)
    last = now
    position += closing ? elapsed : -elapsed
    if (closing ? position >= tracks.duration : position <= 0) return finish()
    if (elapsed) tracks.paint(position)
    raf = requestAnimationFrame(tick)
  }
  const outside = (e) => {
    if (root.contains(e.target)) return
    // A quick move to another deck must not undo the previous button press
    // or an Escape that is still carrying the cards back to the closed state.
    if (e.target.closest?.('.dm-deck') || (wasFolded && closing)) finish()
    else cancel()
  }
  window.addEventListener('pointerdown', outside, { capture: true, signal })
  window.addEventListener('focusin', outside, { capture: true, signal })
  // Assistive activation can dispatch a click without a pointer or focus change.
  window.addEventListener('click', outside, { capture: true, signal })
  window.addEventListener('blur', finish, { signal })
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      play(wasFolded)
    },
    { capture: true, signal },
  )
  const unsubscribe = subscribeMotion(finish)
  media?.addEventListener?.('change', finish)
  onDirection({ cover: tracks.cover, closing })
  tracks.paint(position)
  raf = requestAnimationFrame(tick)
  return { reverse: () => play(!closing), cancel, group }
}

function FrameDeck({
  group,
  lang,
  fallback,
  disabled,
  receiving,
  covering = false,
  onToggle,
  previewFold,
}) {
  const { frame, folded, at } = group
  const [flight, setFlight] = useState(null)
  const { count, internal, warnings } = flight?.cover || group
  const labels = copy[lang] || copy.tr
  const name = frame.text || fallback
  const showExpand = flight?.closing ?? folded
  const action = showExpand ? labels.expand : labels.fold
  const summary = `${labels.documents(count)} · ${labels.links(internal)}`
  const warning = warnings ? labels.warnings(warnings) : ''
  const title = [action, name, (folded || flight) && summary, warning].filter(Boolean).join(' · ')
  const deck = useRef(null)
  const running = useRef(null)
  const expanding = useRef(false)
  const current = useRef(null)
  useLayoutEffect(() => () => running.current?.cancel(), [])
  function move(closing) {
    running.current = startMove(deck.current, group, closing, previewFold, setFlight, (commit) => {
      running.current = null
      const latest = current.current
      if (commit && !latest.disabled && latest.group === group && !group.folded) {
        flushSync(() => {
          setFlight(null)
          latest.onToggle(group)
        })
      } else setFlight(null)
    })
    return Boolean(running.current)
  }
  useLayoutEffect(() => {
    current.current = { group, onToggle, disabled }
    const sequence = running.current
    if (sequence && (disabled || sequence.group !== group)) sequence.cancel()
    if (!expanding.current) return
    expanding.current = false
    if (!folded && !disabled) move(false)
  })
  const toggle = () => {
    if (disabled) return
    if (running.current) return running.current.reverse()
    if (!folded && move(true)) return
    expanding.current = folded
    if (!onToggle(group)) expanding.current = false
  }
  return (
    <div
      ref={deck}
      className="dm-ann dm-deck"
      data-dm-overlay=""
      data-deck-id={frame.id}
      data-color={frame.color || undefined}
      data-folded={folded || undefined}
      data-stacked={count > 1 || undefined}
      data-receiving={receiving || undefined}
      data-cover={covering ? 'true' : undefined}
      data-gathering={flight ? 'true' : undefined}
      data-tight={!folded && group.tight ? 'true' : undefined}
      style={{
        width: NODE_W,
        height: NODE_H,
        '--dm-at': `translate(${at.x}px, ${at.y}px)`,
      }}
    >
      <button
        type="button"
        data-dm-overlay=""
        data-testid={`dm-fold-${frame.id}`}
        className="dm-fold-button ui-focus"
        title={flight ? undefined : title}
        aria-label={title}
        aria-expanded={!showExpand}
        disabled={disabled}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
        }}
      >
        <span className="dm-deck-face">
          <span className="dm-deck-name" data-preserve-case="">
            {name}
          </span>
          <span className="dm-deck-summary">{summary}</span>
          {warning && <span className="dm-deck-warning">{warning}</span>}
        </span>
        <span className="dm-fold-action">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d={showExpand ? 'M3 6l5 5 5-5' : 'M3 10l5-5 5 5'}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {action}
        </span>
      </button>
    </div>
  )
}

export default memo(FrameDeck)
