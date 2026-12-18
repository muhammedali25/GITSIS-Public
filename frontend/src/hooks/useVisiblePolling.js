// ============================================================================
//  useVisiblePolling — Sekme GÖRÜNÜRKEN aralıkla çağırır; sekme gizlenince durur,
//  tekrar görünür olunca hemen bir kez çağırıp aralığı sürdürür (WebSocket yok).
//  `fn` her render'da güncellenir (bayat kapanış yok); `ms <= 0` yoklamayı kapatır.
// ============================================================================
import { useEffect, useRef } from 'react'

export function useVisiblePolling(fn, ms, { enabled = true } = {}) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!enabled || !(ms > 0)) return undefined
    let timer = null
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
    const run = () => {
      try {
        const r = ref.current?.()
        if (r && typeof r.catch === 'function') r.catch(() => {})
      } catch {
        /* en iyi çaba */
      }
    }
    const start = () => {
      if (timer == null) timer = setInterval(run, ms)
    }
    const stop = () => {
      if (timer != null) {
        clearInterval(timer)
        timer = null
      }
    }
    const onVis = () => {
      if (visible()) {
        run()
        start()
      } else stop()
    }
    if (visible()) {
      run()
      start()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      stop()
    }
  }, [ms, enabled])
}
