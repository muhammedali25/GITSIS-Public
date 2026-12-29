// ============================================================================
//  ShellTopbar.jsx — Yeni kabuğun üst çubuğu (48 px, 05 §2.1):
//  logo + ürün adı · proje değiştirici (rolümle) · konum izi · arama/komut
//  paleti (Ctrl K) · Yeni · bildirimler · tema · dil · kullanıcı menüsü.
//  Telefonda (640 px altı) tek satır kalsın diye tema ve dil kullanıcı menüsündedir.
// ============================================================================
import { TOOL_ICONS } from '../common/actionIcons.js'
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { motionLimited, subscribeMotion, toggleMotionLimit } from '../../utils/motion.js'
import { arriveAtHeading, revealTheme } from '../../utils/navigationMotion.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import BrandName from '../common/BrandName.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { roleDisplayName } from '../../utils/roles.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import Logo from '../common/Logo.jsx'
import {
  IconBell,
  IconChevron,
  IconLogout,
  IconMenu,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSun,
  IconUser,
} from '../common/Icons.jsx'
import { IconDevices, IconPalette, IconBook } from '../common/glyphs.jsx'
import { IconButton, Menu, Tooltip, useMediaQuery } from '../ui/index.js'
import { ModernBarTools, ProjectReading } from './ModernBarTools.jsx'
import { buildCreateActions } from './createActions.js'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')
export const PALETTE_KEY_LABEL = isMac ? '⌘K' : 'Ctrl K'

