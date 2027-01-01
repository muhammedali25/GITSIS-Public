// OutcomeIcon'un tek seferlik sonucu: fire(true) oldu, fire(false) geri alındı ya da yenilenemedi.
import { useCallback, useEffect, useRef, useState } from 'react'

export default function useOutcomeSignal() {
  const [signal, setSignal] = useState(null)
  const fire = useCallback((value = true) => setSignal({ value, at: Date.now() }), [])
  return [signal, fire]
}

/** Sonucu durumdan okunan iş (yenileme): `arm()` sonrası `outcome` null'dan çıkınca bir kez oynar. */
export function useSettledSignal(outcome) {
  const [signal, fire] = useOutcomeSignal()
  const armed = useRef(false)
  useEffect(() => {
    if (!armed.current || outcome === null) return
    armed.current = false
    fire(outcome)
  }, [outcome, fire])
  const arm = useCallback(() => {
    armed.current = true
  }, [])
  return [signal, arm]
}
