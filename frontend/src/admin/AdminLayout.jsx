import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  AdminLayout.jsx — Sistem yönetim konsolu kabuğu (Issue #90 + admin ayrımı).
//  ADMIN hesapları proje ekranlarını hiç görmez; bu konsol kullanıcı
//  yönetimi (UsersPage) ve sistem denetim kayıtlarını (AuditLogPage) sunar.
//  Proje kabuğundan (Sidebar/Topbar/AppContext) tamamen bağımsızdır —
//  "user yönetimi" ile "proje yönetimi" ayrı UI alanlarıdır.
// ============================================================================
import { useState } from 'react'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { confirmLeave, hasUnsavedChanges } from '../utils/unsavedChanges.js'
import Logo from '../components/common/Logo.jsx'
import {
  IconHistory,
  IconList,
  IconUsers,
  IconShield,
  IconKey,
  IconTarget,
  IconLink,
  IconCheckCircle,
  IconDownload,
} from '../components/common/Icons.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import ThemeLangToggle from '../components/common/ThemeLangToggle.jsx'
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

function focusMain(e) {
  e.preventDefault()
  document.getElementById('main-content')?.focus()
}

function AdminSessionLayout({ currentUser, logout }) {
  const { t } = useLang()
  const [tab, setTab] = useState('users')
  // Durum sayfasındaki "Kilitli hesaplar" kullanıcı tablosunu durum süzgeciyle açar.
  const [usersStatus, setUsersStatus] = useState('')
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  // FE-09: kaydedilmemis admin formu (orn. LDAP ayarlari) varsa sekme degisiminden once sor.
  // K1-F7: kullanıcı süzgeci yalnız onu isteyen geçişte geçerlidir (bir kez tüketilir); başka her
  // sekme geçişi süzgeci sıfırlar, böylece Kullanıcılar sonraki gidişlerde süzgeçsiz açılır.
  const switchTab = (key, status = '') => {
    if (key === tab) return
    const go = () => {
      setUsersStatus(status)
      setTab(key)
    }
    if (!hasUnsavedChanges()) return go()
    confirmLeave().then((ok) => ok && go())
  }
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

  const NAV = [
    { key: 'users', label: t('admin.navUsers'), Icon: IconUsers },
    { key: 'projects', label: t('admin.leads.nav'), Icon: IconTarget },
    { key: 'documentPermissions', label: t('bo.perm.title'), Icon: IconKey },
    { key: 'roles', label: t('rolesAdmin.nav'), Icon: IconList },
    { key: 'logs', label: t('admin.navLogs'), Icon: IconHistory },
    { key: 'deletions', label: t('admin.deletions.title'), Icon: IconHistory },
    { key: 'ldap', label: t('admin.ldap.title'), Icon: IconShield },
    { key: 'smtp', label: t('review.smtp.title'), Icon: IconKey },
    { key: 'policy', label: t('s10.pol.nav'), Icon: IconShield },
    { key: 'retention', label: t('retention.title'), Icon: IconHistory },
    { key: 'templates', label: t('s10.tpl.nav'), Icon: IconList },
    { key: 'integrations', label: t('int.ext.nav'), Icon: IconLink },
    { key: 'status', label: t('adp.status.title'), Icon: IconCheckCircle },
    { key: 'backup', label: t('adp.backup.title'), Icon: IconDownload },
    { key: 'account', label: t('admin.account.title'), Icon: IconKey },
  ]
  const title = {
    users: t('admin.users'),
    projects: t('admin.leads.title'),
    documentPermissions: t('bo.perm.title'),
    roles: t('rolesAdmin.title'),
    logs: t('admin.auditLogs'),
    deletions: t('admin.deletions.title'),
    ldap: t('admin.ldap.title'),
    smtp: t('review.smtp.title'),
    policy: t('s10.pol.title'),
    retention: t('retention.title'),
    templates: t('s10.tpl.title'),
    integrations: t('int.ext.title'),
    status: t('adp.status.title'),
    backup: t('adp.backup.title'),
    account: t('admin.account.title'),
  }[tab]

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100 md:flex-row dark:bg-slate-950">
      <a href="#main-content" className="skip-link" onClick={focusMain}>
        {t('a11y.skipToContent')}
      </a>
      <aside className="flex min-w-0 w-full shrink-0 flex-col border-b border-slate-200 bg-white md:w-64 md:border-r md:border-b-0 dark:border-slate-800 dark:bg-slate-900">
        {/* Logo + konsol kimliği */}
        <div className="border-b border-slate-200 px-3 py-3 md:px-5 md:py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <Logo size={38} className="shrink-0 drop-shadow-sm" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
                {t('admin.console')}
              </div>
              <div className="truncate text-xs font-medium text-slate-400">
                {t('admin.consoleSub')}
              </div>
            </div>
          </div>
        </div>

        {/* Konsol navigasyonu — proje menüsünden bağımsız */}
        <nav className="flex min-w-0 shrink-0 gap-1 overflow-x-auto p-2 md:flex-1 md:flex-col md:gap-0 md:space-y-1 md:overflow-y-auto md:p-3">
          {NAV.map(({ key, label, Icon }) => (
            <button
              key={key}
              onClick={() => switchTab(key)}
              onFocus={(event) =>
                event.currentTarget.scrollIntoView?.({
                  block: 'nearest',
                  inline: 'nearest',
                  behavior: 'auto',
                })
              }
              aria-current={tab === key ? 'page' : undefined}
              className={
                'flex w-auto shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors md:w-full md:whitespace-normal ' +
                (tab === key
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100')
              }
            >
              <Icon size={19} />
              <span className="flex-1 text-left">{label}</span>
            </button>
          ))}
        </nav>

        {/* Oturum bilgisi + çıkış */}
        <div className="border-t border-slate-200 p-3 md:p-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
              {currentUser.initials || '?'}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                {currentUser.name}
              </div>
              <div className="truncate text-xs text-slate-400">@{currentUser.username}</div>
            </div>
            <button
              onClick={onLogout}
              className="btn-ghost !px-2 !py-1 text-xs font-semibold text-rose-600 dark:text-rose-400"
            >
              {t('topbar.logout')}
            </button>
          </div>
          <button
            type="button"
            onClick={onLogoutAll}
            data-testid="admin-logout-all"
            className="btn-ghost mt-2 w-full !py-1 text-xs font-semibold text-slate-500"
          >
            {t('topbar.logoutAll')}
          </button>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="gx-page-bar shrink-0">
          <HeadingHelp title={title} help={t('page.admin.sub')}>
            <h1 className="text-base font-bold text-ui-text">{title}</h1>
          </HeadingHelp>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <ThemeLangToggle />
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">
              ADMIN
            </span>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain p-6 outline-none"
        >
          {(tab === 'users' || tab === 'projects') && (
            <FirstRunChecklist onGo={(key) => switchTab(key)} refreshKey={tab} />
          )}
          {tab === 'users' ? (
            <UsersPage initialStatus={usersStatus} />
          ) : tab === 'projects' ? (
            <ProjectLeadsPage onGoUsers={() => switchTab('users')} />
          ) : tab === 'documentPermissions' ? (
            <DocumentPermissionsPage />
          ) : tab === 'roles' ? (
            <RolesAdminPage />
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
            <SystemStatusPage onShowLocked={() => switchTab('users', 'locked')} />
          ) : tab === 'backup' ? (
            <BackupPage />
          ) : tab === 'account' ? (
            <AccountPage />
          ) : (
            <AuditLogPage />
          )}
        </main>
      </div>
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
        <div className="card text-sm font-medium text-slate-500">{t('admin.unauthorized')}</div>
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
