// ============================================================================
//  AdminLayout.jsx — Sistem yönetim konsolu kabuğu (Issue #90 + admin ayrımı).
//  ADMIN hesapları proje ekranlarını hiç görmez; bu konsol kullanıcı
//  yönetimi (UsersPage) ve sistem denetim kayıtlarını (AuditLogPage) sunar.
//  Proje kabuğundan (Sidebar/Topbar/AppContext) tamamen bağımsızdır —
//  "user yönetimi" ile "proje yönetimi" ayrı UI alanlarıdır.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { useMediaQuery } from '../components/ui/index.js'
import HelpSheet, { ADMIN_HELP_CARDS, ADMIN_HELP_TARGETS } from '../components/shell/HelpSheet.jsx'
import { confirmLeave, hasUnsavedChanges } from '../utils/unsavedChanges.js'
import Logo from '../components/common/Logo.jsx'
import { IconMenu } from '../components/common/Icons.jsx'
import { ADMIN_ICONS } from '../components/common/actionIcons.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import AdminTools from './AdminTools.jsx'
import { SlotHost } from './AdminSlot.jsx'
import UsersPage from './UsersPage.jsx'
import AuditLogPage from './AuditLogPage.jsx'
import RolesAdminPage from './RolesAdminPage.jsx'
import LdapAdminPage from './LdapAdminPage.jsx'
import AccountPage from './AccountPage.jsx'
import SmtpAdminPage from './SmtpAdminPage.jsx'
import ProjectDeletionsPage from './ProjectDeletionsPage.jsx'
import PasswordPolicyPage from './PasswordPolicyPage.jsx'
import ReportRetentionCard from './ReportRetentionCard.jsx'
import ProjectTemplatesPage from './ProjectTemplatesPage.jsx'
import ExternalSystemsPage from './ExternalSystemsPage.jsx'
import ProjectLeadsPage from './ProjectLeadsPage.jsx'
import DocumentPermissionsPage from './DocumentPermissionsPage.jsx'
import FirstRunChecklist from './FirstRunChecklist.jsx'
import SystemStatusPage from './SystemStatusPage.jsx'
import BackupPage from './BackupPage.jsx'
import '../styles/admin-shell.css'

// Sayfanın açıklaması başlığın yanındaki ⓘ düğmesindedir, sayfada yinelenmez.
const HELP = {
  projects: ['admin.help.projects', 'admin.leads.explain'],
  roles: ['admin.help.roles', 'rolesAdmin.explain'],
  templates: ['s10.tpl.intro'],
  deletions: ['admin.help.deletions', 'admin.deletions.hint'],
  policy: ['admin.help.policy', 's10.pol.intro'],
  retention: ['admin.help.retention', 'retention.description'],
  ldap: ['admin.help.ldap', 'admin.ldap.testHint'],
  smtp: ['admin.help.smtp', 'review.smtp.explain'],
  integrations: ['int.ext.purpose', 'int.ext.intro'],
  backup: ['admin.help.backup', 'adp.backup.itNote'],
}

function focusMain(e) {
  e.preventDefault()
  document.getElementById('main-content')?.focus()
}

