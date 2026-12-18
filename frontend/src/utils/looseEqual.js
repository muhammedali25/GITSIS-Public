// Bellekleme karsilastirmasi (React.memo): islevler esit sayilir (kararli sarmalayicilar), duz
// nesne/dizi DEGERE gore (en fazla 4 seviye), digerleri kimlige gore karsilastirilir.
export function looseEqual(a, b, depth = 0) {
  if (Object.is(a, b)) return true
  if (typeof a === 'function' && typeof b === 'function') return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || depth > 3) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) if (!looseEqual(a[i], b[i], depth + 1)) return false
    return true
  }
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) if (!looseEqual(a[k], b[k], depth + 1)) return false
  return true
}
