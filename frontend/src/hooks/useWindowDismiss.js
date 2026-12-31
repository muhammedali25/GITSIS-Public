import { useLayoutEffect, useRef } from 'react'

// One lifecycle subscription per window. A focus change inside the page is not a dismissal.
const listeners = new Set()
function dismiss(event) {
  if (event.type === 'blur' && event.target !== event.currentTarget) return
  if (event.type === 'visibilitychange' && !document.hidden) return
  for (const close of [...listeners]) close()
}
export function onWindowDismiss(close) {
  if (!listeners.size) {
    window.addEventListener('blur', dismiss)
    window.addEventListener('pagehide', dismiss)
    document.addEventListener('visibilitychange', dismiss)
  }
  listeners.add(close)
  return () => {
    listeners.delete(close)
    if (!listeners.size) {
      window.removeEventListener('blur', dismiss)
      window.removeEventListener('pagehide', dismiss)
      document.removeEventListener('visibilitychange', dismiss)
    }
  }
}
export function eventInside(event, node) {
  return Boolean(node && (event.composedPath?.().includes(node) || node.contains(event.target)))
}
export default function useWindowDismiss(active, close) {
  const current = useRef(close)
  useLayoutEffect(() => {
    current.current = close
  })
  useLayoutEffect(() => {
    if (active) return onWindowDismiss(() => current.current())
  }, [active])
}
