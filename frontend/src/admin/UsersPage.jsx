// ============================================================================
//  UsersPage.jsx — Admin konsolu: kullanıcı yönetimi (Issue #90).
//  AdminLayout altında çalışır; /api/admin/users uçlarını kullanır.
//  Proje ekranlarından tamamen ayrıktır (admin persona ayrımı).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { roleDisplayName } from '../utils/roles.js'
import { useConfirm } from '../hooks/useDialogs.jsx'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import {
  createUser,
  listUsers,
  unlockUser,
  updateUser,
  deleteUser,
  listSystemRoles,
} from '../services/adminService.js'
import Modal from '../components/common/Modal.jsx'
import usePasswordPolicy from '../hooks/usePasswordPolicy.js'
import PasswordRules from '../components/common/PasswordRules.jsx'
import { policyViolation } from '../utils/passwordPolicy.js'
import PasswordResetRequests from './PasswordResetRequests.jsx'

// Issue #101: rol `<select>` sabit ROLE_OPTIONS yerine aktif SystemRole
// listesinden beslenir; backend `roleKey`'den display adi turettigi icin
// forma ayrica `role` gonderilmez.

// Yalnız politika sunucudan gelene dek yedek alt sınır (sunucu asıl denetimi yapar; madde 45).
const MIN_PASSWORD_LENGTH = 10
// UI-04: bosluksuz, makul uzunlukta kullanici adi / ad (tablo 9000 px'e genislemesin).
export const MAX_USERNAME_LENGTH = 64
export const MAX_NAME_LENGTH = 120

export function statusOf(u) {
  if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) return 'locked'
  if (!u.isActive) return 'inactive'
  return 'active'
}

/** Arama (kullanıcı adı, ad, e-posta, rol) + durum süzgeci (active | inactive | locked). */
export function filterUsers(users, query, status) {
  const q = (query || '').trim().toLocaleLowerCase('tr-TR')
  return users.filter((u) => {
    if (status && statusOf(u) !== status) return false
    if (!q) return true
    return [u.username, u.name, u.email, u.role]
      .filter(Boolean)
      .some((v) => String(v).toLocaleLowerCase('tr-TR').includes(q))
  })
}

function StatusBadge({ u, t }) {
  const s = statusOf(u)
  const cls =
    s === 'locked'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
      : s === 'inactive'
        ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
  const label =
    s === 'locked' ? t('admin.locked') : s === 'inactive' ? t('admin.inactive') : t('admin.active')
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{label}</span>
}

