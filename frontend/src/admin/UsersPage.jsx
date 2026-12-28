// ============================================================================
//  UsersPage.jsx — Admin konsolu: kullanıcı yönetimi (Issue #90).
//  AdminLayout altında çalışır; /api/admin/users uçlarını kullanır.
//  Proje ekranlarından tamamen ayrıktır (admin persona ayrımı).
// ============================================================================
import { IconEdit } from '../components/common/Icons.jsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { emitNotice } from '../utils/notify.js'
import { roleDisplayName, roleErrorText, roleKeysOf } from '../utils/roles.js'
import { Badge, Button, EmptyState, SearchInput, Select } from '../components/ui/index.js'
import { useConfirm } from '../hooks/useDialogs.jsx'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import {
  createUser,
  listUsers,
  ownedDocuments,
  unlockUser,
  updateUser,
  deleteUser,
  listSystemRoles,
} from '../services/adminService.js'
import Modal from '../components/common/Modal.jsx'
import RolePicker from '../components/roles/RolePicker.jsx'
import { usePasswordPolicyState } from '../hooks/usePasswordPolicy.js'
import { MIN_PASSWORD_LENGTH, policyViolation, violationText } from '../utils/passwordPolicy.js'
import { AdminAction, AdminCount, AdminList, AdminNote, RowButton } from './AdminParts.jsx'
import PasswordResetRequests from './PasswordResetRequests.jsx'
import TempPasswordDialog, { TempPasswordField } from './TempPasswordDialog.jsx'

// Yalnız politika sunucudan gelene dek yedek alt sınır (sunucu asıl denetimi yapar; madde 45).
// UI-04: bosluksuz, makul uzunlukta kullanici adi / ad (tablo 9000 px'e genislemesin).
export const MAX_USERNAME_LENGTH = 64
export const MAX_NAME_LENGTH = 120

export function statusOf(u) {
  if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) return 'locked'
  if (!u.isActive) return 'inactive'
  return 'active'
}

/** Kişinin bütün rollerinin ekran adları, birincil rol önce. */
function userRoleNames(user, t, roles = []) {
  const keys = roleKeysOf(user)
  // Anahtarı olmayan çok eski kayıtlarda yalnız serbest metin rol vardır.
  if (!keys.length) return user.role ? [roleDisplayName(null, user.role, t)] : []
  return keys.map((key) =>
    roleDisplayName(
      key,
      roles.find((r) => r.key === key)?.name || (key === user.roleKey ? user.role : ''),
      t,
    ),
  )
}

/** Arama (kullanıcı adı, ad, e-posta, rol) + durum (active | inactive | locked) ve rol süzgeci. */
export function filterUsers(users, query, status, t, { role = '', roles = [] } = {}) {
  const q = (query || '').trim().toLocaleLowerCase('tr-TR')
  return users.filter((u) => {
    if (status && statusOf(u) !== status) return false
    if (role && !roleKeysOf(u).includes(role)) return false
    if (!q) return true
    return [u.username, u.name, u.email, u.role, ...(t ? userRoleNames(u, t, roles) : [])]
      .filter(Boolean)
      .some((v) => String(v).toLocaleLowerCase('tr-TR').includes(q))
  })
}

/** Olağan durum düz yazıdır; yalnız kapalı ve kilitli hesap rozet alır. */
function StatusBadge({ u, t }) {
  const s = statusOf(u)
  if (s === 'locked') return <Badge tone="warn">{t('admin.locked')}</Badge>
  if (s === 'inactive') return <Badge>{t('eke.users.disabled')}</Badge>
  return t('admin.active')
}

/** Roller hücresi: ilk ikisi ve kalanın sayısı. Tam liste ipucunda ve ekran okuyucudadır. */
function UserRoles({ names, t }) {
  if (names.length <= 2) return names.join(', ')
  const all = names.join(', ')
  return (
    <span title={all}>
      <span aria-hidden="true">
        {names.slice(0, 2).join(', ')} {t('admin.user.moreRoles', { n: names.length - 2 })}
      </span>
      <span className="sr-only">{all}</span>
    </span>
  )
}

