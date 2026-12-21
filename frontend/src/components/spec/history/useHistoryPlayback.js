import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { subscribeMotion } from '../../../utils/motion.js'

const STEP_MS = 3200

// Use the same scoped read as manual navigation. Never prefetch or cache snapshots.
export default function useHistoryPlayback({
  recorded,
  current,
  ready,
  error,
  select,
  pairs = false,
}) {
  const { paused } = useDocumentWindow()
  const [playing, setPlaying] = useState(false)
  const timer = useRef(null)
  const selectRef = useRef(select)
  const button = useRef(null)
  const index = recorded.indexOf(current)
  // Item steps already compare two saved versions. A single pair is playable.
  const available = recorded.length >= (pairs ? 1 : 2)
  const next = recorded[index + 1]
  // A toolbar rerender must not restart the timer or replay an old callback.
  useLayoutEffect(() => {
    selectRef.current = select
  }, [select])
  const stop = useCallback(() => {
    clearTimeout(timer.current)
    setPlaying(false)
  }, [])
  const toggle = () => {
    if (playing) return stop()
    if (!available || paused || document.hidden) return
    if (index < 0 || index === recorded.length - 1 || error) select(recorded[0])
    setPlaying(true)
  }

  useLayoutEffect(() => {
    if (!playing) return
    if (!available || paused || error || index < 0 || document.hidden) {
      stop()
      return
    }
    if (!ready) return
    if (!next) return stop()
    timer.current = setTimeout(() => {
      const control = button.current
      if (
        document.hidden ||
        !control?.isConnected ||
        control.closest('[hidden],[inert],details:not([open])')
      )
        return stop()
      selectRef.current(next)
    }, STEP_MS)
    return () => clearTimeout(timer.current)
  }, [available, index, paused, playing, next, ready, error, stop])

  useEffect(() => {
    if (!playing) return
    const escape = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return
      // Pause first. A subsequent Escape can dismiss the containing panel.
      if (button.current?.contains(event.target) || event.target === document.body) {
        event.preventDefault()
        event.stopPropagation()
      }
      stop()
    }
    const interrupt = (event) => {
      if (!button.current?.contains(event.target)) stop()
    }
    const off = subscribeMotion(stop)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', stop)
    document.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', interrupt, true)
    document.addEventListener('focusin', interrupt, true)
    document.addEventListener('scroll', stop, true)
    document.addEventListener('wheel', stop, { passive: true })
    document.addEventListener('visibilitychange', stop)
    window.addEventListener('blur', stop)
    return () => {
      off()
      media?.removeEventListener?.('change', stop)
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', interrupt, true)
      document.removeEventListener('focusin', interrupt, true)
      document.removeEventListener('scroll', stop, true)
      document.removeEventListener('wheel', stop)
      document.removeEventListener('visibilitychange', stop)
      window.removeEventListener('blur', stop)
    }
  }, [playing, stop])

  return {
    button,
    available,
    playing,
    toggle,
    stop,
    index,
    total: recorded.length,
    duration: playing && ready && !error && next && index >= 0 ? STEP_MS : 0,
  }
}
