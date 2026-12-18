// ============================================================================
//  LinkGraph.jsx — 11 etkileşimli bağ grafiği, 12 bağ durumuna göre çizgi rengi,
//  16 yeni bağ çizgi animasyonu (gx-draw), 20 boşluk düğümü kesikli çerçeve.
//
//  Kullanım:
//    <LinkGraph
//      nodes={[{ id:'a', label:'TİD-1', col:0 }, { id:'b', label:'SGD-4', col:1, gap:false }]}
//      links={[{ id:'l1', from:'a', to:'b', state:'covered' | 'partial' | 'gap' | 'suspect' }]}
//      drawnLinkId="l1"        // az önce oluşturulan bağ: çizgi çizilerek belirir
//      onSelect={(id|null) => …}  // isteğe bağlı; seçim yoksa kendi durumunu tutar
//    />
//  Bir düğüm seçilince zinciri (yukarı + aşağı) vurgulanır, kalanı soluklaşır. Durum çizgi
//  deseni + simge + açıklama listesiyle de verilir (renk tek başına değil). Klavye: Enter/Boşluk.
// ============================================================================
import { useMemo, useState } from 'react'
import { GAP_NODE_STYLE, LINK_STATES, chainOf, stateStroke, useTv } from './traceVisualUtils.js'

const COL_W = 170
const ROW_H = 44
const NODE_W = 120
const NODE_H = 28
const PAD = 12

export function LinkStateLegend({ states = Object.keys(LINK_STATES), className = '' }) {
  const t = useTv()
  return (
    <ul
      aria-label={t('tv.legend')}
      data-testid="tv-legend"
      className={`flex flex-wrap gap-3 text-[11px] text-ui-text-2 ${className}`}
    >
      {states.map((s) => (
        <li key={s} className="inline-flex items-center gap-1" data-state={s}>
          <svg width="26" height="8" aria-hidden="true">
            <line
              x1="1"
              y1="4"
              x2="25"
              y2="4"
              strokeWidth="2"
              stroke={stateStroke(s)}
              strokeDasharray={LINK_STATES[s].dash || undefined}
            />
          </svg>
          <span aria-hidden="true">{LINK_STATES[s].glyph}</span>
          {t(LINK_STATES[s].key)}
        </li>
      ))}
    </ul>
  )
}

export default function LinkGraph({
  nodes = [],
  links = [],
  selectedId: controlled,
  onSelect,
  drawnLinkId = null,
  className = '',
}) {
  const t = useTv()
  const [own, setOwn] = useState(null)
  const selectedId = controlled !== undefined ? controlled : own
  const select = (id) => {
    if (controlled === undefined) setOwn(id)
    onSelect?.(id)
  }

  const layout = useMemo(() => {
    const cols = new Map()
    for (const n of nodes) {
      const c = n.col ?? 0
      if (!cols.has(c)) cols.set(c, [])
      cols.get(c).push(n)
    }
    const keys = [...cols.keys()].sort((a, b) => a - b)
    const pos = new Map()
    let maxRows = 1
    keys.forEach((k, ci) => {
      const arr = cols.get(k)
      maxRows = Math.max(maxRows, arr.length)
      arr.forEach((n, ri) => pos.set(n.id, { x: PAD + ci * COL_W, y: PAD + ri * ROW_H }))
    })
    return {
      pos,
      w: PAD * 2 + (keys.length - 1) * COL_W + NODE_W,
      h: PAD * 2 + (maxRows - 1) * ROW_H + NODE_H,
    }
  }, [nodes])

  const chain = useMemo(() => chainOf(links, selectedId), [links, selectedId])
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const sel = selectedId != null ? byId.get(selectedId) : null

  if (!nodes.length) {
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="tv-graph-empty">
        {t('tv.graph.empty')}
      </p>
    )
  }

  return (
    <div className={className} data-testid="tv-graph">
      <svg
        viewBox={`0 0 ${layout.w} ${layout.h}`}
        width="100%"
        style={{ maxWidth: layout.w, height: 'auto' }}
        role="group"
        aria-label={t('tv.graph.label')}
      >
        {links.map((l, i) => {
          const a = layout.pos.get(l.from)
          const b = layout.pos.get(l.to)
          if (!a || !b) return null
          const id = l.id ?? `${l.from}>${l.to}`
          const state = LINK_STATES[l.state] ? l.state : 'covered'
          const x0 = a.x + NODE_W
          const y0 = a.y + NODE_H / 2
          const x1 = b.x
          const y1 = b.y + NODE_H / 2
          const mx = (x0 + x1) / 2
          const dim = selectedId != null && !chain.links.has(id)
          const drawn = drawnLinkId != null && drawnLinkId === id
          return (
            <path
              key={`${id}-${i}`}
              data-testid={`tv-link-${id}`}
              data-state={state}
              data-dim={dim ? 'true' : 'false'}
              d={`M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}`}
              fill="none"
              pathLength="100"
              strokeWidth={dim ? 1.5 : 2.25}
              stroke={stateStroke(state)}
              strokeDasharray={LINK_STATES[state].dash || undefined}
              opacity={dim ? 0.2 : 1}
              className={drawn ? 'gx-draw' : undefined}
              style={drawn ? { '--gx-len': 100 } : undefined}
            />
          )
        })}
        {nodes.map((n) => {
          const p = layout.pos.get(n.id)
          const on = selectedId === n.id
          const inChain = selectedId == null || chain.nodes.has(n.id)
          const kind = n.gap ? t('tv.graph.gapNode') : n.kind || ''
          return (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={t('tv.graph.node', { label: n.label, kind }).replace(/, $/, '')}
              data-testid={`tv-node-${n.id}`}
              data-gap={n.gap ? 'true' : 'false'}
              data-dim={inChain ? 'false' : 'true'}
              opacity={inChain ? 1 : 0.3}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => select(on ? null : n.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  select(on ? null : n.id)
                }
              }}
            >
              <rect
                x={p.x}
                y={p.y}
                width={NODE_W}
                height={NODE_H}
                rx="6"
                fill="rgb(var(--ui-surface))"
                stroke={on ? 'rgb(var(--ui-accent))' : 'rgb(var(--ui-line))'}
                strokeWidth={on ? 2.5 : 1.25}
                {...(n.gap ? GAP_NODE_STYLE : {})}
              />
              <text
                x={p.x + NODE_W / 2}
                y={p.y + NODE_H / 2 + 4}
                textAnchor="middle"
                fontSize="12"
                fontWeight={on ? 700 : 500}
                fill="rgb(var(--ui-text))"
              >
                {String(n.label).length > 16 ? `${String(n.label).slice(0, 15)}…` : n.label}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <LinkStateLegend />
        <p role="status" className="text-[11px] text-ui-text-3" data-testid="tv-graph-status">
          {sel
            ? t('tv.graph.selected', { label: sel.label, count: chain.nodes.size })
            : t('tv.graph.hint')}
        </p>
      </div>
    </div>
  )
}
