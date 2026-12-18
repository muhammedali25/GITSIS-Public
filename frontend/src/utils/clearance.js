// Yeni kayıtlarda dört sınıf seçilebilir. Eski kayıtların 5 değeri korunur.
export const MIN_CLEARANCE_LEVEL = 1
export const MAX_CLEARANCE_LEVEL = 5

/** Yeni kayıtlar için dört sınıf. */
export const CLEARANCE_LEVELS = [1, 2, 3, 4]
const KNOWN_LEVELS = [...CLEARANCE_LEVELS, MAX_CLEARANCE_LEVEL]

/** Eski değer 5 ise düzenleme sırasında listede kalır. */
export const clearanceChoices = (current) =>
  Number(current) === MAX_CLEARANCE_LEVEL ? KNOWN_LEVELS : CLEARANCE_LEVELS

export function clearanceLabelKey(level) {
  const n = Number(level)
  if (n === MAX_CLEARANCE_LEVEL) return 'classification.legacy'
  return KNOWN_LEVELS.includes(n) ? `clearance.l${n}` : null
}

export function clearanceDisplay(level, t) {
  const n = Number(level)
  const key = clearanceLabelKey(n)
  if (!key || typeof t !== 'function') return String(n)
  return t(key)
}

export function isValidClearanceLevel(value) {
  const n = Number(value)
  return Number.isInteger(n) && n >= MIN_CLEARANCE_LEVEL && n <= MAX_CLEARANCE_LEVEL
}
