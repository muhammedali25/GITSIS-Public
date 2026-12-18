// Hareket yardımcıları: `prefers-reduced-motion` açıksa animasyon beklenmez.
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Çıkış animasyonunun süresi: hareket kapalıysa 0 (anında). */
export const exitDelay = (ms = 320) => (prefersReducedMotion() ? 0 : ms)

/** Elemanı (kimlik ya da düğüm) bir sınıfla oynatır, süre dolunca çözülür; eleman yoksa hemen. */
export function animateOut(target, cls, ms = 260) {
  const el = typeof target === 'string' ? document.getElementById(target) : target
  if (!el || prefersReducedMotion()) return Promise.resolve()
  el.classList.add(cls)
  return new Promise((resolve) => setTimeout(resolve, ms))
}
