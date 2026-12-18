// ============================================================================
//  HazardRiskTab.jsx — Tehlike paneli › Risk (17 §4): başlangıç ve kalıntı değerlendirme kartları,
//  "Değerlendir" penceresi (risk matrisinden hücre seçimi + gerekçe), değerlendirme geçmişi (`assessments`)
//  ve `matrixStale` uyarısı. Sınıf değerlendirme anında dondurulur; matris sonradan değişirse kayıt aynı kalır.
//  Yeni kalıntı değerlendirmesi geçerli kabulü düşürür (pencerede uyarılır).
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import RiskGrid from './RiskGrid.jsx'
import { ClassBadge, RiskChip } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import { cellClass } from '../../utils/hazardUtils.js'
import * as hs from '../../services/hazardService.js'
import { formatDateTime } from '../../utils/format.js'

export function AssessDialog({
  open,
  kind,
  hazard,
  settings,
  projectId,
  onClose,
  onDone,
  actionScope,
}) {
  const { t } = useLang()
  const current = kind === 'initial' ? hazard.initial : hazard.residual
  const [sel, setSel] = useState(null)
  const [rationale, setRationale] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setSel(current ? { severity: current.severity, probability: current.probability } : null)
    setRationale('')
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind])
  if (!open || !settings) return null
  const cls = sel ? cellClass(settings, sel.severity, sel.probability) : null
  const sev = settings.matrix.severities.find((x) => x.key === sel?.severity)
  const prob = settings.matrix.probabilities.find((x) => x.key === sel?.probability)
  const dropsAcceptance = kind === 'residual' && hazard.acceptanceId
  const submit = async () => {
    const scope = actionScope()
    setBusy(true)
    setError('')
    try {
      await hs.assess(
        projectId,
        hazard.id,
        {
          kind,
          severity: sel.severity,
          probability: sel.probability,
          rationale: rationale.trim(),
          expectedVersion: hazard.version,
        },
        scope,
      )
      if (scope.signal.aborted) return
      await onDone()
      if (!scope.signal.aborted) onClose()
    } catch (err) {
      if (scope.signal.aborted) return
      setError(hazardErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t(`hz.assess.title.${kind}`)}
      subtitle={`${hazard.code} — ${hazard.title}`}
      maxWidth="max-w-3xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!sel}
            data-testid="assess-confirm"
          >
            {t('hz.assess.save')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="assess-dialog">
        <p className="text-[13px] text-ui-text-2">{t('hz.assess.pick')}</p>
        <RiskGrid
          matrix={settings.matrix}
          mode="select"
          selected={sel}
          onSelect={(severity, probability) => setSel({ severity, probability })}
          testId="assess-grid"
        />
        <p
          className="min-h-[24px] text-[13px] text-ui-text"
          data-testid="assess-result"
          aria-live="polite"
        >
          {sel && cls ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>
                {sev?.label} × {prob?.label} →
              </span>
              <ClassBadge classKey={cls.key} settings={settings} />
              <span className="text-ui-text-3">{t(`hz.acc.${cls.acceptability}`)}</span>
            </span>
          ) : (
            <span className="text-ui-text-3">{t('hz.assess.none')}</span>
          )}
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.assess.rationale')}
          </span>
          <textarea
            rows={3}
            maxLength={5000}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            data-testid="assess-rationale"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
        </label>
        {dropsAcceptance && (
          <p
            role="note"
            className="text-[12px] font-medium text-ui-warn"
            data-testid="assess-drops-acceptance"
          >
            {t('hz.assess.dropsAcceptance')}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="assess-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

function RiskCard({ kind, risk, latest, settings, canAssess, onAssess }) {
  const { t } = useLang()
  return (
    <section
      className="rounded-lg border border-ui-line bg-ui-surface p-3"
      data-testid={`risk-card-${kind}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-bold text-ui-text">{t(`hz.risk.${kind}`)}</h3>
        {canAssess && (
          <Button size="sm" onClick={() => onAssess(kind)} data-testid={`assess-${kind}`}>
            {risk ? t('hz.risk.reassess') : t('hz.risk.assess')}
          </Button>
        )}
      </div>
      <div className="mt-2 space-y-1">
        <RiskChip risk={risk} settings={settings} testId={`risk-${kind}-chip`} />
        {risk && (
          <p className="text-[12px] text-ui-text-2">
            {risk.severityLabel} × {risk.probabilityLabel}
            {risk.acceptability ? ` · ${t(`hz.acc.${risk.acceptability}`)}` : ''}
          </p>
        )}
        {latest?.rationale && (
          <p className="whitespace-pre-wrap text-[12px] text-ui-text-3">{latest.rationale}</p>
        )}
      </div>
    </section>
  )
}

export default function HazardRiskTab({
  hazard,
  settings,
  canAssess,
  projectId,
  onChanged,
  actionScope,
}) {
  const { t } = useLang()
  const [dlg, setDlg] = useState(null)
  const rows = [...(hazard.assessments || [])].sort((a, b) => b.seq - a.seq)
  const latest = (kind) => rows.find((a) => a.kind === kind)
  const stale = Boolean(hazard.initial?.matrixStale || hazard.residual?.matrixStale)
  return (
    <div className="space-y-3" data-testid="hazard-risk">
      {stale && (
        <p
          role="alert"
          data-testid="matrix-stale-note"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-1.5 text-[13px] font-medium text-ui-warn"
        >
          <span aria-hidden="true">! </span>
          {t('hz.risk.staleNote')}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <RiskCard
          kind="initial"
          risk={hazard.initial}
          latest={latest('initial')}
          settings={settings}
          canAssess={canAssess}
          onAssess={setDlg}
        />
        <RiskCard
          kind="residual"
          risk={hazard.residual}
          latest={latest('residual')}
          settings={settings}
          canAssess={canAssess}
          onAssess={setDlg}
        />
      </div>
      <section>
        <h3 className="mb-1 text-[13px] font-bold text-ui-text">{t('hz.risk.history')}</h3>
        {rows.length === 0 ? (
          <p className="text-[13px] text-ui-text-3">{t('hz.risk.historyEmpty')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-ui-line">
            <table className="w-full text-[12px]" data-testid="assessment-history">
              <caption className="sr-only">{t('hz.risk.history')}</caption>
              <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">{t('hz.risk.col.kind')}</th>
                  <th className="px-2 py-1">{t('hz.risk.col.risk')}</th>
                  <th className="px-2 py-1">{t('hz.risk.col.rationale')}</th>
                  <th className="px-2 py-1">{t('hz.risk.col.by')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {rows.map((a) => (
                  <tr key={a.id} data-testid="assessment-row" data-kind={a.kind}>
                    <td className="px-2 py-1 tabular-nums">{a.seq}</td>
                    <td className="px-2 py-1">{t(`hz.risk.${a.kind}`)}</td>
                    <td className="px-2 py-1">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <ClassBadge
                          classKey={a.riskClass}
                          settings={settings}
                          acceptability={a.acceptability}
                          label={a.riskClassLabel}
                        />
                        <span className="text-ui-text-2">
                          {a.severityLabel} × {a.probabilityLabel}
                        </span>
                      </span>
                    </td>
                    <td className="max-w-[16rem] whitespace-pre-wrap px-2 py-1 text-ui-text-2">
                      {a.rationale || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1 text-ui-text-3">
                      {a.assessedByName || '—'}
                      <span className="block">{formatDateTime(a.createdAt)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <AssessDialog
        open={Boolean(dlg)}
        kind={dlg || 'initial'}
        hazard={hazard}
        settings={settings}
        projectId={projectId}
        onClose={() => setDlg(null)}
        onDone={onChanged}
        actionScope={actionScope}
      />
    </div>
  )
}
