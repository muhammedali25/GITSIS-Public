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
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { visibleCodeAction } from './visibleCodeAction.js'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import TestRunModal from '../tests/TestRunModal.jsx'
import { RunSuccessHost, useRunSuccess } from '../tests/RunSuccess.jsx'
import TestResultImportDialog from './resultImport/TestResultImportDialog.jsx'
import DefectCreateDialog from './DefectCreateDialog.jsx'
import ProgressBar from './ProgressBar.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'

const ROW_TONE = { Passed: 'ok', Failed: 'err', Blocked: 'warn', 'Not Run': 'neutral' }

export default function CycleView(props) {
  return (
    <RunSuccessHost>
      <CycleRuns {...props} />
    </RunSuccessHost>
  )
}

function CycleRuns({ cycleId, canManage, canExecute, canImport, onBack, onOpenDefect }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const [infoId, setInfoId] = useState(null)
  const { projectId, testCases, refresh } = useApp()
  const [state, setState] = useState({ loading: true, error: '', cycle: null })
  const [runRow, setRunRow] = useState(null)
  const [defectRun, setDefectRun] = useState(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const { recorded } = useRunSuccess()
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
  const info = cycle.rows?.find((row) => row.latestRun && row.testCaseId === infoId)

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
            {(cycle.rows || []).map((r) => {
              const definition = testById.get(r.testCaseId)
              const run = canExecute && open && cycle.id === cycleId
              const defect =
                canExecute &&
                cycle.id === cycleId &&
                r.latestRun?.id &&
                ['Failed', 'Blocked'].includes(r.latestRun.result ?? r.status)
              const showRun = () => run && definition && setRunRow(definition)
              const showDefect = () => defect && setDefectRun(r.latestRun)
              return (
                <tr
                  {...actionTarget}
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
                        {r.latestRun.executedByName || '—'} ·{' '}
                        {formatDateTime(r.latestRun.executedAt)}
                        {r.latestRun.build ? ` · ${r.latestRun.build}` : ''}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <span className="inline-flex flex-wrap justify-end gap-1.5">
                      {run && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={showRun}
                          disabled={!definition}
                          data-testid="cycle-run"
                        >
                          {t('s10.cyc.run')}
                        </Button>
                      )}
                      {defect && (
                        <Button size="sm" onClick={showDefect} data-testid="cycle-open-defect">
                          {t('s10.def.open')}
                        </Button>
                      )}
                      <ContextActions
                        label={r.code || r.title}
                        items={[
                          r.latestRun && {
                            key: 'info',
                            label: en ? 'Show Latest Run' : 'Son Koşum Bilgilerini Göster',
                            onSelect: () => setInfoId(r.testCaseId),
                          },
                          run && {
                            key: 'run',
                            label: en ? 'Open Run Form' : 'Koşum Formunu Aç',
                            onSelect: showRun,
                            disabled: !definition,
                            reason: !definition
                              ? en
                                ? 'Test definition is not loaded.'
                                : 'Test tanımı yüklenmedi.'
                              : undefined,
                          },
                          defect && {
                            key: 'defect',
                            label: en ? 'Open Defect Form' : 'Hata Kaydı Formunu Aç',
                            onSelect: showDefect,
                          },
                          visibleCodeAction(
                            r.code,
                            lang,
                            en ? 'Copy Test Code' : 'Test Kodunu Kopyala',
                          ),
                        ]}
                      />
                    </span>
                  </td>
                </tr>
              )
            })}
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
      {info && (
        <Modal
          open
          title={info.code + ' · ' + t('s10.cyc.col.lastRun')}
          subtitle={cycle.name}
          onClose={() => setInfoId(null)}
        >
          <div className="space-y-2 text-sm text-ui-text [overflow-wrap:anywhere]">
            <p>{info.title}</p>
            <p>
              {t('s10.cyc.row.' + info.status.replace(' ', ''))} ·{' '}
              {formatDateTime(info.latestRun.executedAt)} · {info.latestRun.executedByName || '—'}
            </p>
            <p>
              {en ? 'Test Version' : 'Test Sürümü'} · {info.latestRun.testVersion ?? '—'}
            </p>
            {info.latestRun.build && (
              <p>
                {en ? 'Build' : 'Derleme'} · {info.latestRun.build}
              </p>
            )}
            {info.latestRun.environment && (
              <p>
                {en ? 'Environment' : 'Ortam'} · {info.latestRun.environment}
              </p>
            )}
            {info.stale && <p className="text-ui-warn">{t('tv.runs.staleHint')}</p>}
          </div>
        </Modal>
      )}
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
          onImported={(result) => {
            Promise.resolve(refresh?.())
              .then(() => recorded(result))
              .catch(() => {})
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
