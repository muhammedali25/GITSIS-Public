// Kaydırınca belirme: öğe görünür olunca bir kez `true` olur. IntersectionObserver yoksa (jsdom, eski
// tarayıcı) baştan `true` döner: içerik hiç gizlenmez.
import { useEffect, useRef, useState } from 'react'

export default function useReveal() {
  const supported = typeof IntersectionObserver !== 'undefined'
  const ref = useRef(null)
  const [shown, setShown] = useState(!supported)
  useEffect(() => {
    const el = ref.current
    if (shown || !el || !supported) return undefined
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true)
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [shown, supported])
  return [ref, shown]
}
