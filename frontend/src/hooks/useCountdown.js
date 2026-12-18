// ============================================================================
//  useCountdown — saniye cinsinden geri sayım. `start(seconds)` ile başlar;
//  bitiş anı duvar saatine göre tutulur (sekme arka planda kısılsa da doğru).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'

export function useCountdown() {
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!until) return undefined
    const tick = () => {
      const t = Date.now()
      setNow(t)
      if (t >= until) setUntil(0)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [until])

  const start = useCallback((seconds) => {
    const s = Math.max(1, Math.ceil(Number(seconds) || 0))
    setNow(Date.now())
    setUntil(Date.now() + s * 1000)
  }, [])

  const remaining = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0
  return { remaining, active: remaining > 0, start }
}

/** 75 -> "1:15", 9 -> "0:09" */
export function formatCountdown(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
