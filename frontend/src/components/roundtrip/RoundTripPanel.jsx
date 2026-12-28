// ============================================================================
//  RoundTripPanel.jsx — Word gidiş-dönüş (13 §8, İP-7.8): "Dış inceleme için Word'e aktar" (kimlikler
//  içerik denetimlerinde gömülüdür; hangi düzenlemelerin anlaşıldığı açıklanır) ve "Dönen dosyayı içe
//  al" (kuru çalıştırma raporu → mod seçimi → sonuç + bağlar). Belgenin geçmiş dışa aktarımları durumuyla
//  listelenir. Doğrudan uygulama yalnız yazma izni varsa seçilebilir; varsayılan "Öneri olarak".
//  Seçili uygulama (T2-B): sunucu `opId` + `planHash` verdiyse satırlar seçilir, içe alma açık onay
//  ister ve istek `selectedOpIds` + `planHash` taşır; 409 ROUNDTRIP_PLAN_CHANGED gelirse seçim
//  bırakılır ve kuru çalıştırma tek eylemle yenilenir. `opId` yoksa eski akış aynen sürer.
// ============================================================================
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import useRefreshAfterImport from '../../hooks/useRefreshAfterImport.js'
import { Badge, Button, Select } from '../ui/index.js'
import FileDrop from '../templates/FileDrop.jsx'
import { interchangeSizeError } from '../../utils/interchangeUpload.js'
import {
  ChangeList,
  OriginalFile,
  SkippedList,
  isSelectable,
  roundTripReason,
  supportsSelection,
} from './RoundTripRows.jsx'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { formatDateTime } from '../../utils/format.js'
import { specDocumentPath } from '../../utils/routes.js'
import { reviewText } from './reviewText.js'
import * as svc from '../../services/templateService.js'
import {
  RT_COUNT_KEYS,
  roundTripLink,
  roundTripTarget,
  tplErrorText,
} from '../../utils/templateUtils.js'

function DocLink({ to, children, className = '' }) {
  const inRouter = useInRouterContext()
  const cls = `ui-focus rounded font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline ${className}`
  return inRouter ? (
    <Link to={to} className={cls}>
      {children}
    </Link>
  ) : (
    <a href={to} className={cls}>
      {children}
    </a>
  )
}

function targetPath(projectId, docId, r) {
  const tg = roundTripTarget(r)
  if (!tg) return null
  const base =
    tg.entityType === 'documentNode'
      ? specDocumentPath(projectId, docId, { node: tg.entityId })
      : specDocumentPath(projectId, docId, { item: tg.entityId })
  return r.threadId ? `${base}&thread=${encodeURIComponent(r.threadId)}` : base
}

const WRITTEN_STATUSES = new Set(['applied', 'created', 'proposed', 'reported', 'commented'])

function outcomeOf(result) {
  const rows = (result.results || []).filter((row) => row.status !== 'not_selected')
  const wrote = rows.some((row) => WRITTEN_STATUSES.has(row.status))
  if (rows.some((row) => row.status === 'skipped')) {
    return wrote || rows.some((row) => row.replayed) ? 'partial' : 'none'
  }
  if (rows.length && rows.every((row) => row.replayed)) return 'replayed'
  return wrote ? 'completed' : 'none'
}

function statusKey(row) {
  if (row.replayed) return 'replayed'
  if (row.status === 'proposed' && !row.proposalId && row.threadId) return 'thread'
  return row.status
}

export default function RoundTripPanel(props) {
  return <DocumentReview key={`${props.projectId}/${props.doc.id}`} {...props} />
}

