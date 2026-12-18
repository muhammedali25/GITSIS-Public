// ============================================================================
//  WorkflowDiagram.jsx — Yaşam döngüsünün durum grafı (satır içi SVG, bağımlılık yok).
//  Düğüm = durum (kategori tonu, başlangıç = kalın çerçeve + ▶, onay durumu = kesik çerçeve + "oy birliği"),
//  ok = geçiş (ad okun ortasında). Onay durumuna elle geçiş yoktur: yalnız oylar götürür.
//  Erişilebilirlik: SVG role="img" + metin özeti; ayrıntı için aşağıdaki tablolar ASIL kaynaktır.
// ============================================================================
import { useId } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import {
  edgeGeometry,
  graphEdges,
  isHexColor,
  layoutStates,
  stateName,
} from '../../../utils/workflow.js'

const STROKE = {
  draft: 'rgb(var(--ui-text-3))',
  review: 'rgb(var(--ui-info))',
  approved: 'rgb(var(--ui-ok))',
  implemented: 'rgb(var(--ui-accent))',
  verified: 'rgb(var(--ui-ok))',
  obsolete: 'rgb(var(--ui-err))',
}

export default function WorkflowDiagram({ workflow }) {
  const { t, lang } = useLang()
  const mid = useId()
  const { nodes, width, height } = layoutStates(workflow)
  const byKey = new Map(workflow.states.map((s) => [s.key, s]))
  const edgeShapes = edgeGeometry(nodes, graphEdges(workflow))

  const summary = workflow.transitions
    .map((x) => `${x.name || x.key}: ${x.from.join('/')} → ${x.to}`)
    .join('; ')
  return (
    <div
      className="overflow-x-auto rounded-md border border-ui-line bg-ui-surface-2 p-1"
      data-testid="wf-diagram"
    >
      <svg
        role="img"
        aria-label={t('wf.diagram.aria', { n: workflow.states.length })}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block max-w-none"
      >
        <title>{summary || t('wf.diagram.empty')}</title>
        <defs>
          <marker
            id={`${mid}-arrow`}
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L8,4 L0,8 z" fill="currentColor" className="text-ui-text-3" />
          </marker>
        </defs>
        {edgeShapes.map((e, i) => (
          <g key={`${e.key}-${e.from}-${i}`} data-testid="wf-edge">
            <path
              d={e.d}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              className="text-ui-text-3"
              markerEnd={`url(#${mid}-arrow)`}
            />
            <text
              x={e.lx}
              y={e.ly}
              textAnchor="middle"
              fontSize="12"
              className="fill-ui-text-2"
              style={{ paintOrder: 'stroke', stroke: 'rgb(var(--ui-surface-2))', strokeWidth: 3 }}
            >
              {e.name || e.key}
            </text>
          </g>
        ))}
        {nodes.map((n) => {
          const s = byKey.get(n.key)
          if (!s) return null
          const stroke = isHexColor(s.color) ? s.color : STROKE[s.category] || STROKE.draft
          return (
            <g key={n.key} data-testid={`wf-node-${n.key}`}>
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={n.h}
                rx="8"
                className="fill-ui-surface"
                stroke={stroke}
                strokeWidth={s.initial ? 3 : 1.6}
                strokeDasharray={s.approval === 'Approved' ? '5 3' : undefined}
              />
              <text
                x={n.x + n.w / 2}
                y={n.y + n.h / 2 - (s.approval === 'Approved' || s.locksContent ? 2 : -4)}
                textAnchor="middle"
                fontSize="12"
                fontWeight="600"
                className="fill-ui-text"
              >
                {(s.initial ? '▶ ' : '') + (stateName(s, lang) || s.key)}
              </text>
              {(s.approval === 'Approved' || s.locksContent) && (
                <text
                  x={n.x + n.w / 2}
                  y={n.y + n.h / 2 + 12}
                  textAnchor="middle"
                  fontSize="12"
                  className="fill-ui-text-3"
                >
                  {[
                    s.approval === 'Approved' ? t('wf.diagram.byVotes') : null,
                    s.locksContent ? '🔒' : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
