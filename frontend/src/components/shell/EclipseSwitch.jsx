import { useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconMoon, IconSun } from '../common/Icons.jsx'
import { prefersReducedMotion } from '../../utils/motion.js'
import { themeSwap } from '../../utils/navigationMotion.js'
import oa10Lens from '../../utils/oa10Lens.js'

function Sky() {
  return (
    <>
      <IconSun size={14} className="eclipse-sun" />
      <IconMoon size={14} className="eclipse-moon" />
    </>
  )
}

const reduce = () => document.hidden || prefersReducedMotion()

// Only the colour-mode hook owns preferences. The canvas holds the fractional
// visual position and can reverse mid-flight without restarting at either end.
export default function EclipseSwitch({ dark, automatic, setMode }) {
  const en = useLang().lang === 'en'
  const control = useRef(null)
  const canvas = useRef(null)
  const lens = useRef(null)
  const resolved = useRef(dark)
  const pending = useRef(null)
  const suppress = useRef(false)
  const [painted, setPainted] = useState(false)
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
    const surface = canvas.current
    const forced = window.matchMedia?.('(forced-colors: active)')
    function release() {
      lens.current?.destroy()
      lens.current = null
    }
    function fallback() {
      release()
      setPainted(false)
    }
    function mount() {
      if (forced?.matches) return fallback()
      if (lens.current) return
      try {
        if (!surface.getContext?.('2d')?.roundRect || !window.requestAnimationFrame) return
        lens.current = oa10Lens(surface, resolved.current, reduce)
        setPainted(true)
      } catch {
        fallback()
      }
    }
    mount()
    if (forced?.addEventListener) forced.addEventListener('change', mount)
    else forced?.addListener?.(mount)
    surface.addEventListener('contextlost', fallback)
    surface.addEventListener('contextrestored', mount)
    return () => {
      pending.current?.detach()
      release()
      if (forced?.removeEventListener) forced.removeEventListener('change', mount)
      else forced?.removeListener?.(mount)
      surface.removeEventListener('contextlost', fallback)
      surface.removeEventListener('contextrestored', mount)
    }
  }, [])

  useLayoutEffect(() => {
    if (resolved.current === dark) return
    resolved.current = dark
    if (pending.current) {
      suppress.current = true
      pending.current.detach()
    }
    if (lens.current) {
      const view = themeSwap()
      if (!view) {
        lens.current.to(dark)
        return
      }
      // Mercek sayfa geçişiyle aynı karede başlar; geçiş kesilirse o da sonuna atlar.
      view.ready.then(
        () => lens.current?.to(resolved.current),
        () => lens.current?.jump(resolved.current),
      )
      view.finished.then(() => {
        if (!themeSwap()) lens.current?.jump(resolved.current)
      })
      return
    }
    if (reduce()) return
    const el = control.current
    el.dataset.shift = dark ? 'night' : 'day'
    const timer = setTimeout(() => delete el.dataset.shift, 1800)
    return () => {
      clearTimeout(timer)
      delete el.dataset.shift
    }
  }, [dark])

  // Düğmenin kendi hareketi animasyon hızı ayarına girmez (yedek CSS çizimi için).
  useLayoutEffect(() => {
    const el = control.current
    const keep = () => {
      for (const animation of el.getAnimations?.({ subtree: true }) ?? [])
        animation.playbackRate = 1
    }
    el.addEventListener('animationstart', keep)
    el.addEventListener('transitionrun', keep)
    return () => {
      el.removeEventListener('animationstart', keep)
      el.removeEventListener('transitionrun', keep)
    }
  }, [])

  function start(e) {
    if (!e.isPrimary || e.button !== 0 || pending.current) return
    const el = e.currentTarget
    const id = e.pointerId
    suppress.current = false
    function detach() {
      pending.current = null
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('keydown', escape, true)
      document.removeEventListener('visibilitychange', cancel)
      delete el.dataset.dragging
      el.style.removeProperty('--eclipse-x')
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id)
    }
    function cancel() {
      const moved = pending.current?.moved
      suppress.current = true
      detach()
      if (moved) lens.current?.to(resolved.current)
    }
    function escape(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    pending.current = { id, x: e.clientX, moved: false, detach, cancel }
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', cancel)
    window.addEventListener('keydown', escape, true)
    document.addEventListener('visibilitychange', cancel)
    el.setPointerCapture?.(id)
  }
  function move(e) {
    const drag = pending.current
    if (!drag || e.pointerId !== drag.id) return
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return
    const el = e.currentTarget
    const { left, width } = el.getBoundingClientRect()
    if (!width) return
    const position = Math.min(
      1,
      Math.max(0, (e.clientX - left - width / 2) / ((width * 27) / 58) + 0.5),
    )
    if (position === drag.position) return
    drag.moved = true
    drag.position = position
    el.dataset.dragging = ''
    if (lens.current) lens.current.jump(position)
    else el.style.setProperty('--eclipse-x', position * 100 + '%')
  }
  function finish(e) {
    const drag = pending.current
    if (!drag || e.pointerId !== drag.id) return
    if (e.type !== 'pointerup') return drag.cancel()
    move(e)
    suppress.current = drag.moved
    drag.detach()
    if (!drag.moved) return
    const next = drag.position >= 0.5
    // Dropping on the initial half does not cause a resolved-mode change.
    if (next === resolved.current) lens.current?.to(next)
    setMode(next ? 'dark' : 'light')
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
        <span className={painted ? 'eclipse-lens' : 'eclipse-track'} aria-hidden="true">
          <canvas ref={canvas} aria-hidden="true" hidden={!painted} />
          {!painted && (
            <>
              <Sky />
              <span className="eclipse-thumb">
                <Sky />
                <span key={String(dark)} className="eclipse-corona" />
              </span>
            </>
          )}
        </span>
      </button>
    </span>
  )
}
