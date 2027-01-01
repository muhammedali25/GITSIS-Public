// ============================================================================
//  LinkSankey.jsx — 18 gereksinimlerin sistem maddelerine dağılımı (Sankey, saf SVG).
//  Kullanım:
//    <LinkSankey flows={[{ from:'TİD-1', to:'SGD-4', value:3 }, …]} />
//  Akış kalınlığı değerle orantılı; her akış <title> ve aşağıdaki erişilebilir tabloyla
//  (sr-only) sayı olarak da verilir.
// ============================================================================
import { sankeyLayout, useTv } from './traceVisualUtils.js'
import { seriesColor } from '../metrics/chartParts.jsx'

export default function LinkSankey({ flows = [], width = 520, height = 240, className = '' }) {
  const t = useTv()
  const lay = sankeyLayout(flows, { width, height })
  if (!lay.paths.length) {
    return <p className="text-[13px] text-ui-text-3">{t('tv.sankey.empty')}</p>
  }
  const labelOf = (n) => (String(n.id).length > 18 ? `${String(n.id).slice(0, 17)}…` : n.id)
  return (
    <figure className={className} data-testid="tv-sankey">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ maxWidth: width, height: 'auto' }}
        role="img"
        aria-label={t('tv.sankey.label')}
      >
        {lay.paths.map((p) => (
          <path
            key={p.key}
            d={p.d}
            fill="none"
            stroke={seriesColor(1, 'accent')}
            strokeOpacity="0.35"
            strokeWidth={p.w}
            data-testid="tv-sankey-flow"
          >
            <title>{t('tv.sankey.flow', { from: p.from, to: p.to, value: p.value })}</title>
          </path>
        ))}
        {lay.left.map((n) => (
          <g key={`l-${n.id}`}>
            <rect x="0" y={n.y} width={lay.nodeW} height={n.h} fill={seriesColor(1, 'accent')} />
            <text x={lay.nodeW + 4} y={n.y + n.h / 2 + 4} fontSize="12" fill="rgb(var(--ui-text))">
              {labelOf(n)}
            </text>
          </g>
        ))}
        {lay.right.map((n) => (
          <g key={`r-${n.id}`}>
            <rect
              x={width - lay.nodeW}
              y={n.y}
              width={lay.nodeW}
              height={n.h}
              fill={seriesColor(2, 'ok')}
            />
            <text
              x={width - lay.nodeW - 4}
              y={n.y + n.h / 2 + 4}
              textAnchor="end"
              fontSize="12"
              fill="rgb(var(--ui-text))"
            >
              {labelOf(n)}
            </text>
          </g>
        ))}
      </svg>
      <ul className="sr-only">
        {lay.paths.map((p) => (
          <li key={p.key}>{t('tv.sankey.flow', { from: p.from, to: p.to, value: p.value })}</li>
        ))}
      </ul>
    </figure>
  )
}
