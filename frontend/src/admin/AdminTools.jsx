// ============================================================================
//  AdminTools.jsx — Başlık satırının sağındaki küme. Uygulamanın üst çubuğuyla aynı parçalar ve
//  sıra: yardım · sayfanın ana işi · tema · dil · kullanıcı menüsü. Telefonda ve ayarları menüde
//  tutan temada yalnız gerekenler satırda kalır. Proje seçimi de bunu kullanır: `onHelp` ve
//  `onLogoutAll` verilmezse o düğmeler çizilmez, `children` ana işin yeridir.
// ============================================================================
import { TOOL_ICONS } from '../components/common/actionIcons.js'
import { IconDevices } from '../components/common/glyphs.jsx'
import { IconLogout, IconMoon, IconSun, IconUser } from '../components/common/Icons.jsx'
import ThemeLangToggle, { useThemeToggle } from '../components/common/ThemeLangToggle.jsx'
import { Menu } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import { useThemeTraits } from '../utils/themeTraits.js'
import { SlotHost } from './AdminSlot.jsx'

export default function AdminTools({
  user,
  phone = false,
  onHelp,
  onLogout,
  onLogoutAll,
  children = <SlotHost name="action" className="gx-topbar" />,
}) {
  const { t, lang, toggleLang } = useLang()
  const { theme, switchTheme } = useThemeToggle()
  const { settingsInMenu } = useThemeTraits()
  const inMenu = phone || settingsInMenu
  const items = [
    phone && {
      key: 'help',
      label: t('help.menu'),
      icon: <TOOL_ICONS.help size={14} />,
      testId: 'admin-help',
      onSelect: onHelp,
    },
    inMenu && {
      key: 'theme',
      label: t('topbar.theme'),
      icon: theme === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />,
      testId: 'toggle-theme',
      onSelect: switchTheme,
    },
    inMenu && {
      key: 'lang',
      label: `${t('lang.label')}: ${lang === 'tr' ? 'TR' : 'EN'}`,
      icon: <TOOL_ICONS.language size={14} />,
      testId: 'toggle-lang',
      onSelect: toggleLang,
    },
    onLogoutAll && {
      key: 'all',
      label: t('topbar.logoutAll'),
      icon: <IconDevices size={14} />,
      separatorBefore: inMenu,
      testId: 'admin-logout-all',
      onSelect: onLogoutAll,
    },
    {
      key: 'out',
      label: t('topbar.logout'),
      icon: <IconLogout size={14} />,
      separatorBefore: inMenu && !onLogoutAll,
      testId: 'admin-logout',
      onSelect: onLogout,
    },
  ].filter(Boolean)
  return (
    <div className="gx-topbar gx-admin-tools ml-auto flex shrink-0 items-center gap-2">
      {!phone && onHelp && (
        <button
          type="button"
          onClick={onHelp}
          aria-label={t('help.menu')}
          title={t('help.menu')}
          data-icon-only=""
          data-testid="admin-help"
          className="gx-search-trigger ui-focus inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
        >
          <TOOL_ICONS.help size={17} />
        </button>
      )}
      {children}
      {!inMenu && <ThemeLangToggle theme={theme} onTheme={switchTheme} />}
      <Menu
        label={`${t('shell.userMenu')}: ${user.name}`}
        tooltip={false}
        header={`${user.name} · @${user.username}`}
        items={items}
        triggerClassName="gx-bar-user ui-focus inline-flex h-8 shrink-0 items-center gap-2 rounded-full pl-0.5 pr-1 hover:bg-ui-surface-3"
        buttonProps={{ 'data-testid': 'admin-user-menu', 'data-tip': user.name }}
        trigger={
          <>
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-700 text-[11px] font-bold text-white"
            >
              {user.initials || <IconUser size={14} />}
            </span>
            <span className="hidden max-w-[8rem] truncate text-xs font-semibold text-ui-text sm:inline">
              {user.name}
            </span>
          </>
        }
      />
    </div>
  )
}
