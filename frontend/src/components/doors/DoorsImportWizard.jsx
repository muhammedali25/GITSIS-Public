// ============================================================================
//  DoorsImportWizard.jsx — Klasik DOORS içe alma / yeniden içe alma (18 §7.2, §11). Mevcut yeniden içe aktarma
//  sihirbazının adımlarını ve bileşenlerini kullanır (Stepper, ReimportPreview, ReimportResult, FileDrop,
//  ChangeLinkField, templateUtils seçim yardımcıları): 1 profil + dosya (ReqIF / .reqifz / CSV / TSV) → 2 önizleme
//  (yazmaz: DOORS raporu + yeni / değişen / aynı / dosyada yok, engellenen satırlar) → seçmeli uygulama
//  (`fingerprint` ile; değişenler normal güncelleme yolundan, engellenen satır raporlanır, zorlanmaz) → 3 sonuç
//  (atlananlar + nedenleri, bağ modülü sonucu). ReqIF'te birden fazla modül varsa modül seçtirilir.
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import useRefreshAfterImport from '../../hooks/useRefreshAfterImport.js'
import { Badge, Button, Field, Input, Select } from '../ui/index.js'
import FileDrop from '../templates/FileDrop.jsx'
import { interchangeSizeError } from '../../utils/interchangeUpload.js'
import ChangeLinkField, { NO_CR } from '../changes/ChangeLinkField.jsx'
import ReimportPreview from '../reimport/ReimportPreview.jsx'
import ReimportResult from '../reimport/ReimportResult.jsx'
import { Stepper } from '../reimport/ReimportWizard.jsx'
import DoorsReport from './DoorsReport.jsx'
import { reqifMessage } from './ReqifSummary.jsx'
import { applyDoors, previewDoors } from '../../services/integrationService.js'
import {
  REIMPORT_ACCEPT,
  doorsFields,
  doorsKindOf,
  modulesOf,
  needsProfileItemType,
} from '../../utils/doorsUtils.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'
import {
  buildApplyBody,
  canApply,
  emptySelection,
  selectionCount,
} from '../../utils/templateUtils.js'
import { emitNotice } from '../../utils/notify.js'
import { typeLabel } from '../../utils/valueLabels.js'

export default function DoorsImportWizard(props) {
  return (
    <DoorsSession key={`${props.projectId}-${props.canManage}-${props.canDelete}`} {...props} />
  )
}

