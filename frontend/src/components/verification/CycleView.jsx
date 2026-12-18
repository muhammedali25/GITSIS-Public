// ============================================================================
//  CycleView.jsx — Test döngüsü ekranı (16 §4, §11): ilerleme çubuğu + bayat sayısı, durum düğmeleri
//  (`CYCLE_TRANSITIONS`; iptal gerekçe ister), satır başına "Koş" (mevcut TestRunModal `cycleId` ile;
//  ortam / yapı döngüden dolu) ve başarısız satırda "Kusur aç". CYCLE_CLOSED / NOT_IN_PLAN iletileri
//  koşum penceresinde gösterilir. Veri `GET /test-cycles/:id`; her koşum / geçişten sonra yeniden okunur.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import TestRunModal from '../tests/TestRunModal.jsx'
import TestResultImportDialog from './resultImport/TestResultImportDialog.jsx'
import DefectCreateDialog from './DefectCreateDialog.jsx'
import ProgressBar from './ProgressBar.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'

const ROW_TONE = { Passed: 'ok', Failed: 'err', Blocked: 'warn', 'Not Run': 'neutral' }

export default function CycleView({
  cycleId,
  canManage,
  canExecute,
  canImport,
  onBack,
  onOpenDefect,
}) {
  const { t } = useLang()
  const { projectId, testCases, refresh } = useApp()
  const [state, setState] = useState({ loading: true, error: '', cycle: null })
  const [runRow, setRunRow] = useState(null)
  const [defectRun, setDefectRun] = useState(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const cycle = await vs.getCycle(projectId, cycleId)
      setState({ loading: false, error: '', cycle })
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.cyc.loadError')), cycle: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, cycleId])

  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    load()
  }, [load])

  const testById = useMemo(() => new Map((testCases || []).map((c) => [c.id, c])), [testCases])
  const { cycle } = state

  const move = async (to, reason) => {
    try {
      await vs.updateCycle(projectId, cycleId, {
        status: to,
        expectedVersion: cycle.version,
        ...(reason ? { reason } : {}),
      })
    } catch (err) {
      if (reason) throw err
      setNotice(errorText(err, t, t('form.saveError')))
      return
    }
    setNotice('')
    setCancelOpen(false)
    await load()
  }

  if (state.loading && !cycle)
    return (
      <p role="status" className="p-4 text-sm text-ui-text-3">
        {t('app.loading')}
      </p>
    )
  if (state.error)
    return (
      <p role="alert" className="p-4 text-sm text-ui-err" data-testid="cycle-error">
        {state.error}
      </p>
    )
  if (!cycle) return null

  const open = cycle.status === 'planned' || cycle.status === 'in_progress'
  const importAvailable = open && canImport && cycle.id === cycleId
  const next = vs.CYCLE_TRANSITIONS[cycle.status] || []

  return (
    <div className="space-y-4" data-testid="cycle-view" data-status={cycle.status}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onBack} data-testid="cycle-back">
          ← {cycle.plan?.code}
        </Button>
        <h2 className="text-base font-bold text-ui-text">
          {cycle.plan?.code} · {cycle.name}
        </h2>
        <Badge
          tone={open ? 'info' : cycle.status === 'completed' ? 'ok' : 'neutral'}
          data-testid="cycle-status"
          data-status={cycle.status}
        >
          {t(`s10.cyc.status.${cycle.status}`)}
        </Badge>
        {cycle.build && (
          <span className="text-xs text-ui-text-2" data-testid="cycle-build">
            {t('s10.cyc.build')}: <span className="font-mono">{cycle.build}</span>
          </span>
        )}
        {cycle.environment && (
          <span className="text-xs text-ui-text-2" data-testid="cycle-env">
            {t('s10.cyc.env')}: {cycle.environment.name}
          </span>
        )}
        {importAvailable && (
          <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
            {t('junit.title')}
          </Button>
        )}
        {canManage && next.length > 0 && (
          <div className="ml-auto flex flex-wrap gap-1.5" data-testid="cycle-transitions">
            {next.map((to) => (
              <Button
                key={to}
                size="sm"
                variant={to === 'cancelled' ? 'danger' : 'secondary'}
                onClick={() => (to === 'cancelled' ? setCancelOpen(true) : move(to))}
                data-testid={`cycle-to-${to}`}
              >
                {t(`s10.cyc.to.${to}`)}
              </Button>
            ))}
          </div>
        )}
      </div>
      {notice && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="cycle-notice">
          {notice}
        </p>
      )}
      <ProgressBar progress={cycle.progress} />
      <div className="overflow-x-auto rounded-md border border-ui-line">
        <table className="w-full text-[13px]" data-testid="cycle-rows">
          <caption className="sr-only">{t('s10.cyc.rows')}</caption>
          <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
            <tr>
              <th className="px-3 py-1.5">{t('s10.plan.col.code')}</th>
              <th className="px-3 py-1.5">{t('s10.plan.col.title')}</th>
              <th className="px-3 py-1.5">{t('s10.cyc.col.status')}</th>
              <th className="px-3 py-1.5">{t('s10.cyc.col.lastRun')}</th>
              <th className="px-3 py-1.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {(cycle.rows || []).map((r) => (
              <tr
                key={r.testCaseId}
                data-testid="cycle-row"
                data-status={r.status}
                data-stale={r.stale ? 'true' : 'false'}
              >
                <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs font-semibold">
                  {r.code}
                </td>
                <td className="px-3 py-1.5">{r.title}</td>
                <td className="px-3 py-1.5">
                  <span className="flex flex-wrap items-center gap-1">
                    <Badge tone={ROW_TONE[r.status] || 'neutral'}>
                      {t(`s10.cyc.row.${r.status.replace(' ', '')}`)}
                    </Badge>
                    {r.stale && (
                      <Badge
                        tone="violet"
                        data-testid="cycle-row-stale"
                        title={t('tv.runs.staleHint')}
                      >
                        {t('tv.runs.stale')}
                      </Badge>
                    )}
                  </span>
                </td>
                <td className="px-3 py-1.5 text-xs text-ui-text-2">
                  {r.latestRun ? (
                    <>
                      {r.latestRun.executedByName || '—'} · {formatDateTime(r.latestRun.executedAt)}
                      {r.latestRun.build ? ` · ${r.latestRun.build}` : ''}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-1.5 text-right">
                  <span className="inline-flex flex-wrap justify-end gap-1.5">
                    {canExecute && open && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setRunRow(testById.get(r.testCaseId) || null)}
                        disabled={!testById.get(r.testCaseId)}
                        data-testid="cycle-run"
                      >
                        {t('s10.cyc.run')}
                      </Button>
                    )}
                    {canExecute &&
                      r.latestRun &&
                      (r.status === 'Failed' || r.status === 'Blocked') && (
                        <Button
                          size="sm"
                          onClick={() => setDefectRun(r.latestRun)}
                          data-testid="cycle-open-defect"
                        >
                          {t('s10.def.open')}
                        </Button>
                      )}
                  </span>
                </td>
              </tr>
            ))}
            {(cycle.rows || []).length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-3 text-ui-text-3">
                  {t('s10.cyc.noRows')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <TestRunModal
        open={Boolean(runRow)}
        onClose={() => setRunRow(null)}
        testCase={runRow}
        cycle={{ ...cycle, planCode: cycle.plan?.code }}
        onSaved={load}
      />
      {importAvailable && importOpen && (
        <TestResultImportDialog
          open
          projectId={projectId}
          cycleId={cycleId}
          cycleClearanceLevel={cycle.clearanceLevel}
          onClose={() => setImportOpen(false)}
          // Sonuç alma test hükümlerini değiştirir: döngüyle birlikte proje koleksiyonları da okunur.
          onImported={() => {
            Promise.resolve(refresh?.()).catch(() => {})
            load()
          }}
        />
      )}
      <DefectCreateDialog
        open={Boolean(defectRun)}
        onClose={() => setDefectRun(null)}
        testRunId={defectRun?.id}
        onOpenDefect={onOpenDefect}
      />
      <ReasonModal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={(reason) => move('cancelled', reason)}
        title={t('s10.cyc.cancelTitle')}
        itemLabel={`${cycle.plan?.code} · ${cycle.name}`}
        hint={t('s10.cyc.cancelHint')}
        confirmLabel={t('s10.cyc.to.cancelled')}
      />
    </div>
  )
}