const sameKeys = (a, b) => a.length === b.length && a.every((k) => b.includes(k))

// ---- Kullanici olusturma/duzenleme formu (modal) ---------------------------
//  Roller RolePicker ile secilir ve `roleKeys` tam liste olarak yalniz secim degistiyse
//  gonderilir. Alinan rol projelerde kullaniliyorsa sunucu 409 ile projeleri bildirir, onaydan
//  sonra ayni istek o projelerin kimlikleriyle yinelenir. Parola yalniz hesap acilirken
//  buradadir; var olan hesapta satir menusundeki "Parolayı sıfırla" kullanilir.
function UserForm({ mode, user, presetRole, roles, onClose, onSaved }) {
  const { t } = useLang()
  const { currentUser } = useAuth()
  const isEdit = mode === 'edit'
  const isDirectory = isEdit && user?.authProvider === 'ldap'
  const isSelf = isEdit && user?.id === currentUser?.id
  const held = roleKeysOf(user)
  const [form, setForm] = useState({
    username: user?.username || '',
    password: '',
    name: user?.name || '',
    email: user?.email || '',
    // Hesap acarken rol BOS baslar (ilk kurulum listesinden gelinirse Proje Yurutucusu secilidir).
    roleKeys: presetRole ? [presetRole] : held,
    grants: [],
  })
  const [error, setError] = useState('')
  // Tek alanı ilgilendiren hata o alanda yazar: { field: 'username' | 'email', text }.
  const [fieldError, setFieldError] = useState(null)
  const [saving, setSaving] = useState(false)
  const errorRef = useRef(null)
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const policyState = usePasswordPolicyState(!isEdit)
  const passwordRole = form.roleKeys.includes('admin') ? 'admin' : ''
  // Pencere uzundur, hata en üstte yazar.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])
  useEffect(() => {
    if (fieldError) document.getElementById(`user-${fieldError.field}`)?.focus()
  }, [fieldError])
  // Rolün işaretlenme sırası değişiklik sayılmaz.
  const snapshot = JSON.stringify({ ...form, roleKeys: [...form.roleKeys].sort() })
  const initial = useRef(snapshot)
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({
    open: true,
    dirty: snapshot !== initial.current,
    onClose,
  })
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }))
    setFieldError((e) => (e?.field === k ? null : e))
  }
  const fieldProps = (field) =>
    fieldError?.field === field
      ? { 'aria-invalid': true, 'aria-describedby': `user-${field}-error` }
      : {}
  const fieldMessage = (field) =>
    fieldError?.field === field && (
      <p id={`user-${field}-error`} role="alert" className="mt-1 text-xs font-medium text-ui-err">
        {fieldError.text}
      </p>
    )

  // Kayıt tamamlandıysa sunucunun döndürdüğü hesap, yönetici projelerden çıkarmayı
  // onaylamadıysa false.
  const send = async (body) => {
    try {
      return (await (isEdit ? updateUser(user.id, body) : createUser(body))) || {}
    } catch (err) {
      const projects = err.data?.projects
      if (err.code !== 'ROLE_USED_IN_PROJECTS' || !projects?.length) throw err
      // Çok eski üyelikte rol yazmaz: alınan bir rol yoktur, kişi projeye yeni rolüyle yeniden eklenir.
      const unset = projects.every((p) => !p.roleKey)
      const text = (key) =>
        t(`admin.user.${unset ? 'roleUnset' : 'roleUsed'}${key}`, {
          name: user?.name || form.name,
          projects: projects.map((p) => p.name).join(', '),
        })
      const ok = await askConfirm({
        title: text('Title'),
        message: unset ? text('Body') : `${text('Body')}\n\n${text('Keep')}`,
        confirmLabel: text('Confirm'),
      })
      // Yalnız pencerede yazılan projeler gider. Arada yenisi eklendiyse sunucu listeyle yeniden sorar.
      return ok ? send({ ...body, removeMemberships: projects.map((p) => p.id) }) : false
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setFieldError(null)
    const rolesChanged = !sameKeys(form.roleKeys, held)
    if (!isEdit && !/^\S+$/.test(form.username.trim())) {
      setFieldError({ field: 'username', text: t('admin.usernameInvalid') })
      return
    }
    if ((!isEdit || rolesChanged) && !form.roleKeys.length) {
      setError(t('admin.user.rolesRequired'))
      return
    }
    if (!isEdit) {
      // Sunucudaki yönetici politikası (madde 45); politika gelmediyse eski alt sınır.
      const v = policyViolation(form.password, policyState.policy, {
        roleKey: passwordRole,
        username: form.username,
      })
      if (v) {
        setError(violationText(v, t))
        return
      }
      if (!policyState.policy && form.password.length < MIN_PASSWORD_LENGTH) {
        setError(t('admin.passwordTooShort', { min: MIN_PASSWORD_LENGTH }))
        return
      }
    }
    setSaving(true)
    try {
      const body = isDirectory ? {} : { name: form.name.trim() }
      if (!isEdit || rolesChanged) body.roleKeys = form.roleKeys
      const grants = form.grants.filter((k) => form.roleKeys.includes(k))
      if (grants.length) body.grantRoleKeys = grants
      // E-posta (Aşama 2, isteğe bağlı): yalnız değiştiyse gönderilir; boş bırakmak temizler.
      if (!isDirectory && form.email.trim() !== (user?.email || ''))
        body.email = form.email.trim() || null
      if (!isEdit) {
        body.username = form.username.trim()
        body.password = form.password
      }
      if (!Object.keys(body).length) return onClose()
      const saved = await send(body)
      if (saved)
        onSaved({
          name: form.name.trim(),
          username: form.username.trim(),
          roleKeys: form.roleKeys,
          isActive: true,
          ...saved,
        })
      else setSaving(false)
    } catch (err) {
      // Hesapta yalnız kullanıcı adı benzersizdir.
      if (!isEdit && err.code === 'UNIQUE_VIOLATION')
        setFieldError({ field: 'username', text: t('admin.user.usernameTaken') })
      else if (err.code === 'INVALID_EMAIL')
        setFieldError({ field: 'email', text: t('review.prefs.invalidEmail') })
      else setError(roleErrorText(err, t))
      setSaving(false)
    }
  }

  return (
    <Modal
      persistent
      open
      onClose={saving ? () => {} : requestClose}
      title={isEdit ? t('admin.editTitle') : t('admin.createTitle')}
      maxWidth="max-w-2xl"
      footer={
        <>
          <button type="submit" form="user-form" className="btn-primary" disabled={saving}>
            {isEdit ? t('admin.save') : t('admin.create')}
          </button>
          <button type="button" className="btn-secondary" onClick={requestClose} disabled={saving}>
            {t('admin.cancel')}
          </button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        {error && (
          <div ref={errorRef} role="alert">
            <AdminNote tone="err" inline>
              {error}
            </AdminNote>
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
              {...fieldProps('username')}
              required
            />
            {fieldMessage('username')}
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
              {...fieldProps('email')}
            />
            {fieldMessage('email')}
            <p className="mt-1 text-xs text-ui-text-3">{t('admin.emailHint')}</p>
          </div>
        )}
        {isDirectory ? (
          <p className="text-[13px] text-ui-text-2">{t('admin.directoryManaged')}</p>
        ) : isSelf ? (
          <p className="text-[13px] text-ui-text-2">{t('admin.account.selfHint')}</p>
        ) : (
          !isEdit && (
            <div className="space-y-1">
              <TempPasswordField
                id="user-password"
                label={t('admin.password')}
                value={form.password}
                onChange={(v) => set('password', v)}
                policyState={policyState}
                roleKey={passwordRole}
                disabled={saving}
              />
              <p className="text-xs text-ui-text-3">{t('admin.user.createEffect')}</p>
            </div>
          )
        )}
        <RolePicker
          id="user-roles"
          roles={roles}
          value={form.roleKeys}
          onChange={(v) => set('roleKeys', v)}
          held={held}
          carried={user?.carriedRoleKeys}
          grants={form.grants}
          onGrantsChange={(v) => set('grants', v)}
        />
      </form>
      {confirmDialog}
      {guardDialog}
    </Modal>
  )
}

// ---- Kullanici tablosu ------------------------------------------------------
const NEW_ROW_MS = 3000
const NO_PROJECT_ROLES = ['admin', 'yonetici']
const notifySaved = (key, name) => emitNotice(key, 'success', { name }, { check: true })

export default function UsersPage({
  initialStatus = '',
  initialRole = '',
  createRequest = null,
  onCreateRequestTaken,
  renderOverview,
}) {
  const { t, lang } = useLang()
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const { currentUser } = useAuth()
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null) // { mode: 'create' | 'edit' | 'password', user }
  const [notice, setNotice] = useState('') // son hesap işleminin sonucu (parola hiçbir zaman yazılmaz)
  const openModal = (next) => {
    setNotice('')
    setModal(next)
  }
  useEffect(() => {
    if (!createRequest) return
    openModal({ mode: 'create', user: null, presetRole: createRequest.roleKey })
    onCreateRequestTaken?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest])
  const [newRow, setNewRow] = useState(null) // yeni açılan hesabın satırı kısa süre vurgulanır
  useEffect(() => {
    if (!newRow) return undefined
    const timer = setTimeout(() => setNewRow(null), NEW_ROW_MS)
    return () => clearTimeout(timer)
  }, [newRow])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState(initialStatus)
  const [roleFilter, setRoleFilter] = useState(initialRole)
  const searchRef = useRef(null)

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

  const onUnlock = async (u) => {
    try {
      await unlockUser(u.id)
      notifySaved('admin.saved.unlocked', u.name)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  // Hesap kapanınca sahipsiz kalacak dokümanlar. Bilgi verir, işlemi engellemez.
  const ownedText = async (u) => {
    try {
      const { total, documents } = await ownedDocuments(u.id)
      if (!total) return ''
      const lines = documents.map((d) => `• ${d.code} (${d.project})`)
      const more = total - documents.length
      if (more > 0) lines.push(t('eke.users.ownedMore', { n: more }))
      return `\n\n${t('eke.users.owned', { n: total })}\n${lines.join('\n')}\n\n${t('eke.users.ownedEffect')}`
    } catch {
      return `\n\n${t('eke.users.ownedFailed')}`
    }
  }

  // Aktif <-> devre disi gecisi (backend PATCH isActive).
  const onToggleActive = async (u) => {
    if (u.isActive) {
      const ok = await askConfirm({
        title: t('eke.users.deactivateTitle'),
        message: t('eke.users.deactivateConfirm', { username: u.username }) + (await ownedText(u)),
        confirmLabel: t('admin.deactivate'),
        tone: 'primary', // geri açılabilir, silme değildir
      })
      if (!ok) return
    }
    try {
      await updateUser(u.id, { isActive: !u.isActive })
      notifySaved(u.isActive ? 'admin.saved.disabled' : 'admin.saved.enabled', u.name)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  // Kalici silme — kendi hesabi ve ADMIN'ler korumali (backend da korur).
  const onDelete = async (u) => {
    const ok = await askConfirm({
      title: t('admin.deleteTitle'),
      message: `${t('admin.deleteConfirm', { username: u.username })} ${t('eke.users.deleteEffects')}${await ownedText(u)}`,
      confirmLabel: t('common.delete'),
    })
    if (!ok) return
    try {
      await deleteUser(u.id)
      notifySaved('admin.saved.deleted', u.name)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  const onAccountSaved = (user, created) => {
    setModal(null)
    if (!created) notifySaved('admin.saved.item', user.name)
    else {
      const { name } = user
      const keys = roleKeysOf(user)
      // Bu iki rol projeye üye olarak eklenmez, projeyle ilgili cümle yazılmaz.
      const noProject = keys.some((k) => NO_PROJECT_ROLES.includes(k))
      setNotice(
        [
          t(noProject ? 'admin.user.createdPlain' : 'admin.user.created', { name }),
          keys.includes('pm') && t('admin.user.createdLead', { name }),
        ]
          .filter(Boolean)
          .join(' '),
      )
      // Süzgeç yeni hesabı gizliyorsa kalkar.
      if (!filterUsers([user], query, statusFilter, t, { role: roleFilter, roles }).length) {
        setQuery('')
        setStatusFilter('')
        setRoleFilter('')
      }
      setNewRow(user.id || null)
    }
    reload()
  }

  const visibleUsers = filterUsers(users, query, statusFilter, t, { role: roleFilter, roles })
  // Süzgeçte yalnız birinde bulunan roller, sunucunun sırasıyla.
  const heldKeys = new Set([...users.flatMap(roleKeysOf), ...(roleFilter ? [roleFilter] : [])])
  const filterRoles = [
    ...roles.filter((r) => heldKeys.has(r.key)),
    ...[...heldKeys].filter((k) => !roles.some((r) => r.key === k)).map((key) => ({ key })),
  ]
  const clearFilters = () => {
    setQuery('')
    setStatusFilter('')
    setRoleFilter('')
    searchRef.current?.focus()
  }
  const accountActions = (user) => {
    const en = lang === 'en'
    const canChange = user.roleKey !== 'admin' && user.id !== currentUser?.id
    return [
      statusOf(user) === 'locked' && {
        key: 'unlock',
        label: en ? 'Unlock account' : 'Hesap kilidini aç',
        onSelect: () => onUnlock(user),
      },
      // Dizin hesabının parolası kurumundadır; kendi parolası "Hesabım" bölümünden değişir.
      user.authProvider !== 'ldap' &&
        user.id !== currentUser?.id && {
          key: 'password',
          label: t('admin.user.resetPassword'),
          onSelect: () => openModal({ mode: 'password', user }),
        },
      canChange && {
        key: user.isActive ? 'deactivate' : 'activate',
        label: user.isActive
          ? en
            ? 'Deactivate account'
            : 'Hesabı devre dışı bırak'
          : en
            ? 'Activate account'
            : 'Hesabı etkinleştir',
        onSelect: () => onToggleActive(user),
      },
      canChange && {
        key: 'delete',
        label: en ? 'Delete account' : 'Hesabı sil',
        danger: true,
        separatorBefore: true,
        onSelect: () => onDelete(user),
      },
    ]
  }

  return (
    <div className="gx-admin-page">
      <div role="status" className="empty:hidden" data-testid="users-notice">
        {notice && <AdminNote tone="ok">{notice}</AdminNote>}
      </div>
      {error && (
        <AdminNote
          tone="err"
          role="alert"
          action={
            <Button size="sm" onClick={reload}>
              {t('app.retry')}
            </Button>
          }
        >
          {error}
        </AdminNote>
      )}
      <AdminCount
        unit="adp.count.users"
        shown={visibleUsers.length}
        total={users.length}
        data-testid="users-count"
      />
      <AdminAction
        data-testid="users-create"
        onClick={() => openModal({ mode: 'create', user: null })}
      >
        {t('admin.newUser')}
      </AdminAction>

      {/* Madde 38: bekleyen "sifremi unuttum" istekleri (rozet + liste). */}
      <PasswordResetRequests
        onChanged={(result) => {
          if (result?.passwordFor)
            setNotice(t('admin.user.passwordReset', { name: result.passwordFor }))
          reload()
        }}
        roleKeyOf={(id) => users.find((u) => u.id === id)?.roleKey}
      />

      {renderOverview?.(users, roles, loading || !!error)}

      <div
        className="grid min-w-0 shrink-0 grid-cols-2 gap-2 lg:grid-cols-[minmax(0,1fr)_11rem_14rem]"
        role="search"
        aria-label={t('eke.users.filters')}
        data-testid="users-toolbar"
      >
        <SearchInput
          ref={searchRef}
          className="col-span-2 min-w-0 lg:col-span-1"
          aria-label={t('eke.users.search')}
          placeholder={t('eke.users.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="users-search"
        />
        <Select
          aria-label={t('eke.users.statusFilter')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          data-testid="users-status-filter"
        >
          <option value="">{t('eke.users.allStatuses')}</option>
          <option value="active">{t('admin.active')}</option>
          <option value="inactive">{t('eke.users.disabled')}</option>
          <option value="locked">{t('admin.locked')}</option>
        </Select>
        <Select
          aria-label={t('admin.user.roleFilter')}
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          data-testid="users-role-filter"
        >
          <option value="">{t('admin.user.allRoles')}</option>
          {filterRoles.map((r) => (
            <option key={r.key} value={r.key}>
              {roleDisplayName(r.key, r.name, t)}
            </option>
          ))}
        </Select>
      </div>

      {loading && !users.length ? (
        <p className="gx-wait px-4 text-[13px] text-ui-text-3" role="status">
          {t('admin.loading')}
        </p>
      ) : visibleUsers.length === 0 ? (
        !error && (
          <div className="card" data-testid="users-empty">
            <EmptyState
              illustration="search"
              title={users.length === 0 ? t('admin.noLogs') : t('eke.users.noMatch')}
              action={
                (query.trim() || statusFilter || roleFilter) && (
                  <Button data-testid="users-clear-filters" onClick={clearFilters}>
                    {t('adp.audit.clear')}
                  </Button>
                )
              }
            />
          </div>
        )
      ) : (
        <AdminList>
          <table className="gx-admin-table" data-testid="users-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.username')}</th>
                <th scope="col">{t('admin.name')}</th>
                <th scope="col" className="w-[36%]">
                  {t('admin.user.roles')}
                </th>
                <th scope="col" className="w-28">
                  {t('admin.status')}
                </th>
                <th scope="col" className="w-24">
                  <span className="sr-only">{t('admin.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.map((u) => (
                <tr
                  {...actionTarget}
                  key={u.id}
                  data-testid={`users-row-${u.id}`}
                  data-highlight={newRow === u.id ? '' : undefined}
                >
                  <td className="text-ui-text">
                    {u.username}
                    {u.authProvider === 'ldap' && (
                      <span className="ml-2 text-ui-text-3">{t('admin.directoryAccount')}</span>
                    )}
                  </td>
                  <td className="text-ui-text-2">{u.name}</td>
                  <td className="text-ui-text-2">
                    <UserRoles names={userRoleNames(u, t, roles)} t={t} />
                    {u.projectCount === 0 &&
                      !roleKeysOf(u).some((k) => NO_PROJECT_ROLES.includes(k)) && (
                        <span className="text-ui-text-3"> · {t('admin.user.noProject')}</span>
                      )}
                  </td>
                  <td className="text-ui-text-2">
                    <StatusBadge u={u} t={t} />
                  </td>
                  <td data-side="">
                    {/* Menüsü olmayan hesapta da kalem öbür satırlardakiyle aynı sütunda durur. */}
                    <div className="grid grid-cols-[repeat(2,auto)] items-center justify-end gap-1 lg:grid-cols-[1fr_2rem] lg:justify-items-end">
                      <RowButton
                        icon={IconEdit}
                        label={t('admin.edit')}
                        name={u.username}
                        data-testid={`users-edit-${u.id}`}
                        data-context-delegate=""
                        title={u.authProvider === 'ldap' ? t('admin.directoryManaged') : undefined}
                        onClick={() => openModal({ mode: 'edit', user: u })}
                      />
                      <ContextActions
                        label={`${t('admin.actions')} · ${u.username}`}
                        header={u.username}
                        testId={`users-actions-${u.id}`}
                        items={accountActions(u)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdminList>
      )}

      {modal?.mode === 'password' && (
        <TempPasswordDialog
          user={modal.user}
          submitLabel={t('admin.user.resetPassword')}
          onSubmit={(password) => updateUser(modal.user.id, { password })}
          onClose={() => setModal(null)}
          onDone={() => {
            setNotice(t('admin.user.passwordReset', { name: modal.user.name }))
            setModal(null)
            reload()
          }}
        />
      )}
      {modal && modal.mode !== 'password' && (
        <UserForm
          mode={modal.mode}
          user={modal.user}
          presetRole={modal.presetRole}
          roles={roles}
          onClose={() => setModal(null)}
          onSaved={(user) => onAccountSaved(user, modal.mode === 'create')}
        />
      )}
      {confirmDialog}
    </div>
  )
}
