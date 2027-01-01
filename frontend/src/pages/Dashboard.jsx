// ============================================================================
//  Dashboard.jsx  —  Gosterge Paneli. Genel metrikler + kapsam skoru + kirilimlar.
// ============================================================================
import { AnimatedNumber } from '../components/overview/OverviewMotion.jsx'
import OverviewWorkspace from '../components/overview/OverviewWorkspace.jsx'
import { useMemo } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import {
  ApprovalPolicySummary,
  HierarchyCheckSummary,
} from '../components/common/ProjectSummaries.jsx'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { StatCard, BreakdownBar } from '../components/common/StatCard.jsx'
import { computeCoverage, countByField } from '../utils/coverage.js'
import useLinkMatrix from '../hooks/useLinkMatrix.js'
import { matrixRequestBody } from '../services/linkMatrixService.js'
import {
  buildVerificationIndex,
  summarizeVerification,
  VERIFICATION,
  VERIFICATION_BAR,
  VERIFICATION_LABEL_KEY,
  VERIFICATION_ORDER,
} from '../utils/verification.js'
import {
  TEST_VERIFICATION_BAR,
  TEST_VERIFICATION_LABEL_KEY,
  TEST_VERIFICATION_ORDER,
  testVerificationOf,
} from '../utils/testVerification.js'
import {
  IconList,
  IconLink,
  IconShield,
  IconChevron,
  IconCheckCircle,
} from '../components/common/Icons.jsx'
import { DAL, CATEGORY_BAR } from '../utils/constants.js'
import { formatDateTime, getDisplayLabel } from '../utils/format.js'
import { actionLabel, auditText } from '../utils/serverText.js'
import { formatPercent } from '../utils/percent.js'
import KpiLink, { KPI_TARGETS } from '../components/dashboard/KpiLink.jsx'
import ListTruncatedBanner from '../components/common/ListTruncatedBanner.jsx'

const DAL_BAR = {
  [DAL.A]: 'bg-rose-500',
  [DAL.B]: 'bg-orange-500',
  [DAL.C]: 'bg-amber-500',
  [DAL.D]: 'bg-emerald-500',
  [DAL.E]: 'bg-slate-400',
}

export default function Dashboard({ onNavigate }) {
  const { projectId } = useApp()
  const Workspace = useInRouterContext() ? RoutedWorkspace : OverviewWorkspace
  return (
    <>
      <ListTruncatedBanner className="rounded-md border" />
      <Workspace projectId={projectId} onNavigate={onNavigate} Details={DashboardDetails} />
    </>
  )
}

function RoutedWorkspace(props) {
  const { search } = useLocation()
  return (
    <OverviewWorkspace {...props} analysis={new URLSearchParams(search).get('analysis') === '1'} />
  )
}

// Açılan süzgecin ilk maddeleri. Sayı da liste de sunucunun aynı kuralından gelir.
const NO_TEST = matrixRequestBody(
  { preset: 'dm', gap: ['noTest'] },
  { columns: ['item.id', 'item.title'] },
)
const NO_PARENT = matrixRequestBody(
  { preset: 'rgim', gap: ['noParent'] },
  { columns: ['item.id', 'item.title'] },
)

