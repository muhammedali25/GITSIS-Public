// ============================================================================
//  CoverageReport.jsx — Tehlike kapsama raporu (17 §6, §12.5): dört liste — önlemsiz tehlike, önlemi
//  doğrulanmamış tehlike, tehlikeye bağlı olmayan emniyet gereksinimi, emniyet gereksinimi olmayan önlem.
//  Emniyet gereksinimi ölçütü ayarlı değilse (`configured: false`) son iki liste yerine ayara bağlantı.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { HazardStatusBadge, VerificationBadge } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { typeLabel } from '../../utils/valueLabels.js'

function Section({ id, title, hint, count, children }) {
  return (
    <section
      className="rounded-lg border border-ui-line bg-ui-surface"
      data-testid={`coverage-${id}`}
      data-count={count}
    >
      <header className="border-b border-ui-line px-3 py-2">
        <h3 className="text-[13px] font-bold text-ui-text">
          {title} <span className="tabular-nums text-ui-text-3">({count})</span>
        </h3>
        <p className="text-[12px] text-ui-text-3">{hint}</p>
      </header>
      {children}
    </section>
  )
}

export default function CoverageReport({
  projectId,
  onOpenHazard,
  onOpenItem,
  onOpenSettings,
  refreshKey = 0,
}) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, error: '', report: null })
  const load = useCallback(async () => {
    try {
      const report = await hs.getCoverageReport(projectId)
      setState({ loading: false, error: '', report })
    } catch (err) {
      setState({
        loading: false,
        error: hazardErrorText(err, t, t('hz.cov.loadError')),
        report: null,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    load()
  }, [load, refreshKey])
  if (state.loading) return <p className="text-sm text-ui-text-3">{t('app.loading')}</p>
  if (state.error)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-ui-err" data-testid="coverage-error">
          {state.error}
        </p>
        <Button onClick={load}>{t('app.retry')}</Button>
      </div>
    )
  const r = state.report
  const empty = <p className="px-3 py-2 text-[13px] text-ui-text-3">{t('hz.cov.none')}</p>
  const hazardRow = (h, extra) => (
    <li
      key={h.hazardId}
      className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]"
      data-testid="coverage-hazard"
    >
      <button
        type="button"
        className="ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
        onClick={() => onOpenHazard?.(h.hazardId)}
      >
        {h.code}
      </button>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ui-text" title={h.title}>
        {h.title}
      </span>
      <HazardStatusBadge status={h.status} />
      {extra}
    </li>
  )
  const reqRow = (x) => (
    <li
      key={x.id || x.entityId}
      className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]"
      data-testid="coverage-requirement"
    >
      <button
        type="button"
        className="ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
        onClick={() => onOpenItem?.({ entityType: 'requirement', id: x.id, type: x.type })}
      >
        {x.code}
      </button>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ui-text" title={x.title}>
        {x.title}
      </span>
      <span className="text-[11px] text-ui-text-3">{typeLabel(x.type, t)}</span>
    </li>
  )
  return (
    <div className="space-y-3" data-testid="coverage-report">
      <p className="text-[13px] text-ui-text-2" data-testid="coverage-totals">
        {t('hz.cov.totals', { n: r.totals.hazards })}
      </p>
      <div className="grid gap-3 xl:grid-cols-2">
        <Section
          id="without"
          title={t('hz.cov.without')}
          hint={t('hz.cov.without.hint')}
          count={r.hazardsWithoutMitigation.length}
        >
          {r.hazardsWithoutMitigation.length ? (
            <ul className="divide-y divide-ui-line">
              {r.hazardsWithoutMitigation.map((h) => hazardRow(h))}
            </ul>
          ) : (
            empty
          )}
        </Section>
        <Section
          id="unverified"
          title={t('hz.cov.unverified')}
          hint={t('hz.cov.unverified.hint')}
          count={r.unverifiedMitigations.length}
        >
          {r.unverifiedMitigations.length ? (
            <ul className="divide-y divide-ui-line">
              {r.unverifiedMitigations.map((h) =>
                hazardRow(h, <VerificationBadge state={h.mitigationVerification} />),
              )}
            </ul>
          ) : (
            empty
          )}
        </Section>
        {Boolean(r.incompleteHazards?.length) && (
          <Section
            id="incomplete"
            title={t('hz.cov.incomplete')}
            hint={t('hz.cov.incomplete.hint')}
            count={r.incompleteHazards.length}
          >
            <ul className="divide-y divide-ui-line">
              {r.incompleteHazards.map((h) => hazardRow(h))}
            </ul>
          </Section>
        )}
        {r.safetyCriteria.configured ? (
          <>
            <Section
              id="orphan"
              title={t('hz.cov.orphan')}
              hint={t('hz.cov.orphan.hint')}
              count={r.safetyRequirementsWithoutHazard.length}
            >
              {r.safetyRequirementsWithoutHazard.length ? (
                <ul className="divide-y divide-ui-line">
                  {r.safetyRequirementsWithoutHazard.map(reqRow)}
                </ul>
              ) : (
                empty
              )}
            </Section>
            <Section
              id="notSafety"
              title={t('hz.cov.notSafety')}
              hint={t('hz.cov.notSafety.hint')}
              count={r.mitigationsNotSafetyRequirement.length}
            >
              {r.mitigationsNotSafetyRequirement.length ? (
                <ul className="divide-y divide-ui-line">
                  {r.mitigationsNotSafetyRequirement.map(reqRow)}
                </ul>
              ) : (
                empty
              )}
            </Section>
          </>
        ) : (
          <div
            className="rounded-lg border border-ui-line bg-ui-surface-2 p-3 xl:col-span-2"
            data-testid="coverage-not-configured"
          >
            <p className="text-[13px] text-ui-text">{t('hz.cov.notConfigured')}</p>
            {onOpenSettings && (
              <Button
                size="sm"
                className="mt-2"
                onClick={onOpenSettings}
                data-testid="coverage-open-settings"
              >
                {t('hz.cov.openSettings')}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
