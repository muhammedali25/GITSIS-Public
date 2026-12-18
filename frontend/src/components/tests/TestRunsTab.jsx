// ============================================================================
//  TestRunsTab.jsx  —  Test senaryosunun "Koşumlar" sekmesi (append-only
//  kosum gecmisi, en yeni ustte). Her kosum: sonuc rozeti, kim/ne zaman,
//  ortam/build, not, adim sonuclari, kanit. Test icerigi sonradan degistiyse
//  eski kosumlar "eski (stale)" isaretlenir; dogrulama sonucunu belirleyen
//  son GECERLI kosum ayrica isaretlenir. Tum metinler duz metindir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import * as data from '../../services/dataService.js'
import { TestVerificationBadge, DefinitionApprovalBadge } from '../common/Badge.jsx'
import { formatDateTime } from '../../utils/format.js'
import TestRunModal from './TestRunModal.jsx'
import AttachmentsPanel from '../verification/AttachmentsPanel.jsx'
import DefectCreateDialog from '../verification/DefectCreateDialog.jsx'
import { Badge } from '../ui/index.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { crSearchFromRun } from '../changes/crUtils.js'
import { projectPath } from '../../utils/routes.js'

const MARK =
  'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset'

export default function TestRunsTab({
  row,
  canRecord = false,
  // Yan panelde "Koştur" Madde sekmesindedir: burada ikinci bir düğme çizilmez.
  showRecordButton = true,
  // Dışarıdan kaydedilen koşumdan sonra listeyi yeniden okutur (sonuç aynı kalırsa sürüm / durum değişmez).
  reloadKey = 0,
}) {
  const { t } = useLang()
  const { projectId, links } = useApp()
  const { can, isProjectLead } = useSafeAuth()
  const navigate = useSafeNavigate()
  const canRaise = Boolean(can('write') || can('manage_change_requests') || isProjectLead)
  const [state, setState] = useState({ loading: true, error: '', payload: null })
  const [modalOpen, setModalOpen] = useState(false)
  const [defectRun, setDefectRun] = useState(null) // Adım 10: "Kusur aç" için koşum
  const [attOpen, setAttOpen] = useState({}) // koşum id -> Ekler bölümü açık mı

  const load = useCallback(async () => {
    try {
      const payload = await data.listTestRuns(projectId, row.id)
      setState({ loading: false, error: '', payload })
    } catch (err) {
      setState({ loading: false, error: err?.message || t('tv.runs.error'), payload: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, row.id])

  // Test icerigi / sonucu degisince (surum, dogrulama durumu) yeniden cek.
  useEffect(() => {
    load()
  }, [load, row.version, row.verificationStatus, reloadKey])

  const { payload } = state
  const runs = payload?.runs || []
  const latestId = payload?.latestValidRunId ?? null
  // Baslik rozetleri: sunucunun guncel yaniti varsa o, yoksa satirin kendisi.
  const verificationValue = payload?.verificationStatus || row.verificationStatus
  const approvalRow = payload ? { approvalStatus: payload.approvalStatus } : row

  return (
    <div data-testid="test-runs-tab" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('tv.label.verification')}
          </span>
          <TestVerificationBadge tc={row} value={verificationValue} t={t} />
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('tv.label.definition')}
          </span>
          <DefinitionApprovalBadge tc={approvalRow} t={t} />
        </div>
        {canRecord && showRecordButton && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            data-testid="record-run"
            className="btn-primary !py-1.5 text-sm"
          >
            {t('tv.runs.record')}
          </button>
        )}
      </div>

      {state.loading ? (
        <p className="text-sm text-slate-500">{t('tv.runs.loading')}</p>
      ) : state.error ? (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
          {state.error}
        </p>
      ) : runs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {t('tv.runs.none')}
        </p>
      ) : (
        <ul className="space-y-2">
          {runs.map((run) => {
            const isLatest = run.id === latestId
            const stepResults = Array.isArray(run.stepResults) ? run.stepResults : []
            return (
              <li
                key={run.id}
                data-testid="run-item"
                data-stale={run.stale ? 'true' : 'false'}
                data-latest={isLatest ? 'true' : 'false'}
                className={`rounded-lg border px-3 py-2 ${
                  isLatest
                    ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-700'
                } ${run.stale ? 'opacity-80' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-500">#{run.seq}</span>
                  <TestVerificationBadge value={run.result} t={t} />
                  {isLatest && (
                    <span
                      data-testid="run-latest-mark"
                      className={`${MARK} bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800`}
                      title={t('tv.runs.latestValidHint')}
                    >
                      {t('tv.runs.latestValid')}
                    </span>
                  )}
                  {run.stale && (
                    <span
                      data-testid="run-stale-mark"
                      className={`${MARK} bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800`}
                      title={t('tv.runs.staleHint')}
                    >
                      {t('tv.runs.stale')}
                    </span>
                  )}
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {run.executedByName || '—'} · {formatDateTime(run.executedAt)}
                  </span>
                  <span className="text-xs text-slate-400">
                    {t('tv.runs.version', { n: run.testVersion })}
                  </span>
                  {run.cycleId && (
                    <Badge tone="info" data-testid="run-cycle-mark" title={t('s10.run.cycleHint')}>
                      {t('s10.run.cycle')}
                    </Badge>
                  )}
                  <span className="text-xs text-slate-400">
                    {run.definitionApproved
                      ? t('tv.runs.defApproved')
                      : t('tv.runs.defNotApproved')}
                  </span>
                </div>
                {(run.environment || run.build) && (
                  <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    {run.environment && (
                      <span className="mr-3">
                        {t('tv.run.env')}: {run.environment}
                      </span>
                    )}
                    {run.build && (
                      <span>
                        {t('tv.run.build')}: {run.build}
                      </span>
                    )}
                  </div>
                )}
                {run.notes && (
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200">
                    {run.notes}
                  </p>
                )}
                {stepResults.length > 0 && (
                  <ul data-testid="run-step-results" className="mt-1.5 space-y-0.5">
                    {stepResults.map((sr, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-500">
                          {t('tv.step.n', { n: (sr.index ?? i) + 1 })}
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {t(`tv.step.res.${sr.result}`)}
                        </span>
                        {sr.actual && (
                          <span className="whitespace-pre-wrap text-slate-500 dark:text-slate-400">
                            — {sr.actual}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canRaise && navigate && (run.result === 'Failed' || run.result === 'Blocked') && (
                  <div className="mt-1.5">
                    <button
                      type="button"
                      data-testid="run-raise-cr"
                      onClick={() => {
                        const q = crSearchFromRun({ run, test: row, links })
                        if (q) navigate(`${projectPath(projectId, 'change-requests')}?${q}`)
                      }}
                      className="btn-secondary !px-2 !py-1 text-xs"
                    >
                      {t('cr.raiseFromRun')}
                    </button>
                  </div>
                )}
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {canRecord && (run.result === 'Failed' || run.result === 'Blocked') && (
                    <button
                      type="button"
                      data-testid="run-open-defect"
                      onClick={() => setDefectRun(run)}
                      className="btn-secondary !px-2 !py-1 text-xs"
                    >
                      {t('s10.def.open')}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="run-attachments-toggle"
                    aria-expanded={Boolean(attOpen[run.id])}
                    onClick={() => setAttOpen((o) => ({ ...o, [run.id]: !o[run.id] }))}
                    className="btn-secondary !px-2 !py-1 text-xs"
                  >
                    {t('s10.att.tab')}
                  </button>
                </div>
                {attOpen[run.id] && (
                  <div className="mt-2">
                    <AttachmentsPanel entityType="testrun" entityId={run.id} canWrite={canRecord} />
                  </div>
                )}
                {(run.evidence || run.evidenceDocumentId) && (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500 dark:text-slate-400">
                    {t('tv.run.evidence')}: {run.evidence || ''}
                    {run.evidenceDocumentId
                      ? ` (${t('tv.runs.document')} ${run.evidenceDocumentId})`
                      : ''}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <DefectCreateDialog
        open={Boolean(defectRun)}
        onClose={() => setDefectRun(null)}
        testRunId={defectRun?.id}
        onOpenDefect={
          navigate
            ? (d) => navigate(`${projectPath(projectId, 'defects')}?defect=${d.id}`)
            : undefined
        }
      />
      <TestRunModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        testCase={row}
        onSaved={load}
      />
    </div>
  )
}
