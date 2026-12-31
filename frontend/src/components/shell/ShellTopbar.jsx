import AccountMenu from './AccountMenu.jsx'
import ToolbarIcon from './ToolbarIcon.jsx'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { motionLimited, subscribeMotion, toggleMotionLimit } from '../../utils/motion.js'
import { arriveAtHeading } from '../../utils/navigationMotion.js'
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
  IconChevron,
  IconLogout,
  IconMenu,
  IconMore,
  IconHistory,
  IconSettings,
} from '../common/Icons.jsx'
import { IconDevices, IconBook, IconExpand } from '../common/glyphs.jsx'
import { IconButton, Menu, Tooltip, useMediaQuery } from '../ui/index.js'
import {
  useScreenMode,
  AppearanceTools,
  ModernBarTools,
  NotificationTool,
  WorkspaceDisplayTools,
  ProjectReading,
} from './ModernBarTools.jsx'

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
  unread,
  notificationSeq,
  notifications,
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
  onShortcuts,
}) {
  const { loadError, loading, lastProjectReadAt } = useApp()
  const reduced = useSyncExternalStore(subscribeMotion, motionLimited, () => true)
  const { currentUser, logout, isProjectLead, projectAccess } = useAuth()
  const { projects, activeProject, openProject, closeProject } = useProject()
  const { t, lang, toggleLang } = useLang()
  const { ask, dialog } = useConfirm()
  const phone = useMediaQuery('(max-width: 639px)')
  const { settingsInMenu, glass } = useThemeTraits()
  const screenMode = useScreenMode()
  const compact = useMediaQuery('(max-width: 599.98px)')
  const inMenu = phone || settingsInMenu
  const appearance = () => onNavigate('account', 'section=appearance')
  const roleLabel = projectAccess
    ? roleDisplayName(projectAccess.roleKey, projectAccess.roleName, t)
    : roleDisplayName(null, currentUser?.role, t)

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
    {
      key: '__project_history',
      separatorBefore: true,
      icon: <IconHistory size={16} />,
      label: t('nav.audit'),
      onSelect: () => onNavigate('audit'),
    },
    {
      key: '__motion',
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
    ...(activeProject
      ? [
          {
            key: '__project_settings',
            label: t('settings.nav'),
            icon: <IconSettings size={16} />,
            onSelect: () => onNavigate('project-settings'),
          },
        ]
      : []),
    ...(inMenu
      ? [
          {
            key: '__lang',
            label: t('lang.label') + ' · ' + lang.toUpperCase(),
            icon: <ToolbarIcon name="globe" />,
            onSelect: toggleLang,
          },
        ]
      : []),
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
    ...[
      ['profile', t('account.nav'), 'account'],
      ['appearance', t('account.appearance.title'), 'palette'],
      ['accessibility', t('account.accessibility'), 'globe'],
      ['shortcuts', t('help.shortcuts'), 'keys'],
    ].map(([key, label, icon]) => ({
      key,
      label,
      icon: <ToolbarIcon name={icon} />,
      onSelect: () => onNavigate('account', 'section=' + key),
    })),
    {
      key: 'all',
      label: t('topbar.logoutAll'),
      motion: 'exit',
      icon: <IconDevices size={14} />,
      separatorBefore: true,
      onSelect: onLogoutAll,
    },
    {
      separatorBefore: true,
      key: 'out',
      label: t('topbar.logout'),
      icon: <IconLogout size={14} />,
      onSelect: onLogout,
    },
  ]

  const statusTools = (
    <>
      {notifications && (
        <NotificationTool onNavigate={onNavigate} unread={unread} seq={notificationSeq} />
      )}
      <ProjectReading connection={connection} />
    </>
  )
  const personal = (
    <div className="gx-personal-tools">
      <AppearanceTools appearance={appearance} />
      <AccountMenu user={currentUser} roleLabel={roleLabel} items={userItems} />
    </div>
  )
  return (
    <header
      data-testid="shell-topbar"
      className="gx-topbar gx-chrome z-20 flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-ui-line bg-ui-surface px-2 py-1 sm:h-12 sm:flex-nowrap sm:px-3 sm:py-0"
    >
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
        panelName="project"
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

      <div className="gx-bar-actions gx-project-tools">
        <div className="gx-main-tools">
          {glass && compact ? (
            <>
              <Menu
                label={lang === 'en' ? 'Quick tools' : 'Hızlı araçlar'}
                align="start"
                panelName="quick"
                triggerClassName="ui-focus gx-bar-quick gx-quick-menu"
                trigger={<IconMore size={16} />}
                items={[
                  {
                    key: 'appearance',
                    label: t('shell.rail.settings'),
                    icon: <IconSettings size={16} />,
                    onSelect: appearance,
                  },
                  {
                    key: 'guide',
                    label: lang === 'en' ? 'User guide' : 'Kılavuz',
                    icon: <IconBook size={16} />,
                    onSelect: () => onHelp('guide'),
                  },
                  {
                    key: 'present',
                    label: lang === 'en' ? 'Presentation mode' : 'Sunum modu',
                    icon: <IconDevices size={16} />,
                    onSelect: () => toggleDisplay('present'),
                  },
                  ...(document.fullscreenEnabled
                    ? [
                        {
                          key: 'full',
                          label: screenMode.label,
                          icon: <IconExpand size={16} />,
                          motion: screenMode.full ? 'restore' : 'full',
                          onSelect: screenMode.toggle,
                        },
                      ]
                    : []),
                ]}
              />
              {screenMode.error && (
                <span role="alert" className="gx-read-note">
                  {lang === 'en' ? 'Full screen unavailable' : 'Tarayıcı tam ekrana izin vermedi'}
                </span>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="ui-focus gx-bar-quick"
                data-testid="topbar-settings"
                aria-label={t('shell.rail.settings')}
                data-tip={t('shell.rail.settings')}
                onClick={appearance}
              >
                <IconSettings size={16} />
              </button>
              <button
                type="button"
                className="ui-focus gx-bar-quick"
                data-tip={lang === 'en' ? 'User guide' : 'Kılavuz'}
                aria-label={lang === 'en' ? 'User guide' : 'Kılavuz'}
                onClick={() => onHelp('guide')}
              >
                <IconBook size={16} />
              </button>
              {glass && (
                <WorkspaceDisplayTools
                  displayMode={displayMode}
                  toggleDisplay={toggleDisplay}
                  compact={compact}
                  screenMode={screenMode}
                />
              )}
            </>
          )}
          {!inMenu && (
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
          )}
        </div>
      </div>
      {import.meta.env.VITE_GITSIS_DEMO === 'true' && (
        <span className="gx-trial-label">{lang === 'en' ? 'Demo' : 'Deneme Ortamı'}</span>
      )}
      {!phone && <div className="flex-1 md:hidden" />}

      <div className="gx-bar-actions gx-status-tools">{statusTools}</div>
      <div className="gx-bar-actions gx-common-tools">
        <div className="gx-main-tools">
          <button
            type="button"
            onClick={onPalette}
            aria-label={t('shell.palette.open')}
            title={t('shell.palette.open') + ' · ' + PALETTE_KEY_LABEL}
            aria-keyshortcuts="Control+k Meta+k"
            data-icon-only=""
            data-testid="palette-trigger"
            className="gx-search-trigger ui-focus flex h-8 w-9 shrink-0 items-center justify-center gap-2 rounded-md border border-ui-field/60 bg-ui-surface-2 text-[13px] text-ui-text-3 hover:bg-ui-surface-3 lg:w-auto lg:justify-start lg:px-2.5 2xl:min-w-60"
          >
            <ToolbarIcon name="search" />
            <span className="hidden flex-1 whitespace-nowrap text-left lg:inline">
              {t('shell.palette.short')}
            </span>
            <kbd className="ui-kbd hidden xl:inline-flex">{PALETTE_KEY_LABEL}</kbd>
          </button>

          <ModernBarTools
            displayMode={displayMode}
            toggleDisplay={toggleDisplay}
            onHelp={onHelp}
            onGlossary={() => onHelp('glossary')}
            onShortcuts={onShortcuts}
          />
        </div>
        {personal}
      </div>
      {crumbs.length > 1 && (
        <div className="gx-bar-crumbs flex min-w-0">
          <Breadcrumbs
            crumbs={crumbs}
            routeKey={routeKey}
            pageLabel={pageLabel}
            scope={[activeProject?.id, currentUser?.id, lang].join('/')}
          />
        </div>
      )}
      {dialog}
    </header>
  )
}
