// ============================================================================
//  MatrixReport.jsx — Risk matrisi raporu (17 §6, §12.4): başlangıç ve kalıntı iki ızgara; hücrede tehlike sayısı,
//  arka planda sınıf rengi (+ simge + ad). Hücreye tıklanınca `onCell(kind, severity, probability, classKey)` —
//  kütük o hücreye süzülür. Sınıf toplamları, değerlendirilmemiş ve matris dışı sayılar altta.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import RiskGrid from './RiskGrid.jsx'
import { ClassBadge } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'

function Totals({ report, kind }) {
  const { t } = useLang()
  const c = report[kind]
  const settings = { matrix: { classes: report.classes } }
  return (
    <div className="mt-2 space-y-1" data-testid={`matrix-totals-${kind}`}>
      <ul className="flex flex-wrap gap-1.5">
        {report.classes.map((cl) => (
          <li key={cl.key} className="inline-flex items-center gap-1 text-[12px] text-ui-text-2">
            <ClassBadge classKey={cl.key} settings={settings} />
            <span className="font-bold tabular-nums" data-testid={`matrix-class-${kind}-${cl.key}`}>
              {c.byClass?.[cl.key] || 0}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-ui-text-3">
        {t('hz.matrix.unassessed', { n: c.unassessed })}
        {c.offMatrix ? ` · ${t('hz.matrix.offMatrix', { n: c.offMatrix })}` : ''}
      </p>
    </div>
  )
}

export default function MatrixReport({ projectId, onCell, refreshKey = 0 }) {
  const { t } = useLang()
  const [includeObsolete, setIncludeObsolete] = useState(false)
  const [state, setState] = useState({ loading: true, error: '', report: null })
  const load = useCallback(async () => {
    try {
      const report = await hs.getMatrixReport(projectId, { includeObsolete })
      setState({ loading: false, error: '', report })
    } catch (err) {
      setState({
        loading: false,
        error: hazardErrorText(err, t, t('hz.matrix.loadError')),
        report: null,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, includeObsolete])
  useEffect(() => {
    load()
  }, [load, refreshKey])
  const matrix = useMemo(
    () =>
      state.report && {
        severities: state.report.severities,
        probabilities: state.report.probabilities,
        classes: state.report.classes,
        cells: state.report.cellClasses,
      },
    [state.report],
  )
  if (state.loading) return <p className="text-sm text-ui-text-3">{t('app.loading')}</p>
  if (state.error)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-ui-err" data-testid="matrix-error">
          {state.error}
        </p>
        <Button onClick={load}>{t('app.retry')}</Button>
      </div>
    )
  const r = state.report
  return (
    <div className="space-y-3" data-testid="matrix-report">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-ui-text-2" data-testid="matrix-total">
          {t('hz.matrix.total', { n: r.total })} · {t('hz.matrix.hint')}
        </p>
        <label className="flex items-center gap-1.5 text-[13px] text-ui-text-2">
          <input
            type="checkbox"
            checked={includeObsolete}
            onChange={(e) => setIncludeObsolete(e.target.checked)}
            data-testid="matrix-include-obsolete"
          />
          {t('hz.matrix.includeObsolete')}
        </label>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {['initial', 'residual'].map((kind) => (
          <section
            key={kind}
            className="rounded-lg border border-ui-line bg-ui-surface p-3"
            data-testid={`matrix-${kind}`}
          >
            <h3 className="mb-2 text-[13px] font-bold text-ui-text">{t(`hz.matrix.${kind}`)}</h3>
            <RiskGrid
              matrix={matrix}
              mode="count"
              counts={r[kind].cells}
              onSelect={(sev, prob) => onCell?.(kind, sev, prob, matrix.cells[`${sev}|${prob}`])}
              testId={`matrix-grid-${kind}`}
              caption={t(`hz.matrix.${kind}`)}
            />
            <Totals report={r} kind={kind} />
          </section>
        ))}
      </div>
    </div>
  )
}
