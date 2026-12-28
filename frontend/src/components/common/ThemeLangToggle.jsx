// ============================================================================
//  ThemeLangToggle.jsx — Tema (açık/koyu) ve dil (TR/EN) düğmeleri; uygulamanın üst çubuğundaki
//  ikiliyle aynı görünüş. Yönetim konsolunda <AppProvider> yoktur: `useThemeToggle` orada temayı
//  <html> ve localStorage üzerinden değiştirir (üst çubukla aynı anahtar).
// ============================================================================
import { useState } from 'react'
import { revealTheme } from '../../utils/navigationMotion.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import { IconButton, Tooltip } from '../ui/index.js'
import { IconSun, IconMoon } from './Icons.jsx'

function readTheme() {
  try {
    return localStorage.getItem('gitsis_theme') || 'dark'
  } catch {
    return 'dark'
  }
}

export function useThemeToggle() {
  const app = useAppOptional()
  const [localTheme, setLocalTheme] = useState(readTheme)
  const toggle = () => {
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
  return {
    theme: app ? app.theme : localTheme,
    switchTheme: (event) => revealTheme(event, toggle),
  }
}

export default function ThemeLangToggle({ theme, onTheme }) {
  const { t, lang, toggleLang } = useLang()
  return (
    <>
      <IconButton label={t('topbar.theme')} onClick={onTheme} data-testid="toggle-theme">
        {theme === 'dark' ? <IconSun size={17} /> : <IconMoon size={17} />}
      </IconButton>
      <Tooltip label={t('lang.label')}>
        <button
          type="button"
          onClick={toggleLang}
          aria-label={t('lang.label')}
          data-testid="toggle-lang"
          className="ui-focus h-8 shrink-0 rounded-md px-2 text-xs font-bold tabular-nums text-ui-text-2 hover:bg-ui-surface-3"
        >
          {lang === 'tr' ? 'TR' : 'EN'}
        </button>
      </Tooltip>
    </>
  )
}
