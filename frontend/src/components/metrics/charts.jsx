// ============================================================================
//  charts.jsx — Satır içi SVG grafikler (kapalı ağ: grafik kitaplığı YOK). Renkler tema değişkenlerinden
//  (`--ui-*`; açık / koyu temada kendiliğinden değişir). Renk tek başına anlam taşımaz: çok serili
//  çizgilerde farklı kesik desenleri + açıklama (legend) vardır; tek serili grafikte başlık adı verir.
//  Geçmişten doldurulan (`backfilled`) noktalar KESİKLİ çizilir. Üzerine gelince değer ipucu (tooltip).
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatPercent } from '../../utils/percent.js'
import { formatDate, formatNumber, formatShortDate } from '../../utils/format.js'
import { useT } from '../rich/useT.js'
import { LegendButton, seriesColor, useSeriesFocus } from './chartParts.jsx'

export const SERIES_COLORS = ['accent', 'ok', 'err', 'warn', 'violet', 'info'].map((tone, i) =>
  seriesColor(i + 1, tone),
)
const DASHES = ['', '6 3', '2 3', '8 3 2 3', '1 3', '10 4']

const day = (value) => formatDate(value, { timeZone: 'UTC' })

const fmt = (v, ratio) =>
  ratio
    ? formatPercent(formatNumber((Number(v) * 100).toFixed(1)))
    : Number.isInteger(v)
      ? String(v)
      : formatNumber(Number(v).toFixed(1))

