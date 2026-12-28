// ============================================================================
//  RolesAdminPage.jsx — Admin konsolu: Roller (#101).
//  Hazır roller silinmez, devre dışı bırakılabilir (pm ve admin dışında). Yöneticinin
//  açtığı roller kullanılmıyorsa silinir. Ad, açıklama, izinler ve proje açma yeteneği
//  PermissionEditor ile düzenlenir; rolün durumu aynı pencerenin altındadır.
//  Yeni rol yalnız adı ve başlangıç yetkileriyle açılır, ardından yetki penceresi gelir.
//  Kişiye rol bu sayfada değil, Kullanıcılar bölümünde verilir.
// ============================================================================
import { BAR_ICONS } from '../components/common/actionIcons.js'
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import Modal from '../components/common/Modal.jsx'
import PermissionEditor from '../components/roles/PermissionEditor.jsx'
import { emitNotice } from '../utils/notify.js'
import { SCOPE_ALL_KEYS, emptyPermissions } from '../utils/permissions.js'
import { roleKeyFromName } from '../utils/roleKey.js'
import { groupRoles, roleDescription, roleDisplayName, roleErrorText } from '../utils/roles.js'
import { foldLoose } from '../utils/search.js'
import { counted } from '../utils/serverText.js'
import { Badge, Button, EmptyState, SearchInput } from '../components/ui/index.js'
import {
  AdminAction,
  AdminCount,
  AdminList,
  AdminLoading,
  AdminNote,
  RowButton,
} from './AdminParts.jsx'
import {
  createSystemRole,
  deleteSystemRole,
  listSystemRoles,
  updateSystemRole,
} from '../services/adminService.js'
import { windowTitle } from '../utils/uiHeading.js'

// Sunucu da bu rolleri kapatmaz.
const ALWAYS_OPEN = ['pm', 'admin']
const notifySaved = (key, name) => emitNotice(key, 'success', { name }, { check: true })

// ---- Yeni rol penceresi -------------------------------------------------------
// Kopyalanan yetkiler arasında proje açma hiçbir zaman gelmez, düzenleme penceresinden ayrıca verilir.
const NOT_COPIED = ['admin', 'yonetici']
const READ_ONLY = '' // seçimde "Yalnızca okuma"
function startPermissions(roles, copyKey) {
  const source = roles.find((r) => r.key === (copyKey || 'reader'))?.permissions
  return {
    ...(source || {
      ...emptyPermissions(),
      read: { enabled: true, components: [...SCOPE_ALL_KEYS.all] },
    }),
    create_project: { enabled: false },
  }
}

