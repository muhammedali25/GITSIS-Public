import HeadingHelp from '../../../components/common/HeadingHelp.jsx'
// ============================================================================
//  LifecycleTab.jsx — Proje ayarları › "Yaşam döngüsü" sekmesi (5b, sözleşme 15 §3, §7).
//  Tanımlar (`GET /workflows`), seçili tanımın şeması + tabloları, görsel düzenleyici (`manage_data_model`),
//  kaydetmeden önce `POST /workflows/validate` (satır içi hata), `409 WORKFLOW_STATE_IN_USE` -> "yine de
//  kaydet" (force + gerekçe), yerleşik (henüz projeye alınmamış) tanım salt okunur + "Özelleştir",
//  silme (gerekçeli) ve tutarlılık (`GET /workflows/check`: tanımsız kalan saklı durumlar).
//  Kayıt sonrası yaşam döngüsü önbelleği düşürülür (tablo rozetleri yeniden okunur).
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useApp } from '../../../context/AppContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { useProject } from '../../../context/ProjectContext.jsx'
import { Badge, Button } from '../../../components/ui/index.js'
import ReasonModal from '../../../components/common/ReasonModal.jsx'
import useDataModel from '../../../hooks/useDataModel.js'
import * as svc from '../../../services/workflowService.js'
import { listRoles } from '../../../services/dataService.js'
import { invalidate } from '../../../utils/workflowStore.js'
import { errorText } from '../../../utils/errors.js'
import { typeLabel } from '../../../utils/valueLabels.js'
import {
  emptyWorkflow,
  fieldSlot,
  quickCheck,
  sameDraft,
  toDraft,
  toPayload,
  toUpdateBody,
} from '../../../utils/workflow.js'
import { useDocumentTypes } from '../../../components/spec/useSpecResources.js'
import WorkflowEditor from './WorkflowEditor.jsx'
import WorkflowView from './WorkflowView.jsx'

/** Sunucu / ön denetim hatalarını [{ field, message }] biçimine çevirir. */
function serverErrors(err, t, draft) {
  const code = err?.code
  const d = err?.data || {}
  if (code === 'INVALID_WORKFLOW')
    return [
      {
        field: fieldSlot(d.field || d.error?.field),
        message: d.error?.message || err.serverMessage || err.message,
      },
    ]
  if (code === 'WORKFLOW_TYPE_TAKEN')
    return [
      {
        field: 'appliesTo',
        message: t('wf.err.WORKFLOW_TYPE_TAKEN_BY', {
          type: d.type || '',
          key: d.workflowKey || '',
        }),
      },
    ]
  if (code === 'WORKFLOW_EXISTS') return [{ field: 'key', message: t('wf.err.WORKFLOW_EXISTS') }]
  if (code === 'WORKFLOW_DEFAULT_REQUIRED')
    return [{ field: 'isDefault', message: t('wf.err.WORKFLOW_DEFAULT_REQUIRED') }]
  return [{ field: 'root', message: errorText(err, t, draft ? t('wf.edit.saveFailed') : '') }]
}