function AdminSessionLayout({ currentUser, logout }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const [menuOpen, setMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const phone = useMediaQuery('(max-width: 639.98px)')
  const menuButton = useRef(null)
  const main = useRef(null)
  const NAV = [
    { key: 'users', label: t('admin.navUsers'), Icon: ADMIN_ICONS.users },
    { key: 'projects', label: t('admin.leads.nav'), Icon: ADMIN_ICONS.projects },
    {
      key: 'documentPermissions',
      label: t('bo.perm.title'),
      Icon: ADMIN_ICONS.documentPermissions,
    },
    { key: 'roles', label: t('rolesAdmin.nav'), Icon: ADMIN_ICONS.roles },
    { key: 'logs', label: t('admin.navLogs'), Icon: ADMIN_ICONS.logs },
    { key: 'deletions', label: t('admin.deletions.title'), Icon: ADMIN_ICONS.deletions },
    { key: 'ldap', label: t('admin.ldap.title'), Icon: ADMIN_ICONS.ldap },
    { key: 'smtp', label: t('review.smtp.title'), Icon: ADMIN_ICONS.smtp },
    { key: 'policy', label: t('s10.pol.nav'), Icon: ADMIN_ICONS.policy },
    { key: 'retention', label: t('retention.title'), Icon: ADMIN_ICONS.retention },
    { key: 'templates', label: t('s10.tpl.nav'), Icon: ADMIN_ICONS.templates },
    { key: 'integrations', label: t('int.ext.nav'), Icon: ADMIN_ICONS.integrations },
    { key: 'status', label: t('adp.status.title'), Icon: ADMIN_ICONS.status },
    { key: 'backup', label: t('adp.backup.title'), Icon: ADMIN_ICONS.backup },
    { key: 'account', label: t('admin.account.title'), Icon: ADMIN_ICONS.account },
  ]
  // Preserve only the page on a same-tab reload. No filters, form values or access state.
  const pageKey = currentUser.id ? 'gitsis_ui:' + currentUser.id + ':admin-page' : null
  const [tab, setTab] = useState(() => {
    try {
      if (pageKey && window.performance.getEntriesByType?.('navigation')[0]?.type === 'reload') {
        const saved = window.sessionStorage.getItem(pageKey)
        return NAV.find(({ key }) => key === saved)?.key ?? 'users'
      }
    } catch {
      // Storage may be disabled in the browser.
    }
    return 'users'
  })
  useEffect(() => {
    if (!pageKey) return
    // Consume on mount. Logging out or switching accounts unmounts the listener.
    const remember = () => {
      try {
        window.sessionStorage.setItem(pageKey, tab)
      } catch {
        // Navigation still works without persistence.
      }
    }
    try {
      window.sessionStorage.removeItem(pageKey)
    } catch {
      return
    }
    window.addEventListener('pagehide', remember)
    return () => window.removeEventListener('pagehide', remember)
  }, [pageKey, tab])
  // Durum sayfasındaki "Kilitli hesaplar" kullanıcı tablosunu durum süzgeciyle açar.
  // Roller sayfasındaki kişi sayısı aynı tabloyu o rolün süzgeciyle açar.
  const [usersFilter, setUsersFilter] = useState({})
  // "Proje Yürütücüsü Hesabı Aç": Kullanıcılar sayfası hesap açma penceresini bu rolle açar ve
  // isteği tüketir. Aynı sekmedeyken de çalışır.
  const [createRequest, setCreateRequest] = useState(null)
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  // FE-09: kaydedilmemis admin formu (orn. LDAP ayarlari) varsa sekme degisiminden once sor.
  // K1-F7: kullanıcı süzgeci yalnız onu isteyen geçişte geçerlidir (bir kez tüketilir); başka her
  // sekme geçişi süzgeci sıfırlar, böylece Kullanıcılar sonraki gidişlerde süzgeçsiz açılır.
  const switchTab = (key, filter = {}, request = null) => {
    const closeMenu = () => {
      setMenuOpen(false)
      if (menuOpen) main.current?.focus()
    }
    if (key === tab) {
      if (request) setCreateRequest(request)
      return closeMenu()
    }
    const go = () => {
      closeMenu()
      main.current?.scrollTo?.(0, 0)
      setUsersFilter(filter)
      setCreateRequest(request)
      setTab(key)
    }
    if (!hasUnsavedChanges()) return go()
    confirmLeave().then((ok) => ok && go())
  }
  const onSetupGo = (key) =>
    key === 'createLead' ? switchTab('users', {}, { roleKey: 'pm' }) : switchTab(key)
  const onLogout = async () => {
    const ok = await askConfirm({
      title: t('topbar.logoutTitle'),
      message: t('topbar.logoutConfirm'),
      confirmLabel: t('topbar.logoutAction'),
      tone: 'primary',
    })
    if (ok) logout()
  }
  const onLogoutAll = async () => {
    const ok = await askConfirm({
      title: t('topbar.logoutAllTitle'),
      message: t('topbar.logoutAllConfirm'),
      confirmLabel: t('topbar.logoutAllAction'),
    })
    if (ok) logout({ allSessions: true })
  }

  const groups = [
    [en ? 'Users' : 'Kullanıcılar', ['users', 'roles', 'account']],
    [en ? 'Projects' : 'Projeler', ['projects', 'documentPermissions', 'templates', 'deletions']],
    [t('admin.nav.groupSettings'), ['policy', 'retention']],
    [t('admin.nav.groupIt'), ['ldap', 'smtp', 'integrations']],
    [en ? 'System' : 'Sistem', ['status', 'logs', 'backup']],
  ]
  // Başlık menüdeki adın kendisidir.
  const title = NAV.find(({ key }) => key === tab).label
  const closeOnEscape = (event) => {
    if (!menuOpen || event.key !== 'Escape') return
    setMenuOpen(false)
    menuButton.current?.focus()
  }

  return (
    <div className="gx-admin flex h-screen flex-col overflow-hidden bg-slate-100 md:grid md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] dark:bg-slate-950">
      <a href="#main-content" className="skip-link" onClick={focusMain}>
        {t('a11y.skipToContent')}
      </a>
      <div
        className="gx-topbar gx-admin-head flex shrink-0 border-ui-line bg-ui-surface md:col-start-1 md:row-start-1 md:self-start md:border-r"
        onKeyDown={closeOnEscape}
      >
        <div className="gx-bar-brand flex min-w-0 flex-1 items-center gap-2">
          <Logo size={28} className="shrink-0" />
          <span
            className="min-w-0 truncate text-sm font-semibold text-ui-text"
            title={t('admin.consoleSub')}
          >
            {t('admin.console')}
          </span>
          <button
            type="button"
            ref={menuButton}
            aria-expanded={menuOpen}
            aria-controls="admin-menu"
            data-testid="admin-menu-toggle"
            data-icon-only=""
            onClick={() => setMenuOpen(!menuOpen)}
            className="btn-ghost ml-auto shrink-0 md:hidden"
          >
            <IconMenu size={17} /> {en ? 'Menu' : 'Menü'}
          </button>
        </div>
      </div>
      <aside
        id="admin-menu"
        className={
          (menuOpen ? 'flex' : 'hidden') +
          ' gx-admin-rail max-h-[80dvh] min-h-0 shrink-0 flex-col overflow-y-auto border-ui-line bg-ui-surface md:col-start-1 md:row-span-2 md:row-start-1 md:flex md:max-h-none md:overflow-hidden md:border-r'
        }
        onKeyDown={closeOnEscape}
      >
        <nav
          aria-label={t('admin.console')}
          className="gx-rail min-w-0 shrink-0 space-y-4 px-2 py-3 md:min-h-0 md:flex-1 md:overflow-y-auto"
        >
          {groups.map(([group, keys]) => (
            <section key={group} aria-label={group} className="space-y-0.5">
              <h2 className="px-2.5 pb-0.5 text-xs font-medium leading-4 text-ui-text-2">
                {group}
              </h2>
              {keys
                .map((id) => NAV.find((item) => item.key === id))
                .map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    data-testid={'admin-nav-' + key}
                    onClick={() => switchTab(key)}
                    onFocus={(event) =>
                      event.currentTarget.scrollIntoView?.({
                        block: 'nearest',
                        inline: 'nearest',
                      })
                    }
                    aria-current={tab === key ? 'page' : undefined}
                    className={
                      'gx-rail-button ui-focus flex w-full items-center rounded-md text-left text-[13px] font-semibold transition-colors ' +
                      (tab === key
                        ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
                        : 'text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text')
                    }
                  >
                    <span className="gx-rail-icon flex shrink-0" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className="min-w-0 flex-1 break-words">{label}</span>
                  </button>
                ))}
            </section>
          ))}
        </nav>
      </aside>

      <header className="gx-page-bar m-3 mb-0 shrink-0 md:col-start-2 md:row-start-1">
        <HeadingHelp
          title={title}
          help={HELP[tab] ? HELP[tab].map((key) => t(key)).join(' ') : t(`admin.help.${tab}`)}
        >
          <h1 className="text-base font-bold text-ui-text">{title}</h1>
        </HeadingHelp>
        <SlotHost name="count" />
        <AdminTools
          onAccount={() => switchTab('account')}
          user={currentUser}
          phone={phone}
          onHelp={() => {
            setMenuOpen(false)
            setHelpOpen(true)
          }}
          onLogout={onLogout}
          onLogoutAll={onLogoutAll}
        />
      </header>
      <main
        id="main-content"
        ref={main}
        tabIndex={-1}
        data-fill="false"
        className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain p-3 outline-none max-md:space-y-3 md:col-start-2 md:flex md:flex-col md:gap-3 md:row-start-2"
      >
        {tab === 'projects' && <FirstRunChecklist onGo={onSetupGo} refreshKey={tab} />}
        {tab === 'users' ? (
          <UsersPage
            initialStatus={usersFilter.status}
            initialRole={usersFilter.role}
            createRequest={createRequest}
            onCreateRequestTaken={() => setCreateRequest(null)}
            renderOverview={(users, roles, pending) => (
              <FirstRunChecklist users={users} roles={roles} pending={pending} onGo={onSetupGo} />
            )}
          />
        ) : tab === 'projects' ? (
          <ProjectLeadsPage onGoUsers={() => onSetupGo('createLead')} />
        ) : tab === 'documentPermissions' ? (
          <DocumentPermissionsPage />
        ) : tab === 'roles' ? (
          <RolesAdminPage onShowPeople={(role) => switchTab('users', { role })} />
        ) : tab === 'deletions' ? (
          <ProjectDeletionsPage />
        ) : tab === 'ldap' ? (
          <LdapAdminPage />
        ) : tab === 'smtp' ? (
          <SmtpAdminPage />
        ) : tab === 'policy' ? (
          <PasswordPolicyPage />
        ) : tab === 'retention' ? (
          <ReportRetentionCard viewerId={currentUser.id} />
        ) : tab === 'templates' ? (
          <ProjectTemplatesPage />
        ) : tab === 'integrations' ? (
          <ExternalSystemsPage />
        ) : tab === 'status' ? (
          <SystemStatusPage onShowLocked={() => switchTab('users', { status: 'locked' })} />
        ) : tab === 'backup' ? (
          <BackupPage />
        ) : tab === 'account' ? (
          <AccountPage />
        ) : (
          <AuditLogPage />
        )}
      </main>
      <HelpSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        cards={ADMIN_HELP_CARDS}
        targets={ADMIN_HELP_TARGETS}
        showStatus={false}
        onGo={(key) => switchTab(key)}
      />
      {confirmDialog}
    </div>
  )
}

export default function AdminLayout() {
  const { currentUser, logout } = useAuth()
  const { t } = useLang()
  if (!isSystemAdmin(currentUser)) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-100 p-6 dark:bg-slate-950">
        <div className="card p-5 text-sm font-medium text-slate-500">{t('admin.unauthorized')}</div>
      </div>
    )
  }
  const scope = JSON.stringify([
    currentUser.id,
    currentUser.roleKey,
    currentUser.role,
    currentUser.permissions,
    currentUser.capabilities,
  ])
  return <AdminSessionLayout key={scope} currentUser={currentUser} logout={logout} />
}
