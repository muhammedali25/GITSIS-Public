import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { sure } from '../../utils/motionTempo.js'
import { motion, quiet, stamp, tunnel, untilQuiet, watchMotion } from '../../utils/buttonMotion.js'
import { useLang } from '../../context/LanguageContext.jsx'
import ToolbarIcon from '../shell/ToolbarIcon.jsx'
import Button from '../ui/Button.jsx'

export function useSaveReceipt() {
  const pending = useRef(false)
  const [state, setState] = useState('idle')
  useEffect(() => {
    if (state !== 'success') return
    const timer = setTimeout(() => setState('idle'), 1550)
    return () => clearTimeout(timer)
  }, [state])
  return {
    state,
    begin() {
      if (pending.current) return false
      pending.current = true
      setState('pending')
      return true
    },
    finish(ok) {
      pending.current = false
      setState(ok ? 'success' : 'error')
    },
    reset() {
      if (!pending.current) setState('idle')
    },
  }
}

export function SaveButton({ state, children, className = '', disabled, ...props }) {
  const { lang } = useLang()
  const icon = useRef(null),
    bar = useRef(null),
    content = useRef(null)
  const busy = state === 'pending',
    fail = state === 'error'
  const labels =
    lang === 'en'
      ? { pending: 'Saving…', success: 'Saved', error: 'Try again' }
      : { pending: 'Kaydediliyor…', success: 'Kaydedildi', error: 'Yeniden dene' }
  useLayoutEffect(() => {
    if (state === 'idle' || quiet()) return
    const nodes = [icon.current, bar.current, content.current]
    if (busy) {
      motion.save(nodes[0], nodes[1])
      return untilQuiet(() => nodes.forEach((el) => motion.stop(el)))
    }
    motion.result(nodes[0], fail, nodes[2])
    return watchMotion(nodes)
  }, [state, busy, fail])
  return (
    <Button
      {...props}
      className={'oa9-save ' + className}
      disabled={busy || disabled}
      aria-busy={busy}
      data-save-state={state}
    >
      <i ref={bar} aria-hidden="true" className="oa9-fill" />
      <span ref={content} className="oa9-result">
        <span ref={icon} aria-hidden="true" className="oa9-receipt">
          {busy ? (
            <i className="oa9-spinner" />
          ) : state === 'idle' ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.75"
              strokeLinejoin="round"
              data-oa6="save"
            >
              <path d="M4 3h12l5 5v13H3V3zM8 3v6h8V3M7 21v-7h10v7" />
            </svg>
          ) : (
            <ToolbarIcon name={fail ? 'close' : 'check'} />
          )}
        </span>
        <span className="oa9-receipt-label" aria-live="polite">
          <span aria-hidden={state !== 'idle'}>{children}</span>
          {Object.entries(labels).map(([key, text]) => (
            <span key={key} aria-hidden={state !== key}>
              {text}
            </span>
          ))}
        </span>
      </span>
    </Button>
  )
}

export function DoneButton({ onClick, children, ...props }) {
  return (
    <button
      {...props}
      type="button"
      className="gp-done"
      onClick={(event) => {
        stamp(event.currentTarget)
        onClick?.(event)
      }}
    >
      <ToolbarIcon name="check" />
      {children}
    </button>
  )
}

export function Segments({ value, children, className = '', ...props }) {
  const rail = useRef(null)
  const align = useRef(null)
  useLayoutEffect(() => {
    const root = rail.current
    const chip = root.firstElementChild
    let release,
      last = ''
    function sync() {
      const selected = root.querySelector('button[aria-pressed=true]')
      if (!selected?.offsetWidth) {
        delete root.dataset.gliding
        last = ''
        return
      }
      const x = selected.offsetLeft,
        y = selected.offsetTop
      const w = selected.offsetWidth,
        h = selected.offsetHeight
      const next = [x, y, w, h].join('/')
      if (next === last) return
      const old = getComputedStyle(chip).transform
      const matrix = last && old !== 'none' && window.DOMMatrix ? new DOMMatrix(old) : null
      const to = 'translate(' + x + 'px,' + y + 'px) scaleX(1)'
      const from = matrix
        ? 'translate(' +
          matrix.e +
          'px,' +
          matrix.f +
          'px) scaleX(' +
          (matrix.a * chip.offsetWidth) / w +
          ')'
        : to
      release?.()
      chip.style.width = w + 'px'
      chip.style.height = h + 'px'
      chip.style.borderRadius = getComputedStyle(selected).borderRadius
      root.dataset.gliding = ''
      if (last && !quiet()) {
        motion.segment(chip, from, to)
        release = watchMotion([chip])
      } else chip.style.transform = to
      last = next
    }
    align.current = sync
    sync()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null
    observer?.observe(root)
    for (const button of root.querySelectorAll('button')) observer?.observe(button)
    return () => {
      observer?.disconnect()
      release?.()
    }
  }, [])
  useLayoutEffect(() => {
    align.current?.()
  }, [value])
  return (
    <div {...props} className={'oa9-segments ' + className} ref={rail}>
      <i aria-hidden="true" className="oa9-chip" />
      {children}
    </div>
  )
}

