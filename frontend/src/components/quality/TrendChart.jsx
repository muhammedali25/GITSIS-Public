// ============================================================================
//  TrendChart.jsx — Belge baseline'ları boyunca kalite skoru eğilimi (14 §7.4): yalın SVG çizgi.
//  Dış kütüphane yok; erişilebilir ad + aynı veriyi veren gizli tablo.
// ============================================================================
import { useT } from '../rich/useT.js'
import { ChartSkeleton, seriesColor } from '../metrics/chartParts.jsx'
import { trendPoints } from './qualityUtils.js'

const W = 560
const H = 160
// Alt eksen (12 px yazi): ilk / son etiket kirpilmasin diye yatay pay, ortalama harf
// eni ve okunur en kisa etiket icin gereken yer.
const PAD_X = 48
const CHAR_W = 7
const MIN_SLOT = 48

const INK = seriesColor(1, 'accent')

export default function TrendChart({ points, current, loading = false }) {
  const t = useT()
  if (loading) return <ChartSkeleton testId="trend-loading" />
  const pts = trendPoints(points, current, { width: W, height: H, pad: 28, padX: PAD_X })
  if (pts.length === 0)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="trend-empty">
        {t('qa.trend.empty')}
      </p>
    )
  // Noktalar siklasinca etiket kisalir, daha da siklasinca sondan sayarak atlanir.
  const gap = pts.length > 1 ? (W - 2 * PAD_X) / (pts.length - 1) : W
  const every = Math.ceil(MIN_SLOT / gap)
  const maxChars = Math.min(12, Math.floor((gap * every - 6) / CHAR_W))
  const axisLabel = (p) => {
    const text = p.live ? t('qa.trend.live') : String(p.label || '')
    return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text
  }
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const grid = [0, 50, 100]
  const y = (s) => 28 + ((100 - s) * (H - 56)) / 100
  return (
    <figure data-testid="trend-chart" className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('qa.trend.aria', { n: pts.length })}
        className="h-40 w-full max-w-[560px]"
      >
        {grid.map((g) => (
          <g key={g}>
            <line
              x1="28"
              x2={W - 28}
              y1={y(g)}
              y2={y(g)}
              stroke="rgb(var(--ui-line))"
              strokeWidth="1"
              className="ot-izgara"
            />
            <text
              x="2"
              y={y(g) + 4}
              fontSize="12"
              fill="rgb(var(--ui-text-3))"
              className="ot-eksen"
            >
              {g}
            </text>
          </g>
        ))}
        {pts.length > 1 && (
          <path d={path} fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        )}
        {pts.map((p, i) => (
          <g key={i}>
            <circle
              cx={p.x}
              cy={p.y}
              r={p.live ? 5 : 4}
              fill={p.live ? 'rgb(var(--ui-surface))' : INK}
              stroke={INK}
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={p.y - 9}
              fontSize="12"
              fontWeight="700"
              textAnchor="middle"
              fill="rgb(var(--ui-text))"
            >
              {Math.round(p.score)}
            </text>
            {(pts.length - 1 - i) % every === 0 && (
              <text
                data-testid="trend-axis-label"
                x={p.x}
                y={H - 8}
                fontSize="12"
                textAnchor="middle"
                fill="rgb(var(--ui-text-3))"
                className="ot-eksen"
              >
                {axisLabel(p)}
              </text>
            )}
          </g>
        ))}
      </svg>
      <figcaption className="sr-only">
        <table>
          <tbody>
            {pts.map((p, i) => (
              <tr key={i}>
                <td>{p.live ? t('qa.trend.live') : p.label}</td>
                <td>{Math.round(p.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  )
}
