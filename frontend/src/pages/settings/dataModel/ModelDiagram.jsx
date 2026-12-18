// ============================================================================
//  ModelDiagram.jsx — Veri modeli diyagramı (saf SVG, kütüphane yok).
//  `graph` alanından (yoksa kurallardan türetilir): madde tipleri seviyeye göre sütunlarda (kullanıcı → sistem →
//  alt sistem), testler altta, sözlük sağda; bağ tipi başına ayrı renk + çizgi biçimi (kategoriye göre) ve lejant.
//  Ağaç (ayrıştırma) kenarları kalın çizilir; doğrulama bağ tipi işaretlidir. Üzerine gelme/seçme kenarları
//  vurgular, kalanını soluklaştırır. Klavye: düğümler odaklanabilir (Enter/Boşluk seçer); aynı bilgi aşağıdaki
//  tablolarda da vardır (erişilebilir karşılık).
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { COLOR_HEX, graphOf, layoutModelGraph } from '../../../utils/dataModel.js'
import { Badge } from '../../../components/ui/index.js'
import { typeName } from './dmShared.jsx'

const PALETTE = [
  '#6366f1',
  '#10b981',
  '#64748b',
  '#f59e0b',
  '#0ea5e9',
  '#d946ef',
  '#f43f5e',
  '#14b8a6',
  '#8b5cf6',
]
/** Kategori -> çizgi desenı (renk bağ tipinden gelir; desen kategoriden). */
const DASH = {
  hierarchy: '',
  verification: '',
  glossary: '2 4',
  allocation: '9 3 2 3',
  reference: '5 4',
  conflict: '1.5 3.5',
}
const MANY_EDGES = 12

/** Bağ tipi -> renk (rank sırasına göre palet; yerleşikler sabit). */
export function linkColors(linkTypes) {
  const out = {}
  let i = 3
  for (const lt of linkTypes) {
    if (lt.key === 'Satisfies') out[lt.key] = PALETTE[0]
    else if (lt.key === 'Verifies') out[lt.key] = PALETTE[1]
    else if (lt.key === 'Assigned To') out[lt.key] = PALETTE[2]
    else out[lt.key] = PALETTE[i++ % PALETTE.length]
  }
  return out
}

/** Kenar geometrisi: düğüm kenarından kenara, aynı çift arasındaki paralel kenarlar birbirinden ayrılır. */
export function edgePath(a, b, offset = 0) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  if (a.id === b.id) {
    const x = a.x + a.w
    const y = a.y + a.h / 2 + offset
    return {
      d: `M ${x} ${y - 8} C ${x + 38} ${y - 26}, ${x + 38} ${y + 26}, ${x} ${y + 8}`,
      mx: x + 30,
      my: y,
    }
  }
  const dx = bc.x - ac.x
  const dy = bc.y - ac.y
  const edgePoint = (n, c, sx, sy) => {
    const tx = sx === 0 ? Infinity : n.w / 2 / Math.abs(sx)
    const ty = sy === 0 ? Infinity : n.h / 2 / Math.abs(sy)
    const t = Math.min(tx, ty)
    return { x: c.x + sx * t, y: c.y + sy * t }
  }
  const p1 = edgePoint(a, ac, dx, dy)
  const p2 = edgePoint(b, bc, -dx, -dy)
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len
  const ny = dx / len
  // Aynı sütundaki (dx = 0) komşu olmayan düğümler arasında kenar düğümlerin üzerinden geçmesin.
  const bow = Math.abs(dx) < 4 ? 46 : 14
  const cx = (p1.x + p2.x) / 2 + nx * (offset + bow * Math.sign(offset || 1))
  const cy = (p1.y + p2.y) / 2 + ny * (offset + bow * Math.sign(offset || 1))
  return {
    d: `M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`,
    mx: 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x,
    my: 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y,
  }
}