export default function LifecycleTab() {
  const { t, lang } = useLang()
  const { can } = useAuth()
  const { attributeDefs } = useApp()
  const { activeProjectId: pid } = useProject()
  const { model } = useDataModel()
  const { types: docTypes } = useDocumentTypes(pid)
  const canManage = Boolean(can('manage_data_model'))

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [roles, setRoles] = useState([])
  const [selected, setSelected] = useState(null)
  const [mode, setMode] = useState('view') // 'view' | 'edit' | 'new'
  const [draft, setDraft] = useState(null)
  const [base, setBase] = useState(null)
  const [errors, setErrors] = useState([])
  const [banner, setBanner] = useState(null) // { kind: 'ok' | 'err', text, orphaned? }
  const [saving, setSaving] = useState(false)
  const [force, setForce] = useState(null) // { inUse }
  const [delOpen, setDelOpen] = useState(false)
  const [check, setCheck] = useState(null)

  const load = useCallback(async () => {
    if (!pid) return null
    setLoading(true)
    setLoadError('')
    try {
      const d = await svc.listWorkflows(pid)
      setData(d)
      setCheck({ invalidStoredStates: d.invalidStoredStates || [], version: d.version })
      return d
    } catch (err) {
      setLoadError(errorText(err, t, t('wf.loadFailed')))
      return null
    } finally {
      setLoading(false)
    }
  }, [pid, t])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    listRoles()
      .then((r) => Array.isArray(r) && setRoles(r))
      .catch(() => {})
  }, [])

  const workflows = useMemo(() => data?.workflows || [], [data])
  const current =
    workflows.find((w) => w.key === selected) || workflows.find((w) => w.isDefault) || workflows[0]
  useEffect(() => {
    if (!selected && current) setSelected(current.key)
  }, [selected, current])

  const usedBy = useMemo(() => {
    const m = {}
    for (const w of workflows)
      if (!w.isDefault && w.isActive !== false) for (const k of w.appliesTo || []) m[k] = w.key
    return m
  }, [workflows])

  const startEdit = (w) => {
    const d = toDraft(w)
    setDraft(d)
    setBase(toDraft(w))
    setErrors([])
    setBanner(null)
    setMode('edit')
  }
  const startNew = () => {
    const d = emptyWorkflow()
    setDraft(d)
    setBase(emptyWorkflow())
    setErrors([])
    setBanner(null)
    setMode('new')
  }
  const cancel = () => {
    setMode('view')
    setDraft(null)
    setErrors([])
  }
  const dirty = mode !== 'view' && draft && base && !sameDraft(draft, base)

  const qcErrors = (d) =>
    quickCheck(d).map((e) => ({
      field: e.field,
      message: t(`wf.qc.${e.code}`, e.params),
    }))

  const afterSave = async (res, key) => {
    invalidate(pid)
    const d = await load()
    setSelected(key)
    setMode('view')
    setDraft(null)
    setForce(null)
    const orphaned = res?.orphanedStates || []
    setBanner({
      kind: 'ok',
      text: t('wf.edit.saved', { v: d?.version ?? res?.version ?? '' }),
      orphaned,
    })
  }

  const save = async (forceOpts = null) => {
    const local = qcErrors(draft)
    setErrors(local)
    if (local.length) return
    setSaving(true)
    setBanner(null)
    try {
      const v = await svc.validateWorkflow(pid, toPayload(draft))
      if (v && v.ok === false) {
        setErrors([
          {
            field: fieldSlot(v.error?.field),
            message: v.error?.message || t('wf.edit.saveFailed'),
          },
        ])
        return
      }
      let res
      if (mode === 'new') {
        res = await svc.createWorkflow(pid, toPayload(draft))
      } else {
        const w = workflows.find((x) => x.key === draft.key)
        res = await svc.updateWorkflow(
          pid,
          draft.key,
          toUpdateBody(draft, {
            ...(w && !data?.isBuiltin && w.version != null ? { expectedVersion: w.version } : {}),
            ...(forceOpts || {}),
          }),
        )
      }
      await afterSave(res, draft.key)
    } catch (err) {
      if (err?.code === 'WORKFLOW_STATE_IN_USE') {
        setForce({ inUse: err.data?.inUse || [] })
        return
      }
      if (err?.code === 'VERSION_CONFLICT') {
        // Eski sürümle yeniden denemek sonsuza dek 409 verir: güncel tanımı yükle seçeneği sunulur
        // (başkasının değişikliği sessizce ezilmesin diye taslak yeni sürüme taşınmaz).
        setBanner({ kind: 'err', text: t('wf.edit.versionConflict'), conflict: true })
        return
      }
      setErrors(serverErrors(err, t, draft))
    } finally {
      setSaving(false)
    }
  }

  // VERSION_CONFLICT sonrası: sunucudaki güncel tanım yüklenir ve düzenleme onunla yeniden açılır.
  const reloadAfterConflict = async () => {
    const key = draft?.key
    invalidate(pid)
    const d = await load()
    const w = (d?.workflows || []).find((x) => x.key === key)
    if (w) startEdit(w)
    else cancel()
    setBanner({ kind: 'ok', text: t('tur2.conflict.reloaded') })
  }

  const remove = async (reason) => {
    try {
      await svc.deleteWorkflow(pid, current.key, reason)
      invalidate(pid)
      await load()
      setSelected(null)
      setDelOpen(false)
      setBanner({ kind: 'ok', text: t('wf.delete.done') })
    } catch (err) {
      if (err?.code === 'WORKFLOW_IN_USE') {
        setDelOpen(false)
        setBanner({
          kind: 'err',
          text: t('wf.err.WORKFLOW_IN_USE_HINT'),
          orphaned: err.data?.inUse || [],
        })
        return
      }
      throw err
    }
  }

  const refreshCheck = async () => {
    try {
      setCheck(await svc.checkWorkflows(pid))
    } catch (err) {
      setBanner({ kind: 'err', text: errorText(err, t, t('wf.loadFailed')) })
    }
  }

  const typeName = (k) => model.customLabelOf?.(k, lang) || typeLabel(k, t)
  const rowName = (r) => {
    const w = workflows.find((x) => x.key === r.workflowKey)
    const s = w?.states?.find((x) => x.key === r.state)
    return s ? (lang === 'en' && s.nameEn ? s.nameEn : s.name) : r.state
  }

  if (loading && !data) return <p className="text-sm text-ui-text-3">{t('app.loading')}</p>
  if (loadError && !data)
    return (
      <div className="space-y-2" data-testid="wf-load-error">
        <p role="alert" className="text-sm text-ui-err">
          {loadError}
        </p>
        <Button onClick={load}>{t('app.retry')}</Button>
      </div>
    )
  if (!data) return null

  const editing = mode !== 'view'
  const shownErrors = errors.filter((e) => e.field === 'root')

  return (
    <div className="space-y-3" data-testid="lifecycle-tab">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-semibold text-ui-text-2">{t('wf.version')}</span>
        <Badge tone="accent" data-testid="wf-version">
          {data.version}
        </Badge>
        {data.isBuiltin && (
          <Badge tone="neutral" data-testid="wf-builtin">
            {t('wf.builtin')}
          </Badge>
        )}
        {data.profile && (
          <span className="text-ui-text-3">
            {t('dm.profile')}:{' '}
            {t(`chain.proj.profile.${data.profile}`) !== `chain.proj.profile.${data.profile}`
              ? t(`chain.proj.profile.${data.profile}`)
              : data.profile}
          </span>
        )}
        {!canManage && (
          <span
            role="note"
            data-testid="wf-readonly"
            className="rounded bg-ui-info-bg px-2 py-0.5 text-xs font-semibold text-ui-info"
          >
            {t('wf.readonly')}
          </span>
        )}
      </div>
      {data.isBuiltin && (
        <p
          className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2"
          data-testid="wf-builtin-note"
        >
          {t('wf.builtinNote')}
        </p>
      )}
      {banner && (
        <div
          role={banner.kind === 'err' ? 'alert' : 'status'}
          data-testid="wf-banner"
          className={`rounded-md border px-3 py-2 text-[13px] ${banner.kind === 'err' ? 'border-ui-err bg-ui-err-bg text-ui-err' : 'border-ui-ok bg-ui-ok-bg text-ui-ok'}`}
        >
          <p className="font-semibold">{banner.text}</p>
          {banner.conflict && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-ui-text">
              <span>{t('tur2.conflict.reloadHint')}</span>
              <Button size="sm" onClick={reloadAfterConflict} data-testid="wf-conflict-reload">
                {t('tur2.conflict.reload')}
              </Button>
            </div>
          )}
          {banner.orphaned?.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-ui-text">
              {banner.orphaned.map((r, i) => (
                <li key={i}>
                  {t('wf.orphan.row', { n: r.count, type: typeName(r.type), state: r.state })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside aria-label={t('wf.list')} className="space-y-1.5" data-testid="wf-list">
          <ul className="space-y-1">
            {workflows.map((w) => (
              <li key={w.key}>
                <button
                  type="button"
                  onClick={() => {
                    cancel()
                    setSelected(w.key)
                  }}
                  disabled={editing}
                  aria-current={current?.key === w.key ? 'true' : undefined}
                  data-testid={`wf-item-${w.key}`}
                  className={`ui-focus w-full rounded-md border px-3 py-2 text-left text-[13px] disabled:opacity-60 ${current?.key === w.key ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line bg-ui-surface hover:bg-ui-surface-2'}`}
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-ui-text">{w.name}</span>
                    {w.isDefault && <Badge tone="accent">{t('wf.default')}</Badge>}
                    {w.isActive === false && <Badge tone="neutral">{t('wf.inactive')}</Badge>}
                  </span>
                  <span className="mt-0.5 block text-[12px] text-ui-text-3">
                    {t('wf.listMeta', { s: w.states.length, x: w.transitions.length })}
                    {w.isDefault && (w.appliesTo || []).length === 0
                      ? ` · ${t('wf.view.appliesAll')}`
                      : ` · ${(w.appliesTo || []).length} ${t('wf.types')}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {canManage && (
            <Button onClick={startNew} disabled={editing} className="w-full" data-testid="wf-new">
              {t('wf.new')}
            </Button>
          )}
        </aside>

        <section
          className="min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3"
          data-testid="wf-detail"
        >
          {current && (
            <>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-ui-text" data-testid="wf-detail-name">
                    {editing ? draft?.name || t('wf.new') : current.name}
                  </h2>
                  {!editing && current.description && (
                    <p className="text-[13px] text-ui-text-3">{current.description}</p>
                  )}
                </div>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    {!editing && (
                      <>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => startEdit(current)}
                          data-testid="wf-customize"
                        >
                          {data.isBuiltin ? t('wf.customize') : t('wf.edit.start')}
                        </Button>
                        {!data.isBuiltin && !current.isDefault && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setDelOpen(true)}
                            data-testid="wf-delete"
                          >
                            {t('wf.delete')}
                          </Button>
                        )}
                      </>
                    )}
                    {editing && (
                      <>
                        <Button
                          size="sm"
                          onClick={cancel}
                          disabled={saving}
                          data-testid="wf-cancel"
                        >
                          {t('form.cancel')}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => save()}
                          loading={saving}
                          disabled={!dirty && mode !== 'new'}
                          data-testid="wf-save"
                        >
                          {t('wf.edit.save')}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {shownErrors.length > 0 && (
                <p
                  role="alert"
                  data-testid="wf-save-error"
                  className="mb-2 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
                >
                  {shownErrors.map((e) => e.message).join(' ')}
                </p>
              )}
              {editing && draft ? (
                <>
                  <WorkflowEditor
                    draft={draft}
                    onChange={(d) => {
                      setDraft(d)
                      if (errors.length) setErrors([])
                    }}
                    isNew={mode === 'new'}
                    errors={errors}
                    model={model}
                    roles={roles}
                    attrDefs={(attributeDefs || []).filter((d) => d.entityType !== 'glossary')}
                    counts={current.storedStateCounts}
                    usedBy={usedBy}
                    docTypes={docTypes}
                  />
                </>
              ) : (
                <WorkflowView
                  workflow={current}
                  counts={current.storedStateCounts}
                  model={model}
                  roles={roles}
                  docTypes={docTypes}
                />
              )}
            </>
          )}
        </section>
      </div>

      {/* Tutarlılık: tanımsız kalan saklı durumlar */}
      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="wf-check"
        aria-labelledby="wf-check-h"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <HeadingHelp title={t('wf.check.title')} help={t('wf.check.desc')}>
              <h2 id="wf-check-h" className="text-sm font-bold text-ui-text">
                {t('wf.check.title')}
              </h2>
            </HeadingHelp>
          </div>
          <Button size="sm" onClick={refreshCheck} data-testid="wf-check-run">
            {t('wf.check.run')}
          </Button>
        </div>
        {(check?.invalidStoredStates || []).length === 0 ? (
          <p className="mt-2 text-[13px] text-ui-ok" data-testid="wf-check-ok">
            {t('wf.check.ok')}
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-[13px]" data-testid="wf-check-list">
            {check.invalidStoredStates.map((r, i) => (
              <li key={i} className="text-ui-text-2">
                <Badge tone="warn">{r.count}</Badge>{' '}
                {t('wf.check.row', { type: typeName(r.type), state: rowName(r) })}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Durum kullanımda: yine de kaydet (force + gerekçe) */}
      <ReasonModal
        open={Boolean(force)}
        onClose={() => setForce(null)}
        onConfirm={(reason) => save({ force: true, reason })}
        title={t('wf.force.title')}
        warning={
          force ? (
            <span data-testid="wf-force-list">
              {t('wf.force.warning')}
              <span className="mt-1 block text-[13px] font-normal">
                {force.inUse
                  .map((r) =>
                    t('wf.orphan.row', { n: r.count, type: typeName(r.type), state: r.state }),
                  )
                  .join(' · ')}
              </span>
            </span>
          ) : null
        }
        hint={t('wf.force.hint')}
        confirmLabel={t('wf.force.confirm')}
        tone="primary"
      />
      <ReasonModal
        open={delOpen}
        onClose={() => setDelOpen(false)}
        onConfirm={remove}
        title={t('wf.delete.title')}
        itemLabel={current?.name}
        hint={t('wf.delete.hint')}
      />
    </div>
  )
}
