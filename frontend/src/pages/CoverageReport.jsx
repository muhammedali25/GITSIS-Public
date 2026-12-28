import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  CoverageReport.jsx  —  Test Kapsami Raporu (UI-23: kapsam = teste bagli gereksinim / tum gereksinim).
//  Test senaryosuna bagli olmayan sistem/yazilim gereksinimlerini listeler.
// ============================================================================
import { useMemo } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { computeCoverage } from '../utils/coverage.js'
import {
  buildVerificationIndex,
  summarizeVerification,
  verificationOf,
  VERIFICATION_ORDER,
  VERIFICATION_LABEL_KEY,
} from '../utils/verification.js'
import {
  VerificationMethodDonut,
  TestResultStackedBar,
} from '../components/quality/VerificationCharts.jsx'
import CoverageVisuals from '../components/trace-visuals/CoverageVisuals.jsx'
import { AnimatedNumber } from '../components/overview/OverviewMotion.jsx'
import { ScoreRing } from '../components/common/StatCard.jsx'
import { DalBadge, VerificationBadge } from '../components/common/Badge.jsx'
import { IconShield, IconAlert } from '../components/common/Icons.jsx'
import ListCard from '../components/common/ListCard.jsx'
import { TABLE, TD, TH } from '../components/common/pageClasses.js'
import { EmptyState } from '../components/ui/index.js'
import { typeLabel } from '../utils/valueLabels.js'
import { DAL } from '../utils/constants.js'
import { getDisplayLabel, stripHtml, truncate } from '../utils/format.js'
import OrphanReportSection from './coverageReport/OrphanReportSection.jsx'
import ListTruncatedBanner from '../components/common/ListTruncatedBanner.jsx'

