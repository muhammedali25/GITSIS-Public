import { motionDuration } from '../../utils/motionTempo.js'
import { useLayoutEffect, useRef } from 'react'
import { animate } from 'motion/mini'
import { glide } from '../../utils/glassMotion.js'
import { canMove } from '../../utils/navigationMotion.js'
import { subscribeMotion } from '../../utils/motion.js'
import { themeTraits } from '../../utils/themeTraits.js'

const reveal = [0.2, 0.8, 0.22, 1]
const fold = [0.45, 0, 0.28, 1]

function finishAll(effects) {
  effects.forEach((effect) => effect.finish())
}

// CSS owns the resting layout. Release Motion's inline end values on completion,
// on a preference change and when switching between the drawer and desktop rail.
function useTransitions(enabled = true) {
  const running = useRef(new Map())
  useLayoutEffect(() => {
    if (!enabled) return
    const effects = running.current
    const reset = () => finishAll(effects)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const unsubscribe = subscribeMotion(reset)
    media?.addEventListener?.('change', reset)
    return () => {
      unsubscribe()
      media?.removeEventListener?.('change', reset)
      reset()
    }
  }, [enabled])
  return running
}

function tween(effects, nodes, frames, options) {
  const group = Array.isArray(nodes)
  const elements = group ? nodes : [nodes]
  const first = elements[0]
  if (!first) return
  const pending = effects.get(first)
  // Reverse the same timeline. Reading an intermediate grid track would give
  // pixels instead of fr units, losing its connection to the content height.
  if (pending && !group) {
    pending.player.speed *= -1
    return
  }
  // In a stagger some rows may already have finished. Mini samples each row's
  // current values when given just the destination. Don't repeat the delay.
  const target = pending
    ? Object.fromEntries(Object.entries(frames).map(([key, pair]) => [key, pair[1]]))
    : frames
  const player = animate(elements, target, {
    ...options,
    duration: motionDuration(options.duration),
    delay: pending || !options.delay ? 0 : (i, count) => motionDuration(options.delay(i, count)),
  })
  if (!group) first.setAttribute('data-moving', '')
  const finish = () => {
    if (effects.get(first)?.player !== player) return
    effects.delete(first)
    player.cancel()
    if (!group) first.removeAttribute('data-moving')
    for (const element of elements) {
      for (const key of Object.keys(frames)) element.style[key] = ''
    }
  }
  effects.set(first, { player, finish })
  player.finished.then(finish)
}

function staggerRows(effects, rows, opening, nested) {
  const offset = nested ? 'translate(-7px, -2px)' : 'translateX(-6px)'
  const rest = 'translate(0px, 0px)'
  tween(
    effects,
    rows,
    {
      opacity: opening ? [0, 1] : [1, 0],
      transform: opening ? [offset, rest] : [rest, offset],
    },
    {
      ease: opening ? reveal : fold,
      duration: nested ? (opening ? 0.355 : 0.19) : opening ? 0.21 : 0.13,
      delay: (i, count) => {
        const phase = i / Math.max(1, count - 1)
        if (!opening) return (1 - phase) * (nested ? 0.084 : 0.045)
        return nested ? 0.032 + phase * 0.205 : 0.045 + phase * 0.085
      },
    },
  )
}

function moveList(effects, list, opening) {
  tween(
    effects,
    list,
    { gridTemplateRows: opening ? ['0fr', '1fr'] : ['1fr', '0fr'] },
    { duration: opening ? 0.51 : 0.345, ease: opening ? reveal : fold },
  )
  staggerRows(effects, [...list.querySelectorAll('.gx-rail-children > *')], opening, true)
}

export function useRailMotion(rail, backdrop, mobile, open, collapsed, openGroup) {
  const running = useTransitions()
  const previous = useRef(null)

  useLayoutEffect(() => {
    const panel = rail.current
    const effects = running.current
    const showFocusedRow = (event) => {
      if (effects.size && event.target.closest('.gx-rail-list[data-open="true"]')) {
        finishAll(effects)
      }
    }
    panel.addEventListener('focusin', showFocusedRow)
    return () => panel.removeEventListener('focusin', showFocusedRow)
  }, [rail, running])

  useLayoutEffect(() => {
    const panel = rail.current
    const effects = running.current
    const before = previous.current
    const list = panel.querySelector('.gx-rail-list[data-open="true"]')
    previous.current = { mobile, open, collapsed, list }
    if (!before) return
    if (mobile !== before.mobile || !canMove()) {
      finishAll(effects)
      return
    }
    if (mobile && open !== before.open) {
      const outside = 'translateX(-100%)'
      const inside = 'translateX(0%)'
      tween(
        effects,
        panel,
        { transform: open ? [outside, inside] : [inside, outside] },
        { duration: open ? 0.34 : 0.25, ease: open ? reveal : fold },
      )
      tween(
        effects,
        backdrop.current,
        { opacity: open ? [0, 1] : [1, 0] },
        { duration: open ? 0.22 : 0.25, ease: 'easeOut' },
      )
    }
    if (!mobile && !themeTraits().glass && collapsed !== before.collapsed) {
      const width = collapsed ? ['14rem', '3.5rem'] : ['3.5rem', '14rem']
      tween(
        effects,
        panel,
        { width },
        { duration: collapsed ? 0.29 : 0.4, ease: collapsed ? fold : [0.16, 1, 0.3, 1] },
      )
      const labels = panel.querySelectorAll(
        '.gx-rail-footer > span, .gx-rail-button:not([data-nested]) .gx-rail-copy',
      )
      staggerRows(effects, [...labels], !collapsed, false)
    }
    if (before.list !== list) {
      if (before.list?.isConnected) moveList(effects, before.list, false)
      if (list) moveList(effects, list, true)
    }
  }, [rail, backdrop, mobile, open, collapsed, openGroup, running])
}

// Each line is anchored to its own button. Both rectangles share the same
// scroll offset, and the destination follows font, language and badge changes.
export function useWorkTabMotion(active) {
  const line = useRef(null)
  const previous = useRef(null)
  const running = useTransitions(active != null)
  useLayoutEffect(() => {
    const from = previous.current
    const to = line.current
    previous.current = to
    if (from === to) return
    const move = from?.isConnected && to && canMove()
    const start = move && from.getBoundingClientRect()
    const end = move && to.getBoundingClientRect()
    running.current.get(from)?.finish()
    if (!start?.width || !end.width) return
    if (themeTraits().glass) return glide(start, end, to)
    const origin = `translateX(${start.left - end.left}px) scaleX(${start.width / end.width})`
    tween(running.current, to, { transform: [origin, 'none'] }, { duration: 0.27, ease: reveal })
  }, [active, running])
  return line
}
