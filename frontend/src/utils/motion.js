import { motionDuration } from './motionTempo.js'
// Hareket yardımcıları: `prefers-reduced-motion` açıksa animasyon beklenmez.
const preference = 'gitsis_reduce_motion'
export const motionEvent = 'gx:motion-preference'
export const motionLimited = () =>
  typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced'
export const prefersReducedMotion = () =>
  motionLimited() ||
  (typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches))

function applyPreference(reduce) {
  if (reduce) document.documentElement.dataset.motion = 'reduced'
  else delete document.documentElement.dataset.motion
  window.dispatchEvent(new Event(motionEvent))
}

export function initMotion() {
  try {
    applyPreference(localStorage.getItem(preference) === '1')
  } catch {
    // Storage can be unavailable in an embedded session.
  }
  const sync = (event) => {
    if (event.key === preference || event.key === null) applyPreference(event.newValue === '1')
  }
  window.addEventListener('storage', sync)
  return () => window.removeEventListener('storage', sync)
}

export function toggleMotionLimit() {
  applyPreference(!motionLimited())
  try {
    localStorage.setItem(preference, motionLimited() ? '1' : '0')
  } catch {
    // The current tab still respects the preference.
  }
}

export function subscribeMotion(callback) {
  window.addEventListener(motionEvent, callback)
  return () => window.removeEventListener(motionEvent, callback)
}

/** Çıkış animasyonunun süresi: hareket kapalıysa 0 (anında). */
export const exitDelay = (ms = 320) => (prefersReducedMotion() ? 0 : motionDuration(ms))

/** Elemanı (kimlik ya da düğüm) bir sınıfla oynatır, süre dolunca çözülür; eleman yoksa hemen. */
export function animateOut(target, cls, ms = 260) {
  const el = typeof target === 'string' ? document.getElementById(target) : target
  if (!el || prefersReducedMotion()) return Promise.resolve()
  el.classList.add(cls)
  return new Promise((resolve) => setTimeout(resolve, motionDuration(ms)))
}