export default function CoverageReport() {
  const { requirements, testCases, links } = useApp()
  const { t } = useLang()
  const cov = useMemo(
    () => computeCoverage(requirements, links, testCases),
    [requirements, links, testCases],
  )

  // Issue #105: Kapsam skoru yalnizca BAG varligini olcer. Asagidaki serit,
  // ayni kapsanabilir gereksinimlerin DOGRULAMA durumunu ayristirir: hic
  // testle doğrulanmayan / doğrulanmayı bekleyen / doğrulanan / başarısız.
  const verIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const ver = useMemo(
    () => summarizeVerification([...cov.covered, ...cov.uncovered], verIndex),
    [cov, verIndex],
  )

  // DAL A/B kapsam disi olanlar ozellikle kritik.
  const criticalGaps = cov.uncovered.filter(
    (r) => r.dal_level === DAL.A || r.dal_level === DAL.B,
  ).length

  return (
    <div className="space-y-3">
      <ListTruncatedBanner className="rounded-md border" />
      {/* Ust ozet */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="card flex flex-col items-center justify-center gap-2 p-4">
          <ScoreRing score={cov.score} />
          <p className="text-[13px] text-ui-text-2">{t('cov.scoreLabel')}</p>
        </div>

        <div className="card flex flex-col justify-center gap-3 p-4 lg:col-span-2">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-2xl font-semibold tabular-nums text-ui-text">
                <AnimatedNumber value={cov.total} />
              </div>
              <div className="mt-1 text-xs text-ui-text-2">{t('cov.coverable')}</div>
            </div>
            <div>
              <div className="text-2xl font-semibold tabular-nums text-ui-text">
                <AnimatedNumber value={cov.coveredCount} />
              </div>
              <div className="mt-1 text-xs text-ui-text-2">{t('cov.covered')}</div>
            </div>
            <div>
              <div className="text-2xl font-semibold tabular-nums text-ui-text">
                <AnimatedNumber value={cov.uncoveredCount} />
              </div>
              <div className="mt-1 text-xs text-ui-text-2">{t('cov.uncovered')}</div>
            </div>
          </div>
          {criticalGaps > 0 && (
            <div className="flex items-center gap-2 rounded-xl bg-ui-err-bg px-4 py-3 text-[13px] text-ui-err">
              <IconAlert size={16} />
              {t('cov.criticalWarn', { n: criticalGaps })}
            </div>
          )}
        </div>
      </div>

      {/* Dogrulama durumu seridi (Issue #105) */}
      <div className="card p-4" data-testid="verification-summary">
        <HeadingHelp title={t('ver.summaryTitle')} help={t('ver.desc')}>
          <h3 className="text-sm font-bold text-ui-text" title={t('at.verified.definition')}>
            {t('ver.summaryTitle')}
          </h3>
        </HeadingHelp>
        <div className="mt-3 grid grid-cols-2 gap-3 text-center lg:grid-cols-4">
          {VERIFICATION_ORDER.map((state) => (
            <div key={state} data-testid={`verification-count-${state}`}>
              <div className="text-2xl font-semibold tabular-nums text-ui-text">
                <AnimatedNumber value={ver.counts[state]} />
              </div>
              <div className="mt-1 text-xs text-ui-text-2">{t(VERIFICATION_LABEL_KEY[state])}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Dogrulama yontemleri (halka) ve test sonuclari (yigin cubuk) */}
      <div
        className="card grid grid-cols-1 gap-6 p-4 lg:grid-cols-2"
        data-testid="verification-charts"
      >
        <VerificationMethodDonut requirements={[...cov.covered, ...cov.uncovered]} />
        <TestResultStackedBar testCases={testCases} />
      </div>

      {/* Kapsam isi haritasi ve bosluk haritasi */}
      <CoverageVisuals cov={cov} />

      {/* Kritik acik listesi */}
      <ListCard
        id="coverage-gaps-h"
        as="h3"
        title={t('cov.reportTitle')}
        count={cov.uncovered.length || null}
      >
        {cov.uncovered.length === 0 ? (
          <EmptyState
            icon={<IconShield size={32} />}
            title={cov.total === 0 ? t('cov.noReq') : t('cov.allCoveredTitle')}
            hint={cov.total > 0 && t('cov.allCoveredSub')}
          />
        ) : (
          <div className="relative overflow-x-auto">
            <table className={TABLE}>
              <thead className="border-b border-ui-line text-xs">
                <tr className="h-9">
                  {['code', 'title', 'type', 'status', 'dal', 'risk'].map((key) => (
                    <th key={key} scope="col" className={TH}>
                      {t(`cov.th.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {cov.uncovered.map((r) => {
                  const critical = r.dal_level === DAL.A || r.dal_level === DAL.B
                  const { text: displayTitle, isFallback: titleIsFallback } = getDisplayLabel(r)
                  return (
                    <tr key={r.id}>
                      <td className={`whitespace-nowrap ${TD}`}>
                        <span className="font-mono">{r.text_id}</span>
                      </td>
                      <td className={TD}>
                        <div className="text-ui-text">{displayTitle}</div>
                        {!titleIsFallback && (
                          <div className="text-xs">{truncate(stripHtml(r.description), 220)}</div>
                        )}
                      </td>
                      <td className={`whitespace-nowrap ${TD}`}>{typeLabel(r.type, t)}</td>
                      <td className={`whitespace-nowrap ${TD}`}>
                        <VerificationBadge info={verificationOf(verIndex, r.id)} t={t} />
                      </td>
                      <td className={TD}>
                        <DalBadge value={r.dal_level} />
                      </td>
                      <td className={`whitespace-nowrap ${TD} ${critical ? '!text-ui-err' : ''}`}>
                        {critical ? t('cov.riskHigh') : t('cov.riskMed')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </ListCard>

      {/* Kapsanan gereksinimler (bilgi amacli) */}
      {cov.covered.length > 0 && (
        <ListCard
          id="coverage-covered-h"
          as="h3"
          title={t('cov.coveredList')}
          count={cov.covered.length}
        >
          <div className="flex flex-wrap gap-x-4 gap-y-2 px-4 py-3">
            {cov.covered.map((r) => (
              <span
                key={r.id}
                className="font-mono text-[13px] text-ui-text-2"
                title={getDisplayLabel(r).text}
              >
                {r.text_id}
              </span>
            ))}
          </div>
        </ListCard>
      )}

      {/* 50 madde (34): belge bağlarına göre bağsız maddeler */}
      <OrphanReportSection />
    </div>
  )
}
