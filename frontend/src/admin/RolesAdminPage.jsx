// ============================================================================
//  RolesAdminPage.jsx — Admin konsolu: sistem rolleri + izin yönetimi (#101).
//  Sabit çekirdek roller (PM/SE/Dev/Admin) silinemez; pasifleştirilebilir.
//  Özel roller (isSystem=false) admin tarafından oluşturulabilir/silinebilir.
//  İzin düzenleme, proje tarafındaki 13 kademeli PermissionEditor ile yapılır;
//  ayrıca sistem yeteneği `create_project` (proje açabilir) ve rol açıklaması düzenlenir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import Modal from '../components/common/Modal.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import PermissionEditor from '../components/roles/PermissionEditor.jsx'
import { VISIBLE_PERMISSION_DEFS } from '../utils/permissions.js'
import { roleDescription, roleDisplayName } from '../utils/roles.js'
import { Badge } from '../components/ui/index.js'
import {
  createSystemRole,
  deleteSystemRole,
  listSystemRoles,
  updateSystemRole,
} from '../services/adminService.js'

// 13 kademeli izin sayilir; `create_project` (sistem yetenegi) ayri sutunda gosterilir.
function enabledCount(permissions) {
  if (!permissions) return 0
  return VISIBLE_PERMISSION_DEFS.filter((d) => permissions[d.key]?.enabled).length
}

// ---- Yeni (ozel) rol olusturma modal'i --------------------------------------
function CreateRoleModal({ onClose, onCreated }) {
  const { t } = useLang()
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await createSystemRole({ key: key.trim().toLowerCase(), name: name.trim() })
      onCreated()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const { requestClose, dialog: guardDialog } = useUnsavedGuard({
    open: true,
    dirty: key !== '' || name !== '',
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
          <button type="button" className="btn-secondary" onClick={requestClose}>
            {t('admin.cancel')}
          </button>
          <button type="submit" form="role-create-form" className="btn-primary" disabled={saving}>
            {t('admin.create')}
          </button>
        </>
      }
    >
      <form id="role-create-form" onSubmit={submit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        <div>
          <label className="label" htmlFor="role-key-input">
            {t('rolesAdmin.key')}
          </label>
          <input
            id="role-key-input"
            className="input font-mono"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="qa_engineer"
            required
            pattern="[a-z0-9_-]{2,32}"
            title="a-z 0-9 _ - (2-32 karakter)"
          />
          <p className="mt-1 text-xs text-slate-400">{t('rolesAdmin.keyHint')}</p>
        </div>
        <div>
          <label className="label" htmlFor="role-name-input">
            {t('rolesAdmin.name')}
          </label>
          <input
            id="role-name-input"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="QA Mühendisi"
            required
          />
        </div>
      </form>
      {guardDialog}
    </Modal>
  )
}

// ---- Ana bilesen: rol tablosu ------------------------------------------------
export default function RolesAdminPage() {
  const { t } = useLang()
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const { currentUser } = useAuth()
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // SystemRole
  const [creating, setCreating] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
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

  const onToggleActive = async (r) => {
    try {
      await updateSystemRole(r.key, { isActive: !r.isActive })
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  const onDelete = async (r) => {
    const ok = await askConfirm({
      title: t('rolesAdmin.deleteTitle'),
      message: t('rolesAdmin.deleteConfirm', { name: r.name }),
      confirmLabel: t('common.delete'),
    })
    if (!ok) return
    try {
      await deleteSystemRole(r.key)
      await reload()
    } catch (e) {
      setError(e.message)
    }
  }

  const onSavePermissions = async (r, perms, extra = {}) => {
    await updateSystemRole(r.key, { permissions: perms, ...extra })
    await reload()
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

      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">{t('rolesAdmin.subtitle')}</p>
        <button className="btn-primary" onClick={() => setCreating(true)}>
          {t('rolesAdmin.newRole')}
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
                  {t('rolesAdmin.name')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('rolesAdmin.key')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('rolesAdmin.permCount')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('rolesAdmin.createProject')}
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
              {roles.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-slate-400" colSpan={6}>
                    {t('admin.noLogs')}
                  </td>
                </tr>
              )}
              {roles.map((r) => (
                <tr
                  key={r.key}
                  className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                >
                  <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">
                    {roleDisplayName(r.key, r.name, t)}
                    {r.isSystem && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {t('rolesAdmin.system')}
                      </span>
                    )}
                    {r.description && (
                      <div
                        data-testid={`role-desc-${r.key}`}
                        className="mt-0.5 max-w-md text-[12px] font-normal text-slate-500 dark:text-slate-400"
                      >
                        {roleDescription(r, t)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.key}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {enabledCount(r.permissions)} / {VISIBLE_PERMISSION_DEFS.length}
                  </td>
                  <td className="px-4 py-2.5" data-testid={`role-createproject-${r.key}`}>
                    {r.permissions?.create_project?.enabled ? (
                      <Badge tone="ok" glyph="✓">
                        {t('rolesAdmin.createProject.yes')}
                      </Badge>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                        r.isActive
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {r.isActive ? t('admin.active') : t('admin.inactive')}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="btn-secondary !px-2.5 !py-1 text-xs"
                        onClick={() => setEditing(r)}
                      >
                        {t('rolesAdmin.editPerms')}
                      </button>
                      {/* Vazgeçilmez roller (pm, admin) sunucuda da pasifleştirilemez. */}
                      {r.key !== 'pm' && r.key !== 'admin' && (
                        <button
                          className="btn-secondary !px-2.5 !py-1 text-xs"
                          onClick={() => onToggleActive(r)}
                        >
                          {r.isActive ? t('admin.deactivate') : t('admin.activate')}
                        </button>
                      )}
                      {!r.isSystem && r.key !== currentUser?.roleKey && (
                        <button
                          className="btn-ghost !px-2.5 !py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                          onClick={() => onDelete(r)}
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

      {editing && (
        <PermissionEditor
          open
          role={editing}
          onClose={() => setEditing(null)}
          onSave={(perms, extra) => onSavePermissions(editing, perms, extra)}
        />
      )}
      {creating && (
        <CreateRoleModal
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            reload()
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}
