// ============================================================================
//  fontScale.js — Yazı boyutu ölçeği (madde 29). Kök yazı boyutu yüzdesi olarak uygulanır; rem
//  tabanlı arayüz birlikte ölçeklenir. "Küçük" bile 12 px'in altına inmez: styles/shell-plus.css
//  küçük yazıları `max(12px, …)` ile tutar. Tercih kullanıcı başınadır (utils/uiPrefs.js).
// ============================================================================
import { useUiPref } from './uiPrefs.js'

export const FONT_SCALES = [
  { key: 'small', scale: 0.9375 },
  { key: 'normal', scale: 1 },
  { key: 'large', scale: 1.125 },
  { key: 'xlarge', scale: 1.25 },
]
export const DEFAULT_FONT_SCALE = 'normal'
export const fontScaleOf = (key) => FONT_SCALES.find((f) => f.key === key)?.scale ?? 1

/** Kök öğeye uygular: "normal" hiçbir şey eklemez (bugünkü görünüm aynen kalır). */
export function applyFontScale(key, root = document.documentElement) {
  const found = FONT_SCALES.find((f) => f.key === key)
  if (!found || found.key === DEFAULT_FONT_SCALE) {
    root.removeAttribute('data-fs')
    root.style.removeProperty('--gx-fs-scale')
    return
  }
  root.setAttribute('data-fs', found.key)
  root.style.setProperty('--gx-fs-scale', String(found.scale))
}

export const useFontScale = () => useUiPref('fontScale', DEFAULT_FONT_SCALE)
