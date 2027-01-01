// ============================================================================
//  MetricsPage.jsx — Proje ölçümleri (Adım 10, 16 §7): canlı sayılar, trend (satır içi SVG), oynaklık.
//  Sayılar sunucuda okuma izinlerine göre hesaplanır. Doküman süzgeci, dönem 7 / 30 / 90 gün.
//  Proje lideri: "Anlık görüntü al" ve "Geçmişi doldur" (geçmiş noktalar kesikli çizilir, yalnız
//  `changed` kesindir). Oynaklık anlık görüntüden bağımsız hesaplanır (`/metrics/volatility`).
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import HazardMetricsCards from '../../components/hazards/HazardMetricsCards.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../../components/ui/index.js'
import { LineChart, StackedBar } from '../../components/metrics/charts.jsx'
import { ChartSkeleton } from '../../components/metrics/chartParts.jsx'
import {
  daysAgo,
  formatMetric,
  metricLabelKey,
  today,
} from '../../components/metrics/metricLabels.js'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import * as ms from '../../services/metricsService.js'
import { errorText } from '../../utils/errors.js'
import { formatDate } from '../../utils/format.js'
import SearchSelect from '../../components/common/SearchSelect.jsx'

const FIELD =
  'ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'
const TILES = [
  'requirements',
  'approved',
  'verified',
  'changed',
  'suspectLinks',
  'tbdOpen',
  'openFindings',
  'openChangeRequests',
  'tests',
  'testsPassed',
  'testsFailed',
  'openDefects',
]
const DEFAULT_TREND = ['requirements', 'approved', 'verified']

