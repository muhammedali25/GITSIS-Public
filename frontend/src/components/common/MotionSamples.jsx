import { useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion } from '../../utils/motion.js'
import './oa17-samples.js'
import './oa17-samples.css'
import './sample-host.css'

// The guide and the settings page use the same controls, artwork and gestures.
export default function MotionSamples({ en, scene }) {
  const host = useRef(null)
  useLayoutEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const root = host.current
    const dispose = window.OA17Samples.mount(root, {
      lang: en ? 'en' : 'tr',
      reduced: prefersReducedMotion,
      open: Boolean(scene),
      second: scene > 10,
    })
    if (scene) {
      for (const cell of root.querySelectorAll('[data-demo]')) {
        if (Number(cell.dataset.demo) !== scene) cell.hidden = true
      }
    }
    return dispose
  }, [en, scene])
  return <div ref={host} className="gx-sample-host" data-scene={scene} />
}
