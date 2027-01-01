// ============================================================================
//  CountUp.jsx — 45 sayı 0'dan hedefe sayarak yükselir. Hareket azaltma açıksa, rAF yoksa ya da test
//  ortamındaysa (animate=false varsayılanı) hedef anında yazılır. Çıktı düz metindir.
//  Kullanım: <CountUp value={42} suffix="%" />
// ============================================================================
import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useState } from 'react'
import { prefersReducedMotion } from '../../utils/motion.js'
import { countUpValue } from './traceWiring.js'

const DEFAULT_ANIMATE = import.meta.env?.MODE !== 'test'

export default function CountUp({ value, suffix = '', duration = 700, animate = DEFAULT_ANIMATE }) {
  const target = Number(value) || 0
  const canAnimate =
    animate && !prefersReducedMotion() && typeof requestAnimationFrame === 'function'
  const [shown, setShown] = useState(canAnimate ? 0 : target)
  useEffect(() => {
    if (!canAnimate) {
      setShown(target)
      return undefined
    }
    let raf = 0
    let start = null
    const step = (ts) => {
      if (start == null) start = ts
      const p = (ts - start) / sure(motionDuration(duration))
      setShown(countUpValue(target, p))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, duration, canAnimate])
  return (
    <>
      {shown}
      {suffix}
    </>
  )
}