export default function MetricsPage() {
  const { t } = useLang()
  const { projectId } = useApp()
  const { isProjectLead } = useAuth()
  const { documents } = useSpecDocuments(projectId)
  const [docId, setDocId] = useState('')
  const [days, setDays] = useState(30)
  const [picked, setPicked] = useState(DEFAULT_TREND)
  const [cur, setCur] = useState(null)
  const [trend, setTrend] = useState([])
  const [loaded, setLoaded] = useState(false)
  // 50 madde (35): kapsama geçmişinin başladığı gün (sunucu; önceki günler uydurulmaz).
  const [coverageSince, setCoverageSince] = useState(null)
  const [vol, setVol] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [fill, setFill] = useState(30)

  const load = useCallback(async () => {
    setError('')
    const from = daysAgo(days - 1)
    const to = today()
    try {
      const [c, tr, v] = await Promise.all([
        ms.getCurrentMetrics(projectId, docId || undefined),
        ms.getMetricsTrend(projectId, { from, to, ...(docId ? { documentId: docId } : {}) }),
        ms.getVolatility(projectId, { from, to }),
      ])
      setCur(c)
      setTrend(tr?.series || [])
      setCoverageSince(tr?.coverageSince || null)
      setVol(v)
    } catch (err) {
      setError(errorText(err, t, t('s10.met.loadError')))
    } finally {
      setLoaded(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, docId, days])
  useEffect(() => {
    load()
  }, [load])

  const series = useMemo(
    () =>
      picked.map((m) => ({
        key: m,
        label: t(metricLabelKey(m)),
        ratio: ms.RATIO_METRICS.includes(m),
        points: trend.map((r) => ({
          x: r.day,
          y: r[m] === null ? null : Number(r[m]) || 0,
          backfilled: r.backfilled,
        })),
      })),
    [picked, trend, t],
  )
  const coverageSeries = useMemo(() => {
    const tracked = trend.filter((r) => r.coverageTracked)
    return [
      ['upstreamCoveredRatio', 'at.cov.upstream'],
      ['verifiedCoverageRatio', 'at.cov.verified'],
    ].map(([key, labelKey]) => ({
      key,
      label: t(labelKey),
      ratio: true,
      points: tracked.map((r) => ({ x: r.day, y: r[key] === null ? null : Number(r[key]) || 0 })),
    }))
  }, [trend, t])
  const coverageTracked = coverageSeries[0].points.length > 0
  const toggle = (m) =>
    setPicked((p) => (p.includes(m) ? p.filter((x) => x !== m) : p.length >= 6 ? p : [...p, m]))

  const act = async (fn, okKey) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const r = await fn()
      setNotice(t(okKey, { n: r?.created ?? r?.scopes ?? '' }))
      await load()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="metrics-page">
      <div className="gx-page-bar">
        <h1 className="mr-auto text-base font-bold tracking-tight text-ui-text">
          {t('s10.met.title')}
        </h1>
        <label className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ui-text-2">{t('s10.met.document')}</span>
          <SearchSelect
            className={`${FIELD} !w-48 max-w-full`}
            value={docId}
            onChange={(e) => setDocId(e.target.value)}
            data-testid="metrics-doc"
          >
            <option value="">{t('s10.met.wholeProject')}</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.title}
              </option>
            ))}
          </SearchSelect>
        </label>
        <label className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ui-text-2">{t('s10.met.period')}</span>
          <select
            className={`${FIELD} !w-32`}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            data-testid="metrics-days"
          >
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                {t('s10.met.lastDays', { n })}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!docId && <HazardMetricsCards projectId={projectId} />}
      {error && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="metrics-error">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="text-[13px] font-medium text-ui-ok"
          data-testid="metrics-notice"
        >
          {notice}
        </p>
      )}

      <section aria-label={t('s10.met.live')} data-testid="metrics-live">
        <h2 className="mb-2 text-[13px] font-bold text-ui-text">{t('s10.met.live')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {TILES.map((k) => (
            <div
              key={k}
              className="rounded-lg border border-ui-line bg-ui-surface p-3"
              data-testid={`tile-${k}`}
              title={k === 'verified' ? t('at.verified.definition') : undefined}
            >
              <p className="text-2xl font-bold tabular-nums text-ui-text">
                {cur ? formatMetric(k, cur[k]) : '—'}
              </p>
              <p className="text-[12px] text-ui-text-2">{t(metricLabelKey(k))}</p>
            </div>
          ))}
        </div>
        {cur && (
          <p className="mt-1 flex flex-wrap gap-2 text-[12px] text-ui-text-3">
            <Badge tone="neutral" data-testid="ratio-approved">
              {t(metricLabelKey('approvedRatio'))}{' '}
              {formatMetric('approvedRatio', cur.approvedRatio)}
            </Badge>
            <Badge tone="neutral" data-testid="ratio-verified" title={t('at.verified.definition')}>
              {t(metricLabelKey('verifiedRatio'))}{' '}
              {formatMetric('verifiedRatio', cur.verifiedRatio)}
            </Badge>
          </p>
        )}
        {cur && Object.keys(cur.compliance || {}).length > 0 && (
          <div className="mt-3 max-w-md">
            <h3 className="mb-1 text-[12px] font-semibold text-ui-text-2">
              {t('s10.met.compliance')}
            </h3>
            <StackedBar
              testId="compliance-dist"
              buckets={Object.entries(cur.compliance).map(([k, v]) => ({
                key: k,
                label: k,
                value: Number(v) || 0,
              }))}
            />
          </div>
        )}
      </section>

      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="metrics-trend"
      >
        <h2 className="mb-2 text-[13px] font-bold text-ui-text">{t('s10.met.trend')}</h2>
        <fieldset className="mb-2">
          <legend className="sr-only">{t('s10.met.pickMetrics')}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {[...ms.METRIC_KEYS, 'volatility'].map((m) => (
              <label
                key={m}
                className="inline-flex items-center gap-1.5 text-[12px] text-ui-text-2"
              >
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-brand-600"
                  checked={picked.includes(m)}
                  onChange={() => toggle(m)}
                  data-testid={`trend-m-${m}`}
                />
                {t(metricLabelKey(m))}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-ui-text-3">{t('s10.met.max6')}</p>
        </fieldset>
        {!loaded ? (
          <ChartSkeleton className="h-44" />
        ) : trend.length === 0 ? (
          <p className="text-[13px] text-ui-text-3" data-testid="trend-empty">
            {t('s10.met.noTrend')}
          </p>
        ) : (
          <>
            <LineChart
              unavailableLabel={t('s10.met.unavailable')}
              series={series}
              ariaLabel={t('s10.met.trend')}
            />
            {trend.some((r) => r.backfilled) && (
              <p className="mt-1 text-[11px] text-ui-text-3" data-testid="trend-backfill-note">
                {t('s10.met.backfillNote')}
              </p>
            )}
          </>
        )}
      </section>

      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="metrics-coverage-trend"
      >
        <h2 className="mb-1 text-[13px] font-bold text-ui-text">{t('at.cov.title')}</h2>
        <p className="mb-2 text-[12px] text-ui-text-3" data-testid="coverage-trend-since">
          {coverageSince
            ? t('at.cov.since', { date: formatDate(coverageSince) })
            : t('at.cov.notYet')}
        </p>
        {!loaded ? (
          <ChartSkeleton className="h-44" />
        ) : coverageTracked ? (
          <LineChart
            testId="coverage-chart"
            unavailableLabel={t('s10.met.unavailable')}
            series={coverageSeries}
            ariaLabel={t('at.cov.title')}
          />
        ) : (
          <p className="text-[13px] text-ui-text-3" data-testid="coverage-trend-empty">
            {t('at.cov.empty')}
          </p>
        )}
        <p className="mt-1 text-[12px] text-ui-text-3">{t('at.verified.definition')}</p>
      </section>

      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="metrics-volatility"
      >
        <h2 className="mb-1 text-[13px] font-bold text-ui-text">{t('s10.met.volatility')}</h2>
        <p className="text-[12px] text-ui-text-3">{t('s10.met.volatilityHint')}</p>
        {vol && (
          <p className="mt-1 text-sm text-ui-text">
            <span className="text-2xl font-bold tabular-nums" data-testid="vol-value">
              {formatMetric('volatility', vol.volatility)}
            </span>{' '}
            <span className="text-ui-text-2" data-testid="vol-detail">
              {t('s10.met.volDetail', { changed: vol.changed, total: vol.total })}
            </span>
          </p>
        )}
      </section>

      {isProjectLead && (
        <section
          className="rounded-lg border border-ui-line bg-ui-surface p-3"
          data-testid="metrics-admin"
        >
          <h2 className="mb-2 text-[13px] font-bold text-ui-text">{t('s10.met.admin')}</h2>
          <div className="flex flex-wrap items-end gap-3">
            <Button
              disabled={busy}
              onClick={() => act(() => ms.takeSnapshot(projectId), 's10.met.snapDone')}
              data-testid="metrics-snapshot"
            >
              {t('s10.met.snapshot')}
            </Button>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('s10.met.fillDays')}
              </span>
              <input
                type="number"
                min={1}
                max={365}
                className={`${FIELD} !w-24`}
                value={fill}
                onChange={(e) => setFill(Number(e.target.value))}
                data-testid="metrics-fill-days"
              />
            </label>
            <Button
              disabled={busy || !(fill >= 1 && fill <= 365)}
              onClick={() => act(() => ms.backfillMetrics(projectId, fill), 's10.met.fillDone')}
              data-testid="metrics-backfill"
            >
              {t('s10.met.backfill')}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
