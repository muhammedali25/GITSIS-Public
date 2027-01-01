// ============================================================================
//  DonutChart.jsx — Genel halka (donut) grafik: saf SVG, dilimler `stroke-dasharray` ile.
//  Metin alternatifi: görünür açıklama listesi (etiket, sayı, yüzde) + role="img" özet.
//  segments: [{ key, label, value, tone }] (tone: ui rengi adı, örn. 'ok'). Değeri 0 olan dilim çizilmez
//  ama açıklamada kalır. `mono`/yazdırma: tek renk, koyuluk farkı (index.css .qv-mono, @media print).
// ============================================================================
import { useT } from '../rich/useT.js'
import { LegendButton, useSeriesFocus } from '../metrics/chartParts.jsx'
import { withShares } from './visualUtils.js'

const R = 15.9155 // çevresi 100
const INKS = [0.92, 0.68, 0.46, 0.28, 0.14, 0.07]

const colorOf = (s) => s.color || `rgb(var(--ui-${s.tone}))`

export function Legend({ items, mono, focus }) {
  const t = useT()
  return (
    <ul className="ot-aciklamalar m-0 list-none space-y-1 p-0 text-[13px] text-ui-text">
      {items.map((s, i) => (
        <li key={s.key} data-testid={`legend-${s.key}`}>
          <LegendButton seriesKey={s.key} focus={focus} className="flex items-center gap-2">
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              aria-hidden="true"
              className={mono ? 'qv-mono' : ''}
            >
              <rect
                width="12"
                height="12"
                rx="2"
                fill={colorOf(s)}
                className="qv-fill"
                style={{ '--qv-ink': INKS[i % INKS.length] }}
              />
            </svg>
            <span>
              {t('qv.chart.legendItem', { label: s.label, n: s.value, p: Math.round(s.pct) })}
            </span>
          </LegendButton>
        </li>
      ))}
    </ul>
  )
}

export default function DonutChart({
  title,
  segments,
  ariaKey,
  centerLabel,
  mono = false,
  testId = 'donut-chart',
}) {
  const t = useT()
  const { total, items } = withShares(segments)
  const summary = items.map((s) => `${s.label} ${s.value}`).join(', ')
  const focus = useSeriesFocus(items.map((s) => s.key))
  let acc = 0
  return (
    <figure data-testid={testId} className={`qv-chart m-0 ${mono ? 'qv-mono' : ''}`}>
      {title && <figcaption className="mb-2 text-sm font-bold text-ui-text">{title}</figcaption>}
      {total === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid={`${testId}-empty`}>
          {t('qv.chart.empty')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <span
            role="img"
            aria-label={t(ariaKey, { n: total, summary })}
            className="relative inline-flex h-28 w-28 shrink-0 items-center justify-center"
          >
            <svg viewBox="0 0 36 36" className="h-28 w-28 -rotate-90" aria-hidden="true">
              <circle
                cx="18"
                cy="18"
                r={R}
                fill="none"
                strokeWidth="5"
                stroke="rgb(var(--ui-line))"
              />
              {items.map((s, i) => {
                if (!s.value) return null
                const dash = Math.max(
                  0,
                  s.pct - (items.filter((x) => x.value).length > 1 ? 0.6 : 0),
                )
                const el = (
                  <circle
                    key={s.key}
                    data-testid={`donut-seg-${s.key}`}
                    cx="18"
                    cy="18"
                    r={R}
                    fill="none"
                    strokeWidth="5"
                    stroke={colorOf(s)}
                    opacity={focus.opacity(s.key)}
                    strokeDasharray={`${dash} ${100 - dash}`}
                    strokeDashoffset={-acc}
                    className="qv-stroke"
                    style={{ '--qv-ink': INKS[i % INKS.length] }}
                  />
                )
                acc += s.pct
                return el
              })}
            </svg>
            <span className="absolute flex flex-col items-center leading-tight">
              <span className="text-lg font-bold tabular-nums text-ui-text">{total}</span>
              {centerLabel && <span className="text-[11px] text-ui-text-3">{centerLabel}</span>}
            </span>
          </span>
          <Legend items={items} mono={mono} focus={focus} />
        </div>
      )}
    </figure>
  )
}
