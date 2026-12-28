// ============================================================================
//  ReimportWizard.jsx — "Mevcut gereksinimleri dosyadan güncelle" (13 §7, §12.5). Adımlar:
//  1 Dosya + eşleştirme → 2 Önizleme (yazmaz: yeni / değişen alan farkıyla / değişmeyen / dosyada yok,
//  kilit bilgisiyle) → kategori ve/veya satır seçimi (dosyada yok yalnız açık seçimle + gerekçe) →
//  3 Uygula → sonuç (uygulandı / engellendi, kodlar Türkçe, toplu iş kimliği). Uygulama kutusunda
//  Değişiklik Talebi seçicisi vardır (`changeRequestId` / `extendScope`, 13 §14.1): imzalı baseline'daki
//  satırlar seçilen talebe bağlı yazılır; "dosyada yok" satır bazında seçilir (`missing: { ids, reason }`).
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import WorkbookLossNotice from '../importHub/WorkbookLossNotice.jsx'
import { Button, Select } from '../ui/index.js'
import useDataModel from '../../hooks/useDataModel.js'
import useRefreshAfterImport from '../../hooks/useRefreshAfterImport.js'
import { ImportUndoAction } from '../importHub/ImportUndoPanel.jsx'
import FileDrop from '../templates/FileDrop.jsx'
import { interchangeSizeError } from '../../utils/interchangeUpload.js'
import ChangeLinkField, { NO_CR } from '../changes/ChangeLinkField.jsx'
import * as svc from '../../services/templateService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { listAttributes } from '../../services/dataService.js'
import { xlsxSheets } from '../../utils/importSniff.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { emitNotice } from '../../utils/notify.js'
import {
  SHEET_TARGETS,
  buildApplyBody,
  canApply,
  emptySelection,
  reimportKindOf,
  selectionCount,
  tplErrorText,
} from '../../utils/templateUtils.js'
import ReimportPreview from './ReimportPreview.jsx'
import ReimportResult from './ReimportResult.jsx'
import { reimportText } from './reimportText.js'

const ACCEPT = '.xlsx,.xls,.csv,.reqif,.reqifz,.xml'
const STEPS = ['file', 'preview', 'result']

