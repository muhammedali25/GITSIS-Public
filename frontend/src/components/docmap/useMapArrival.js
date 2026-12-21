import { useEffect, useLayoutEffect, useRef } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import {
  animateArrival,
  claimArrival,
  discardArrival,
  focusCard,
  motionDisabled,
} from './mapArrival.js'

function useReaderKey(projectId) {
  const scope = useReadAccessScope(projectId)
  const { can } = useAuth()
  return scope.enabled && can('read') ? scope.key : null
}

export function useMapArrival({
  entry,
  locationKey,
  projectId,
  status,
  byId,
  positions,
  revealMembers,
  nodeEls,
  fitted,
  fitNodes,
  setView,
  selectOnly,
  selectedId,
  clearSel,
}) {
  const readerKey = useReaderKey(projectId)
  const initialKey = useRef(locationKey)
  const phase = useRef('waiting')
  const animation = useRef(null)
  const zoom = useRef(1)

  useLayoutEffect(() => {
    const cancel = () => animation.current?.cancel()
    const visibilityChanged = () => {
      if (!document.hidden) return
      cancel()
      if (phase.current === 'waiting') {
        discardArrival(entry)
        phase.current = 'done'
      }
    }
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    media?.addEventListener?.('change', cancel)
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      cancel()
      media?.removeEventListener?.('change', cancel)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [entry])

  // Child effects run after the canvas layout measurement and before the parent's
  // initial fit. Sibling refs are attached even when this child renders first.
  useEffect(() => {
    if (phase.current === 'done') return
    const { id } = entry
    const lost =
      readerKey !== entry.accessKey || status === 'error' || (status === 'ready' && !byId.has(id))
    const moved = locationKey !== initialKey.current
    if (lost || moved || !claimArrival(entry)) {
      animation.current?.cancel()
      if (lost && phase.current !== 'waiting' && selectedId === id) clearSel()
      if (lost || phase.current === 'waiting') discardArrival(entry)
      phase.current = 'done'
      return
    }
    if (status !== 'ready') return
    const card = nodeEls.current.get(id)
    const pos = positions.get(id)
    if (!card && pos && !document.hidden && revealMembers?.(new Set([id]))) return
    if (!card || !pos || document.hidden || card.closest('[hidden],[inert]')) {
      discardArrival(entry)
      phase.current = 'done'
      return
    }
    if (phase.current === 'waiting') {
      // The normal initial fit runs in a passive effect. Reserve it only for a
      // validated, mounted card and reuse the toolbar/minimap-safe calculation.
      const target = fitNodes([{ id, ...pos }])
      fitted.current = true
      zoom.current = target.k
      phase.current = 'fitting'
      selectOnly(id)
      setView(target)
      return
    }
    if (phase.current === 'fitting' && selectedId === id) {
      phase.current = 'selected'
      // Replace the existing CSS entrance, leaving unrelated map effects alone.
      const reduced = entry.reduced || motionDisabled(card)
      const root = reduced ? card.closest('.dm-canvas') || card : card
      for (const effect of root.getAnimations?.({ subtree: reduced }) || []) {
        if (effect.animationName === 'dm-node-in') effect.cancel()
      }
      if (focusCard(card) && !reduced) animation.current = animateArrival(card, entry, zoom.current)
    } else if (phase.current === 'selected' && selectedId !== id) {
      animation.current?.cancel()
      phase.current = 'done'
    }
  }, [
    entry,
    readerKey,
    locationKey,
    status,
    byId,
    positions,
    revealMembers,
    nodeEls,
    fitted,
    fitNodes,
    setView,
    selectOnly,
    selectedId,
    clearSel,
  ])
}
