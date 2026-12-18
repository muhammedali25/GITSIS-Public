// ============================================================================
//  qualityEvents.js — Muafiyet verildiğinde ya da geri alındığında açık bulguyu gösteren
//  yüzeylere haber verir (ör. onay öncesi uyarı). Veri taşımaz; dinleyen yeniden okur.
// ============================================================================
const listeners = new Set()

/** Dinleyici ekler; dönen işlev aboneliği kaldırır. */
export function onWaiversChanged(listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyWaiversChanged() {
  for (const listener of listeners) listener()
}
