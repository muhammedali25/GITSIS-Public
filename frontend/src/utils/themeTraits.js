// ============================================================================
//  themeTraits.js — Temanın DAVRANIŞ farkları tek yerde durur. Renk ve ölçü farkı
//  CSS değişkeniyle çözülür (DESIGN_SYSTEM.md, bölüm 16); yalnız düzeni değiştiren
//  ortak bileşenler (Toolbar, ShellTopbar, ToastHost, utils/glassMotion.js) buradan okur. Sayfalarda
//  tema koşulu yazılmaz.
//    maxActions     : araç çubuğunda görünen en çok düğme; fazlası üç noktaya girer
//    settingsInMenu : tema ve dil düğmesi üst çubukta değil kullanıcı menüsünde
//    glass          : kabuk yüzer, içerik altından kayar, seçim ve katmanlar yaylı hareket eder
//    modesInBar     : dokümanda Yaz / Tablo / Geçmiş telefonda da çubukta kalır
//    keepErrors     : hata bildirimi kullanıcı kapatana dek kalır
// ============================================================================
import { useSyncExternalStore } from 'react'

const NONE = Object.freeze({
  maxActions: Infinity,
  settingsInMenu: false,
  glass: false,
  glyphs: false,
  modesInBar: false,
  keepErrors: false,
})
const TRAITS = {
  modern: Object.freeze({
    maxActions: 3,
    settingsInMenu: true,
    glass: true,
    glyphs: true,
    modesInBar: true,
    keepErrors: true,
  }),
}

export function themeTraits() {
  if (typeof document === 'undefined') return NONE
  return TRAITS[document.documentElement.dataset.palette] || NONE
}

const listeners = new Set()
let observer = null
function subscribe(listener) {
  listeners.add(listener)
  if (!observer && typeof MutationObserver === 'function') {
    observer = new MutationObserver(() => listeners.forEach((run) => run()))
    observer.observe(document.documentElement, { attributeFilter: ['data-palette'] })
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      observer?.disconnect()
      observer = null
    }
  }
}

export const useThemeTraits = () => useSyncExternalStore(subscribe, themeTraits, () => NONE)
