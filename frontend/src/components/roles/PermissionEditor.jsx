// ============================================================================
//  PermissionEditor.jsx  —  Bir rolün adını, açıklamasını ve kademeli iznini düzenleme modalı.
//  Her izin bir açma/kapama düğmesi + (toggle olmayanlar için) hangi hiyerarşi
//  bileşenlerini kapsadığını seçen dinamik alt-panel içerir. Gizli izinler (gözden geçirme)
//  listelenmez ama gelen değerleri kayıtta aynen gönderilir (sunucu eksik anahtarı kapatır).
//  Kapsamsız bir izin açılınca bütün kapsamları seçilir. `notice`: pencerenin üstündeki durum satırı.
//  `children`: pencerenin altındaki bölüm (rolü devre dışı bırakma, silme).
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import RolePermissionMatrix from './RolePermissionMatrix.jsx'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import { roleDescription, roleDisplayName, roleErrorText } from '../../utils/roles.js'
import { IconCheck } from '../common/Icons.jsx'
import {
  PERMISSION_DEFS,
  SCOPE_ALL_KEYS,
  VISIBLE_PERMISSION_DEFS,
  scopeComponents,
  emptyPermissions,
} from '../../utils/permissions.js'

// Gelen izinleri tam sema ile birlestir (eksik anahtarlari tamamla).
function normalize(perms) {
  const base = emptyPermissions()
  if (!perms) return base
  for (const def of PERMISSION_DEFS) {
    const p = perms[def.key]
    if (!p) continue
    base[def.key] =
      def.scope === 'toggle'
        ? { enabled: Boolean(p.enabled) }
        : {
            enabled: Boolean(p.enabled),
            components: Array.isArray(p.components) ? [...p.components] : [],
          }
  }
  return base
}

// Keep the original representation of untouched, hidden and legacy entries.
function matrixValues(original, values, createProject) {
  const result = { ...original }
  for (const def of VISIBLE_PERMISSION_DEFS) {
    const { key } = def
    const old = original?.[key]
    const value = values[key]
    const before = old?.components ?? []
    const after = value.components ?? []
    const changed =
      def.scope !== 'toggle' &&
      (before.length !== after.length || after.some((id) => !before.includes(id)))
    if (changed || Boolean(old?.enabled) !== value.enabled) {
      result[key] = { ...old, enabled: value.enabled, ...(changed ? { components: after } : {}) }
    }
  }
  if (Boolean(original?.create_project?.enabled) !== createProject) {
    result.create_project = { ...original?.create_project, enabled: createProject }
  }
  return result
}

function Toggle({ on, onChange, label }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        on ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-600'
      }`}
      aria-pressed={on}
      aria-label={label}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`}
      />
    </button>
  )
}