/** Kapsayıcı genişliği (px); ResizeObserver yoksa (test ortamı) varsayılan. SVG gerçek piksel boyutunda çizilir. */
function useWidth(initial = 560) {
  const ref = useRef(null)
  const [w, setW] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([e]) => {
      const next = Math.floor(e.contentRect.width)
      if (next > 120) setW(next)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** series: [{ key, label, ratio?, points: [{ x: 'YYYY-MM-DD', y, backfilled? }] }] */
export function LineChart({
  series,
  height = 180,
  ariaLabel,
  unavailableLabel = '—',
  testId = 'line-chart',
}) {
  const uid = useId()
  const [hover, setHover] = useState(null)
  const [boxRef, W] = useWidth()
  const t = useT()
  const focus = useSeriesFocus(series.map((s) => s.key))
  const pad = { l: 40, r: 10, t: 10, b: 22 }
  const days = useMemo(
    () => [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort(),
    [series],
  )
  const ratio = series.length > 0 && series.every((s) => s.ratio)
  const max = Math.max(
    1e-9,
    ...series.flatMap((s) => s.points.filter((p) => Number.isFinite(p.y)).map((p) => p.y)),
  )
  const top = ratio ? Math.max(0.01, max) : Math.max(1, Math.ceil(max))
  const xOf = (i) =>
    pad.l +
    (days.length <= 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (days.length - 1))
  const yOf = (v) => pad.t + (1 - v / top) * (height - pad.t - pad.b)
  const ticks = [0, 0.5, 1].map((f) => top * f)
  if (days.length === 0)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid={`${testId}-empty`}>
        {t('stat.noData')}
      </p>
    )
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * W
    let best = 0
    days.forEach((_, i) => {
      if (Math.abs(xOf(i) - x) < Math.abs(xOf(best) - x)) best = i
    })
    setHover(best)
  }
  const valueAt = (s, day) => s.points.find((p) => p.x === day)
  return (
    <div className="min-w-0" data-testid={testId} ref={boxRef}>
      <svg
        width={W}
        height={height}
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={ariaLabel}
        className="block max-w-full"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <title id={`${uid}-t`}>{ariaLabel}</title>
        {ticks.map((tv) => (
          <g key={tv}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={yOf(tv)}
              y2={yOf(tv)}
              stroke="rgb(var(--ui-line))"
              strokeWidth="1"
              className="ot-izgara"
            />
            <text
              x={pad.l - 6}
              y={yOf(tv) + 3}
              textAnchor="end"
              fontSize="12"
              fill="rgb(var(--ui-text-3))"
              className="ot-eksen"
            >
              {fmt(tv, ratio)}
            </text>
          </g>
        ))}
        {[0, days.length - 1]
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((i) => (
            <text
              key={i}
              x={xOf(i)}
              y={height - 6}
              textAnchor={i === 0 ? 'start' : 'end'}
              fontSize="12"
              fill="rgb(var(--ui-text-3))"
              className="ot-eksen"
            >
              {formatShortDate(days[i], { timeZone: 'UTC' })}
              <title>{day(days[i])}</title>
            </text>
          ))}
        {series.map((s, si) => {
          const color = SERIES_COLORS[si % SERIES_COLORS.length]
          const pts = days.map((d, i) => ({ d, i, p: valueAt(s, d) })).filter((o) => o.p)
          return (
            <g key={s.key} data-series={s.key} opacity={focus.opacity(s.key)}>
              {pts.slice(1).map((o, k) => {
                const prev = pts[k]
                if (!Number.isFinite(prev.p.y) || !Number.isFinite(o.p.y)) return null
                // Geçmişten doldurulan noktaya giden parça kesikli (durum sayaçları yaklaşıktır).
                const dashed = o.p.backfilled || prev.p.backfilled
                return (
                  <line
                    key={o.d}
                    x1={xOf(prev.i)}
                    y1={yOf(prev.p.y)}
                    x2={xOf(o.i)}
                    y2={yOf(o.p.y)}
                    stroke={color}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={dashed ? '3 3' : DASHES[si % DASHES.length] || undefined}
                    data-backfilled={dashed ? 'true' : undefined}
                  />
                )
              })}
              {pts
                .filter((o) => Number.isFinite(o.p.y))
                .map((o) => (
                  <circle
                    key={o.d}
                    cx={xOf(o.i)}
                    cy={yOf(o.p.y)}
                    r={hover === o.i ? 4 : pts.length > 40 ? 0 : 2.5}
                    fill={color}
                    stroke="rgb(var(--ui-surface))"
                    strokeWidth="2"
                  />
                ))}
            </g>
          )
        })}
        {hover != null && (
          <line
            x1={xOf(hover)}
            x2={xOf(hover)}
            y1={pad.t}
            y2={height - pad.b}
            stroke="rgb(var(--ui-text-3))"
            strokeDasharray="2 2"
          />
        )}
      </svg>
      {series
        .filter((s) => s.points.some((p) => p.y === null))
        .map((s) => (
          <p key={s.key} className="text-[11px] text-ui-text-3">
            {s.label} · {unavailableLabel} ·{' '}
            {s.points
              .filter((p) => p.y === null)
              .map((p) => day(p.x))
              .join(', ')}
          </p>
        ))}
      {hover != null && (
        <div
          role="status"
          data-testid={`${testId}-tip`}
          className="ot-bilgi mt-1 rounded-md border border-ui-line bg-ui-surface-2 px-2 py-1 text-[12px] tabular-nums text-ui-text"
        >
          <span className="font-semibold">{day(days[hover])}</span>
          {series.map((s, si) => {
            const p = valueAt(s, days[hover])
            return p ? (
              <span key={s.key} className="ml-3 whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className="mr-1 inline-block h-2 w-2 rounded-full"
                  style={{ background: SERIES_COLORS[si % SERIES_COLORS.length] }}
                />
                {s.label}: {p.y === null ? unavailableLabel : fmt(p.y, s.ratio)}
                {p.backfilled ? '*' : ''}
              </span>
            ) : null
          })}
        </div>
      )}
      <ul
        className="ot-aciklamalar mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-ui-text-2"
        data-testid={`${testId}-legend`}
      >
        {series.map((s, si) => (
          <li key={s.key}>
            <LegendButton
              seriesKey={s.key}
              focus={focus}
              className="inline-flex items-center gap-1.5"
            >
              <svg width="22" height="8" aria-hidden="true">
                <line
                  x1="0"
                  x2="22"
                  y1="4"
                  y2="4"
                  stroke={SERIES_COLORS[si % SERIES_COLORS.length]}
                  strokeWidth="2"
                  strokeDasharray={DASHES[si % DASHES.length] || undefined}
                />
              </svg>
              {s.label}
            </LegendButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** buckets: [{ key, label, value, color? }] — tek yığılmış yatay çubuk + etiketli döküm (renk tek başına değil). */
export function StackedBar({ buckets, testId = 'dist-chart' }) {
  const total = buckets.reduce((a, b) => a + (b.value || 0), 0)
  const t = useT()
  const focus = useSeriesFocus(buckets.map((b) => b.key))
  if (!buckets.length)
    return (
      <p data-testid={testId} className="text-[13px] text-ui-text-3">
        {t('stat.noData')}
      </p>
    )
  return (
    <div data-testid={testId} className="min-w-0">
      <div
        role="img"
        aria-label={buckets.map((b) => `${b.label}: ${b.value}`).join(', ')}
        className="flex h-4 w-full gap-0.5 overflow-hidden rounded"
      >
        {total > 0 &&
          buckets.map((b, i) =>
            b.value ? (
              <span
                key={b.key}
                title={`${b.label}: ${b.value}`}
                data-bucket={b.key}
                style={{
                  width: `${(b.value / total) * 100}%`,
                  background: b.color || SERIES_COLORS[i % SERIES_COLORS.length],
                  opacity: focus.opacity(b.key),
                }}
              />
            ) : null,
          )}
        {total === 0 && <span className="w-full bg-ui-surface-3" />}
      </div>
      <ul className="ot-aciklamalar mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[12px] text-ui-text-2">
        {buckets.map((b, i) => (
          <li key={b.key} data-bucket-row={b.key}>
            <LegendButton
              seriesKey={b.key}
              focus={focus}
              className="flex w-full items-center gap-1.5"
            >
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-sm"
                style={{ background: b.color || SERIES_COLORS[i % SERIES_COLORS.length] }}
              />
              <span className="min-w-0 truncate">{b.label}</span>
              <span className="ml-auto tabular-nums font-semibold text-ui-text">
                {formatNumber(b.value)}
              </span>
            </LegendButton>
          </li>
        ))}
      </ul>
    </div>
  )
}
