// ============================================================================
//  uiPrefs.js — Kullanıcı başına arayüz tercihleri (tarayıcıda saklanır):
//  klasik görünüm, ray daraltma, tablo yoğunluğu, yan panel genişliği/açıklığı,
//  son açılan kayıtlar. Yalnız KOLAYLIKTIR (05 §4: kayıtlı görünümler sunucuda
//  kalır); depo erişilemezse varsayılanlarla çalışır.
//  Anahtar: gitsis_ui:<kullanıcıId>:<ad> (APP_STORAGE_PREFIX = 'gitsis_' sayesinde
//  ?reset ile silinir). Değişiklik aynı sekmedeki tüm kullanıcılara olayla iletilir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'

const EVENT = 'gitsis:ui-pref'

export const UI_DEFAULTS = {
  palette: 'modern',
  classic: false, // Klasik görünüm (eski kabuk)
  railCollapsed: null, // sol ray: null = otomatik (< 1280 px daralır), true/false = kullanıcı seçimi
  density: 'normal', // 'compact' | 'normal' | 'comfortable'
  panelWidth: 372,
  panelOpen: true, // seçili satır için yan panel kullan (false = modal)
  motionSpeed: 100, // animasyon hızı, yüzde (50–200)
}

/** İlk açılış Modern. Kaldırılan Eksen ('axis') Modern açılır, diğer eski paletler Klasik. */
export const themeOf = (value) => {
  if (value == null || value === 'axis') return UI_DEFAULTS.palette
  return value === 'modern' ? value : 'classic'
}

const keyOf = (userId, name) => `gitsis_ui:${userId || 'anon'}:${name}`

// Only visual choices follow other tabs. Page, selection and editor state stay local.
const SHARED_APPEARANCE = new Set([
  'palette',
  'modernPattern',
  'modernGlass',
  'colorMode',
  'motionSpeed',
])
export function watchAppearance(userId, name, refresh) {
  if (!SHARED_APPEARANCE.has(name)) return undefined
  const key = keyOf(userId, name)
  const changed = (event) => {
    if (event.key === key || (name === 'colorMode' && !userId && event.key === 'gitsis_theme'))
      refresh()
  }
  const resume = () => {
    if (!document.hidden) refresh()
  }
  window.addEventListener('storage', changed)
  window.addEventListener('pageshow', resume)
  document.addEventListener('visibilitychange', resume)
  return () => {
    window.removeEventListener('storage', changed)
    window.removeEventListener('pageshow', resume)
    document.removeEventListener('visibilitychange', resume)
  }
}

export function readPref(userId, name, fallback = UI_DEFAULTS[name]) {
  try {
    const raw = localStorage.getItem(keyOf(userId, name))
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writePref(userId, name, value) {
  try {
    localStorage.setItem(keyOf(userId, name), JSON.stringify(value))
  } catch {
    /* depo yok: oturum boyunca bellekte kalır (olay yine yayılır) */
  }
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { userId, name, value } }))
}

/** [değer, ayarla] — aynı tercihi okuyan tüm bileşenler eşzamanlı güncellenir. */
export function useUiPref(name, fallback = UI_DEFAULTS[name]) {
  const { currentUser } = useAuth()
  const userId = currentUser?.id ?? null
  const [value, setValue] = useState(() => readPref(userId, name, fallback))
  useEffect(() => {
    setValue(readPref(userId, name, fallback))
    const on = (e) => {
      if (e.detail?.name === name && (e.detail.userId ?? null) === userId) setValue(e.detail.value)
    }
    window.addEventListener(EVENT, on)
    const stop = watchAppearance(userId, name, () => {
      // Preserve the in-memory choice if storage is blocked.
      const saved = readPref(userId, name, null)
      if (saved != null) setValue(saved)
    })
    return () => {
      window.removeEventListener(EVENT, on)
      stop?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, name])
  const set = useCallback(
    (next) => {
      setValue(next)
      writePref(userId, name, next)
    },
    [userId, name],
  )
  return [value, set]
}

/** Son açılan kayıtlar (proje başına, en yeni önce, en çok 8). */
export function readRecent(userId, projectId) {
  const v = readPref(userId, `recent:${projectId}`, [])
  return Array.isArray(v) ? v : []
}
export function pushRecent(userId, projectId, entry) {
  const list = readRecent(userId, projectId).filter((e) => e.id !== entry.id)
  list.unshift(entry)
  writePref(userId, `recent:${projectId}`, list.slice(0, 8))
}