export default function PermissionEditor({
  open,
  role,
  onClose,
  onSave,
  groupByTask = false,
  notice = '',
  children,
}) {
  const { t } = useLang()
  const [perms, setPerms] = useState(emptyPermissions())
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Sistem yetenegi (proje acabilir) ve rol aciklamasi — 13 kademeli izin DEGILDIR.
  const [createProject, setCreateProject] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const snapshot = JSON.stringify([perms, createProject, name, description])
  const initial = useRef(null)

  useEffect(() => {
    if (open) {
      const start = [
        normalize(role?.permissions),
        Boolean(role?.permissions?.create_project?.enabled),
        roleDisplayName(role?.key, role?.name, t),
        roleDescription(role, t),
      ]
      setPerms(start[0])
      setCreateProject(start[1])
      setName(start[2])
      setDescription(start[3])
      setSaveError('')
      initial.current = JSON.stringify(start)
    }
    // Form yalnız pencere açılırken ya da başka role geçince sıfırlanır; dil ya da rolün durumu
    // değişince yazılanlar kalır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, role?.key])

  const { requestClose, dialog: guardDialog } = useUnsavedGuard({
    open,
    dirty: initial.current !== null && snapshot !== initial.current,
    onClose,
  })

  const setEnabled = (key, on) =>
    setPerms((p) => {
      const next = { ...p[key], enabled: on }
      if (on && next.components && !next.components.length)
        next.components = [...SCOPE_ALL_KEYS[PERMISSION_DEFS.find((d) => d.key === key).scope]]
      return { ...p, [key]: next }
    })

  const toggleComponent = (key, compKey) =>
    setPerms((p) => {
      const cur = p[key].components || []
      const next = cur.includes(compKey) ? cur.filter((c) => c !== compKey) : [...cur, compKey]
      return { ...p, [key]: { ...p[key], components: next } }
    })

  const setAllComponents = (key, comps, all) =>
    setPerms((p) => {
      const visible = comps.map((c) => c.key)
      const retained = groupByTask ? p[key].components.filter((id) => !visible.includes(id)) : []
      return { ...p, [key]: { ...p[key], components: all ? [...retained, ...visible] : retained } }
    })

  const handleSave = async () => {
    const newName = name.trim()
    if (!newName) {
      setSaveError(t('rolesAdmin.nameRequired'))
      return
    }
    setSaving(true)
    setSaveError('')
    // Gösterilen çeviri değiştirilmediyse saklanan açıklama aynen geri gönderilir.
    const typed = description.trim()
    const unchanged = typed === roleDescription(role, t)
    try {
      // `create_project` yalniz bu bicimde gonderilir; admin rolunde sunucu acmayi reddeder.
      await onSave(
        groupByTask
          ? matrixValues(role.permissions, perms, createProject)
          : { ...perms, create_project: { enabled: createProject } },
        {
          description: unchanged ? (role.description || '').trim() : typed,
          // Çevrilmiş ad dokunulmadan kaydedilirse saklanan ad değişmez.
          ...(newName !== roleDisplayName(role.key, role.name, t) && { name: newName }),
        },
      )
      onClose()
    } catch (e) {
      // Hata yutulmaz: modal acik kalir, kullanici ne oldugunu gorur.
      setSaveError(roleErrorText(e, t) || t('perm.editor.saveError'))
    } finally {
      setSaving(false)
    }
  }

  if (!role) return null

  return (
    <Modal
      open={open}
      persistent
      onClose={saving ? () => {} : requestClose}
      title={t('perm.editor.title', { name: roleDisplayName(role.key, role.name, t) })}
      subtitle={t(groupByTask ? 'rolesAdmin.saveNote' : 'perm.editor.subtitle')}
      maxWidth="max-w-3xl"
      footer={
        <div className="ui-dialog-actions">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="btn-primary disabled:opacity-60"
          >
            <IconCheck size={16} /> {saving ? t('perm.editor.saving') : t('admin.save')}
          </button>
          <button type="button" onClick={requestClose} disabled={saving} className="btn-secondary">
            {t('common.cancel')}
          </button>
        </div>
      }
    >
      {notice && (
        <p role="status" className="mb-3 text-sm font-medium text-ui-ok" data-testid="perm-notice">
          {notice}
        </p>
      )}
      {saveError && (
        <p
          role="alert"
          data-testid="perm-save-error"
          className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
        >
          {saveError}
        </p>
      )}
      <div className="mb-3 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div>
          <label className="label" htmlFor="role-name">
            {t('rolesAdmin.name')}
          </label>
          <input
            id="role-name"
            data-testid="role-name-input"
            className="input text-sm"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="role-description">
            {t('perm.editor.description')}
          </label>
          <textarea
            id="role-description"
            data-testid="role-description-input"
            className="input min-h-[3.5rem] text-sm"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {t('perm.editor.createProject')}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {role.key === 'admin'
                ? t('perm.editor.createProject.adminNote')
                : t('perm.editor.createProject.desc')}
            </p>
          </div>
          <Toggle
            on={createProject && role.key !== 'admin'}
            label={t('perm.editor.createProject')}
            onChange={(v) => role.key !== 'admin' && setCreateProject(v)}
          />
        </div>
      </div>
      <div className="max-h-[50vh] space-y-2.5 overflow-y-auto pr-1">
        {groupByTask ? (
          <RolePermissionMatrix
            perms={perms}
            setEnabled={setEnabled}
            toggleComponent={toggleComponent}
            setAllComponents={setAllComponents}
            Toggle={Toggle}
          />
        ) : (
          VISIBLE_PERMISSION_DEFS.map((def, index) => {
            const state = perms[def.key]
            const comps = scopeComponents(def.scope)
            const hasPanel = def.scope !== 'toggle'
            const selected = state.components || []
            const allOn =
              hasPanel && comps.length > 0 && comps.every((c) => selected.includes(c.key))
            return (
              <div
                key={def.key}
                className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-100 text-xs font-bold text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
                        {index + 1}
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {t(def.labelKey)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {t(def.descKey)}
                    </p>
                  </div>
                  <Toggle
                    on={state.enabled}
                    label={t(def.labelKey)}
                    onChange={(v) => setEnabled(def.key, v)}
                  />
                </div>

                {hasPanel && state.enabled && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                        {t('perm.editor.scope')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAllComponents(def.key, comps, !allOn)}
                        className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
                      >
                        {allOn ? t('perm.editor.none') : t('perm.editor.all')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      {comps.map((c) => {
                        const on = selected.includes(c.key)
                        return (
                          <label
                            key={c.key}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                              on
                                ? 'border-brand-400 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-300'
                                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-400'
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-brand-600"
                              checked={on}
                              onChange={() => toggleComponent(def.key, c.key)}
                            />
                            {t(c.labelKey)}
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
      {children}
      {guardDialog}
    </Modal>
  )
}
