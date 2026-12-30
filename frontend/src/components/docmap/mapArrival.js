import { motionDuration } from '../../utils/motionTempo.js'
import { prefersReducedMotion } from '../../utils/motion.js'

// Only an opaque, single-use handle crosses the router. No DTO, reader or document
// identifier in history, storage or a copied link. A new trip supersedes the last.
let trip = null

export function motionDisabled(element) {
  return (
    prefersReducedMotion() ||
    Boolean(element?.closest('[data-motion="reduced"],[data-motion="off"]'))
  )
}

export function mapSearch({ id, accessKey, previewKey, location, card }) {
  trip = null
  if (!id || !location) return 'view=diagram'
  const token = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join(
    '-',
  )
  const reduced = motionDisabled(card)
  trip = {
    token,
    id,
    accessKey,
    previewKey,
    source: location.key,
    reduced,
    rect: reduced ? null : card?.getBoundingClientRect(),
    started: Date.now(),
  }
  return 'view=diagram&mapArrival=' + token
}

export function pendingArrival(location) {
  const params = new URLSearchParams(location?.search)
  return trip &&
    !trip.claimed &&
    Date.now() - trip.started < 30000 &&
    params.get('view') === 'diagram' &&
    params.get('mapArrival') === trip.token
    ? trip
    : null
}

export function claimArrival(entry) {
  if (entry !== trip) return false
  entry.claimed = true
  return true
}

export function discardArrival(entry) {
  if (trip === entry) trip = null
}

export function takePreviewReturn(location, previewKey) {
  if (!trip?.claimed) return null
  const previous = trip
  trip = null
  return previous.source === location?.key && previous.previewKey === previewKey
    ? previous.id
    : null
}

export function focusCard(card) {
  if (document.hidden || !card?.isConnected || card.closest('[hidden],[inert]')) return false
  const active = document.activeElement
  if (active && active !== document.body && active.id !== 'main-content' && active !== card)
    return false
  card.focus({ preventScroll: true })
  card.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  return true
}

export function animateArrival(card, entry, zoom) {
  const first = entry.rect
  if (
    !first?.width ||
    !first.height ||
    !card.animate ||
    motionDisabled(card) ||
    Date.now() - entry.started > 1200 ||
    first.bottom <= 0 ||
    first.top >= window.innerHeight
  )
    return
  const last = card.getBoundingClientRect()
  if (!last.width || !last.height || !zoom) return
  // The parent map layer already applies its zoom. Only move the card inside it.
  const dx = (first.left - last.left + (first.width - last.width) / 2) / zoom
  const dy = (first.top - last.top + (first.height - last.height) / 2) / zoom
  return card.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${first.width / last.width}, ${first.height / last.height})`,
      },
      { transform: 'none' },
    ],
    { duration: motionDuration(200), easing: 'cubic-bezier(.2,.75,.25,1)' },
  )
}