export function useCopyReceipt(ref, state) {
  useLayoutEffect(() => {
    if (!ref.current || state !== 'success' || quiet()) return
    const button = ref.current
    const icon = button.querySelector('.gx-action-mark')
    const label = button.querySelector(
      '.gx-copy-label > [aria-hidden=false], [data-oa9-copy-label]',
    )
    motion.copy(icon, label)
    return watchMotion([icon, label])
  }, [ref, state])
}

export function RouteButton({ children, className, onClick, ...props }) {
  const path = useRef(null)
  const release = useRef(null)
  const enter = () => {
    if (quiet() || path.current.hasAttribute('data-drawn')) return
    release.current?.()
    path.current.setAttribute('data-drawn', '')
    motion.outline(path.current)
    release.current = watchMotion([path.current])
  }
  const leave = () => {
    release.current?.()
    path.current.removeAttribute('data-drawn')
  }
  useLayoutEffect(() => () => release.current?.(), [])
  return (
    <button
      {...props}
      type="button"
      className={'oa9-route ' + className}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onFocus={enter}
      onBlur={leave}
      onClick={(event) => {
        tunnel(event.currentTarget)
        onClick?.(event)
      }}
    >
      {children}
      <svg aria-hidden="true" className="oa9-outline" width="100%" height="100%">
        <rect ref={path} width="100%" height="100%" rx="9" pathLength="100" />
      </svg>
      <span data-oa9-arrow="">
        <ToolbarIcon name="forward" />
      </span>
    </button>
  )
}

export function BellFace({ seq, children, size = 16, badge }) {
  const icon = useRef(null)
  const previous = useRef(seq)
  useLayoutEffect(() => {
    if (previous.current === seq) return
    previous.current = seq
    if (!seq || quiet()) return
    const bell = icon.current
    const count = bell.parentElement.querySelector('[data-oa9-badge]')
    const rings = [...bell.querySelectorAll('i')]
    motion.bell(bell, count, rings)
    return watchMotion([bell, count, ...rings])
  }, [seq])
  return (
    <>
      <span ref={icon} className="oa9-bell" style={{ width: size, height: size }}>
        {children}
        <i aria-hidden="true" />
        <i aria-hidden="true" />
      </span>
      {badge}
    </>
  )
}

// A hold only requests the existing confirmation screen. It never submits
// a reason or mutates the project. Assistive activation uses the same screen.
export function HoldButton({ children, onConfirm, disabled, className = '', ...props }) {
  const bar = useRef(null),
    current = useRef(null),
    recoil = useRef(null)
  const confirm = useRef(onConfirm)
  useLayoutEffect(() => {
    confirm.current = onConfirm
  })
  const cancel = (animate = true) => {
    const task = current.current
    if (!task) return
    current.current = null
    task.dispose()
    const fill = bar.current
    if (!fill) return
    const from = getComputedStyle(fill).transform
    motion.stop(fill)
    if (animate && !quiet()) {
      motion.cancel(fill, from)
      recoil.current = watchMotion([fill])
    }
  }
  useLayoutEffect(() => {
    if (disabled) cancel(false)
    return () => {
      cancel(false)
      recoil.current?.()
    }
  }, [disabled])
  function begin(event, key) {
    const button = event.currentTarget
    if (current.current || disabled || document.hidden) return
    recoil.current?.()
    const fill = bar.current
    motion.hold(fill)
    const abort = () => cancel()
    const escape = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        abort()
      }
    }
    const release = (e) => {
      if (key ? e.key === key : e.pointerId === event.pointerId) abort()
    }
    const type = key ? 'keyup' : 'pointerup'
    const task = { key, pointer: event.pointerId }
    current.current = task
    const timer = setTimeout(() => {
      if (current.current !== task) return
      cancel(false)
      if (
        button.isConnected &&
        !button.disabled &&
        !button.closest('[inert],[hidden]') &&
        !document.hidden
      )
        confirm.current()
    }, sure(900))
    window.addEventListener('blur', abort)
    window.addEventListener('pagehide', abort)
    window.addEventListener('keydown', escape, true)
    window.addEventListener(type, release, true)
    window.addEventListener('pointercancel', abort, true)
    document.addEventListener('visibilitychange', abort)
    const off = untilQuiet(abort)
    task.dispose = () => {
      clearTimeout(timer)
      window.removeEventListener('blur', abort)
      window.removeEventListener('pagehide', abort)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener(type, release, true)
      window.removeEventListener('pointercancel', abort, true)
      document.removeEventListener('visibilitychange', abort)
      off()
    }
  }
  return (
    <button
      {...props}
      disabled={disabled}
      type="button"
      className={'oa9-hold ' + className}
      onPointerDown={(e) => {
        if (e.button === 0 && e.isPrimary) begin(e, null)
      }}
      onPointerMove={(e) => {
        if (current.current?.pointer !== e.pointerId) return
        const b = e.currentTarget.getBoundingClientRect()
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
          cancel()
      }}
      onPointerLeave={() => {
        if (!current.current?.key) cancel()
      }}
      onBlur={() => cancel()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        if (!e.repeat && !e.nativeEvent.isComposing) begin(e, e.key)
      }}
      onClick={(e) => {
        e.preventDefault()
        if (e.detail === 0 && !current.current) onConfirm()
      }}
    >
      <i aria-hidden="true" className="oa9-fill" ref={bar} />
      {children}
    </button>
  )
}
