// ============================================================================
//  StackedBar.jsx — Genel yığın çubuk (tek satır, oransal): saf SVG.
//  Metin alternatifi: görünür açıklama (etiket, sayı, yüzde) + role="img" özet.
//  segments: [{ key, label, value, tone }]. `mono`/yazdırma: tek renk, koyuluk farkı.
// ============================================================================
import { useT } from '../rich/useT.js'
import { Legend } from './DonutChart.jsx'
import { useSeriesFocus } from '../metrics/chartParts.jsx'
import { withShares } from './visualUtils.js'
import '../../styles/motion-trace.css'

const INKS = [0.92, 0.68, 0.46, 0.28, 0.14, 0.07]

export default function StackedBar({
  title,
  segments,
  ariaKey,
  mono = false,
  testId = 'stacked-bar',
}) {
  const t = useT()
  const { total, items } = withShares(segments)
  const summary = items.map((s) => `${s.label} ${s.value}`).join(', ')
  const focus = useSeriesFocus(items.map((s) => s.key))
  let x = 0
  return (
    <figure data-testid={testId} className={`qv-chart m-0 ${mono ? 'qv-mono' : ''}`}>
      {title && <figcaption className="mb-2 text-sm font-bold text-ui-text">{title}</figcaption>}
      {total === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid={`${testId}-empty`}>
          {t('qv.chart.empty')}
        </p>
      ) : (
        <div className="space-y-2">
          <svg
            viewBox="0 0 100 8"
            preserveAspectRatio="none"
            role="img"
            aria-label={t(ariaKey, { n: total, summary })}
            className="tm-reveal-x h-4 w-full overflow-hidden rounded-full"
          >
            <rect width="100" height="8" fill="rgb(var(--ui-line))" />
            {items.map((s, i) => {
              if (!s.value) return null
              const el = (
                <rect
                  key={s.key}
                  data-testid={`bar-seg-${s.key}`}
                  x={x}
                  width={s.pct}
                  height="8"
                  fill={s.color || `rgb(var(--ui-${s.tone}))`}
                  opacity={focus.opacity(s.key)}
                  className="qv-fill"
                  style={{ '--qv-ink': INKS[i % INKS.length] }}
                />
              )
              x += s.pct
              return el
            })}
          </svg>
          <Legend items={items} mono={mono} focus={focus} />
        </div>
      )}
    </figure>
  )
}
