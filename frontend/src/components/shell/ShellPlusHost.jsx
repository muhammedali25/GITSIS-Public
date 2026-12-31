// ============================================================================
//  ShellPlusHost.jsx — Uygulama genelinde bir kez bağlanan küçük "arka plan" bileşenleri (50 madde):
//   * FontScaleApplier (29): kullanıcının yazı boyutu tercihini kök öğeye uygular.
//   * LanguageSync (30): kullanıcı dilini sunucudan okur / değişince sunucuya yazar.
//   * SessionWatch (27): oturum süresi uyarısı.
//  Dil eşitlemesi oturuma aittir. Proje adresi çözülürken kabuk yeniden kurulabilir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { hasAccessToken } from '../../services/sessionStore.js'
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
  const user = auth?.currentUser
  if (!user?.id || !hasAccessToken()) return null
  return (
    <SessionLanguage
      key={JSON.stringify([user.id, auth.loginEpoch])}
      user={user}
      readSessionDetails={auth.readSessionDetails}
    />
  )
}

function SessionLanguage({ user, readSessionDetails }) {
  const { lang, setLang } = useLang()
  // Giriş veya ilk yenileme yanıtı bu oturumun başlangıç değeridir.
  // Sonraki kabuk ve yetki güncellemeleri yerel seçimi geri almamalı.
  const [initial] = useState(() => ({ id: user.id, saved: user.language, lang }))
  useEffect(() => {
    let active = true
    let changed = false
    const save = (value) => saveLanguage(value, initial.id).catch(() => {})
    const onChange = (event) => {
      const next = event.detail?.lang
      if (next !== 'tr' && next !== 'en') return
      changed = true
      save(next)
    }
    window.addEventListener('gitsis:lang-changed', onChange)

    const sync = async () => {
      let saved = initial.saved
      if (saved === undefined) {
        const details = await readSessionDetails()
        if (details?.user?.id !== initial.id) return
        saved = details.user.language
      }
      if (!active || changed) return
      if (saved === 'tr' || saved === 'en') {
        if (saved !== initial.lang) setLang(saved, { remote: true })
      } else if (saved === null) {
        save(initial.lang)
      }
    }
    // StrictMode'un geçici bağlaması ikinci bir yazma başlatmasın.
    queueMicrotask(() => {
      if (active && !changed) void sync()
    })
    return () => {
      active = false
      window.removeEventListener('gitsis:lang-changed', onChange)
    }
  }, [initial, readSessionDetails, setLang])
  return null
}

export default function ShellPlusHost() {
  return (
    <>
      <FontScaleApplier />
      <SessionWatch />
    </>
  )
}
