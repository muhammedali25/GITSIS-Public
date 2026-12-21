import { useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'

// Sonuç uzun bir metnin veya listenin altında gelebilir. Her yeni sonucu
// ilk görünüşünde bir kez oynat, beklerken değişirse eski gözlemi bırak.
export function useQualityReveal(revision, className) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || revision == null || prefersReducedMotion()) return
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let observer, unsubscribe
    let active = true
    const stop = () => {
      active = false
      observer?.disconnect()
      unsubscribe?.()
      media?.removeEventListener?.('change', stop)
      node.removeEventListener('animationend', onEnd)
      node.classList.remove(className, 'qa-reveal-wait')
    }
    function onEnd(event) {
      // Çubukların ardından fark taranır. Puan ve kapanış aynı anda biter.
      if (event.animationName === 'qa-limit-mark' || event.animationName === 'qa-close-rule') stop()
    }
    const show = () => {
      if (!active) return
      observer?.disconnect()
      node.classList.remove('qa-reveal-wait')
      if (prefersReducedMotion()) return stop()
      node.addEventListener('animationend', onEnd)
      node.classList.add(className)
    }
    unsubscribe = subscribeMotion(stop)
    media?.addEventListener?.('change', stop)
    if (typeof IntersectionObserver === 'function') {
      node.classList.add('qa-reveal-wait')
      observer = new IntersectionObserver((entries) => {
        if (entries[entries.length - 1]?.isIntersecting) show()
      })
      observer.observe(node)
    } else show()
    return stop
  }, [revision, className])
  return ref
}