export function Stepper({ step, t }) {
  const idx = STEPS.indexOf(step)
  return (
    <ol aria-label={t('tpl.reimp.steps')} className="flex flex-wrap items-center gap-2 text-[13px]">
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === idx ? 'step' : undefined}
          className={`flex items-center gap-1.5 ${i === idx ? 'font-bold text-ui-text' : 'text-ui-text-3'}`}
        >
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
              i < idx
                ? 'bg-ui-ok text-ui-bg'
                : i === idx
                  ? 'bg-ui-accent text-ui-accent-fg'
                  : 'bg-ui-surface-3 text-ui-text-2'
            }`}
          >
            {i < idx ? '✓' : i + 1}
          </span>
          {t(`tpl.reimp.step.${s}`)}
          {i < STEPS.length - 1 && <span aria-hidden="true" className="mx-1 h-px w-6 bg-ui-line" />}
        </li>
      ))}
    </ol>
  )
}

export default function ReimportWizard(props) {
  return <ProjectReimport key={props.projectId} {...props} />
}

function ProjectReimport({ projectId, initialFile = null, canDelete = true }) {
  const { t, lang } = useLang()
  const { model } = useDataModel()
  const [step, setStep] = useState('file')
  const [file, setFile] = useState(null)
  const [sheetInfo, setSheetInfo] = useState(null)
  const [matchMode, setMatchMode] = useState('text_id')
  const [matchAttr, setMatchAttr] = useState('')
  const [scopeMode, setScopeMode] = useState('auto')
  const [scopeDoc, setScopeDoc] = useState('')
  const [sheetName, setSheetName] = useState('')
  const [headerRow, setHeaderRow] = useState('')
  const [mapping, setMapping] = useState(null)
  const [attrDefs, setAttrDefs] = useState([])
  const refreshProject = useRefreshAfterImport(projectId)
  const [docs, setDocs] = useState([])
  const [preview, setPreview] = useState(null)
  const [tab, setTab] = useState('changed')
  const [sel, setSel] = useState(emptySelection())
  const [reason, setReason] = useState('')
  const { can } = useSafeAuth()
  const newType = model.authoringType('requirement', can)
  const [abortOnError, setAbortOnError] = useState(false)
  const [changeNote, setChangeNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [result, setResult] = useState(null)
  const [cr, setCr] = useState(NO_CR)
  const request = useRef({ pending: null })
  const handedFile = useRef(null)

  const kind = file ? reimportKindOf(file.name) : null
  const sheets = file && sheetInfo?.file === file ? sheetInfo.sheets : null

  useEffect(() => {
    let off = false
    queueMicrotask(() => {
      if (off) return
      Promise.resolve(listAttributes(projectId, 'requirement'))
        .then((r) => !off && setAttrDefs(Array.isArray(r) ? r : r?.data || []))
        .catch(() => {})
      Promise.resolve(listSpecDocuments(projectId))
        .then((r) => !off && setDocs(Array.isArray(r) ? r : r?.data || []))
        .catch(() => {})
    })
    return () => {
      off = true
    }
  }, [projectId])

  useLayoutEffect(() => {
    const state = request.current
    return () => {
      state.pending = null
    }
  }, [])

  const take = useCallback(
    (f) => {
      if (request.current.pending?.kind === 'apply') return
      request.current.pending = null
      const sizeError = interchangeSizeError(f, lang, reimportKindOf(f.name))
      setStale(false)
      setBusy(false)
      setFile(sizeError ? null : f)
      setSheetInfo((info) => (!sizeError && info?.file === f ? info : null))
      setError(sizeError)
      setPreview(null)
      setResult(null)
      setMapping(null)
      setSheetName('')
      setHeaderRow('')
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

  useLayoutEffect(() => {
    if (!file || !/\.xlsx$/i.test(file.name)) return
    let off = false
    queueMicrotask(async () => {
      if (off) return
      const found = await xlsxSheets(file)
      if (!off && found) setSheetInfo({ file, sheets: found.filter((s) => !s.hidden) })
    })
    return () => {
      off = true
    }
  }, [file])

  const fields = (extra = {}, columnMapping = mapping) => {
    const f = {
      matchBy: matchMode === 'text_id' ? 'text_id' : `attribute:${matchAttr}`,
      ...extra,
    }
    if (scopeMode === 'document' && scopeDoc) f.scope = { documentId: scopeDoc }
    if (kind === 'spreadsheet') {
      if (sheetName) f.sheetName = sheetName
      if (headerRow) f.headerRow = Number(headerRow)
      if (columnMapping) f.mapping = columnMapping
    }
    return f
  }

  const matchOk =
    (matchMode === 'text_id' || Boolean(matchAttr)) &&
    (scopeMode !== 'document' || Boolean(scopeDoc))
  const runPreview = async (mappingOverride) => {
    if (!kind || !matchOk || request.current.pending) return
    const sizeError = interchangeSizeError(file, lang, kind, { sheetName, headerRow })
    if (sizeError) {
      setError(sizeError)
      return
    }
    const pending = { kind: 'preview' }
    request.current.pending = pending
    setBusy(true)
    setError('')
    try {
      const p = await svc.reimportPreview(projectId, kind, file, fields({}, mappingOverride))
      if (request.current.pending !== pending) return
      if (mappingOverride) setMapping(mappingOverride)
      setStale(false)
      setPreview(p)
      setSel(emptySelection())
      setReason('')
      setTab(
        p.counts?.changed
          ? 'changed'
          : p.counts?.new
            ? 'new'
            : p.counts?.error
              ? 'error'
              : p.missing?.length
                ? 'missing'
                : 'unchanged',
      )
      setStep('preview')
    } catch (e) {
      if (request.current.pending === pending) setError(reimportText(e?.code) || tplErrorText(e, t))
    } finally {
      if (request.current.pending === pending) {
        request.current.pending = null
        setBusy(false)
      }
    }
  }

  const remap = (column, target) => {
    const cols = preview.columns || []
    const next = {}
    for (const c of cols) next[c.column] = c.column === column ? target : c.target || 'ignore'
    runPreview(next)
  }

  const needsType = sel.new.size > 0
  const applicable =
    Boolean(preview && kind) &&
    !busy &&
    !stale &&
    (!sel.missing.size || (canDelete && !preview?.missingBlocked)) &&
    canApply(sel, reason, { needsType, type: newType })
  const doApply = async () => {
    if (!applicable || request.current.pending) return
    const pending = { kind: 'apply' }
    request.current.pending = pending
    setBusy(true)
    setError('')
    try {
      const body = fields({
        apply: buildApplyBody(preview, sel, reason),
        fingerprint: preview.fingerprint,
        changeNote: changeNote.trim() || undefined,
        abortOnError: abortOnError ? 'true' : undefined,
        reason: sel.missing.size ? reason.trim() : undefined,
        type: needsType ? newType : undefined,
        changeRequestId: cr.changeRequestId || undefined,
        extendScope: cr.changeRequestId && cr.extendScope ? 'true' : undefined,
      })
      const r = await svc.reimportApply(projectId, kind, file, body)
      if (request.current.pending !== pending) return
      setResult(r)
      setStep('result')
      refreshProject()
      if (r?.counts?.skipped || r?.warnings?.length || r?.errors)
        emitNotice('toast.raw', 'info', { text: reimportText('partial') })
      else emitNotice('tpl.reimp.applied', 'success', { n: r?.counts?.applied ?? 0 })
    } catch (e) {
      if (request.current.pending !== pending) return
      if (e?.code === 'REIMPORT_CHANGED') setStale(true)
      if (e?.code === 'REIMPORT_BLOCKED' && e?.data?.blocked?.length) {
        setError(
          `${tplErrorText(e, t)} (${e.data.blocked
            .slice(0, 5)
            .map((b) => `${b.textId || b.id}: ${b.code}`)
            .join(', ')}${e.data.blocked.length > 5 ? '…' : ''})`,
        )
      } else setError(reimportText(e?.code) || tplErrorText(e, t))
    } finally {
      if (request.current.pending === pending) {
        request.current.pending = null
        setBusy(false)
      }
    }
  }

  // Talep gerektiren satırlar engellendiyse: önizlemeyi tazele (parmak izi değişti) ve talep seçerek yeniden uygula.
  // Sonuç adımında kalınmaz: önizleme başarısız olursa dosya adımı hata + yeniden önizle düğmesiyle görünür.
  const recheck = () => {
    setResult(null)
    setStep('file')
    runPreview()
  }

  const restart = () => {
    setStep('file')
    setPreview(null)
    setResult(null)
    setFile(null)
    setSheetInfo(null)
    setError('')
    setStale(false)
    setCr(NO_CR)
  }

  return (
    <div className="space-y-4" data-testid="reimport-wizard">
      <Stepper step={step} t={t} />
      {error && (
        <p
          role="alert"
          data-testid="reimport-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
          {stale && (
            <Button
              size="sm"
              className="ml-3"
              onClick={() => runPreview()}
              data-testid="reimport-refresh"
            >
              {t('tpl.reimp.refresh')}
            </Button>
          )}
        </p>
      )}

      {step === 'file' && (
        <div className="space-y-4">
          <FileDrop
            accept={ACCEPT}
            label={t('tpl.reimp.drop')}
            hint={`${t('tpl.reimp.dropHint')} · Excel/CSV < 20 MiB · ReqIF/ReqIFZ/XML < 32 MiB`}
            fileName={file?.name}
            onFile={take}
            disabled={busy}
            testId="reimport-drop"
          />
          {file && !kind && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="reimport-badtype"
            >
              {t('tpl.err.INVALID_FILE')}
            </p>
          )}
          {file && kind && (
            <fieldset
              className="grid min-w-0 gap-4 rounded-lg border border-ui-line bg-ui-surface p-4 md:grid-cols-2"
              disabled={busy}
              aria-labelledby="reimp-opt-h"
            >
              <h2 id="reimp-opt-h" className="text-[13px] font-bold text-ui-text md:col-span-2">
                {t('tpl.reimp.options')} — {t(`tpl.reimp.kind.${kind}`)}
              </h2>
              <fieldset>
                <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('tpl.reimp.matchBy')}
                </legend>
                <label className="flex items-center gap-2 py-0.5 text-[13px]">
                  <input
                    type="radio"
                    name="reimp-match"
                    checked={matchMode === 'text_id'}
                    onChange={() => setMatchMode('text_id')}
                    data-testid="match-textid"
                  />
                  {t('tpl.reimp.match.textId')}
                </label>
                <label className="flex items-center gap-2 py-0.5 text-[13px]">
                  <input
                    type="radio"
                    name="reimp-match"
                    checked={matchMode === 'attribute'}
                    onChange={() => setMatchMode('attribute')}
                    data-testid="match-attr"
                  />
                  {t('tpl.reimp.match.attribute')}
                </label>
                {matchMode === 'attribute' && (
                  <div className="mt-1 max-w-xs">
                    <label htmlFor="reimp-attr" className="sr-only">
                      {t('tpl.reimp.match.attrPick')}
                    </label>
                    <Select
                      id="reimp-attr"
                      value={matchAttr}
                      onChange={(e) => setMatchAttr(e.target.value)}
                      data-testid="match-attr-select"
                    >
                      <option value="">{t('tpl.reimp.match.attrPick')}</option>
                      {attrDefs
                        .filter((a) => !a.multiple)
                        .map((a) => (
                          <option key={a.key} value={a.key}>
                            {a.label || a.key}
                          </option>
                        ))}
                    </Select>
                  </div>
                )}
                <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.reimp.matchHint')}</p>
              </fieldset>
              <fieldset>
                <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('tpl.reimp.scope')}
                </legend>
                {['auto', 'document'].map((m) => (
                  <label key={m} className="flex items-center gap-2 py-0.5 text-[13px]">
                    <input
                      type="radio"
                      name="reimp-scope"
                      checked={scopeMode === m}
                      onChange={() => setScopeMode(m)}
                      data-testid={`scope-${m}`}
                    />
                    {t(`tpl.reimp.scope.${m}`)}
                  </label>
                ))}
                {scopeMode === 'document' && (
                  <Select
                    value={scopeDoc}
                    onChange={(e) => setScopeDoc(e.target.value)}
                    aria-label={t('tpl.reimp.scope.document')}
                    className="mt-1 max-w-sm"
                    data-testid="scope-doc"
                  >
                    <option value="">{t('tpl.reimp.scope.pickDoc')}</option>
                    {docs.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.title}
                      </option>
                    ))}
                  </Select>
                )}
                <p className="mt-1 text-[11px] text-ui-text-3">
                  {scopeMode === 'document' ? reimportText('scope') : t('tpl.reimp.scopeHint')}
                </p>
              </fieldset>
              {kind === 'spreadsheet' && (
                <div className="grid gap-3 md:col-span-2 md:grid-cols-3">
                  {sheets && sheets.length > 1 && (
                    <div>
                      <label
                        htmlFor="reimp-sheet"
                        className="mb-1 block text-xs font-semibold text-ui-text-2"
                      >
                        {t('tpl.reimp.sheet')}
                      </label>
                      <Select
                        id="reimp-sheet"
                        value={sheetName}
                        onChange={(e) => {
                          // Elle eşleştirme sütun sırasına göredir: başka sayfada geçersiz.
                          setSheetName(e.target.value)
                          setMapping(null)
                        }}
                        data-testid="reimp-sheet"
                      >
                        <option value="">{t('tpl.reimp.sheetAuto')}</option>
                        {sheets.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="reimp-header"
                      className="mb-1 block text-xs font-semibold text-ui-text-2"
                    >
                      {t('tpl.reimp.headerRow')}
                    </label>
                    <input
                      id="reimp-header"
                      type="number"
                      min={1}
                      value={headerRow}
                      placeholder={t('tpl.reimp.headerAuto')}
                      onChange={(e) => {
                        setHeaderRow(e.target.value)
                        setMapping(null)
                      }}
                      className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
                    />
                  </div>
                </div>
              )}
              <p
                className="rounded-md bg-ui-info-bg px-3 py-2 text-[12px] text-ui-info md:col-span-2"
                data-testid="reimport-promise"
              >
                {t('tpl.reimp.promise')}
              </p>
              <div className="md:col-span-2">
                <Button
                  variant="soft"
                  disabled={!matchOk}
                  loading={busy}
                  onClick={() => runPreview()}
                  data-testid="reimport-preview-run"
                >
                  {t('tpl.reimp.previewRun')}
                </Button>
              </div>
            </fieldset>
          )}
        </div>
      )}

      {step === 'preview' && preview && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
            <span className="font-semibold text-ui-text">{file?.name}</span>
            {preview.sheetName && <span>· {preview.sheetName}</span>}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStep('file')}
              disabled={busy}
              data-testid="reimport-back"
            >
              {t('tpl.reimp.changeFile')}
            </Button>
          </div>
          {kind === 'spreadsheet' && /\.xlsx$/i.test(file?.name || '') && (
            <WorkbookLossNotice structure={preview.structure} en={lang === 'en'} />
          )}
          {kind === 'spreadsheet' && preview.columns?.length > 0 && (
            <details
              className="rounded-lg border border-ui-line bg-ui-surface p-3"
              data-testid="reimport-columns"
            >
              <summary className="cursor-pointer text-[13px] font-semibold text-ui-text">
                {t('tpl.reimp.columns')}
              </summary>
              <ul className="mt-2 grid gap-2 md:grid-cols-3">
                {preview.columns.map((c) => (
                  <li key={c.column} className="flex items-center gap-2 text-[12px]">
                    <span className="min-w-0 flex-1 truncate font-semibold" title={c.header}>
                      {c.header || `#${c.column + 1}`}
                    </span>
                    <Select
                      value={c.target || 'ignore'}
                      disabled={busy}
                      aria-label={t('tpl.reimp.columnFor', { name: c.header })}
                      onChange={(e) => remap(c.column, e.target.value)}
                      className="!h-7 !w-40 !text-xs"
                      data-testid={`reimport-col-${c.column}`}
                    >
                      {SHEET_TARGETS.filter((x) => x !== 'attribute').map((x) => (
                        <option key={x} value={x}>
                          {t(`tpl.reimp.target.${x}`)}
                        </option>
                      ))}
                      {attrDefs.map((a) => (
                        <option key={a.key} value={`attribute:${a.key}`}>
                          {t('tpl.reimp.target.attribute')} · {a.label || a.key}
                        </option>
                      ))}
                    </Select>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.reimp.columnsHint')}</p>
            </details>
          )}
          <ReimportPreview
            preview={preview}
            tab={tab}
            onTab={setTab}
            sel={sel}
            onSel={setSel}
            reason={reason}
            onReason={setReason}
            disabled={busy}
            canDelete={canDelete}
          />
          <section
            className="flex flex-wrap items-end gap-4 rounded-lg border border-ui-line bg-ui-surface p-3"
            aria-label={t('tpl.reimp.applyBox')}
          >
            <div className="min-w-[240px] flex-1">
              <label
                htmlFor="reimp-note"
                className="mb-1 block text-xs font-semibold text-ui-text-2"
              >
                {t('tpl.reimp.note')}
              </label>
              <input
                id="reimp-note"
                value={changeNote}
                maxLength={300}
                onChange={(e) => setChangeNote(e.target.value)}
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
              />
            </div>
            <div className="w-72" data-testid="reimport-cr">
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
                data-testid="reimport-abort"
              />
              {t('tpl.reimp.abortOnError')}
            </label>
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-ui-text-2" data-testid="reimport-selected">
                {t('tpl.reimp.selected', { n: selectionCount(sel) })}
              </span>
              <Button
                variant="soft"
                disabled={!applicable}
                loading={busy}
                onClick={doApply}
                data-testid="reimport-apply"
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
          {result.undoneAt ? (
            <p role="status">{t('importUndo.done')}</p>
          ) : (
            <>
              <ReimportResult result={result} onRecheck={recheck} busy={busy} />
              {result.undoId && (
                <ImportUndoAction
                  projectId={projectId}
                  undoId={result.undoId}
                  onBusy={setBusy}
                  onUndone={() => setResult({ undoneAt: true })}
                />
              )}
            </>
          )}
          <Button disabled={busy} onClick={restart} data-testid="reimport-restart">
            {t('tpl.reimp.again')}
          </Button>
        </div>
      )}
    </div>
  )
}
