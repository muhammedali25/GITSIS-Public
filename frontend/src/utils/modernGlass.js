export const DEFAULT_MODERN_GLASS = { refraction: 50, blur: 50, sharpness: 60, transparency: 60 }

export function normalizeGlass(saved) {
  const valid = (value, fallback) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
      ? value
      : fallback
  const values = saved && typeof saved === 'object' ? saved : {}
  return {
    refraction: valid(values.refraction, DEFAULT_MODERN_GLASS.refraction),
    blur: valid(values.blur, DEFAULT_MODERN_GLASS.blur),
    sharpness: valid(values.sharpness, DEFAULT_MODERN_GLASS.sharpness),
    transparency: valid(values.transparency, DEFAULT_MODERN_GLASS.transparency),
  }
}

// Each material keeps its original radius at the midpoint.
export function glassBlur(percent, original, maximum) {
  const radius =
    percent <= 50
      ? (original * percent) / 50
      : original + ((maximum - original) * (percent - 50)) / 50
  return Math.round(radius * 1000) / 1000
}

export const OPAQUE_GLASS_QUERY =
  '(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)'

export function supportsRefraction() {
  return (
    typeof CSS !== 'undefined' &&
    /Chrom(?:e|ium)\//.test(navigator.userAgent) &&
    CSS.supports?.('backdrop-filter', 'url(#lens)') &&
    'IntersectionObserver' in window &&
    'ResizeObserver' in window
  )
}

export const PATTERNS = [
  ['ufuk', 'Ufuk', 'Horizon'],
  ['ipek', 'İpek', 'Silk'],
  ['kutup', 'Kutup', 'Polar'],
  ['yorunge', 'Yörünge', 'Orbit'],
  ['kanyon', 'Kanyon', 'Canyon'],
  ['tepeler', 'İlk desen', 'Original'],
  ['sis', 'Sis', 'Mist'],
  ['kesit', 'Kesit', 'Section'],
]
export const patternOf = (key) => (PATTERNS.some(([value]) => value === key) ? key : 'ufuk')

export function glassProperties(
  blur,
  sharpness = DEFAULT_MODERN_GLASS.sharpness,
  transparency = DEFAULT_MODERN_GLASS.transparency,
  refraction = DEFAULT_MODERN_GLASS.refraction,
) {
  // Unblurred popup backgrounds need stronger contrast than the wallpaper.
  const clear = transparency / 100
  const opacity = (factor) =>
    String(Number((1 - clear * factor * (0.26 + 0.74 * Math.min(1, blur / 35))).toFixed(4)))
  return {
    '--gx-card-blur': glassBlur(blur, 1.65, 10) + 'px',
    '--gx-pane-blur': glassBlur(blur, 5, 12) + 'px',
    '--gx-refraction': String(refraction / 100),
    '--gx-transparency': String(clear),
    '--gx-clarity': String(0.26 + 0.74 * Math.min(1, blur / 35)),
    '--gx-rail-blur': glassBlur(blur, 3.6, 12) + 'px',
    '--gx-popup-blur': glassBlur(blur, 14, 24) + 'px',
    '--gx-popup-light': opacity(0.46),
    '--gx-popup-dark': opacity(0.51),
    '--gx-peek-light': opacity(0.46),
    '--gx-peek-dark': opacity(0.51),
    '--gx-tint-light': String(1 - clear * 0.81),
    '--gx-tint-dark': String(1 - clear * 0.94),
    '--gx-edge': String(sharpness / 100),
  }
}
