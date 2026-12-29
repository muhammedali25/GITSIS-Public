// ============================================================================
//  ThemeLangToggle.jsx — Tema (açık/koyu) ve dil (TR/EN) düğmeleri; uygulamanın üst çubuğundaki
//  ikiliyle aynı görünüş. Yönetim konsolunda <AppProvider> yoktur: `useThemeToggle` orada temayı
//  <html> ve localStorage üzerinden değiştirir (üst çubukla aynı anahtar).
// ============================================================================
import useColorMode from '../../utils/useColorMode.js'
import { revealTheme } from '../../utils/navigationMotion.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import { IconButton, Tooltip } from '../ui/index.js'
import { IconSun, IconMoon } from './Icons.jsx'

export function useThemeToggle() {
  const app = useAppOptional()
  const local = useColorMode(null, !app)
  const { theme, themeMode, setThemeMode, toggleTheme } = app || local
  return {
    theme,
    themeMode,
    setThemeMode,
    switchTheme: (event) => revealTheme(event, toggleTheme),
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
