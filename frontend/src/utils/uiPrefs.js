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
  palette: 'classic',
  classic: false, // Klasik görünüm (eski kabuk)
  railCollapsed: null, // sol ray: null = otomatik (< 1500 px daralır), true/false = kullanıcı seçimi
  density: 'normal', // 'compact' | 'normal' | 'comfortable'
  panelWidth: 372,
  panelOpen: true, // seçili satır için yan panel kullan (false = modal)
}

/** İki tema vardır. Kaldırılan "premium" ya da bilinmeyen bir kayıt varsayılan temaya, Klasik'e düşer. */
export const themeOf = (value) => (value === 'modern' ? 'modern' : UI_DEFAULTS.palette)

const keyOf = (userId, name) => `gitsis_ui:${userId || 'anon'}:${name}`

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
    return () => window.removeEventListener(EVENT, on)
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
