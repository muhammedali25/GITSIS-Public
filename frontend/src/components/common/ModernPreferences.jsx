import { useLayoutEffect } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { readPref, writePref, useUiPref, themeOf } from '../../utils/uiPrefs.js'
import { normalizeGlass, glassProperties, patternOf } from '../../utils/modernGlass.js'

// Only these appearance fields are mirrored for the pre-login first paint.
// Moving a slider must never cause the workspace or data tables to re-render.
function Settings({ userId }) {
  const pattern = patternOf(useUiPref('modernPattern')[0])
  const { blur, refraction, sharpness, transparency } = normalizeGlass(useUiPref('modernGlass')[0])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.pattern = pattern
    // The default radio is already checked, so selecting it won't fire onChange.
    if (userId && readPref(userId, 'modernPattern') !== pattern)
      writePref(userId, 'modernPattern', pattern)
    if (userId && readPref(null, 'modernPattern') !== pattern)
      writePref(null, 'modernPattern', pattern)
    return () => {
      delete root.dataset.pattern
    }
  }, [userId, pattern])
  useLayoutEffect(() => {
    const root = document.documentElement
    const properties = glassProperties(blur, sharpness, transparency, refraction)
    root.dataset.sharpness = String(sharpness)
    root.dataset.refraction = String(refraction)
    root.dataset.blur = String(blur)
    for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value)
    if (userId) writePref(null, 'modernGlass', { refraction, blur, sharpness, transparency })
    return () => {
      delete root.dataset.refraction
      delete root.dataset.sharpness
      delete root.dataset.blur
      for (const key of Object.keys(properties)) root.style.removeProperty(key)
    }
  }, [userId, blur, refraction, sharpness, transparency])
  return null
}

function AccountAppearance({ userId }) {
  const palette = themeOf(useUiPref('palette')[0])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.palette = palette
    if (userId && readPref(null, 'palette') !== palette) writePref(null, 'palette', palette)
    return () => {
      delete root.dataset.palette
    }
  }, [palette, userId])
  // Animasyon hızı iki temada da geçerlidir; girişten önceki ilk çizim için kopyası tutulur.
  const speed = useUiPref('motionSpeed')[0]
  useLayoutEffect(() => {
    window.OrtakHiz?.yaz(speed / 100)
    if (userId && readPref(null, 'motionSpeed') !== speed) writePref(null, 'motionSpeed', speed)
  }, [speed, userId])
  return palette === 'modern' ? <Settings userId={userId} /> : null
}

export default function ModernPreferences() {
  const { currentUser } = useAuth()
  return <AccountAppearance key={currentUser?.id ?? 'anon'} userId={currentUser?.id} />
}
