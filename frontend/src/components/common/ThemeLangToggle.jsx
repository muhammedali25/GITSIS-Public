// ============================================================================
//  ThemeLangToggle.jsx — Dil (TR/EN) ve tema (acik/koyu) dugmeleri. Admin
//  konsolunda da kullanilir (UI-06); <AppProvider> yoksa temayi dogrudan
//  <html> + localStorage uzerinden degistirir (Topbar ile ayni anahtar).
// ============================================================================
import { useState } from 'react'
import { revealTheme } from '../../utils/navigationMotion.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import { IconSun, IconMoon } from './Icons.jsx'

function readTheme() {
  try {
    return localStorage.getItem('gitsis_theme') || 'dark'
  } catch {
    return 'dark'
  }
}

export default function ThemeLangToggle() {
  const { t, lang, toggleLang } = useLang()
  const app = useAppOptional()
  const [localTheme, setLocalTheme] = useState(readTheme)
  const theme = app ? app.theme : localTheme
  const toggleTheme = () => {
    if (app) return app.toggleTheme()
    const next = localTheme === 'dark' ? 'light' : 'dark'
    document.documentElement.classList.toggle('dark', next === 'dark')
    try {
      localStorage.setItem('gitsis_theme', next)
    } catch {
      /* yoksay */
    }
    setLocalTheme(next)
  }
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={toggleLang}
        className="btn-secondary !px-2.5 text-xs font-bold tabular-nums"
        title={t('lang.label')}
        aria-label={t('lang.label')}
        data-testid="toggle-lang"
      >
        {lang === 'tr' ? 'TR' : 'EN'} <span className="opacity-40">/</span>{' '}
        <span className="opacity-60">{lang === 'tr' ? 'EN' : 'TR'}</span>
      </button>
      <button
        type="button"
        onClick={(event) => revealTheme(event, toggleTheme)}
        className="btn-secondary !px-2.5"
        title={t('topbar.theme')}
        aria-label={t('topbar.theme')}
        data-testid="toggle-theme"
      >
        {theme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
      </button>
    </div>
  )
}
