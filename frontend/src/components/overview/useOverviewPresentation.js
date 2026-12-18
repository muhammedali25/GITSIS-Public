import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable="true"], [tabindex]'
const HIDDEN = '[hidden], [inert], [aria-hidden="true"]'
const MODAL = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'

function isNestedModalTarget(element, root) {
  const modal = element?.closest(MODAL)
  return modal != null && modal !== root
}

function isVisible(element, root) {
  if (element.closest(HIDDEN)) return false
  for (
    let ancestor = element;
    ancestor && root.contains(ancestor);
    ancestor = ancestor.parentElement
  ) {
    const { display, visibility } = window.getComputedStyle(ancestor)
    if (display === 'none' || visibility === 'hidden' || visibility === 'collapse') return false
  }
  return true
}

function tabTargets(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter(
    (element) => element.tabIndex >= 0 && !element.matches(':disabled') && isVisible(element, root),
  )
}

export function useOverviewPresentation(active, onChange) {
  const toggleRef = useRef(null)
  const changeRef = useRef(onChange)
  useEffect(() => {
    changeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const toggle = toggleRef.current
    const root = toggle?.closest('.ov-dashboard')
    if (!active || !root) return undefined

    const previouslyFocused = document.activeElement
    toggle.focus({ preventScroll: true })

    const containFocus = (event) => {
      // The expanded map mounts its modal under document.body.
      if (!root.contains(event.target) && !isNestedModalTarget(event.target, root)) {
        toggle.focus({ preventScroll: true })
      }
    }

    const handleKey = (event) => {
      if (event.defaultPrevented || event.isComposing) return
      const focused = document.activeElement
      if (isNestedModalTarget(focused, root)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        changeRef.current({ presentation: false })
        return
      }
      if (event.key !== 'Tab') return
      const items = tabTargets(root)
      const destination = event.shiftKey ? items.at(-1) : items[0]
      const boundary = event.shiftKey ? items[0] : items.at(-1)
      if (focused === boundary || !items.includes(focused)) {
        event.preventDefault()
        ;(destination || toggle).focus()
      }
    }

    document.addEventListener('focusin', containFocus)
    // A nested dialog can consume Escape on document before it reaches this listener.
    window.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('focusin', containFocus)
      window.removeEventListener('keydown', handleKey)
      if (
        previouslyFocused &&
        previouslyFocused !== document.body &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus({ preventScroll: true })
      } else if (toggle.isConnected) {
        toggle.focus({ preventScroll: true })
      }
    }
  }, [active])

  return toggleRef
}
