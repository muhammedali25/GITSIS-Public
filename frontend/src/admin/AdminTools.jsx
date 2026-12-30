// ============================================================================
//  AdminTools.jsx — Başlık satırının sağındaki küme. Uygulamanın üst çubuğuyla aynı parçalar ve
//  sıra: yardım · sayfanın ana işi · tema · dil · kullanıcı menüsü. Telefonda ve ayarları menüde
//  tutan temada yalnız gerekenler satırda kalır. Proje seçimi de bunu kullanır: `onHelp` ve
//  `onLogoutAll` verilmezse o düğmeler çizilmez, `children` ana işin yeridir.
// ============================================================================
import { TOOL_ICONS } from '../components/common/actionIcons.js'
import { IconDevices } from '../components/common/glyphs.jsx'
import { IconLogout } from '../components/common/Icons.jsx'
import AccountMenu from '../components/shell/AccountMenu.jsx'
import { AppearanceTools } from '../components/shell/ModernBarTools.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useThemeTraits } from '../utils/themeTraits.js'
import { SlotHost } from './AdminSlot.jsx'

export default function AdminTools({
  user,
  phone = false,
  onHelp,
  onLogout,
  onLogoutAll,
  onAccount,
  children = <SlotHost name="action" className="gx-topbar" />,
}) {
  const { t, lang, toggleLang } = useLang()
  const { settingsInMenu } = useThemeTraits()
  const inMenu = phone || settingsInMenu
  const items = [
    onAccount && { key: 'account', label: t('account.nav'), onSelect: onAccount },
    phone &&
      onHelp && {
        key: 'help',
        label: t('help.menu'),
        icon: <TOOL_ICONS.help size={14} />,
        testId: 'admin-help',
        onSelect: onHelp,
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
      separatorBefore: true,
      testId: 'admin-logout',
      onSelect: onLogout,
    },
  ].filter(Boolean)
  return (
    <div className="gx-topbar gx-admin-tools gx-chrome ml-auto flex flex-wrap items-center gap-2">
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
      {!inMenu && (
        <button
          type="button"
          data-testid="toggle-lang"
          className="gx-bar-quick ui-focus"
          aria-label={t('lang.label')}
          onClick={toggleLang}
        >
          {lang.toUpperCase()}
        </button>
      )}
      <div className="gx-personal-tools">
        <AppearanceTools appearance={onAccount} />
        <AccountMenu user={user} items={items} admin />
      </div>
    </div>
  )
}