export default function ModelDiagram({ model }) {
  const { t, lang } = useLang()
  const graph = useMemo(() => graphOf(model), [model])
  const layout = useMemo(() => layoutModelGraph(graph), [graph])
  const colors = useMemo(() => linkColors(model.linkTypes), [model.linkTypes])
  const counts = useMemo(() => {
    const c = {}
    for (const e of graph.edges) c[e.linkType] = (c[e.linkType] || 0) + 1
    return c
  }, [graph])
  // Varsayılan görünüm: ağaç ve doğrulama bağları her zaman açık; bağ tipi çoksa (3'ten fazla) ya da bir bağ
  // tipinin kenarı çoksa kalanlar lejanttan açılana dek gizli (çizim okunaklı kalır).
  const [hidden, setHidden] = useState(() => {
    const many = model.linkTypes.length > 3
    return new Set(
      model.linkTypes
        .filter(
          (l) =>
            !l.definesTree &&
            !l.countsAsVerification &&
            (many || (counts[l.key] || 0) > MANY_EDGES),
        )
        .map((l) => l.key),
    )
  })
  const [selected, setSelected] = useState(null)
  const [hoverEdge, setHoverEdge] = useState(null)

  const nodeById = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout])
  const label = (n) => typeName(model, n.id, lang, t) || n.labelTr || n.id
  const nodeLabel = (id) => {
    const n = nodeById.get(id)
    return n ? label(n) : id
  }
  const edges = graph.edges.filter(
    (e) => !hidden.has(e.linkType) && nodeById.has(e.from) && nodeById.has(e.to),
  )

  // Aynı (sırasız) düğüm çiftindeki kenarlar için sapma payı.
  const offsets = useMemo(() => {
    const groups = new Map()
    for (const e of edges) {
      const k = [e.from, e.to].sort().join('|')
      groups.set(k, [...(groups.get(k) || []), e.id])
    }
    const out = new Map()
    for (const ids of groups.values())
      ids.forEach((id, i) => out.set(id, (i - (ids.length - 1) / 2) * 16))
    return out
  }, [edges])

  const touches = (e) => selected && (e.from === selected || e.to === selected)
  const focusId = hoverEdge
  const edgeInfo = (e) =>
    `${model.linkName(e.linkType, 'forward', lang)}: ${nodeLabel(e.from)} → ${nodeLabel(e.to)}` +
    (e.definesTree && e.isPrimaryParentRule ? ` · ${t('dm.diagram.treeEdge')}` : '') +
    (!e.active ? ` · ${t('dm.inactive')}` : '')

  const toggle = (key) =>
    setHidden((h) => {
      const n = new Set(h)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })

  // Seçili düğümün kenarları bağ tipine göre gruplanır (tek satır: bağ adı → hedef tipler).
  const groupByLink = (list, end) => {
    const m = new Map()
    for (const e of list) {
      const g = m.get(e.linkType) || { link: e.linkType, ids: [], tree: false }
      g.ids.push(e[end])
      g.tree = g.tree || (e.definesTree && e.isPrimaryParentRule)
      m.set(e.linkType, g)
    }
    return [...m.values()]
  }
  const selNode = selected ? nodeById.get(selected) : null
  const selOut = selected ? graph.edges.filter((e) => e.from === selected) : []
  const selIn = selected ? graph.edges.filter((e) => e.to === selected) : []

  return (
    <div data-testid="model-diagram">
      <div
        className="mb-2 flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={t('dm.diagram.legend')}
        data-testid="diagram-legend"
      >
        {model.linkTypes.map((lt) => {
          const on = !hidden.has(lt.key)
          const stroke = colors[lt.key]
          return (
            <button
              key={lt.key}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(lt.key)}
              data-testid={`legend-${lt.key}`}
              title={on ? t('dm.diagram.hideLink') : t('dm.diagram.showLink')}
              className={`ui-focus inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-semibold ${
                on
                  ? 'border-ui-field bg-ui-surface text-ui-text'
                  : 'border-ui-line bg-ui-surface-2 text-ui-text-3 line-through'
              }`}
            >
              <svg width="30" height="8" aria-hidden="true">
                <line
                  x1="1"
                  y1="4"
                  x2="29"
                  y2="4"
                  stroke={stroke}
                  strokeWidth={lt.definesTree ? 3 : 2}
                  strokeDasharray={DASH[lt.category] || ''}
                  strokeLinecap="round"
                />
              </svg>
              {model.linkName(lt.key, 'forward', lang)}
              <span className="tabular-nums text-ui-text-3">{counts[lt.key] || 0}</span>
              {lt.definesTree && <Badge tone="info">{t('dm.diagram.tagTree')}</Badge>}
              {lt.countsAsVerification && <Badge tone="ok">{t('dm.diagram.tagVerify')}</Badge>}
              {lt.isActive === false && <Badge tone="neutral">{t('dm.inactive')}</Badge>}
            </button>
          )
        })}
      </div>

      <div className="overflow-x-auto rounded-lg border border-ui-line bg-ui-surface-2">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width="100%"
          style={{ minWidth: Math.min(layout.width, 880), maxHeight: 480 }}
          role="group"
          aria-label={t('dm.diagram.aria')}
          data-testid="diagram-svg"
        >
          <defs>
            {model.linkTypes.map((lt) => (
              <marker
                key={lt.key}
                id={`dm-arrow-${model.linkTypes.indexOf(lt)}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={colors[lt.key]} />
              </marker>
            ))}
          </defs>

          {/* Kenarlar düğümlerin altında */}
          <g fill="none">
            {edges.map((e) => {
              const a = nodeById.get(e.from)
              const b = nodeById.get(e.to)
              const { d, mx, my } = edgePath(a, b, offsets.get(e.id) || 0)
              const lt = model.linkType(e.linkType)
              const stroke = colors[e.linkType]
              const primary = e.definesTree && e.isPrimaryParentRule
              const dim = (selected && !touches(e)) || (focusId && focusId !== e.id && !selected)
              const strong = touches(e) || focusId === e.id
              const dash = e.definesTree && !e.isPrimaryParentRule ? '7 4' : DASH[e.category] || ''
              return (
                <g
                  key={e.id}
                  data-testid={`edge-${e.id}`}
                  data-link-type={e.linkType}
                  data-primary={primary ? 'true' : 'false'}
                  opacity={dim ? 0.12 : e.active ? 1 : 0.5}
                >
                  <path
                    d={d}
                    stroke={stroke}
                    strokeWidth={strong ? (primary ? 3.6 : 2.8) : primary ? 2.6 : 1.6}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                    markerEnd={`url(#dm-arrow-${model.linkTypes.indexOf(lt)})`}
                  />
                  <path
                    d={d}
                    stroke="transparent"
                    strokeWidth="12"
                    pointerEvents="stroke"
                    onMouseEnter={() => setHoverEdge(e.id)}
                    onMouseLeave={() => setHoverEdge(null)}
                  >
                    <title>{edgeInfo(e)}</title>
                  </path>
                  {touches(e) && (
                    <text
                      x={mx}
                      y={my - 4}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill={stroke}
                      style={{ stroke: 'rgb(var(--ui-surface-2))' }}
                      strokeWidth="3"
                      paintOrder="stroke"
                    >
                      {model.linkName(e.linkType, 'forward', lang)}
                    </text>
                  )}
                </g>
              )
            })}
          </g>

          {layout.nodes.map((n) => {
            const connected =
              !selected ||
              n.id === selected ||
              graph.edges.some((e) => touches(e) && (e.from === n.id || e.to === n.id))
            const hex = COLOR_HEX[n.color] || COLOR_HEX.slate
            const isSel = n.id === selected
            const name = label(n)
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSel}
                aria-label={`${name}${n.active ? '' : ` (${t('dm.inactive')})`}`}
                data-testid={`node-${n.id}`}
                data-selected={isSel ? 'true' : 'false'}
                opacity={connected ? 1 : 0.35}
                className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-[3]"
                onClick={() => setSelected(isSel ? null : n.id)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault()
                    setSelected(isSel ? null : n.id)
                  }
                }}
              >
                {/* Opak taban: altından geçen kenarlar yazıyı bozmasın */}
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={n.kind === 'test' ? 18 : 8}
                  style={{ fill: 'rgb(var(--ui-surface))' }}
                />
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={n.kind === 'test' ? 18 : 8}
                  fill={hex}
                  fillOpacity={n.active ? 0.16 : 0.06}
                  stroke={hex}
                  strokeWidth={isSel ? 3 : 1.6}
                  strokeDasharray={n.active ? '' : '5 3'}
                />
                <text
                  x={n.x + n.w / 2}
                  y={n.y + n.h / 2 - (n.kind === 'requirement' ? 2 : 2)}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="700"
                  fill="currentColor"
                  className="text-ui-text"
                >
                  {name.length > 24 ? `${name.slice(0, 23)}…` : name}
                </text>
                <text
                  x={n.x + n.w / 2}
                  y={n.y + n.h / 2 + 13}
                  textAnchor="middle"
                  fontSize="12"
                  fill="currentColor"
                  className="text-ui-text-3"
                >
                  {t(`dm.kind.${n.kind}`)}
                  {n.active ? '' : ` · ${t('dm.inactive')}`}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <p
        aria-live="polite"
        data-testid="diagram-hover"
        className="mt-1.5 min-h-[18px] text-xs text-ui-text-2"
      >
        {hoverEdge
          ? edgeInfo(graph.edges.find((e) => e.id === hoverEdge) || graph.edges[0])
          : selNode
            ? ''
            : t('dm.diagram.hint')}
      </p>

      {selNode && (
        <div
          data-testid="diagram-selection"
          className="mt-1 rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
        >
          <p className="font-bold text-ui-text">{label(selNode)}</p>
          <ul className="mt-1 space-y-0.5 text-ui-text-2">
            {groupByLink(selOut, 'to').map((g) => (
              <li key={`o-${g.link}`} data-testid={`sel-out-${g.link}`}>
                <span className="font-semibold" style={{ color: colors[g.link] }}>
                  {model.linkName(g.link, 'forward', lang)}
                </span>{' '}
                → {g.ids.map(nodeLabel).join(', ')}
                {g.tree ? ` · ${t('dm.diagram.treeEdge')}` : ''}
              </li>
            ))}
            {groupByLink(selIn, 'from').map((g) => (
              <li key={`i-${g.link}`} data-testid={`sel-in-${g.link}`}>
                <span className="font-semibold" style={{ color: colors[g.link] }}>
                  {model.linkName(g.link, 'backward', lang)}
                </span>{' '}
                ← {g.ids.map(nodeLabel).join(', ')}
              </li>
            ))}
            {!selOut.length && !selIn.length && <li>{t('dm.diagram.noEdges')}</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
