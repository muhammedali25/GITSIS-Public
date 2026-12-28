import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { subscribeMotion } from '../../utils/motion.js'
import { canMove, visibleRect } from '../../utils/navigationMotion.js'
import { themeTraits } from '../../utils/themeTraits.js'
import { animateDocumentWindow, measureAnchor } from './documentWindowMotion.js'

const bounds = ({ left, top, width, height }) => ({ left, top, width, height })
const headerSelector = '.gx-editor-bar, .gx-inspection-bar'

// The map can be committed after the editor and vice versa. Keep both real
// surfaces in this permission scope only for the handoff. Never copy either DOM.
export default function useMapTransition(id, mapActive) {
  const mapRef = useRef(null)
  const activeRef = useRef(null)
  const focusAfterLanding = useRef(null)
  const arrived = useRef(null)
  const [trip, setTrip] = useState(null)
  const backdrop = trip?.entering && trip.id === id ? trip : null
  const outgoing = trip && !trip.entering && mapActive ? trip : null

  const enter = useCallback((key, dock, entries) => {
    const map = mapRef.current
    if (!key || !map || !canMove() || document.fullscreenElement) return
    const page = visibleRect(map.querySelector('.gx-map-page'))
    const origin = page && measureAnchor(map, key, dock)
    if (!origin) return
    setTrip({ entering: true, id: key, dock, entries, origin, style: bounds(page) })
  }, [])

  const leave = useCallback((key, search, dock) => {
    const host = activeRef.current
    const rect = canMove() && visibleRect(host)
    if (!rect || !key) return
    const keyboard =
      host.contains(document.activeElement) && document.activeElement.matches(':focus-visible')
    const style = {
      ...bounds(rect),
      '--doc-canvas-x': -rect.left + 'px',
      '--doc-canvas-y': -rect.top + 'px',
    }
    setTrip({ entering: false, id: key, dock, search, host, keyboard, style })
  }, [])

  useLayoutEffect(() => {
    if (!trip) {
      arrived.current = null
      const target = focusAfterLanding.current
      focusAfterLanding.current = null
      if (!target?.isConnected || document.activeElement !== document.body) return
      const focus = () => {
        if (target.isConnected && document.activeElement === document.body)
          target.focus({ preventScroll: true })
      }
      // Wait for the compositor's surface to return to normal layout before
      // assigning focus. Never steal it from a subsequent interaction.
      if (typeof ResizeObserver !== 'function') return focus()
      const landed = new ResizeObserver(() => {
        landed.disconnect()
        focus()
      })
      landed.observe(target)
      return () => landed.disconnect()
    }
    // Keep fill:both until React removes the flight styles in the same commit.
    // Cancelling players earlier would flash the full editor over its destination.
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      setTrip((current) => (current === trip ? null : current))
    }
    // A deferred route can still be on its source page. Once the destination
    // has mounted, going back must not arm the old flight for another visit.
    const returned = arrived.current === trip && !backdrop && !outgoing
    if (returned || !canMove() || (!mapActive && id !== trip.id)) {
      stop()
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    let observer, frame, timer, cancel
    const cleanup = () => {
      if (signal.aborted) return
      controller.abort()
      if (backdrop) activeRef.current?.style.removeProperty('opacity')
      unsubscribe()
      observer?.disconnect()
      if (frame != null) cancelAnimationFrame(frame)
      clearTimeout(timer)
      cancel?.()
    }
    const unsubscribe = subscribeMotion(stop)
    const options = { capture: true, passive: true, signal }
    for (const event of ['pointerdown', 'keydown', 'wheel', 'resize', 'blur', 'pagehide']) {
      window.addEventListener(event, stop, { ...options, capture: event !== 'blur' })
    }
    document.addEventListener('visibilitychange', stop, options)
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', stop, options)

    // A denied/delayed navigation must never leave a future visit armed.
    // Retain the existing loading fallback for a stalled editor or map request.
    timer = setTimeout(stop, 1800)
    if (!backdrop && !outgoing) return cleanup
    arrived.current = trip

    const map = mapRef.current
    const host = backdrop ? activeRef.current : outgoing.host
    if (!map || !host?.isConnected) {
      stop()
      return cleanup
    }
    // Cam temada harita solarken doküman çizilmiş olmalı; yoksa arada boş koyu zemin görünür.
    // Pencere önce göz görmeyecek kadar saydam çizilir, hareket çizim bitince başlar.
    const paintFirst = () => {
      if (!themeTraits().glass) return begin()
      observer?.disconnect()
      host.style.opacity = '0.004'
      let left = 4
      const wait = () => {
        left -= 1
        if (left) frame = requestAnimationFrame(wait)
        else begin()
      }
      frame = requestAnimationFrame(wait)
    }
    const begin = () => {
      if (signal.aborted || stopped) return
      observer?.disconnect()
      try {
        if (!canMove() || !host.isConnected) return stop()
        const header = host.querySelector(headerSelector)
        // A reload may replace the ready editor with a skeleton between
        // mutation and layout. Keep waiting within the original deadline.
        if (backdrop && !header) return observeReady()
        clearTimeout(timer)
        const anchor = backdrop?.origin || measureAnchor(map, trip.id, trip.dock)
        // The outgoing window is fixed at the exact bounds captured on the click.
        const area = outgoing?.style || visibleRect(host)
        if (!anchor || !area) return stop()
        const finish = () => {
          if (signal.aborted || stopped) return
          if (outgoing?.keyboard) {
            focusAfterLanding.current = trip.dock
              ? anchor.node.querySelector('button')
              : anchor.node
          } else if (backdrop) {
            focusAfterLanding.current = host
          }
          stop()
        }
        cancel = animateDocumentWindow(host, header, area, anchor, trip.dock, !!outgoing, finish)
      } catch {
        // Motion is optional. The route, selection and paused session are already committed.
        stop()
      }
    }
    const ready = () => {
      if (signal.aborted || stopped) return
      if (backdrop) {
        if (host.querySelector('[data-testid="spec-error"]')) return stop()
        if (!host.querySelector(headerSelector)) return
        observer.disconnect()
        // A mutation callback runs before layout. Read geometry in the browser's
        // first post-layout delivery, outside the editor's React commit.
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(paintFirst)
          observer.observe(host)
        } else {
          frame = requestAnimationFrame(begin)
        }
      } else {
        const canvas = map.querySelector('[data-testid="document-map"]')
        if (!canvas || canvas.getAttribute('aria-busy') === 'true') return
        observer.disconnect()
        // Map fit runs in an effect after mount. Measure after it and the shelf
        // ResizeObserver have placed the actual card / row.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(begin)
        })
      }
    }
    const observeReady = () => {
      observer = new MutationObserver(ready)
      observer.observe(backdrop ? host : map, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy'],
      })
      ready()
    }
    observeReady()
    return cleanup
  }, [trip, id, mapActive, backdrop, outgoing])

  return { mapRef, activeRef, backdrop, outgoing, enter, leave }
}