function Breadcrumbs({ crumbs, routeKey, pageLabel, scope }) {
  const { t } = useLang()
  const root = useRef(null)
  const previous = useRef(null)
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { scope, routeKey, pageLabel }
    if (!last || last.scope !== scope || last.routeKey === routeKey) return
    return arriveAtHeading(
      root.current?.querySelector('[aria-current="page"]'),
      last.pageLabel !== pageLabel ? last.pageLabel : null,
    )
  }, [scope, routeKey, pageLabel])
  return (
    <nav
      ref={root}
      aria-label={t('shell.breadcrumb')}
      // İç boşluk (dış boşlukla dengeli): kırpma, kırıntıların odak halkasını kesmesin.
      className="-m-1 min-w-0 flex-1 overflow-hidden p-1"
      data-testid="breadcrumbs"
    >
      <ol className="flex min-w-0 items-center gap-1 text-[13px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          // Çalışma alanı ve kodlar kırpılmaz; yer darsa yalnız uzun adlar küçülür.
          const rigid = i === 0 || c.mono
          return (
            <li
              key={`${i}:${c.label}`}
              className={`flex items-center gap-1 ${rigid ? 'shrink-0' : 'min-w-0 shrink'}`}
            >
              {i > 0 && <IconChevron size={12} className="shrink-0 text-ui-text-3" />}
              {c.onClick && !last ? (
                <button
                  type="button"
                  onClick={c.onClick}
                  title={c.title || c.label}
                  className="ui-focus truncate rounded px-1 text-ui-text-2 hover:text-ui-text hover:underline"
                >
                  {c.label}
                </button>
              ) : (
                <span
                  title={c.title || c.label}
                  aria-current={last ? 'page' : undefined}
                  className={`truncate px-1 ${last ? 'font-semibold text-ui-text' : 'text-ui-text-2'} ${c.mono ? 'font-mono text-xs' : ''}`}
                >
                  {c.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export default function ShellTopbar({
  brandHandlers,
  displayMode,
  toggleDisplay,
  crumbs,
  routeKey,
  pageLabel,
  onNavigate,
  onMenu,
  menuOpen,
  connection,
  onPalette,
  onHelp,
  features,
}) {
  const { theme, toggleTheme, loadError, loading, lastProjectReadAt } = useApp()
  const reduced = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  const switchTheme = (event) => revealTheme(event, toggleTheme)
  const { currentUser, logout, can, isProjectLead, projectAccess } = useAuth()
  const { projects, activeProject, openProject, closeProject } = useProject()
  const { t, lang, toggleLang } = useLang()
  const { ask, dialog } = useConfirm()
  const phone = useMediaQuery('(max-width: 639px)')
  const { settingsInMenu, glass } = useThemeTraits()
  const slim = useMediaQuery('(max-width: 759px)')
  const inMenu = phone || settingsInMenu
  const quick = glass && !slim
  const appearance = () => onNavigate('account', 'section=appearance')
  const roleLabel = projectAccess
    ? roleDisplayName(projectAccess.roleKey, projectAccess.roleName, t)
    : roleDisplayName(null, currentUser?.role, t)

  const createItems = useMemo(
    () => buildCreateActions({ can, t, features, isProjectLead }),
    [can, t, features, isProjectLead],
  )

  const newItems = createItems.map((a, i) => ({
    key: a.id,
    label: a.label,
    separatorBefore: i > 0 && createItems[i - 1].group !== a.group,
    onSelect: () => onNavigate(a.page, a.search),
  }))

  const projectItems = [
    ...(projects || []).slice(0, 8).map((p) => ({
      key: p.id,
      label: p.id === activeProject?.id ? `✓ ${p.name}` : p.name,
      onSelect: p.id === activeProject?.id ? undefined : () => openProject(p.id),
    })),
    {
      key: '__all',
      label: t('shell.allProjects'),
      separatorBefore: true,
      onSelect: closeProject,
    },
  ]

  const onLogout = async () => {
    const ok = await ask({
      title: t('topbar.logoutTitle'),
      message: t('topbar.logoutConfirm'),
      confirmLabel: t('topbar.logoutAction'),
      tone: 'primary',
    })
    if (ok) logout()
  }
  const onLogoutAll = async () => {
    const ok = await ask({
      title: t('topbar.logoutAllTitle'),
      message: t('topbar.logoutAllConfirm'),
      confirmLabel: t('topbar.logoutAllAction'),
    })
    if (ok) logout({ allSessions: true })
  }

  const userItems = [
    {
      key: 'account',
      label: t('account.nav'),
      icon: <IconUser size={14} />,
      onSelect: () => onNavigate('account', 'section=profile'),
    },
    {
      key: 'notifications',
      label: t('review.nav.notifications'),
      icon: <IconBell size={14} />,
      onSelect: () => onNavigate('notifications'),
    },
    // "Yardım" (madde 28): yan sayfa; klavye kısayolları oradan ve `?` tuşundan açılır.
    {
      key: 'help',
      label: t('help.menu'),
      icon: <TOOL_ICONS.help size={14} />,
      onSelect: onHelp,
    },
    {
      key: 'motion',
      label:
        lang === 'en'
          ? reduced
            ? 'Use System Motion'
            : 'Reduce Motion'
          : reduced
            ? 'Sistem hareket ayarını kullan'
            : 'Hareketi azalt',
      icon: (
        <svg
          width="14"
          height="14"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          data-move="draw right:1"
          aria-hidden="true"
        >
          <path d="M2 6h5M4 10h2M2 14h5" />
          <circle cx="13" cy="10" r="5" />
        </svg>
      ),
      onSelect: toggleMotionLimit,
    },
    ...(glass && !quick
      ? [
          ...(displayMode
            ? [
                {
                  key: 'exit-mode',
                  label:
                    displayMode === 'focus'
                      ? lang === 'en'
                        ? 'Exit focus'
                        : 'Odaktan çık'
                      : lang === 'en'
                        ? 'Exit presentation'
                        : 'Sunumdan çık',
                  icon: <IconDevices size={14} />,
                  onSelect: () => toggleDisplay(displayMode),
                },
              ]
            : []),
          {
            key: 'appearance',
            label: t('account.appearance.title'),
            icon: <IconPalette size={14} />,
            onSelect: appearance,
          },
          {
            key: 'glossary',
            label: t('nav.glossary'),
            icon: <IconBook size={14} />,
            onSelect: () => onNavigate('glossary'),
          },
        ]
      : []),
    ...(inMenu
      ? [
          ...(!quick
            ? [
                {
                  key: 'theme',
                  label: t('topbar.theme'),
                  icon: theme === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />,
                  separatorBefore: true,
                  onSelect: switchTheme,
                },
              ]
            : []),
          {
            key: 'lang',
            label: `${t('lang.label')}: ${lang === 'tr' ? 'TR' : 'EN'}`,
            icon: <TOOL_ICONS.language size={14} />,
            onSelect: toggleLang,
          },
        ]
      : []),
    {
      key: 'all',
      label: t('topbar.logoutAll'),
      icon: <IconDevices size={14} />,
      separatorBefore: true,
      onSelect: onLogoutAll,
    },
    { key: 'out', label: t('topbar.logout'), icon: <IconLogout size={14} />, onSelect: onLogout },
  ]

  return (
    <header
      data-testid="shell-topbar"
      className="gx-topbar z-20 flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-ui-line bg-ui-surface px-2 py-1 sm:h-12 sm:flex-nowrap sm:px-3 sm:py-0"
    >
      <IconButton
        label={t('topbar.menu')}
        onClick={onMenu}
        aria-expanded={menuOpen}
        aria-controls="app-sidebar"
        data-testid="topbar-menu"
        className="lg:hidden"
      >
        <IconMenu size={18} />
      </IconButton>

      {!glass && (
        <div className="gx-bar-brand flex shrink-0 items-center gap-2 pr-1 max-sm:hidden">
          <Logo size={28} className="shrink-0" />
          <BrandName
            className="hidden xl:inline-flex"
            nameClassName="text-[13px] font-extrabold tracking-tight text-ui-text"
          />
        </div>
      )}

      <Menu
        label={t('shell.switchProject')}
        align="start"
        tooltip={false}
        items={projectItems}
        triggerClassName={
          (glass ? 'gx-bar-brand gx-brand-project ' : '') +
          'gx-project-switch ui-focus inline-flex h-9 w-28 shrink-0 sm:w-44 items-center justify-between gap-1.5 rounded-md border border-ui-field/60 bg-ui-surface-2 px-2 text-left hover:bg-ui-surface-3'
        }
        buttonProps={{
          'data-testid': 'project-switcher',
          ...brandHandlers,
          ...(glass && {
            'aria-label': [t('shell.switchProject'), activeProject?.name, roleLabel]
              .filter(Boolean)
              .join(' · '),
          }),
        }}
        trigger={
          <>
            {glass && (
              <span className="gx-brand-seal">
                <Logo size={28} className="gx-brand-mark shrink-0" />
                <i
                  aria-hidden="true"
                  data-state={
                    connection === 'down' || loadError
                      ? 'error'
                      : loading || !lastProjectReadAt || connection !== 'ok'
                        ? 'wait'
                        : 'ready'
                  }
                />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span
                className="truncate text-[13px] font-semibold text-ui-text"
                title={activeProject?.name || undefined}
              >
                {activeProject?.name || t('topbar.projects')}
              </span>
              {roleLabel && (
                <span
                  data-testid="topbar-role"
                  title={t('topbar.roleInProject')}
                  className={`truncate text-[10px] font-bold uppercase tracking-wide max-sm:hidden ${
                    isProjectLead ? 'text-ui-accent-soft-fg' : 'text-ui-ok'
                  }`}
                >
                  {roleLabel}
                </span>
              )}
            </span>
            <IconChevron size={12} className="shrink-0 rotate-90 text-ui-text-3" />
          </>
        }
      />

      <div className="gx-bar-crumbs hidden min-w-0 flex-1 md:flex">
        <Breadcrumbs
          crumbs={crumbs}
          routeKey={routeKey}
          pageLabel={pageLabel}
          scope={[activeProject?.id, currentUser?.id, lang].join('/')}
        />
      </div>
      <div className="flex-1 md:hidden" />

      <div className="gx-bar-actions contents">
        {quick && <ProjectReading connection={connection} />}
        <button
          type="button"
          onClick={onPalette}
          aria-label={t('shell.palette.open')}
          title={t('shell.palette.open')}
          data-icon-only=""
          data-testid="palette-trigger"
          className="gx-search-trigger ui-focus flex h-8 w-9 shrink-0 items-center justify-center gap-2 rounded-md border border-ui-field/60 bg-ui-surface-2 text-[13px] text-ui-text-3 hover:bg-ui-surface-3 lg:w-auto lg:justify-start lg:px-2.5 2xl:min-w-60"
        >
          <IconSearch size={15} className="shrink-0" />
          <span className="hidden flex-1 whitespace-nowrap text-left lg:inline">
            {t('shell.palette.short')}
          </span>
          <kbd className="ui-kbd hidden xl:inline-flex">{PALETTE_KEY_LABEL}</kbd>
        </button>

        {quick && (
          <ModernBarTools
            onNavigate={onNavigate}
            displayMode={displayMode}
            toggleDisplay={toggleDisplay}
            appearance={appearance}
          />
        )}
        {newItems.length > 0 && (
          <Menu
            label={t('shell.new')}
            tooltip={false}
            items={newItems}
            triggerClassName="ui-focus inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-ui-accent px-2.5 text-[13px] font-semibold text-ui-accent-fg hover:brightness-110"
            buttonProps={{ 'data-testid': 'new-menu', 'data-icon-only': '' }}
            trigger={
              <>
                <IconPlus size={15} />
                <span className="hidden sm:inline">{t('shell.new')}</span>
              </>
            }
          />
        )}

        {!inMenu && (
          <>
            <IconButton label={t('topbar.theme')} onClick={switchTheme} data-testid="shell-theme">
              {theme === 'dark' ? <IconSun size={17} /> : <IconMoon size={17} />}
            </IconButton>
            <Tooltip label={t('lang.label')}>
              <button
                type="button"
                onClick={toggleLang}
                aria-label={t('lang.label')}
                data-testid="shell-lang"
                className="ui-focus h-8 shrink-0 rounded-md px-2 text-xs font-bold tabular-nums text-ui-text-2 hover:bg-ui-surface-3"
              >
                {lang === 'tr' ? 'TR' : 'EN'}
              </button>
            </Tooltip>
          </>
        )}

        <Menu
          label={t('shell.userMenu')}
          tooltip={false}
          items={userItems}
          triggerClassName="gx-bar-user ui-focus inline-flex h-8 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-1 hover:bg-ui-surface-3"
          buttonProps={{ 'data-testid': 'user-menu', 'data-tip': currentUser?.name }}
          trigger={
            <>
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                  isProjectLead ? 'bg-brand-700' : 'bg-emerald-700'
                }`}
              >
                {currentUser?.initials ?? <IconUser size={14} />}
              </span>
              <span className="hidden max-w-[14rem] truncate text-xs font-semibold text-ui-text xl:inline">
                {currentUser?.name}
              </span>
            </>
          }
        />
      </div>
      {dialog}
    </header>
  )
}