function DoorsSession({
  projectId,
  profiles,
  initialFile = null,
  canDelete = true,
  canManage = true,
}) {
  const { t, lang } = useLang()
  const { model } = useDataModel()
  const refreshProject = useRefreshAfterImport(projectId)
  const active = useMemo(() => profiles.filter((p) => p.isActive), [profiles])
  const [profileId, setProfileId] = useState('')
  const [step, setStep] = useState('file')
  const [file, setFile] = useState(null)
  const [module, setModule] = useState('')
  const [moduleOptions, setModuleOptions] = useState([])
  const [relations, setRelations] = useState(true)
  const [preview, setPreview] = useState(null)
  const [tab, setTab] = useState('changed')
  const [sel, setSel] = useState(emptySelection())
  const [reason, setReason] = useState('')
  const [abortOnError, setAbortOnError] = useState(false)
  const [changeNote, setChangeNote] = useState('')
  const [cr, setCr] = useState(NO_CR)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [result, setResult] = useState(null)
  const request = useRef({ pending: null })
  const handedFile = useRef(null)

  const profile = active.find((p) => p.id === profileId) || active[0] || null
  const currentProfileId = profile?.id
  const currentProfileVersion = profile?.version
  const kind = file ? doorsKindOf(file.name) : null
  const typeLabelOf = (k) => model.customLabelOf?.(k, lang) || typeLabel(k, t) || k
  useEffect(() => {
    if (!profileId && active[0]) setProfileId(active[0].id)
  }, [active, profileId])
  const profileModule = profile?.content?.csv?.moduleName || ''
  const moduleNeeded = kind === 'table' && !module.trim() && !profileModule

  useLayoutEffect(() => {
    const state = request.current
    return () => {
      state.pending = null
    }
  }, [])
  useLayoutEffect(() => {
    const state = request.current
    if (state.pending?.kind !== 'apply') setBusy(false)
    return () => {
      if (state.pending?.kind === 'preview') state.pending = null
    }
  }, [currentProfileId, currentProfileVersion])

  const take = useCallback(
    (f) => {
      if (request.current.pending?.kind === 'apply') return
      request.current.pending = null
      const sizeError = interchangeSizeError(f, lang)
      setFile(sizeError ? null : f)
      setError(sizeError)
      setBusy(false)
      setStale(false)
      setPreview(null)
      setResult(null)
      setModule('')
      setModuleOptions([])
      setStep('file')
    },
    [lang],
  )
  // Aynı devri yeniden işleme, sürmekte olan yazmanın sonucunu göster.
  useLayoutEffect(() => {
    if (handedFile.current === initialFile) return
    if (busy && request.current.pending?.kind === 'apply') return
    if (initialFile && step === 'result') return
    handedFile.current = initialFile
    if (initialFile) take(initialFile)
  }, [initialFile, take, busy, step])

  const runPreview = async () => {
    if (!canManage || !profile || !kind || moduleNeeded || request.current.pending) return
    const pending = { kind: 'preview' }
    request.current.pending = pending
    setBusy(true)
    setError('')
    setResult(null)
    setStep('file')
    try {
      const p = await previewDoors(projectId, profile.id, file, doorsFields({ module, relations }))
      if (request.current.pending !== pending) return
      setStale(false)
      setPreview({
        ...p,
        profileId: profile.id,
        profileVersion: profile.version,
        rows: p.rows?.map((row) => {
          const message = reqifMessage(row.code, lang)
          if (message) return { ...row, errors: [message] }
          if (!row.changes || lang !== 'en') return row
          return {
            ...row,
            changes: row.changes.map((c) => (c.structural ? { ...c, label: 'Image or table' } : c)),
          }
        }),
      })
      setSel(emptySelection())
      setReason('')
      setTab(
        p.counts?.changed
          ? 'changed'
          : p.counts?.new
            ? 'new'
            : p.missing?.length
              ? 'missing'
              : p.counts?.error
                ? 'error'
                : 'changed',
      )
      setStep('preview')
    } catch (e) {
      if (request.current.pending !== pending) return
      if (e?.code === 'DOORS_MODULE_REQUIRED') {
        const mods = modulesOf(e)
        setModuleOptions(mods)
        setError(mods.length ? t('int.doors.import.pickModule') : t('int.doors.import.typeModule'))
      } else
        setError(
          reqifMessage(e?.code, lang) ||
            integrationErrorText(e, t, t('int.doors.import.previewError')),
        )
    } finally {
      if (request.current.pending === pending) {
        request.current.pending = null
        setBusy(false)
      }
    }
  }

  const needsType = needsProfileItemType(preview, sel.new.size)
  const profileChanged =
    preview && (preview.profileId !== profile?.id || preview.profileVersion !== profile?.version)
  const applicable =
    canManage &&
    Boolean(preview && profile && kind) &&
    !busy &&
    !stale &&
    !profileChanged &&
    (canDelete || !sel.missing.size) &&
    canApply(sel, reason, { needsType: false }) &&
    !needsType

  const doApply = async () => {
    if (!applicable || request.current.pending) return
    const pending = { kind: 'apply' }
    request.current.pending = pending
    setBusy(true)
    setError('')
    try {
      const r = await applyDoors(projectId, profile.id, file, {
        ...doorsFields({ module, relations }),
        apply: buildApplyBody(preview, sel, reason),
        fingerprint: preview.fingerprint,
        changeNote: changeNote.trim() || undefined,
        abortOnError: abortOnError ? 'true' : undefined,
        reason: sel.missing.size ? reason.trim() : undefined,
        changeRequestId: cr.changeRequestId || undefined,
        extendScope: cr.changeRequestId && cr.extendScope ? 'true' : undefined,
      })
      if (request.current.pending !== pending) return
      setResult(r)
      setStep('result')
      refreshProject()
      if (!r.partial && !r.counts?.skipped)
        emitNotice('tpl.reimp.applied', 'success', { n: r?.counts?.applied ?? 0 })
    } catch (e) {
      if (request.current.pending !== pending) return
      if (e?.code === 'REIMPORT_CHANGED') setStale(true)
      setError(
        reqifMessage(e?.code, lang) || integrationErrorText(e, t, t('int.doors.import.applyError')),
      )
    } finally {
      if (request.current.pending === pending) {
        request.current.pending = null
        setBusy(false)
      }
    }
  }
  const restart = () => {
    setStep('file')
    setPreview(null)
    setResult(null)
    setFile(null)
    setError('')
    setStale(false)
    setModule('')
    setModuleOptions([])
    setCr(NO_CR)
  }

  // Sunucu önizleme ve uygulamayı proje lideri ya da `ingest_document` yetkisine bağlar (403).
  if (!canManage)
    return (
      <p
        className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
        role="status"
        data-testid="doors-import-noperm"
      >
        {t('int.doors.import.noPerm')}
      </p>
    )
  if (active.length === 0)
    return (
      <p
        className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
        data-testid="doors-import-noprofile"
      >
        {t('int.doors.import.noProfile')}
      </p>
    )
  const relApplied = result?.doors?.relationsApplied

  return (
    <div className="space-y-4" data-testid="doors-wizard">
      <Stepper step={step} t={t} />
      {error && (
        <p
          role="alert"
          data-testid="doors-import-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
          {stale && (
            <Button size="sm" className="ml-3" onClick={runPreview} data-testid="doors-refresh">
              {t('tpl.reimp.refresh')}
            </Button>
          )}
        </p>
      )}

      {step === 'file' && (
        <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4">
          <section
            className="grid gap-4 rounded-lg border border-ui-line bg-ui-surface p-4 md:grid-cols-2"
            aria-labelledby="doors-opt-h"
          >
            <h2 id="doors-opt-h" className="text-[13px] font-bold text-ui-text md:col-span-2">
              {t('int.doors.import.options')}
            </h2>
            <Field label={t('int.doors.import.profile')} help={t('int.doors.import.profileHint')}>
              <Select
                value={profile?.id || ''}
                onChange={(e) => setProfileId(e.target.value)}
                data-testid="doors-profile-select"
              >
                {active.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.key})
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <FileDrop
                accept={REIMPORT_ACCEPT}
                label={t('int.doors.import.drop')}
                hint={`${REIMPORT_ACCEPT.split(',').join(' · ')} · < 32 MiB`}
                fileName={file?.name}
                onFile={(next) => {
                  if (!busy) take(next)
                }}
                testId="doors-drop"
                compact
              />
              {file && !kind && (
                <p
                  role="alert"
                  className="mt-1 text-[13px] font-medium text-ui-err"
                  data-testid="doors-badtype"
                >
                  {t('tpl.err.INVALID_FILE')}
                </p>
              )}
            </div>
            {file && kind && (
              <>
                {(moduleOptions.length > 0 || kind === 'table') && (
                  <Field
                    label={t('int.doors.import.module')}
                    help={
                      kind === 'table'
                        ? t('int.doors.import.moduleHintTable')
                        : t('int.doors.import.moduleHint')
                    }
                    error={moduleNeeded && error ? t('int.doors.import.moduleRequired') : null}
                  >
                    {moduleOptions.length > 0 ? (
                      <Select
                        value={module}
                        onChange={(e) => setModule(e.target.value)}
                        data-testid="doors-module-select"
                      >
                        <option value="">{t('int.doors.import.pickModuleOption')}</option>
                        {moduleOptions.map((m) => (
                          <option key={m.id || m.name} value={m.name}>
                            {m.name} ({t('int.doors.report.nObjects', { n: m.objects ?? 0 })})
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        value={module}
                        placeholder={profileModule || '/Example/SRS'}
                        onChange={(e) => setModule(e.target.value)}
                        data-testid="doors-module-input"
                      />
                    )}
                  </Field>
                )}
                {kind === 'reqif' && (
                  <label className="flex items-start gap-2 self-end text-[13px]">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-brand-600"
                      checked={relations}
                      onChange={(e) => setRelations(e.target.checked)}
                      data-testid="doors-relations-toggle"
                    />
                    <span>
                      <span className="font-semibold">{t('int.doors.import.relations')}</span>
                      <span className="block text-[12px] text-ui-text-3">
                        {t('int.doors.import.relationsHint')}
                      </span>
                    </span>
                  </label>
                )}
                <p
                  className="rounded-md bg-ui-info-bg px-3 py-2 text-[12px] text-ui-info md:col-span-2"
                  data-testid="doors-promise"
                >
                  {t('int.doors.import.promise')}
                </p>
                <div className="md:col-span-2">
                  <Button
                    variant="soft"
                    disabled={moduleNeeded}
                    loading={busy}
                    onClick={runPreview}
                    data-testid="doors-preview-run"
                  >
                    {t('tpl.reimp.previewRun')}
                  </Button>
                </div>
              </>
            )}
          </section>
        </fieldset>
      )}

      {step === 'preview' && preview && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
            <span className="font-semibold text-ui-text">{file?.name}</span>
            <Badge tone="neutral">{profile?.name}</Badge>
            {preview.itemType && <Badge tone="info">{typeLabelOf(preview.itemType)}</Badge>}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setStep('file')}
              data-testid="doors-back"
            >
              {t('tpl.reimp.changeFile')}
            </Button>
          </div>
          {profileChanged && (
            <p role="alert" className="text-sm text-ui-warn">
              {reqifMessage('REIMPORT_CHANGED', lang)}
            </p>
          )}
          <DoorsReport preview={preview} />
          <ReimportPreview
            preview={preview}
            tab={tab}
            onTab={setTab}
            sel={sel}
            onSel={setSel}
            reason={reason}
            onReason={setReason}
            disabled={busy}
          />
          {needsType && (
            <p
              role="alert"
              className="text-[12px] font-medium text-ui-warn"
              data-testid="doors-need-type"
            >
              {t('int.doors.import.needType')}
            </p>
          )}
          <section
            className="flex flex-wrap items-end gap-4 rounded-lg border border-ui-line bg-ui-surface p-3"
            aria-label={t('tpl.reimp.applyBox')}
          >
            <div className="min-w-[240px] flex-1">
              <label
                htmlFor="doors-note"
                className="mb-1 block text-xs font-semibold text-ui-text-2"
              >
                {t('tpl.reimp.note')}
              </label>
              <input
                id="doors-note"
                value={changeNote}
                maxLength={300}
                onChange={(e) => setChangeNote(e.target.value)}
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
              />
            </div>
            <div className="w-72" data-testid="doors-cr">
              <ChangeLinkField
                projectId={projectId}
                entityType="requirement"
                value={cr}
                onChange={setCr}
                bulk
                autoLink={false}
              />
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={abortOnError}
                onChange={(e) => setAbortOnError(e.target.checked)}
                data-testid="doors-abort"
              />
              {t('tpl.reimp.abortOnError')}
            </label>
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-ui-text-2" data-testid="doors-selected">
                {t('tpl.reimp.selected', { n: selectionCount(sel) })}
              </span>
              <Button
                variant="soft"
                disabled={!applicable}
                loading={busy}
                onClick={doApply}
                data-testid="doors-apply"
              >
                {t('tpl.reimp.apply')}
              </Button>
            </div>
            {!canDelete && sel.missing.size > 0 && (
              <p className="text-[12px] text-ui-warn">{t('tpl.reimp.noDelete')}</p>
            )}
          </section>
        </div>
      )}

      {step === 'result' && result && (
        <div className="space-y-3">
          {result.partial && (
            <p role="status" className="rounded-md bg-ui-warn-bg p-3 text-sm text-ui-warn">
              {lang === 'en'
                ? 'Some content was not transferred. Review the object and link summaries before continuing.'
                : 'Bazı içerikler aktarılmadı. Devam etmeden önce nesne ve bağ özetlerini inceleyin.'}
            </p>
          )}
          <ReimportResult result={result} onRecheck={runPreview} busy={busy} />
          {result.partial && <DoorsReport preview={{ ...preview, doors: result.doors }} />}
          {relApplied && (
            <section
              className="rounded-lg border border-ui-line bg-ui-surface p-3"
              data-testid="doors-rel-result"
              aria-labelledby="doors-rel-h"
            >
              <h3 id="doors-rel-h" className="text-[13px] font-bold text-ui-text">
                {t('int.doors.result.relations')}
              </h3>
              <p className="mt-1 flex flex-wrap gap-1">
                <Badge tone="ok" glyph="✓">
                  {t('int.doors.result.created', { n: relApplied.created ?? 0 })}
                </Badge>
                <Badge tone="neutral">
                  {t('int.doors.result.existing', { n: relApplied.existing ?? 0 })}
                </Badge>
                <Badge
                  tone={relApplied.skipped ? 'warn' : 'neutral'}
                  glyph={relApplied.skipped ? '!' : ''}
                >
                  {t('int.doors.result.skipped', { n: relApplied.skipped ?? 0 })}
                </Badge>
              </p>
              {(relApplied.errors || []).length > 0 && (
                <ul
                  className="mt-2 list-disc pl-5 text-[12px] text-ui-err"
                  data-testid="doors-rel-errors"
                >
                  {relApplied.errors.slice(0, 20).map((er, i) => (
                    <li key={i}>
                      <span className="font-mono">{er.relationId || '?'}</span>:{' '}
                      {reqifMessage(er.code, lang) ||
                        (lang === 'en'
                          ? 'Check the endpoints, link direction and access permissions.'
                          : er.message || er.code)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <Button onClick={restart} data-testid="doors-restart">
            {t('tpl.reimp.again')}
          </Button>
        </div>
      )}
    </div>
  )
}
