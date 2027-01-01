import { motionDuration } from '../../utils/motionTempo.js'
import { themeMs } from '../../utils/motion.js'
import NumberFlow, { useIsSupported } from '@number-flow/react'
import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/useMotionValue.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import './flow-number.css'

const spin = { duration: motionDuration(740), easing: 'cubic-bezier(.19,.72,.22,1)' }
const modernSpin = { ...spin, duration: motionDuration(600) }
const shift = { duration: motionDuration(540), easing: 'cubic-bezier(.22,.8,.25,1)' }
const fade = { duration: motionDuration(300), easing: 'ease-out' }

// Ortak sayı süresi (--ot-sure-sayi); saydamlık dönüşün yarısıdır.
const timed = (timing, share) => {
  const base = themeMs('--ot-sure-sayi', 0)
  return base ? { ...timing, duration: base * share } : timing
}

// Start only in the viewport, including comparisons hidden in a closed details.
// After the first reveal NumberFlow retargets from the current painted position.
function Reels({ value, from, locale, format, prefix, suffix }) {
  const { glass } = useThemeTraits()
  const reel = useRef(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const node = reel.current
    if (!node) return
    if (!window.IntersectionObserver) {
      setReady(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        setReady(true)
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return (
    <NumberFlow
      ref={reel}
      aria-hidden="true"
      value={ready ? value : from}
      locales={locale}
      format={format}
      prefix={prefix}
      suffix={suffix}
      spinTiming={glass ? timed(modernSpin, 1) : spin}
      transformTiming={glass ? timed(shift, 1) : shift}
      opacityTiming={glass ? timed(fade, 0.5) : fade}
    />
  )
}

// Preserve the exact final text for copy, print, assistive technology and layout.
function MotionNumber({ text, from = 0, ...props }) {
  const host = useRef(null)
  const reduced = useReducedMotion(host)
  const active = !reduced && Number.isFinite(props.value)
  return (
    <span ref={host} className="gx-flow-number" data-flow={active || undefined}>
      <span>{text}</span>
      {active && <Reels from={from} {...props} />}
    </span>
  )
}

export default function FlowNumber({ children, ...props }) {
  const supported = useIsSupported()
  if (!supported) return children ?? props.text
  return <MotionNumber {...props} />
}