// ---- Kullanici olusturma/duzenleme formu (modal) ---------------------------
//  Issue #101: rol secimi SystemRole listesinden beslenir; forma `roleKey`
//  gonderilir, backend display `role` adini kendisi tureter.
function UserForm({ mode, user, roles, onClose, onSaved }) {
  const { t } = useLang()
  const { currentUser } = useAuth()
  const isEdit = mode === 'edit'
  const isDirectory = isEdit && user?.authProvider === 'ldap'
  const isSelf = isEdit && user?.id === currentUser?.id
  const [form, setForm] = useState({
    username: user?.username || '',
    password: '',
    name: user?.name || '',
    email: user?.email || '',
    // Olusturmada rol BOS baslar (alfabetik ilk rol = Admin varsayilani olmasin).
    roleKey: user?.roleKey || '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const policy = usePasswordPolicy(!isDirectory && !isSelf)
  const initial = useRef(JSON.stringify(form))
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({
    open: true,
    dirty: JSON.stringify(form) !== initial.current,
    onClose,
  })
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!isEdit && !/^\S+$/.test(form.username.trim())) {
      setError(t('admin.usernameInvalid'))
      return
    }
    if (!isDirectory && !isSelf && !form.roleKey) {
      setError(t('admin.roleRequired'))
      return
    }
    if (!isDirectory && !isSelf && form.password) {
      // Sunucudaki yönetici politikası (madde 45); politika gelmediyse eski alt sınır.
      const v = policyViolation(form.password, policy, { roleKey: form.roleKey })
      if (v) {
        setError(
          v.key === 'missing'
            ? t('s10.pw.err.missing', {
                list: v.params.list.map((k) => t(`s10.pw.rule.${k}`)).join(', '),
              })
            : t(`s10.pw.err.${v.key}`, v.params),
        )
        return
      }
      if (!policy && form.password.length < MIN_PASSWORD_LENGTH) {
        setError(t('admin.passwordTooShort', { min: MIN_PASSWORD_LENGTH }))
        return
      }
    }
    setSaving(true)
    try {
      const body = isDirectory
        ? { roleKey: form.roleKey }
        : {
            name: form.name.trim(),
            roleKey: form.roleKey,
          }
      // E-posta (Aşama 2, isteğe bağlı): yalnız değiştiyse gönderilir; boş bırakmak temizler.
      if (!isDirectory && form.email.trim() !== (user?.email || ''))
        body.email = form.email.trim() || null
      if (!isDirectory && form.password) body.password = form.password
      if (isEdit) {
        await updateUser(user.id, body)
      } else {
        body.username = form.username.trim()
        body.password = form.password
        await createUser(body)
      }
      onSaved()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <Modal
      persistent
      open
      onClose={saving ? () => {} : requestClose}
      title={isEdit ? t('admin.editTitle') : t('admin.createTitle')}
      maxWidth="max-w-md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>
            {t('admin.cancel')}
          </button>
          <button type="submit" form="user-form" className="btn-primary" disabled={saving}>
            {isEdit ? t('admin.save') : t('admin.create')}
          </button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        {!isEdit && (
          <div>
            <label className="label" htmlFor="user-username">
              {t('admin.username')}
            </label>
            <input
              id="user-username"
              className="input"
              maxLength={MAX_USERNAME_LENGTH}
              autoComplete="off"
              value={form.username}
              onChange={(e) => set('username', e.target.value)}
              required
            />
          </div>
        )}
        <div>
          <label className="label" htmlFor="user-name">
            {t('admin.name')}
          </label>
          <input
            id="user-name"
            className="input"
            maxLength={MAX_NAME_LENGTH}
            value={form.name}
            disabled={isDirectory}
            onChange={(e) => set('name', e.target.value)}
            required
          />
        </div>
        {!isDirectory && (
          <div>
            <label className="label" htmlFor="user-email">
              {t('admin.email')}
            </label>
            <input
              id="user-email"
              className="input"
              type="email"
              maxLength={254}
              autoComplete="off"
              value={form.email}
              onChange={(e) => set('email', e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-400">{t('admin.emailHint')}</p>
          </div>
        )}
        {isDirectory ? (
          <p className="text-sm text-slate-500">{t('admin.directoryManaged')}</p>
        ) : isSelf ? (
          <p className="text-sm text-slate-500">{t('admin.account.selfHint')}</p>
        ) : (
          <div>
            <label className="label" htmlFor="user-password">
              {t('admin.password')}
            </label>
            <input
              id="user-password"
              className="input"
              type="password"
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
              required={!isEdit}
              autoComplete="new-password"
            />
            {isEdit && <p className="mt-1 text-xs text-slate-400">{t('admin.passwordHint')}</p>}
            {(!isEdit || form.password) && (
              <PasswordRules
                policy={policy}
                user={{ roleKey: form.roleKey }}
                fallbackMin={MIN_PASSWORD_LENGTH}
                value={form.password}
              />
            )}
          </div>
        )}
        <div>
          <label className="label" htmlFor="user-role">
            {t('admin.role')}
          </label>
          <select
            id="user-role"
            className="input"
            value={form.roleKey}
            onChange={(e) => set('roleKey', e.target.value)}
          >
            <option value="">{t('admin.rolePlaceholder')}</option>
            {[
              ...new Set([
                ...(roles || []).filter((r) => r.isActive).map((r) => r.key),
                form.roleKey,
              ]),
            ]
              .filter(Boolean)
              .map((k) => {
                const found = (roles || []).find((r) => r.key === k)
                return (
                  <option key={k} value={k}>
                    {found ? roleDisplayName(null, found.name, t) : k}
                  </option>
                )
              })}
          </select>
        </div>
      </form>
      {guardDialog}
    </Modal>
  )
}

// ---- Kullanici tablosu ------------------------------------------------------
export default function UsersPage({ initialStatus = '' }) {
  const { t, lang } = useLang()
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const { currentUser } = useAuth()
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null) // { mode, user }
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState(initialStatus)

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [u, r] = await Promise.all([listUsers(), listSystemRoles()])
      setUsers(u)
      setRoles(r)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const onUnlock = async (id) => {
    try {
      await unlockUser(id)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  // Aktif <-> devre disi gecisi (backend PATCH isActive).
  const onToggleActive = async (u) => {
    if (u.isActive) {
      const ok = await askConfirm({
        title: t('eke.users.deactivateTitle'),
        message: t('eke.users.deactivateConfirm', { username: u.username }),
        confirmLabel: t('admin.deactivate'),
      })
      if (!ok) return
    }
    try {
      await updateUser(u.id, { isActive: !u.isActive })
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  // Kalici silme — kendi hesabi ve ADMIN'ler korumali (backend da korur).
  const onDelete = async (u) => {
    const ok = await askConfirm({
      title: t('admin.deleteTitle'),
      message: `${t('admin.deleteConfirm', { username: u.username })} ${t('eke.users.deleteEffects')}`,
      confirmLabel: t('common.delete'),
    })
    if (!ok) return
    try {
      await deleteUser(u.id)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  const visibleUsers = filterUsers(users, query, statusFilter)
  const accountActions = (user) => {
    const en = lang === 'en'
    const canChange = user.roleKey !== 'admin' && user.id !== currentUser?.id
    return [
      {
        key: 'edit',
        label: en ? 'Edit Account' : 'Hesabı Düzenle',
        onSelect: () => setModal({ mode: 'edit', user }),
      },
      statusOf(user) === 'locked' && {
        key: 'unlock',
        label: en ? 'Unlock Account' : 'Hesap Kilidini Aç',
        onSelect: () => onUnlock(user.id),
      },
      canChange && {
        key: 'toggle',
        label: user.isActive
          ? en
            ? 'Deactivate Account'
            : 'Hesabı Devre Dışı Bırak'
          : en
            ? 'Activate Account'
            : 'Hesabı Etkinleştir',
        danger: user.isActive,
        onSelect: () => onToggleActive(user),
      },
      canChange && {
        key: 'delete',
        label: en ? 'Delete Account' : 'Hesabı Sil',
        danger: true,
        separatorBefore: true,
        onSelect: () => onDelete(user),
      },
    ]
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span>{error}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={reload}>
            {t('app.retry')}
          </button>
        </div>
      )}

      {/* Madde 38: bekleyen "sifremi unuttum" istekleri (rozet + liste). */}
      <PasswordResetRequests onChanged={reload} />

      <div
        className="flex flex-wrap items-center gap-2.5"
        role="search"
        aria-label={t('eke.users.filters')}
      >
        <input
          type="search"
          className="input min-w-[220px] flex-1 !py-1.5 text-sm"
          aria-label={t('eke.users.search')}
          placeholder={t('eke.users.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="users-search"
        />
        <select
          className="input !py-1.5 text-sm"
          aria-label={t('eke.users.statusFilter')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          data-testid="users-status-filter"
        >
          <option value="">{t('eke.users.allStatuses')}</option>
          <option value="active">{t('admin.active')}</option>
          <option value="inactive">{t('eke.users.disabled')}</option>
          <option value="locked">{t('admin.locked')}</option>
        </select>
        <button className="btn-primary" onClick={() => setModal({ mode: 'create', user: null })}>
          {t('admin.newUser')}
        </button>
      </div>

      {loading ? (
        <div className="card text-sm text-slate-500" role="status">
          {t('admin.loading')}
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400 dark:border-slate-800">
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t('admin.username')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.name')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.role')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.status')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-slate-500" colSpan={5}>
                    {users.length === 0 ? t('admin.noLogs') : t('eke.users.noMatch')}
                  </td>
                </tr>
              )}
              {visibleUsers.map((u) => (
                <tr
                  {...actionTarget}
                  key={u.id}
                  className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                >
                  <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">
                    {u.username}
                    {u.authProvider === 'ldap' && (
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {t('admin.directoryAccount')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{u.name}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {roleDisplayName(null, u.role, t)}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge u={u} t={t} />
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-2">
                      <ContextActions label={u.username} items={accountActions(u)} />
                      <button
                        data-context-delegate=""
                        className="btn-secondary !px-2.5 !py-1 text-xs"
                        title={u.authProvider === 'ldap' ? t('admin.directoryManaged') : undefined}
                        onClick={() => setModal({ mode: 'edit', user: u })}
                      >
                        {t('admin.edit')}
                      </button>
                      {statusOf(u) === 'locked' && (
                        <button
                          className="btn-secondary !px-2.5 !py-1 text-xs"
                          onClick={() => onUnlock(u.id)}
                        >
                          {t('admin.unlock')}
                        </button>
                      )}
                      {u.roleKey !== 'admin' && (
                        <button
                          className="btn-secondary !px-2.5 !py-1 text-xs"
                          onClick={() => onToggleActive(u)}
                        >
                          {u.isActive ? t('admin.deactivate') : t('admin.activate')}
                        </button>
                      )}
                      {u.roleKey !== 'admin' && u.id !== currentUser?.id && (
                        <button
                          className="btn-ghost !px-2.5 !py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                          onClick={() => onDelete(u)}
                        >
                          {t('admin.delete')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <UserForm
          mode={modal.mode}
          user={modal.user}
          roles={roles}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null)
            reload()
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}
