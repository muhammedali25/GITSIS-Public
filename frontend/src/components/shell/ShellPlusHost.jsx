// ============================================================================
//  ShellPlusHost.jsx — Uygulama genelinde bir kez bağlanan küçük "arka plan" bileşenleri (50 madde):
//   * FontScaleApplier (29): kullanıcının yazı boyutu tercihini kök öğeye uygular.
//   * LanguageSync (30): kullanıcı dilini sunucudan okur / değişince sunucuya yazar.
//   * SessionWatch (27): oturum süresi uyarısı.
//  Görünür bir şey çizmez (SessionWatch yalnız gerektiğinde pencere açar). App.jsx'te
//  <UnsavedLeaveHost /> yanına konur.
// ============================================================================
import { useEffect } from 'react'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getMe } from '../../services/authService.js'
import { saveLanguage } from '../../services/shellPlusService.js'
import { applyFontScale, useFontScale } from '../../utils/fontScale.js'
import '../../styles/shell-plus.css'
import SessionWatch from './SessionWatch.jsx'

function FontScaleApplier() {
  const [scale] = useFontScale()
  useEffect(() => {
    applyFontScale(scale)
  }, [scale])
  return null
}

export function LanguageSync() {
  const auth = useAuthOptional()
  const { lang, setLang } = useLang()
  const userId = auth?.currentUser?.id ?? null

  // Giriş / kullanıcı değişimi: sunucudaki dil esastır; yoksa yerel seçim sunucuya yazılır.
  useEffect(() => {
    if (!userId) return undefined
    let alive = true
    getMe()
      .then((res) => {
        if (!alive) return
        const saved = res?.user?.language
        if (saved === 'tr' || saved === 'en') {
          if (saved !== lang) setLang(saved, { remote: true })
        } else {
          saveLanguage(lang).catch(() => {})
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // Yalnız kullanıcı değişince; `lang` burada yalnız ilk değerdir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  // Kullanıcı dil değiştirince sunucuya yaz (oturum yoksa yalnız localStorage).
  useEffect(() => {
    if (!userId) return undefined
    const on = (e) => {
      const next = e.detail?.lang
      if (next === 'tr' || next === 'en') saveLanguage(next).catch(() => {})
    }
    window.addEventListener('gitsis:lang-changed', on)
    return () => window.removeEventListener('gitsis:lang-changed', on)
  }, [userId])
  return null
}

export default function ShellPlusHost() {
  return (
    <>
      <FontScaleApplier />
      <LanguageSync />
      <SessionWatch />
    </>
  )
}
