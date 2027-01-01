// ============================================================================
//  WidgetView.jsx — Bir pano widget'ının görünümü (16 §8). Veri sunucuda okuyanın kapsamında üretilir
//  (`GET /dashboards/:id/data`); belge görülemezse `unavailable`. `myWork` verisi istemcide
//  `GET /api/me/work` ile (yalnız sayı: toplam bekleyen iş). `note` düz metindir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getMyWorkCounts } from '../../services/reviewService.js'
import { useApp } from '../../context/AppContext.jsx'
import { hasTranslation } from '../../i18n/translate.js'
import { useDataWritten } from '../../utils/dataEvents.js'
import { StackedBar, LineChart } from './charts.jsx'
import { ChartSkeleton } from './chartParts.jsx'
import { formatMetric, metricLabelKey } from './metricLabels.js'

const VERDICT_COLOR = {
  Passed: 'rgb(var(--ui-ok))',
  Failed: 'rgb(var(--ui-err))',
  Blocked: 'rgb(var(--ui-warn))',
  'Not Run': 'rgb(var(--ui-neutral) / 0.5)',
  Stale: 'rgb(var(--ui-violet))',
  Approved: 'rgb(var(--ui-ok))',
  Pending: 'rgb(var(--ui-warn))',
  Verified: 'rgb(var(--ui-ok))',
  Other: 'rgb(var(--ui-neutral) / 0.5)',
}

function MyWork({ link, onNavigate }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [n, setN] = useState(null)
  const sequence = useRef(0)
  const load = useCallback(() => {
    const mine = ++sequence.current
    getMyWorkCounts(projectId)
      .then((r) => mine === sequence.current && setN(r?.counts?.total ?? null))
      .catch(() => mine === sequence.current && setN(null))
  }, [projectId])
  useEffect(() => {
    load()
    return () => {
      sequence.current += 1
    }
  }, [load])
  useDataWritten(load)
  return (
    <div data-testid="widget-mywork">
      <p className="text-3xl font-bold tabular-nums text-ui-text">{n ?? '—'}</p>
      <p className="text-[12px] text-ui-text-3">{t('s10.dash.myWorkHint')}</p>
      {onNavigate && (
        <button
          type="button"
          className="ui-focus mt-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:underline"
          onClick={() => onNavigate(String(link || '/my-work').replace(/^\//, ''))}
        >
          {t('s10.dash.openMyWork')}
        </button>
      )}
    </div>
  )
}

export default function WidgetView({ widget, data, onNavigate }) {
  const { t } = useLang()
  // Bilinen değerler çevrilir (kusur önem / durumu); bilinmeyen (ör. değişiklik talebi durumu) olduğu gibi.
  const word = (prefix, v) => (v && hasTranslation(prefix + v) ? t(prefix + v) : v)
  if (widget.type === 'note')
    return (
      <p className="whitespace-pre-wrap text-[13px] text-ui-text" data-testid="widget-note">
        {data?.text ?? widget.text ?? ''}
      </p>
    )
  if (widget.type === 'myWork') return <MyWork link={data?.link} onNavigate={onNavigate} />
  if (!data)
    return ['trend', 'distribution'].includes(widget.type) ? (
      <ChartSkeleton className="h-32" />
    ) : (
      <p className="text-[12px] text-ui-text-3">{t('app.loading')}</p>
    )
  if (data.unavailable)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="widget-unavailable">
        {t('s10.dash.unavailable')}
      </p>
    )
  if (widget.type === 'counter')
    return (
      <p
        className="text-3xl font-bold tabular-nums text-ui-text"
        data-testid="widget-counter"
        data-metric={widget.metric}
      >
        {formatMetric(widget.metric, data.value)}
      </p>
    )
  if (widget.type === 'distribution') {
    const buckets = Object.entries(data.buckets || {}).map(([k, v]) => ({
      key: k,
      label: t(`s10.dash.bucket.${k}`) === `s10.dash.bucket.${k}` ? k : t(`s10.dash.bucket.${k}`),
      value: Number(v) || 0,
      color: VERDICT_COLOR[k],
    }))
    return <StackedBar buckets={buckets} testId="widget-dist" />
  }
  if (widget.type === 'trend') {
    const series = (widget.metrics || []).map((m) => ({
      key: m,
      label: t(metricLabelKey(m)),
      ratio: ['volatility', 'approvedRatio', 'verifiedRatio'].includes(m),
      points: (data.series || []).map((r) => ({
        x: r.day,
        y: r[m] === null ? null : Number(r[m]) || 0,
        backfilled: r.backfilled,
      })),
    }))
    return (
      <LineChart
        unavailableLabel={t('s10.met.unavailable')}
        series={series}
        height={140}
        ariaLabel={widget.title || t('s10.met.trend')}
        testId="widget-trend"
      />
    )
  }
  if (widget.type === 'list') {
    const rows = data.rows || []
    if (!rows.length)
      return (
        <p className="text-[13px] text-ui-text-3" data-testid="widget-list-empty">
          {t('s10.dash.listEmpty')}
        </p>
      )
    return (
      <ul
        className="divide-y divide-ui-line text-[13px]"
        data-testid="widget-list"
        data-source={widget.source}
      >
        {rows.map((r, i) => (
          <li key={r.id || r.entityId || i} className="flex flex-wrap items-center gap-2 py-1">
            <span className="font-mono text-xs font-semibold">
              {r.code || r.from || r.entityId}
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {r.title || (r.to ? `→ ${r.to}` : r.version ? `v${r.version}` : '')}
            </span>
            {(r.status || r.severity) && (
              <span className="text-[11px] text-ui-text-3">
                {r.severity ? `${word('s10.def.sev.', r.severity)} · ` : ''}
                {word(
                  widget.source === 'openChangeRequests' ? 'cr.status.' : 's10.def.status.',
                  r.status,
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    )
  }
  return null
}