function CreateRoleModal({ roles, isTaken, onClose, onCreated }) {
  const { t } = useLang()
  const [name, setName] = useState('')
  const [copyKey, setCopyKey] = useState(READ_ONLY)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const sources = roles.filter((r) => r.isActive && !r.legacy && !NOT_COPIED.includes(r.key))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const typed = name.trim()
    if (!typed) {
      setError(t('rolesAdmin.nameRequired'))
      return
    }
    if (isTaken(typed)) {
      setError(t('rolesAdmin.nameTaken'))
      return
    }
    setSaving(true)
    const taken = roles.map((r) => r.key)
    const create = async (retry) => {
      const key = roleKeyFromName(typed, taken)
      const body = { key, name: typed, permissions: startPermissions(roles, copyKey) }
      try {
        return { ...body, ...(await createSystemRole(body)) }
      } catch (err) {
        // Anahtarı arada başka biri aldıysa bir kez yeni anahtarla denenir.
        if (!retry || err.code !== 'UNIQUE_VIOLATION') throw err
        taken.push(key)
        return create(false)
      }
    }
    try {
      onCreated(await create(true))
    } catch (err) {
      setError(roleErrorText(err, t))
      setSaving(false)
    }
  }

  const { requestClose, dialog: guardDialog } = useUnsavedGuard({
    open: true,
    dirty: name !== '' || copyKey !== READ_ONLY,
    onClose,
  })

  return (
    <Modal
      persistent
      open
      onClose={saving ? () => {} : requestClose}
      title={t('rolesAdmin.createTitle')}
      maxWidth="max-w-md"
      footer={
        <>
          <button type="submit" form="role-create-form" className="btn-primary" disabled={saving}>
            {t('admin.create')}
          </button>
          <button type="button" className="btn-secondary" onClick={requestClose}>
            {t('admin.cancel')}
          </button>
        </>
      }
    >
      <form id="role-create-form" onSubmit={submit} className="space-y-4">
        {error && (
          <AdminNote tone="err" inline role="alert">
            {error}
          </AdminNote>
        )}
        <div>
          <label className="label" htmlFor="role-name-input">
            {t('rolesAdmin.name')}
          </label>
          <input
            id="role-name-input"
            className="input"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="role-start">
            {t('rolesAdmin.start')}
          </label>
          <select
            id="role-start"
            className="input"
            value={copyKey}
            onChange={(e) => setCopyKey(e.target.value)}
          >
            <option value={READ_ONLY}>{t('rolesAdmin.start.read')}</option>
            <optgroup label={t('rolesAdmin.start.copy')}>
              {sources.map((r) => (
                <option key={r.key} value={r.key}>
                  {roleDisplayName(r.key, r.name, t)}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </form>
      {guardDialog}
    </Modal>
  )
}

// ---- Düzenleme penceresinin altı: devre dışı bırakma ve silme ----------------
function RoleStatus({ role, onToggled, onDeleted }) {
  const { t } = useLang()
  const { ask, dialog } = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canToggle = !ALWAYS_OPEN.includes(role.key)
  if (!canToggle && role.isSystem) return null

  const run = async (action) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(roleErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }
  const toggle = () =>
    run(async () => {
      const isActive = !role.isActive
      try {
        await updateSystemRole(role.key, { isActive })
      } catch (e) {
        // Kullanılan rol ancak kaç kişiyi etkilediği görüldükten sonra kapanır.
        if (e.code !== 'ROLE_CLOSE_CONFIRM') throw e
        const ok = await ask({
          title: t('rolesAdmin.closeTitle'),
          message: t('rolesAdmin.closeInUse', {
            people: e.data?.people ?? 0,
            projects: e.data?.projects ?? 0,
          }),
          confirmLabel: t('admin.deactivate'),
        })
        if (!ok) return
        await updateSystemRole(role.key, { isActive, confirmInUse: true })
      }
      await onToggled(isActive)
    })
  const remove = () =>
    run(async () => {
      const ok = await ask({
        title: windowTitle(t('rolesAdmin.deleteTitle')),
        message: t('rolesAdmin.deleteConfirm', { name: roleDisplayName(role.key, role.name, t) }),
        confirmLabel: t('common.delete'),
      })
      if (!ok) return
      await deleteSystemRole(role.key)
      await onDeleted()
    })

  return (
    <section
      aria-labelledby="role-status-title"
      data-testid="role-status"
      className="mt-4 space-y-3 border-t border-ui-line pt-3"
    >
      <h3 id="role-status-title" className="text-sm font-bold text-ui-text">
        {t('rolesAdmin.manageTitle')}
      </h3>
      {error && (
        <p role="alert" className="text-sm font-medium text-ui-err">
          {error}
        </p>
      )}
      {canToggle && (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm text-ui-text-2">
            {t(
              !role.isActive
                ? 'rolesAdmin.closed'
                : role.legacy
                  ? 'rolesAdmin.legacyNote'
                  : 'rolesAdmin.open',
            )}
          </p>
          <button
            type="button"
            className="btn-secondary btn-sm shrink-0"
            disabled={busy}
            onClick={toggle}
          >
            {role.isActive ? t('admin.deactivate') : t('admin.activate')}
          </button>
        </div>
      )}
      {!role.isSystem && (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm text-ui-text-2">{t('rolesAdmin.deletable')}</p>
          <button
            type="button"
            className="btn-ghost btn-sm shrink-0 text-rose-600 dark:text-rose-400"
            disabled={busy}
            onClick={remove}
          >
            {t('rolesAdmin.deleteTitle')}
          </button>
        </div>
      )}
      {dialog}
    </section>
  )
}

// ---- Ana bilesen: rol listesi ------------------------------------------------
export default function RolesAdminPage({ onShowPeople }) {
  const { t } = useLang()
  const [roles, setRoles] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState('') // yeni açılan rolün anahtarı

  const reload = useCallback(async () => {
    setError('')
    try {
      setRoles(await listSystemRoles())
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const nameOf = (role) => roleDisplayName(role.key, role.name, t)
  const needle = foldLoose(query).trim()
  // Eski roller yalnız kullanılıyorsa görünür.
  const listed = roles.filter((r) => !r.legacy || r.personCount > 0 || r.projectCount > 0)
  // Aynı adlı iki rol, kişiye rol verirken ayırt edilemez.
  const isTaken = (typed, ownKey) => {
    const wanted = foldLoose(typed).trim()
    return listed.some(
      (r) =>
        r.key !== ownKey && [r.name, nameOf(r)].some((n) => foldLoose(n || '').trim() === wanted),
    )
  }
  const groups = groupRoles(
    needle
      ? listed.filter((r) => foldLoose(`${nameOf(r)} ${roleDescription(r, t)}`).includes(needle))
      : listed,
  )

  return (
    <div className="gx-admin-page">
      <AdminCount
        unit="adp.count.roles"
        shown={groups.reduce((n, g) => n + g.roles.length, 0)}
        total={listed.length}
      />
      <AdminAction onClick={() => setCreating(true)}>{t('rolesAdmin.newRole')}</AdminAction>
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
      <SearchInput
        data-testid="admin-roles-search"
        aria-label={t('role.search')}
        placeholder={t('role.search')}
        className="shrink-0"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {loading ? (
        <AdminLoading />
      ) : !groups.length ? (
        <div className="card" role="status" data-testid="admin-roles-empty">
          <EmptyState
            illustration="search"
            title={t(needle ? 'role.noMatch' : 'rolesAdmin.empty')}
          />
        </div>
      ) : (
        <AdminList>
          <table className="gx-admin-table">
            <caption className="sr-only">{t('rolesAdmin.nav')}</caption>
            <thead>
              <tr>
                <th scope="col" className="w-[27%]">
                  {t('rolesAdmin.name')}
                </th>
                <th scope="col">{t('adp.roles.description')}</th>
                <th scope="col" className="w-24">
                  {t('rolesAdmin.peopleColumn')}
                </th>
                <th scope="col" className="w-28">
                  {t('admin.status')}
                </th>
                <th scope="col" className="gx-actions-1">
                  <span className="sr-only">{t('admin.actions')}</span>
                </th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key} data-testid={`admin-roles-group-${g.key}`}>
                <tr data-group="">
                  <th scope="rowgroup" colSpan={5}>
                    {t(g.key === 'legacy' ? 'rolesAdmin.legacyTitle' : `role.group.${g.key}`)}
                    {g.key === 'legacy' && (
                      <span className="font-normal text-ui-text-3">
                        {' · '}
                        {t('rolesAdmin.legacyNote')}
                      </span>
                    )}
                  </th>
                </tr>
                {g.roles.map((r) => {
                  const people = counted(t, 'rolesAdmin.people', r.personCount ?? 0)
                  return (
                    <tr key={r.key} data-testid={`role-item-${r.key}`}>
                      <td className="text-ui-text">{nameOf(r)}</td>
                      <td className="text-ui-text-2">
                        {r.description && (
                          <span data-testid={`role-desc-${r.key}`}>{roleDescription(r, t)}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-ui-text-2">
                        {r.personCount > 0 && onShowPeople ? (
                          <button
                            type="button"
                            className="ui-focus rounded text-ui-accent hover:underline"
                            aria-label={t('rolesAdmin.showPeople', {
                              role: nameOf(r),
                              n: r.personCount,
                            })}
                            onClick={() => onShowPeople(r.key)}
                          >
                            {people}
                          </button>
                        ) : (
                          people
                        )}
                      </td>
                      <td className="text-ui-text-2">
                        {r.isActive ? t('admin.active') : <Badge>{t('admin.inactive')}</Badge>}
                      </td>
                      <td data-side="">
                        <div className="flex justify-end">
                          <RowButton
                            icon={BAR_ICONS.edit}
                            label={t('rolesAdmin.edit')}
                            name={nameOf(r)}
                            aria-label={t('rolesAdmin.editRole', { role: nameOf(r) })}
                            onClick={() => setEditing(r)}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>
        </AdminList>
      )}

      {editing && (
        <PermissionEditor
          open
          groupByTask
          role={editing}
          notice={created === editing.key ? t('rolesAdmin.created', { name: nameOf(editing) }) : ''}
          onClose={() => {
            setEditing(null)
            setCreated('')
          }}
          onSave={async (permissions, extra) => {
            if (extra.name && isTaken(extra.name, editing.key))
              throw new Error(t('rolesAdmin.nameTaken'))
            await updateSystemRole(editing.key, { permissions, ...extra })
            notifySaved('admin.saved.item', extra.name || nameOf(editing))
            await reload()
          }}
        >
          <RoleStatus
            role={editing}
            onToggled={async (isActive) => {
              setEditing((r) => ({ ...r, isActive }))
              notifySaved(
                isActive ? 'admin.saved.enabled' : 'admin.saved.disabled',
                nameOf(editing),
              )
              await reload()
            }}
            onDeleted={async () => {
              notifySaved('admin.saved.deleted', nameOf(editing))
              setEditing(null)
              await reload()
            }}
          />
        </PermissionEditor>
      )}
      {creating && (
        <CreateRoleModal
          roles={roles}
          isTaken={isTaken}
          onClose={() => setCreating(false)}
          onCreated={(role) => {
            setCreating(false)
            setCreated(role.key)
            setEditing(role)
            reload()
          }}
        />
      )}
    </div>
  )
}