function DocumentReview({
  projectId,
  doc,
  canExport = false,
  canApply = false,
  baselines = [],
  initialFile = null,
  onApplied,
}) {
  const { t, lang } = useLang()
  const refreshProject = useRefreshAfterImport(projectId)
  const docId = doc.id
  const [exports, setExports] = useState(null)
  const [outLang, setOutLang] = useState(lang === 'en' ? 'en' : 'tr')
  const [baselineId, setBaselineId] = useState('')
  const [exporting, setExporting] = useState(false)
  const [file, setFile] = useState(null)
  const [dry, setDry] = useState(null)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState('propose')
  const [result, setResult] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [resultLimit, setResultLimit] = useState(60)
  const [selected, setSelected] = useState(() => new Set())
  const [confirming, setConfirming] = useState(false)
  const [planChanged, setPlanChanged] = useState(false)
  const importRef = useRef(null)
  const request = useRef(0)
  const confirmRef = useRef(null)
  const refreshRef = useRef(null)
  const confirmId = useId()
  const allId = useId()
  const [error, setError] = useState('')

  const loadExports = useCallback(async () => {
    try {
      const r = await svc.listRoundTrips(projectId, docId)
      setExports(Array.isArray(r) ? r : r?.data || [])
    } catch {
      setExports([])
    }
  }, [projectId, docId])
  useEffect(() => {
    loadExports()
  }, [loadExports])

  const handedDone = useRef(false)
  useEffect(() => {
    if (initialFile && !handedDone.current) {
      handedDone.current = true
      pick(initialFile)
    }
    // yalnız devredilen dosya bir kez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile])

  const doExport = async () => {
    if (!canExport || exporting) return
    setExporting(true)
    setError('')
    try {
      const r = await svc.exportRoundTrip(projectId, docId, {
        lang: outLang,
        baselineId: baselineId || undefined,
      })
      saveBlob(r.blob, r.filename)
      emitNotice('tpl.rt.exported', 'success', { file: r.filename })
      await loadExports()
    } catch (e) {
      setError(tplErrorText(e, t))
    } finally {
      setExporting(false)
    }
  }

  const pick = async (f) => {
    const seq = ++request.current
    const sizeError = interchangeSizeError(f, lang)
    setFile(sizeError ? null : f)
    setDry(null)
    setResult(null)
    setShowAll(false)
    setConfirming(false)
    setPlanChanged(false)
    setSelected(new Set())
    setError(sizeError)
    if (sizeError) {
      setBusy(false)
      return
    }
    setBusy(true)
    try {
      const d = await svc.importRoundTrip(projectId, docId, f, { mode: 'propose', dryRun: true })
      if (seq !== request.current) return
      // Varsayılan: uygulanabilir her satır seçili (sunucu seçimi destekliyorsa).
      if (supportsSelection(d))
        setSelected(
          new Set(d.changes.filter((c) => isSelectable(c) && !c.formatOnly).map((c) => c.opId)),
        )
      setResultLimit(60)
      setDry(d)
    } catch (e) {
      if (seq === request.current) setError(tplErrorText(e, t))
    } finally {
      if (seq === request.current) setBusy(false)
    }
  }

  const doImport = async () => {
    if (busy || (mode === 'apply' && !canApply)) return
    setBusy(true)
    setError('')
    try {
      const r = await svc.importRoundTrip(projectId, docId, file, {
        mode,
        dryRun: false,
        ...(selectable
          ? {
              selectedOpIds: selectableIds.filter((id) => selected.has(id)),
              planHash: dry.planHash,
            }
          : {}),
      })
      setConfirming(false)
      setResult({ ...r, file })
      refreshProject()
      // Belgeye yeni düğüm eklenmiş olabilir: açık belge kendini yeniden okur.
      onApplied?.()
      const outcome = outcomeOf(r)
      if (r.warnings?.length) emitNotice('tpl.rt.importedWithWarning', 'info')
      else if (outcome === 'completed') emitNotice('tpl.rt.imported', 'success')
      else emitNotice(`tpl.rt.result.${outcome}`, 'info')
      await loadExports()
    } catch (e) {
      // Gerekçe penceresinden vazgeçildi: hiçbir şey yazılmadı, plan ve seçim olduğu gibi kalır.
      if (e?.cancelled) return
      setConfirming(false)
      if (e?.code === 'ROUNDTRIP_PLAN_CHANGED') {
        // Seçim korunmaz: eski plan geçersiz; kullanıcı kuru çalıştırmayı tek eylemle yeniler.
        setSelected(new Set())
        setPlanChanged(true)
      } else setError(tplErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  const selectable = supportsSelection(dry)
  const selectableIds = useMemo(
    () => (selectable ? dry.changes.filter(isSelectable).map((c) => c.opId) : []),
    [selectable, dry],
  )
  const selectedN = selectableIds.filter((id) => selected.has(id)).length
  const notWritableN = selectable ? dry.changes.length - selectableIds.length : 0
  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])
  useEffect(() => {
    if (planChanged) refreshRef.current?.focus()
  }, [planChanged])
  const cancelConfirm = () => {
    setConfirming(false)
    // Düğme yeniden çizildikten sonra odak geri verilir.
    setTimeout(() => importRef.current?.focus(), 0)
  }

  const total = useMemo(
    () => (dry ? RT_COUNT_KEYS.reduce((n, k) => n + (dry.counts?.[k] || 0), 0) : 0),
    [dry],
  )
  const staleN = dry?.counts?.stale || 0
  const nothing = dry && total === 0
  const reqChanges = dry?.changes || []
  const outcome = result && outcomeOf(result)
  const resultSummary = useMemo(() => {
    const counts = new Map()
    for (const r of result?.results || [])
      counts.set(statusKey(r), (counts.get(statusKey(r)) || 0) + 1)
    return [...counts]
  }, [result])

  return (
    <div className="space-y-4" data-testid="roundtrip-panel">
      {error && (
        <p
          role="alert"
          data-testid="rt-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}

      <fieldset
        hidden={!canExport}
        disabled={!canExport}
        aria-labelledby="rt-exp-h"
        className="rounded-lg border border-ui-line bg-ui-surface p-4"
      >
        <h2 id="rt-exp-h" className="text-[14px] font-bold text-ui-text">
          {t('tpl.rt.export.title')}
        </h2>
        <p className="mt-1 text-[13px] text-ui-text-2" data-testid="rt-explain">
          {t('tpl.rt.export.explain')}
        </p>
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.rt.understood')}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-ui-text-2">
              <li>{t('tpl.rt.understood.edit')}</li>
              <li>{t('tpl.rt.understood.add')}</li>
              <li>{t('tpl.rt.understood.delete')}</li>
              <li>{t('tpl.rt.understood.track')}</li>
              <li>{t('tpl.rt.understood.comment')}</li>
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.rt.notUnderstood')}</p>
            <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-ui-text-2">
              <li>{t('tpl.rt.not.tables')}</li>
              <li>{t('tpl.rt.not.tests')}</li>
              <li>{t('tpl.rt.not.controls')}</li>
              <li>{reviewText('formatHint')}</li>
            </ul>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="rt-lang" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('tpl.prof.lang')}
            </label>
            <Select
              id="rt-lang"
              value={outLang}
              onChange={(e) => setOutLang(e.target.value)}
              className="!w-32"
            >
              <option value="tr">Türkçe</option>
              <option value="en">English</option>
            </Select>
          </div>
          {baselines.length > 0 && (
            <div>
              <label htmlFor="rt-bl" className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('tpl.rt.baseline')}
              </label>
              <Select
                id="rt-bl"
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
                className="!w-56"
              >
                <option value="">{t('tpl.rt.live')}</option>
                {baselines.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.versionLabel || b.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <Button variant="soft" loading={exporting} onClick={doExport} data-testid="rt-export">
            {t('tpl.rt.export.run')}
          </Button>
        </div>
      </fieldset>

      <section
        aria-labelledby="rt-imp-h"
        className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-4"
      >
        <h2 id="rt-imp-h" className="text-[14px] font-bold text-ui-text">
          {t('tpl.rt.import.title')}
        </h2>
        <FileDrop
          accept=".docx"
          label={t('tpl.rt.import.drop')}
          hint={`${t('tpl.rt.import.hint')} · < 32 MiB`}
          fileName={file?.name}
          busy={busy && !dry}
          disabled={busy}
          onFile={pick}
          testId="rt-drop"
        />
        <div aria-live="polite" role="status">
          {busy && !dry && (
            <p className="text-[13px] text-ui-text-3">{t('tpl.rt.import.analysing')}</p>
          )}
        </div>

        {planChanged && !result && (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[13px] text-ui-text"
            data-testid="rt-plan-changed"
          >
            <p>{t('rtSelect.planChanged')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                ref={refreshRef}
                variant="soft"
                loading={busy}
                onClick={() => pick(file)}
                data-testid="rt-plan-refresh"
              >
                {t('rtSelect.planChanged.refresh')}
              </Button>
              <OriginalFile file={file} />
            </div>
          </div>
        )}

        {dry && !result && !planChanged && (
          <div className="space-y-3" data-testid="rt-dry">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <Badge tone={dry.exportRecord ? 'ok' : 'warn'} data-testid="rt-record">
                {dry.exportRecord ? t('tpl.rt.record.found') : t('tpl.rt.record.none')}
              </Badge>
              <Badge tone={dry.trackedChanges ? 'info' : 'neutral'} data-testid="rt-tracked">
                {dry.trackedChanges ? t('tpl.rt.tracked.yes') : t('tpl.rt.tracked.no')}
              </Badge>
              {dry.region && (!dry.region.begin || !dry.region.end) && (
                <Badge tone="warn">{t('tpl.rt.region.missing')}</Badge>
              )}
            </div>
            {(dry.warnings || []).length > 0 && (
              <ul
                className="space-y-1 rounded-md bg-ui-warn-bg px-3 py-2 text-[12px] text-ui-warn"
                data-testid="rt-warnings"
              >
                {dry.warnings.map((w, i) => (
                  <li key={i}>{roundTripReason(w, t)}</li>
                ))}
              </ul>
            )}
            {(dry.duplicates || []).length > 0 && (
              <p className="text-[12px] text-ui-warn" data-testid="rt-duplicates">
                {t('tpl.rt.duplicates', { n: dry.duplicates.length })}
              </p>
            )}
            <ul className="flex flex-wrap gap-2" aria-label={t('tpl.rt.counts')}>
              {RT_COUNT_KEYS.map((k) => (
                <li
                  key={k}
                  data-testid={`rt-count-${k}`}
                  data-value={dry.counts?.[k] || 0}
                  className="min-w-[96px] rounded-md border border-ui-line px-3 py-2"
                >
                  <span className="block text-xl font-bold tabular-nums leading-none text-ui-text">
                    {dry.counts?.[k] || 0}
                  </span>
                  <span className="mt-1 block text-[11px] font-semibold text-ui-text-3">
                    {t(`tpl.rt.count.${k}`)}
                  </span>
                </li>
              ))}
            </ul>
            {dry.review && (
              <div className="flex flex-wrap gap-2 text-xs" data-testid="rt-review-counts">
                {['skipped', 'conflicts', 'formatting'].map((key) =>
                  dry.review[key] > 0 ? (
                    <Badge key={key} tone="warn">
                      {reviewText(key)} · {dry.review[key]}
                    </Badge>
                  ) : null,
                )}
              </div>
            )}
            {nothing && !reqChanges.length && !dry.warnings?.length && (
              <p className="text-[13px] text-ui-text-2" data-testid="rt-nothing">
                {t('tpl.rt.nothing')}
              </p>
            )}
            {staleN > 0 && (
              <p
                role="alert"
                className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[12px] text-ui-text"
                data-testid="rt-stale-note"
              >
                {t('tpl.rt.staleNote', { n: staleN })}
              </p>
            )}
            <OriginalFile file={file} />
            {reqChanges.length > 0 && (
              <ChangeList
                changes={reqChanges}
                selection={
                  selectable
                    ? {
                        selected,
                        onChange: (next) => {
                          setSelected(next)
                          setConfirming(false)
                        },
                      }
                    : null
                }
              />
            )}

            {!nothing && (
              <fieldset className="rounded-lg border border-ui-line p-3" data-testid="rt-modes">
                <legend className="px-1 text-xs font-semibold text-ui-text-2">
                  {t('tpl.rt.mode')}
                </legend>
                <label className="flex items-start gap-2 py-0.5 text-[13px]">
                  <input
                    type="radio"
                    name="rt-mode"
                    checked={mode === 'propose'}
                    onChange={() => {
                      setMode('propose')
                      setConfirming(false)
                    }}
                    data-testid="rt-mode-propose"
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-semibold">{t('tpl.rt.mode.propose')}</span>{' '}
                    <Badge tone="ok">{t('tpl.rt.mode.default')}</Badge>
                    <span className="block text-[12px] text-ui-text-3">
                      {t('tpl.rt.mode.propose.hint')}
                    </span>
                  </span>
                </label>
                <label
                  className={`flex items-start gap-2 py-0.5 text-[13px] ${canApply ? '' : 'opacity-60'}`}
                >
                  <input
                    type="radio"
                    name="rt-mode"
                    checked={mode === 'apply'}
                    disabled={!canApply}
                    onChange={() => {
                      setMode('apply')
                      setConfirming(false)
                    }}
                    data-testid="rt-mode-apply"
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-semibold">{t('tpl.rt.mode.apply')}</span>
                    <span className="block text-[12px] text-ui-text-3">
                      {canApply ? t('tpl.rt.mode.apply.hint') : t('tpl.rt.mode.apply.denied')}
                    </span>
                  </span>
                </label>
              </fieldset>
            )}
            {mode === 'apply' && dry.reasonRequired && !nothing && (
              <p className="text-[12px] text-ui-text-2" data-testid="rt-reason-note">
                {t('imp.rt.reason')}
              </p>
            )}
            {selectable && selectedN === 0 && !nothing && (
              <p className="text-[12px] text-ui-text-2" data-testid="rt-select-empty">
                {t('rtSelect.import.empty')}
              </p>
            )}
            {selectable && confirming ? (
              <div
                ref={confirmRef}
                tabIndex={-1}
                role="alertdialog"
                aria-labelledby={confirmId}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !busy) {
                    e.stopPropagation()
                    cancelConfirm()
                  }
                }}
                className="ui-focus space-y-2 rounded-lg border border-ui-accent/50 bg-ui-surface-2 p-3 text-[13px] text-ui-text"
                data-testid="rt-confirm"
              >
                <p id={confirmId} className="font-bold">
                  {t('rtSelect.confirm.title')}
                </p>
                <ul className="space-y-0.5">
                  <li data-testid="rt-confirm-selected">
                    {t('rtSelect.confirm.selected', { n: selectedN })}
                  </li>
                  <li data-testid="rt-confirm-not-selected">
                    {t('rtSelect.confirm.notSelected', { n: selectableIds.length - selectedN })}
                  </li>
                  <li data-testid="rt-confirm-stale">
                    {t('rtSelect.confirm.stale', { n: notWritableN })}
                  </li>
                </ul>
                <p className="text-[12px] text-ui-text-2" data-testid="rt-confirm-mode">
                  {t(`rtSelect.confirm.mode.${mode}`)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="soft"
                    loading={busy}
                    onClick={doImport}
                    data-testid="rt-confirm-ok"
                  >
                    {t('rtSelect.confirm.ok')}
                  </Button>
                  <Button disabled={busy} onClick={cancelConfirm} data-testid="rt-confirm-cancel">
                    {t('rtSelect.confirm.cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                ref={importRef}
                variant="soft"
                disabled={
                  nothing || (mode === 'apply' && !canApply) || (selectable && selectedN === 0)
                }
                loading={busy}
                onClick={selectable ? () => setConfirming(true) : doImport}
                data-testid="rt-import"
              >
                {selectable
                  ? t('rtSelect.import', { n: selectedN })
                  : mode === 'apply'
                    ? t('tpl.rt.import.apply')
                    : t('tpl.rt.import.propose')}
              </Button>
            )}
          </div>
        )}

        {result && (
          <div className="space-y-2" data-testid="rt-result" role="status" aria-live="polite">
            {result.warnings?.length > 0 && (
              <ul
                className="space-y-1 rounded-md bg-ui-warn-bg px-3 py-2 text-[12px] text-ui-warn"
                data-testid="rt-result-warnings"
              >
                {result.warnings.map((warning, i) => (
                  <li key={i}>{roundTripReason(warning, t)}</li>
                ))}
              </ul>
            )}
            <p
              className={`rounded-md px-3 py-2 text-[13px] font-semibold ${outcome === 'completed' && !result.warnings?.length ? 'bg-ui-ok-bg text-ui-ok' : 'bg-ui-surface-2 text-ui-text'}`}
            >
              {t(`tpl.rt.result.${outcome}`)}
            </p>
            <ul
              className="flex flex-wrap gap-2 text-[12px]"
              aria-label={t('rtReduce.result.summary')}
              data-testid="rt-result-summary"
            >
              {resultSummary.map(([key, n]) => (
                <li key={key} data-status={key}>
                  <Badge
                    tone={
                      key === 'skipped'
                        ? 'err'
                        : key === 'replayed' || key === 'unchanged' || key === 'not_selected'
                          ? 'neutral'
                          : 'ok'
                    }
                  >
                    {n} · {t(`tpl.rt.status.${key}`)}
                  </Badge>
                </li>
              ))}
            </ul>
            <SkippedList results={result.results || []} changes={reqChanges} />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                aria-expanded={showAll}
                aria-controls={allId}
                onClick={() => setShowAll((v) => !v)}
                data-testid="rt-result-all-toggle"
              >
                {showAll
                  ? t('rtReduce.result.all.hide')
                  : t('rtReduce.result.all.open', { n: (result.results || []).length })}
              </Button>
              <OriginalFile file={result.file} />
            </div>
            {showAll && (
              <div id={allId} className="max-w-full overflow-x-auto" data-testid="rt-result-all">
                <table className="w-full text-left text-[13px]">
                  <caption className="sr-only">{t('tpl.rt.result.table')}</caption>
                  <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                    <tr>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.rt.col.op')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.rt.col.item')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.rt.col.status')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.rt.col.link')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(result.results || []).slice(0, resultLimit).map((r, i) => {
                      const link = roundTripLink(r)
                      const to = targetPath(projectId, docId, r)
                      return (
                        <tr
                          key={i}
                          data-testid="rt-result-row"
                          data-status={r.status}
                          className="border-t border-ui-line align-top"
                        >
                          <td className="px-2 py-1.5">
                            {t(`tpl.rt.op.${r.op}`)}
                            {r.authors?.length > 0 && (
                              <span
                                className="block text-[11px] text-ui-text-2"
                                data-testid="rt-result-authors"
                              >
                                {t('tpl.rt.authors', { names: r.authors.join(', ') })}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="whitespace-nowrap font-mono font-semibold">
                              {r.code || '—'}
                            </span>
                            {r.field && (
                              <span className="ml-1 text-[11px] text-ui-text-3">
                                {t(`tpl.rt.field.${r.field}`)}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <Badge
                              tone={
                                r.status === 'skipped'
                                  ? 'err'
                                  : r.status === 'unchanged' || r.status === 'not_selected'
                                    ? 'neutral'
                                    : 'ok'
                              }
                            >
                              {t(`tpl.rt.status.${statusKey(r)}`)}
                            </Badge>
                            {r.reason && (
                              <span className="ml-1 text-[11px] text-ui-text-3">
                                {roundTripReason(r.reason, t)}
                              </span>
                            )}
                            {r.message && (
                              <span className="block text-[12px] text-ui-text-2">{r.message}</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            {to && link ? (
                              <DocLink to={to} className="text-[12px]">
                                {link.kind === 'proposal'
                                  ? t('tpl.rt.link.proposal', { code: link.code || '' })
                                  : link.kind === 'thread'
                                    ? t('tpl.rt.link.thread')
                                    : link.kind === 'item'
                                      ? t('tpl.rt.link.item')
                                      : t('tpl.rt.link.requirement')}
                              </DocLink>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {result.results?.length > resultLimit && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setResultLimit((v) => v + 60)}
                  >
                    {reviewText('more')}
                  </button>
                )}
              </div>
            )}
            <p className="text-[12px] text-ui-text-3">{t('tpl.rt.result.hint')}</p>
          </div>
        )}
      </section>

      <section
        aria-labelledby="rt-hist-h"
        className="rounded-lg border border-ui-line bg-ui-surface p-4"
      >
        <h2 id="rt-hist-h" className="mb-2 text-[14px] font-bold text-ui-text">
          {t('tpl.rt.history.title')}
        </h2>
        {exports === null ? (
          <p className="text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        ) : exports.length === 0 ? (
          <p className="text-[13px] text-ui-text-3" data-testid="rt-history-empty">
            {t('tpl.rt.history.empty')}
          </p>
        ) : (
          <table className="w-full text-left text-[13px]" data-testid="rt-history">
            <caption className="sr-only">{t('tpl.rt.history.title')}</caption>
            <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              <tr>
                <th scope="col" className="px-2 py-1">
                  {t('tpl.rt.history.date')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('tpl.rt.history.items')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('tpl.rt.history.source')}
                </th>
                <th scope="col" className="px-2 py-1">
                  {t('tpl.rt.history.status')}
                </th>
              </tr>
            </thead>
            <tbody>
              {exports.map((x) => (
                <tr key={x.id} data-testid="rt-history-row" className="border-t border-ui-line">
                  <td className="px-2 py-1.5">{formatDateTime(x.createdAt)}</td>
                  <td className="px-2 py-1.5 tabular-nums">{x.itemCount}</td>
                  <td className="px-2 py-1.5 text-[12px] text-ui-text-2">
                    {x.baselineId ? t('tpl.rt.history.baseline') : t('tpl.rt.live')}
                  </td>
                  <td className="px-2 py-1.5">
                    {x.imports > 0 ? (
                      <Badge tone="ok">
                        {t('tpl.rt.history.imported', { n: x.imports })}
                        {x.lastImportAt ? ` · ${formatDateTime(x.lastImportAt)}` : ''}
                      </Badge>
                    ) : (
                      <Badge tone="warn">{t('tpl.rt.history.waiting')}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