// Ayrıntılı hesaplamalar yalnızca proje kapsamındaki gelişmiş görünümde gerekir.
function DashboardDetails({ data, onNavigate, children }) {
  const { projectId, requirements, testCases, links, auditLog } = useApp()
  const { t } = useLang()

  const cov = useMemo(
    () => computeCoverage(requirements, links, testCases),
    [requirements, links, testCases],
  )
  // "Testi yok" kuralı sunucudadır: doküman haritasına ve plana bakar, tarayıcıda yinelenmez.
  const untested = useLinkMatrix({ projectId, body: NO_TEST, enabled: cov.total > 0, pageSize: 5 })
  const noTest = cov.total === 0 ? 0 : untested.loading || untested.error ? null : untested.total
  // null: sayı bilinmiyor (liste kesik ya da gereksinimleri okuma izni yok).
  const noParent = data?.counts?.noParent ?? null
  const byId = useMemo(() => new Map(requirements.map((r) => [r.id, r])), [requirements])
  const orphans = useLinkMatrix({ projectId, body: NO_PARENT, enabled: noParent > 0, pageSize: 8 })
  const { lang } = useLang()
  // Gereksinimlerde manuel durum kalktı; anlamlı "durum" testlerin sonucudur.
  // Dagilim test DOGRULAMA SONUCUNA gore (Geçti / Kaldı / Engellendi / Eski /
  // Koşulmadı) — tanim onayindan ayri eksen; etiketler cevrilmis anahtarlardir.
  const byTestStatus = useMemo(() => {
    const out = {}
    for (const tc of testCases) {
      const label = t(TEST_VERIFICATION_LABEL_KEY[testVerificationOf(tc)])
      out[label] = (out[label] || 0) + 1
    }
    return out
  }, [testCases, t])
  const testStatusBar = useMemo(() => {
    const out = {}
    for (const v of TEST_VERIFICATION_ORDER)
      out[t(TEST_VERIFICATION_LABEL_KEY[v])] = TEST_VERIFICATION_BAR[v]
    return out
  }, [t])
  const byDal = useMemo(() => countByField(requirements, 'dal_level'), [requirements])
  const byCategory = useMemo(() => countByField(requirements, 'field'), [requirements])

  // Issue #105: Gereksinimlerin DOGRULAMA durumu — "hic testle doğrulanmayan"
  // (Doğrulanamaz), "doğrulanmayı bekleyen" ve "gerçekten doğrulanan" ayrimi
  // kapsam (coverage) skorundan farklidir: kapsam yalnizca BAG varligini
  // olcer, dogrulama ise testlerin SONUCUNU da hesaba katar.
  const verIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const ver = useMemo(() => summarizeVerification(requirements, verIndex), [requirements, verIndex])
  // Etiketli (cevrilmis) dagilim — BreakdownBar anahtarlari dogrudan gosterir.
  const byVerification = useMemo(() => {
    const out = {}
    for (const state of VERIFICATION_ORDER)
      out[t(VERIFICATION_LABEL_KEY[state])] = ver.counts[state]
    return out
  }, [ver, t])
  const verificationBar = useMemo(() => {
    const out = {}
    for (const state of VERIFICATION_ORDER)
      out[t(VERIFICATION_LABEL_KEY[state])] = VERIFICATION_BAR[state]
    return out
  }, [t])

  const testCaseCount = testCases.length
  const recentAudit = auditLog.slice(0, 6)

  const sections = {
    metrics: (
      <>
        {/* Ust metrik kartlari */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-5">
          <KpiLink
            label={t('eke.kpi.open', { name: t('dash.totalReq') })}
            onOpen={() => onNavigate(...KPI_TARGETS.totalReq)}
            testId="kpi-totalReq"
            explanation={{
              label: t('ov50.kpi.howFor', { name: t('dash.totalReq') }),
              description: t('ov50.kpi.definition.totalReq'),
              formula: t('ov50.kpi.formula.totalReq', { count: requirements.length }),
            }}
          >
            <StatCard
              label={t('dash.totalReq')}
              value={<AnimatedNumber value={requirements.length} />}
              icon={<IconList size={18} />}
              accent="brand"
            />
          </KpiLink>
          <KpiLink
            label={t('eke.kpi.open', { name: t('dash.links') })}
            onOpen={() => onNavigate(...KPI_TARGETS.links)}
            testId="kpi-links"
            explanation={{
              label: t('ov50.kpi.howFor', { name: t('dash.links') }),
              description: t('ov50.kpi.definition.links'),
              formula: t('ov50.kpi.formula.links', { count: links.length }),
            }}
          >
            <StatCard
              label={t('dash.links')}
              value={<AnimatedNumber value={links.length} />}
              sub={t('dash.links.sub', { tc: testCaseCount })}
              icon={<IconLink size={18} />}
              accent="violet"
            />
          </KpiLink>
          <KpiLink
            label={t('eke.kpi.open', { name: t('dash.coverage') })}
            onOpen={() => onNavigate(...KPI_TARGETS.coverage)}
            testId="kpi-coverage"
            explanation={{
              label: t('ov50.kpi.howFor', { name: t('dash.coverage') }),
              description: `${t('ov50.kpi.definition.coverage')} ${t('dash.coverage.note')}`,
              formula: t(
                cov.total === 0 ? 'ov50.kpi.formula.zeroPercent' : 'ov50.kpi.formula.coverage',
                {
                  covered: cov.coveredCount,
                  total: cov.total,
                  score: formatPercent(cov.score),
                },
              ),
            }}
          >
            <StatCard
              label={t('dash.coverage')}
              value={<AnimatedNumber value={cov.score} percent />}
              sub={t('dash.coverage.sub', { covered: cov.coveredCount, total: cov.total })}
              icon={<IconShield size={18} />}
              accent={
                cov.score >= 80
                  ? 'emerald'
                  : cov.score >= 50
                    ? 'amber'
                    : cov.score > 0
                      ? 'rose'
                      : 'neutral'
              }
            />
          </KpiLink>
          <KpiLink
            label={t('eke.kpi.open', { name: t('dash.verified') })}
            onOpen={() => onNavigate(...KPI_TARGETS.verified)}
            testId="kpi-verified"
            explanation={{
              label: t('ov50.kpi.howFor', { name: t('dash.verified') }),
              description: t('ov50.kpi.definition.verified'),
              formula: t(
                ver.total === 0 ? 'ov50.kpi.formula.zeroPercent' : 'ov50.kpi.formula.verified',
                {
                  verified: ver.counts[VERIFICATION.VERIFIED],
                  total: ver.total,
                  score: formatPercent(ver.verifiedScore),
                },
              ),
            }}
          >
            <StatCard
              label={t('dash.verified')}
              value={<AnimatedNumber value={ver.verifiedScore} percent />}
              sub={t('dash.verified.sub', { v: ver.counts[VERIFICATION.VERIFIED], n: ver.total })}
              icon={<IconCheckCircle size={18} />}
              accent={
                ver.verifiedScore >= 80
                  ? 'emerald'
                  : ver.verifiedScore >= 50
                    ? 'amber'
                    : ver.verifiedScore > 0
                      ? 'rose'
                      : 'neutral'
              }
            />
          </KpiLink>
          <KpiLink
            label={t('eke.kpi.open', { name: t('dash.satisfy') })}
            onOpen={() => onNavigate(...KPI_TARGETS.satisfy)}
            testId="kpi-satisfy"
            explanation={{
              label: t('ov50.kpi.howFor', { name: t('dash.satisfy') }),
              description: t('ov50.kpi.definition.satisfy'),
              formula: t('ov50.kpi.formula.satisfy', {
                open: noParent ?? '—',
              }),
            }}
          >
            <StatCard
              label={t('dash.satisfy')}
              value={noParent === null ? '—' : <AnimatedNumber value={noParent} />}
              sub={t('dash.satisfy.sub')}
              icon={<IconLink size={18} />}
              accent={noParent > 0 ? 'rose' : 'neutral'}
            />
          </KpiLink>
        </div>
      </>
    ),
    coverage: (
      <>
        {/* Kapsam yüzdesi yalnız göstergeler kartındadır; burada eksikler listelenir. */}
        <div className="grid grid-cols-1 gap-y-4">
          <div className="card p-4">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-ui-text">
                {t('dash.critTitle')}
              </h3>
              {/* V6: testsiz gereksinimler Bağ matrisinin Doğrulama Matrisi görünümünde, "Testi yok" süzgeciyle. */}
              <button
                onClick={() => onNavigate('link-matrix', 'preset=dm&gap=noTest')}
                data-testid="dash-open-verification"
                className="btn-ghost text-xs text-brand-600 dark:text-brand-400"
              >
                {t('lmp.dash.noTest')} <IconChevron size={14} />
              </button>
            </div>

            {noTest === null ? null : noTest === 0 ? (
              <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                <IconShield size={28} />
                <p className="font-semibold">
                  {cov.total === 0 ? t('dash.noReq') : t('dash.allCovered')}
                </p>
              </div>
            ) : (
              <ul>
                {untested.data
                  .map((row) => ({ row, r: byId.get(row.itemId) }))
                  .map(({ row, r }) => (
                    <li
                      key={row.rowKey}
                      className="flex min-h-10 items-center justify-between gap-3 border-b border-ui-line py-1.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="whitespace-nowrap font-mono text-xs font-semibold text-ui-accent-soft-fg">
                          {row.cells['item.id']}
                        </span>
                        <span className="min-w-0 text-sm text-ui-text [overflow-wrap:anywhere]">
                          {r ? getDisplayLabel(r).text : row.cells['item.title']}
                        </span>
                      </div>
                      {r?.dal_level && (
                        <span className="shrink-0 text-xs font-semibold text-ui-text-2">
                          {r.dal_level}
                        </span>
                      )}
                    </li>
                  ))}
                {noTest > untested.data.length && (
                  <li className="pt-1 text-center text-xs text-ui-text-2">
                    {t('dash.moreCrit', { n: noTest - untested.data.length })}
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </>
    ),
    traceability: (
      <>
        {/* Satisfy (ust izlenebilirlik) acigi paneli */}
        <div className="card p-4">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="text-sm font-bold text-ui-text">{t('dash.satisfyTitle')}</h3>
          </div>
          <p className="mb-4 text-xs text-ui-text-2">{t('dash.satisfyDesc')}</p>

          {noParent === null ? null : noParent === 0 ? (
            <div className="flex h-28 flex-col items-center justify-center gap-2 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              <IconShield size={26} />
              <p className="font-semibold">{t('dash.allSatisfied')}</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              {orphans.data
                .map((row) => ({ row, r: byId.get(row.itemId) }))
                .map(({ row, r }) => (
                  <li
                    key={row.rowKey}
                    className="flex min-h-10 items-center justify-between gap-3 border-b border-ui-line py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="whitespace-nowrap font-mono text-xs font-semibold text-ui-accent-soft-fg">
                        {row.cells['item.id']}
                      </span>
                      <span className="min-w-0 text-sm text-ui-text [overflow-wrap:anywhere]">
                        {r ? getDisplayLabel(r).text : row.cells['item.title']}
                      </span>
                    </div>
                    {r?.dal_level && (
                      <span className="shrink-0 text-xs font-semibold text-ui-text-2">
                        {r.dal_level}
                      </span>
                    )}
                  </li>
                ))}
              {orphans.data.length > 0 && noParent > orphans.data.length && (
                <li className="col-span-full pt-1 text-center text-xs text-ui-text-2">
                  {t('dash.moreSat', { n: noParent - orphans.data.length })}
                </li>
              )}
            </ul>
          )}
        </div>
      </>
    ),
    distributions: (
      <>
        {/* Kirilim cubuklari */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <BreakdownBar
            title={t('dash.byVerification')}
            data={byVerification}
            colorMap={verificationBar}
          />
          <BreakdownBar
            title={t('dash.byTestStatus')}
            data={byTestStatus}
            colorMap={testStatusBar}
          />
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <BreakdownBar title={t('dash.byDal')} data={byDal} colorMap={DAL_BAR} />
          <BreakdownBar title={t('dash.byCategory')} data={byCategory} colorMap={CATEGORY_BAR} />
        </div>
      </>
    ),
    policy: (
      <>
        {/* Hiyerarsi tutarliligi + proje onay politikasi: salt okunur ozet; duzenleme Proje ayarlari'nda (2b-3, Y-7) */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-2">
          <HierarchyCheckSummary onNavigate={onNavigate} />
          <ApprovalPolicySummary onNavigate={onNavigate} />
        </div>
      </>
    ),
    activity: (
      <>
        {/* Son aktiviteler */}
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-bold text-ui-text">{t('dash.recent')}</h3>
          <ul className="divide-y divide-ui-line">
            {recentAudit.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold text-slate-500 dark:bg-slate-800 dark:text-ui-text-2">
                    {actionLabel(e.action, t)}
                  </span>
                  <span className="min-w-0 text-ui-text [overflow-wrap:anywhere]">
                    {auditText(e.message, t, lang)}
                  </span>
                </div>
                <span className="shrink-0 text-xs text-ui-text-2">
                  {formatDateTime(e.createdAt)}
                </span>
              </li>
            ))}
            {recentAudit.length === 0 && (
              <li className="py-3 text-sm text-ui-text-2">{t('dash.noActivity')}</li>
            )}
          </ul>
        </div>
      </>
    ),
  }
  return children(sections)
}
