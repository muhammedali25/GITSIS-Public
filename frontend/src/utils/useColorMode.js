import { useCallback, useLayoutEffect, useState } from 'react'
import { readPref, watchAppearance, writePref } from './uiPrefs.js'

const KEY = 'gitsis_theme'
function previousMode() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
function validMode(value) {
  return value === 'light' || value === 'dark' ? value : 'system'
}

// gitsis_theme preserves the former browser preference and paints the login page.
// The project provider remounts when the signed-in user changes.
export default function useColorMode(userId, enabled = true) {
  const [mode, update] = useState(() =>
    validMode(userId ? readPref(userId, 'colorMode', previousMode()) : previousMode()),
  )
  const [osDark, setOsDark] = useState(
    () => globalThis.window?.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? true,
  )
  useLayoutEffect(() => {
    if (!enabled) return undefined
    return watchAppearance(userId, 'colorMode', () => {
      const saved = userId ? readPref(userId, 'colorMode', null) : previousMode()
      if (saved != null) update(validMode(saved))
    })
  }, [enabled, userId])
  useLayoutEffect(() => {
    if (!enabled || mode !== 'system' || !window.matchMedia) return undefined
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    // Chrome may defer a media-query event while a tab is in the background.
    // Read the current preference on resume, including back/forward cache restores.
    const sync = () => setOsDark(query.matches)
    // Only relay the OS colour bit. An explicit light/dark choice never subscribes.
    let channel
    if (userId && window.BroadcastChannel) {
      try {
        channel = new window.BroadcastChannel('gitsis:scheme:' + userId)
        channel.onmessage = ({ data }) => {
          if (document.hidden && typeof data === 'boolean') setOsDark(data)
        }
      } catch {
        // Some embedded browsers only allow the local media query.
      }
    }
    const changed = () => {
      sync()
      if (!document.hidden) channel?.postMessage(query.matches)
    }
    sync()
    if (query.addEventListener) query.addEventListener('change', changed)
    else query.addListener?.(changed)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    window.addEventListener('focus', sync)
    return () => {
      channel?.close()
      if (query.removeEventListener) query.removeEventListener('change', changed)
      else query.removeListener?.(changed)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('focus', sync)
    }
  }, [enabled, mode, userId])
  const theme = mode === 'system' ? (osDark ? 'dark' : 'light') : mode
  useLayoutEffect(() => {
    if (!enabled) return
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.head.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme)
  }, [enabled, theme])
  useLayoutEffect(() => {
    if (!enabled) return
    try {
      localStorage.setItem(KEY, mode)
    } catch {
      /* Current tab still works without storage. */
    }
    if (userId && readPref(userId, 'colorMode') !== mode) writePref(userId, 'colorMode', mode)
  }, [mode, userId, enabled])
  const setThemeMode = useCallback((next) => update(validMode(next)), [])
  const toggleTheme = useCallback(() => update(theme === 'dark' ? 'light' : 'dark'), [theme])
  return { theme, themeMode: mode, setThemeMode, toggleTheme }
}
