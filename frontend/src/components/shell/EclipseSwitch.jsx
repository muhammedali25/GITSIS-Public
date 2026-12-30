import { useLayoutEffect, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconMoon, IconSun } from '../common/Icons.jsx'
import { prefersReducedMotion } from '../../utils/motion.js'

function Sky() {
  return (
    <>
      <IconSun size={14} className="eclipse-sun" />
      <IconMoon size={14} className="eclipse-moon" />
    </>
  )
}

// The existing color-mode hook owns both the OS listener and persistence.
// The gesture only previews the lens position until pointerup.
export default function EclipseSwitch({ dark, automatic, setMode }) {
  const en = useLang().lang === 'en'
  const control = useRef(null)
  const previous = useRef(dark)
  const pending = useRef(null)
  const suppress = useRef(false)
  const hint =
    (automatic ? (en ? 'System · ' : 'Sistem · ') : '') +
    (dark
      ? en
        ? 'Switch to light mode'
        : 'Açık görünüme geç'
      : en
        ? 'Switch to dark mode'
        : 'Koyu görünüme geç')

  useLayoutEffect(() => {
    if (previous.current === dark) return
    previous.current = dark
    if (prefersReducedMotion()) return
    const el = control.current
    el.dataset.shift = dark ? 'night' : 'day'
    const timer = setTimeout(() => delete el.dataset.shift, 900)
    return () => {
      clearTimeout(timer)
      delete el.dataset.shift
    }
  }, [dark])

  function start(e) {
    if (!e.isPrimary || e.button !== 0) return
    suppress.current = false
    pending.current = { id: e.pointerId, x: e.clientX }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  function move(e) {
    const drag = pending.current
    if (!drag || e.pointerId !== drag.id) return
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return
    drag.moved = true
    const el = e.currentTarget
    const box = el.getBoundingClientRect()
    const center = (e.clientX - box.left) / box.width
    el.dataset.dragging = ''
    el.style.setProperty('--eclipse-x', Math.max(0, Math.min(100, 50 + (center - 0.5) * 215)) + '%')
  }
  function finish(e) {
    const drag = pending.current
    if (!drag || e.pointerId !== drag.id) return
    const el = e.currentTarget
    const released = e.type === 'pointerup'
    if (released) move(e)
    pending.current = null
    suppress.current = !released || drag.moved
    delete el.dataset.dragging
    el.style.removeProperty('--eclipse-x')
    if (!released || !drag.moved) return
    const box = el.getBoundingClientRect()
    setMode(e.clientX >= box.left + box.width / 2 ? 'dark' : 'light')
  }
  return (
    <span className="eclipse-control">
      <button
        type="button"
        role="switch"
        ref={control}
        className="eclipse-switch ui-focus"
        data-testid="shell-theme"
        aria-label={en ? 'Dark mode' : 'Koyu görünüm'}
        aria-checked={dark}
        aria-description={hint}
        data-tip={hint}
        title={hint}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={(e) => {
          if (!suppress.current || !e.detail) setMode(dark ? 'light' : 'dark')
          suppress.current = false
        }}
      >
        <span className="eclipse-track" aria-hidden="true">
          <Sky />
          <span className="eclipse-thumb">
            <Sky />
            <span key={String(dark)} className="eclipse-corona" />
          </span>
        </span>
      </button>
    </span>
  )
}
