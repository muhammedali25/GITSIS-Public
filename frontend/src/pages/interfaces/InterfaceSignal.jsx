import { useEffect, useRef } from 'react'
import { sure } from '../../utils/motionTempo.js'
import { IconArrowRight } from '../../components/common/Icons.jsx'
import { prefersReducedMotion } from '../../utils/motion.js'
import './interfaceMotion.css'

// Always reserve the original arrow's space, including on a narrow row.
export default function InterfaceSignal({ kind }) {
  return (
    <span
      className="ifm-signal relative inline-flex shrink-0 text-ui-accent-soft-fg"
      aria-hidden="true"
    >
      <IconArrowRight size={16} />
      <svg
        className="ifm-wave"
        viewBox="0 0 32 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {kind === 'data' && (
          <path className="ifm-packets" d="M2 9h28" strokeWidth="4" strokeDasharray="3 6" />
        )}
        {kind === 'electrical' && (
          <path className="ifm-voltage" d="M1 10h8l4-8 5 14 4-9 2 3h7" pathLength="1" />
        )}
        {kind === 'mechanical' && (
          <>
            <path className="ifm-pin" d="M1 9h9m0-5v10m0-5h7" />
            <path className="ifm-socket" d="M31 9h-9m0-5v10m-5-8h5m-5 6h5" />
          </>
        )}
      </svg>
    </span>
  )
}

function play(root, withImpact, viewport = root?.parentElement, onEnd) {
  if (!root || prefersReducedMotion()) return
  const targets = []
  if (withImpact) {
    const clip = viewport.getBoundingClientRect()
    const top = Math.max(clip.top, 0)
    const bottom = Math.min(clip.bottom, window.innerHeight)
    // Only elements already rendered by linkedOptions or the visible endpoint controls.
    for (const el of root.querySelectorAll('[data-ifm-impact]')) {
      const box = el.getBoundingClientRect()
      if (box.width && box.height && box.top < bottom && box.bottom > top) targets.push(el)
    }
  }
  root.dataset.ifmPlay = withImpact ? 'impact' : 'signal'
  const spacing = Math.min(75, 660 / Math.max(1, targets.length - 1))
  targets.forEach((el, i) => {
    el.dataset.ifmStep = ''
    el.style.setProperty('--ifm-delay', i * spacing + 'ms')
  })
  const clear = () => {
    clearTimeout(timer)
    delete root.dataset.ifmPlay
    for (const el of targets) {
      delete el.dataset.ifmStep
      el.style.removeProperty('--ifm-delay')
    }
    onEnd?.()
  }
  const timer = setTimeout(clear, sure(withImpact ? 1360 : 900))
  return clear
}

export function useDetailSignal(row, deleting) {
  const ref = useRef(null)
  useEffect(() => {
    if (!deleting) return play(ref.current, row.needsReview)
  }, [row, deleting])
  return ref
}

export function useRegistrySignal(matches) {
  const list = useRef(null)
  const pending = useRef(null)
  const stop = useRef(null)
  const impact = useRef(null)
  useEffect(() => {
    if (!pending.current) return
    const index = matches.indexOf(pending.current)
    pending.current = null
    if (index < 0) return
    const target = list.current?.children[index]
    if (!target) return
    const clip = list.current.parentElement.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    if (box.bottom <= clip.top || box.top >= clip.bottom) return
    stop.current?.()
    impact.current?.()
    impact.current = play(target, true, list.current.parentElement, () => {
      impact.current = null
    })
  }, [matches])
  useEffect(
    () => () => {
      stop.current?.()
      impact.current?.()
    },
    [],
  )
  const preview = (e) => {
    const li = e.target.closest('li')
    if (!li || li.parentElement !== list.current || li.hasAttribute('data-ifm-play')) return
    if (e.relatedTarget instanceof Node && li.contains(e.relatedTarget)) return
    stop.current?.()
    stop.current = play(li, false, null, () => {
      stop.current = null
    })
  }
  return { list, preview, pending }
}
