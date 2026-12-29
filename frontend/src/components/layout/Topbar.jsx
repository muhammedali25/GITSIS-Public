import HeadingHelp from '../common/HeadingHelp.jsx'
import { revealTheme } from '../../utils/navigationMotion.js'
// ============================================================================
//  Topbar.jsx  —  Üst bar: başlık, dil, tema, kullanıcı + çıkış.
// ============================================================================
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconSun, IconMoon, IconChevron } from '../common/Icons.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { roleDisplayName } from '../../utils/roles.js'

import { chainPageOf } from '../shell/chainRegistry.js'
import { PAGE_SUB_KEY, TITLE_KEY } from '../shell/pageTitles.js'

export default function Topbar({
  active = 'dashboard',
  titleOverride = null,
  onMenu,
  menuOpen = false,
  onProjects = null,
  projectName = null,
  onNewShell = null,
}) {
  const { theme, toggleTheme } = useApp()
  const { currentUser, logout, isProjectLead, projectAccess } = useAuth()
  const { t, lang, toggleLang } = useLang()
  const entry = chainPageOf(active)
  const key = TITLE_KEY[active]
  const title = titleOverride || t(entry?.labelKey || (key ? `page.${key}.title` : 'app.name'))
  const helpKey = entry ? entry.subKey : PAGE_SUB_KEY[active] || (key && `page.${key}.sub`)
  // Roller PROJE bazlidir: ustte AKTIF projedeki rol gosterilir (yoksa genel rol).
  const roleLabel = projectAccess
    ? roleDisplayName(projectAccess.roleKey, projectAccess.roleName, t)
    : roleDisplayName(null, currentUser?.role, t)

  const { ask, dialog: confirmDialog } = useConfirm()
  const onLogout = async () => {
    const ok = await ask({
      title: t('topbar.logoutTitle'),
      message: t('topbar.logoutConfirm'),
      confirmLabel: t('topbar.logoutAction'),
      tone: 'primary',
    })
    if (ok) logout()
  }
  // Tum cihazlardaki oturumlari sonlandir (POST /auth/logout { allSessions: true }).
  const onLogoutAll = async () => {
    const ok = await ask({
      title: t('topbar.logoutAllTitle'),
      message: t('topbar.logoutAllConfirm'),
      confirmLabel: t('topbar.logoutAllAction'),
    })
    if (ok) logout({ allSessions: true })
  }

  return (
    <header
      data-testid="topbar"
      className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white/80 px-3 py-3.5 backdrop-blur sm:gap-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900/80"
    >
      {/* UI-14: dar ekranda kenar cubugunu acan menu dugmesi (lg ve ustunde gizli). */}
      {onMenu && (
        <button
          type="button"
          onClick={onMenu}
          className="btn-secondary !px-2.5 lg:hidden"
          aria-label={t('topbar.menu')}
          aria-expanded={menuOpen}
          aria-controls="app-sidebar"
          data-testid="topbar-menu"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <line x1="4" y1="6" x2="20" y2="6" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="18" x2="20" y2="18" />
          </svg>
        </button>
      )}
      {onProjects && (
        <button
          type="button"
          onClick={onProjects}
          title={t('topbar.projectsTitle')}
          data-testid="topbar-projects"
          className="btn-secondary max-w-[11rem] !px-2.5 text-xs lg:hidden"
        >
          <IconChevron size={14} className="rotate-180 shrink-0" />
          <span className="truncate">{projectName || t('topbar.projects')}</span>
        </button>
      )}
      <div className="min-w-0 flex-1">
        <HeadingHelp key={active} title={title} help={helpKey ? t(helpKey) : null}>
          <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h1>
        </HeadingHelp>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onNewShell && (
          <button
            type="button"
            onClick={onNewShell}
            data-testid="topbar-new-shell"
            className="btn-secondary hidden !px-2.5 text-xs sm:inline-flex"
          >
            {t('shell.newView')}
          </button>
        )}
        {/* Dil değiştirici (TR / EN) */}
        <button
          onClick={toggleLang}
          className="btn-secondary !px-2.5 text-xs font-bold tabular-nums"
          title={t('lang.label')}
        >
          {lang === 'tr' ? 'TR' : 'EN'} <span className="opacity-40">/</span>{' '}
          <span className="opacity-60">{lang === 'tr' ? 'EN' : 'TR'}</span>
        </button>

        <button
          onClick={(event) => revealTheme(event, toggleTheme)}
          className="btn-secondary !px-2.5"
          title={t('topbar.theme')}
        >
          {theme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
        </button>

        {/* Kullanıcı bilgisi + çıkış */}
        <div className="ml-2 flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-1.5 pr-3 dark:border-slate-700 dark:bg-slate-800">
          <div
            className={`gx-initials flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white ${
              isProjectLead ? 'bg-brand-600' : 'bg-emerald-600'
            }`}
          >
            {currentUser?.initials ?? '??'}
          </div>
          <div className="hidden leading-tight sm:block">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {currentUser?.name} <span className="text-slate-400">—</span>{' '}
              <span
                data-testid="topbar-role"
                title={t('topbar.roleInProject')}
                className={`font-semibold ${isProjectLead ? 'text-brand-500' : 'text-emerald-500'}`}
              >
                {roleLabel}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogoutAll}
          className="btn-ghost hidden !px-2 text-xs sm:inline-flex"
          title={t('topbar.logoutAll')}
          aria-label={t('topbar.logoutAll')}
          data-testid="topbar-logout-all"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="13" height="10" rx="1.5" />
            <path d="M6 18h5" />
            <path d="M18 8h3v10h-3z" />
            <line x1="21" y1="3" x2="3" y2="21" />
          </svg>
        </button>
        <button onClick={onLogout} className="btn-ghost !px-2.5" title={t('topbar.logout')}>
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      </div>
      {confirmDialog}
    </header>
  )
}
