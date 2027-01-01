import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { sure } from '../../../utils/motionTempo.js'
import { relationLabel } from '../../../utils/documentRelations.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import {
  boundsOf,
  chainOf,
  edgePath,
  layoutDocuments,
  NODE_H,
  NODE_W,
} from '../../docmap/engine/index.js'
import { laneMap } from '../../docmap/mapMath.js'
import { motionDisabled } from '../../docmap/mapArrival.js'
import { STATUS_KEYS } from './previewModel.js'
import './preview.css'

function ownerInitials(owner, lang) {
  const words = owner
    ?.split('(', 1)[0]
    .normalize('NFC')
    .match(/\p{L}[\p{L}\p{M}]*/gu)
  if (!words?.length) return ''
  const names = words.length === 1 ? words[0].split(/(?<=\p{Ll})(?=\p{Lu})/u) : words
  const first = Array.from(names[0])[0]
  const last = names.length > 1 ? Array.from(names.at(-1))[0] : ''
  return (first + last).toLocaleUpperCase(lang)
}

function InkStroke({ path }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const length = ref.current.getTotalLength?.() || 1
    ref.current.style.setProperty('--ink-length', length)
  }, [path])
  return (
    <path
      ref={ref}
      d={path}
      fill="none"
      strokeWidth="7"
      className="overview-map-ink stroke-ui-accent"
    />
  )
}

export default function PreviewGraph({
  documents,
  links,
  orphans,
  selected,
  selectedCard,
  onSelect,
  changed,
  labels,
  expanded,
  historical,
}) {
  const { t, lang } = useLang()
  const id = useId()
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const [picked, setPicked] = useState({ id: '', seq: 0 })
  useEffect(() => {
    if (!picked.ink) return
    const timer = setTimeout(
      () => setPicked((p) => (p === picked ? { ...p, ink: false } : p)),
      sure(900),
    )
    return () => clearTimeout(timer)
  }, [picked])
  function pick(id, control) {
    const reduced = motionDisabled(control)
    setPicked((p) => ({ id, seq: p.seq + 1, ink: Boolean(id && !reduced) }))
  }
  const { byId, positions, edges, box } = useMemo(() => {
    const byId = new Map(documents.map((d) => [d.id, d]))
    const visible = links.filter((l) => byId.has(l.fromDocumentId) && byId.has(l.toDocumentId))
    const saved = new Map(
      documents
        .filter((d) => Number.isFinite(d.x) && Number.isFinite(d.y))
        .map((d) => [d.id, { x: d.x, y: d.y }]),
    )
    const positions =
      saved.size === documents.length ? saved : layoutDocuments(documents, visible, { keep: saved })
    const b = boundsOf(positions)
    const lanes = laneMap(visible)
    const edges = visible.map((l) => ({
      ...l,
      path: edgePath(positions.get(l.fromDocumentId), positions.get(l.toDocumentId), null, {
        lane: lanes.get(l.id),
      }),
    }))
    return { byId, positions, edges, box: [b.x - 24, b.y - 24, b.w + 48, b.h + 48].join(' ') }
  }, [documents, links])
  if (picked.id && !edges.some((e) => e.id === picked.id)) setPicked({ id: '', seq: picked.seq })
  const active = [hover, focus, selected].find((key) => byId.has(key))
  const chain = useMemo(() => chainOf(active, edges), [active, edges])
  const edgeLabel = (edge) =>
    [
      byId.get(edge.fromDocumentId).title,
      relationLabel(t, edge),
      byId.get(edge.toDocumentId).title,
    ].join(' → ') +
    (!historical && edge.suspect > 0 ? ` · ${t('dmap.edge.suspect', { n: edge.suspect })}` : '')
  return (
    <>
      <div
        className={`relative rounded-lg bg-ui-surface-2 ${expanded ? 'h-[55vh] min-h-64' : 'h-56'}`}
      >
        <svg
          role="img"
          aria-label={t('dmap.canvas.label')}
          aria-describedby={id + '-desc'}
          viewBox={box}
          className="h-full w-full"
        >
          <desc id={id + '-desc'}>
            {[...documents.map((d) => d.title), ...edges.map(edgeLabel)].join('. ')}
          </desc>
          <defs>
            <marker
              id={id + '-arrow'}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M0 0 L10 5 L0 10 Z" className="fill-ui-accent" />
            </marker>
          </defs>
          {edges.map((edge) => (
            <g key={edge.id} opacity={active && !chain.links.has(edge.id) ? 0.25 : 1}>
              <path
                d={edge.path.d}
                fill="none"
                markerEnd={`url(#${id}-arrow)`}
                strokeWidth={chain.links.has(edge.id) || picked.id === edge.id ? 6 : 3}
                strokeDasharray={!historical && edge.suspect > 0 ? '9 6' : undefined}
                className={!historical && edge.suspect > 0 ? 'stroke-ui-warn' : 'stroke-ui-accent'}
              >
                <title>{edgeLabel(edge)}</title>
              </path>
              {picked.id === edge.id && picked.ink && (
                <InkStroke key={picked.seq} path={edge.path.d} />
              )}
              {!historical && edge.suspect > 0 && (
                <g transform={`translate(${edge.path.mid.x} ${edge.path.mid.y})`}>
                  <circle r="12" className="fill-ui-surface stroke-ui-warn" strokeWidth="2" />
                  <text y="6" textAnchor="middle" className="fill-ui-text text-lg font-bold">
                    !
                  </text>
                </g>
              )}
            </g>
          ))}
          {documents.map((d) => {
            const { x, y } = positions.get(d.id)
            const inChain = chain.docs.has(d.id)
            const initials = ownerInitials(d.owner, lang)
            return (
              <svg
                key={d.id}
                x={x}
                y={y}
                width={NODE_W}
                height={NODE_H}
                opacity={active && !inChain ? 0.4 : 1}
              >
                <title>{d.title}</title>
                <rect
                  x="2"
                  y="2"
                  width={NODE_W - 4}
                  height={NODE_H - 4}
                  rx="12"
                  strokeWidth={inChain ? 4 : 2}
                  className={`fill-ui-surface ${inChain ? 'stroke-ui-accent' : 'stroke-ui-line'}`}
                />
                <foreignObject x="12" y="6" width={NODE_W - 24} height={NODE_H - 12}>
                  <div className="flex h-full flex-col justify-center gap-0.5 text-ui-text">
                    <div className="flex justify-between gap-2 text-sm font-semibold text-ui-accent-soft-fg">
                      <span className="truncate">{d.code}</span>
                      {!historical && initials && <abbr title={d.owner}>{initials}</abbr>}
                    </div>
                    <span className="truncate text-lg font-semibold">{d.title}</span>
                    {!historical && (
                      <>
                        <span className="truncate text-sm">
                          {STATUS_KEYS[d.status] ? t(STATUS_KEYS[d.status]) : labels.unavailable}
                        </span>
                        <span className="truncate text-xs">
                          {[orphans.has(d.id) && labels.orphan, changed.has(d.id) && labels.updated]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </>
                    )}
                  </div>
                </foreignObject>
              </svg>
            )
          })}
        </svg>
        {/* The illustration retains a text alternative. Native buttons share its exact SVG coordinates. */}
        <svg
          role="group"
          aria-label={labels.select}
          viewBox={box}
          className="absolute inset-0 h-full w-full"
        >
          {edges.map((edge) => (
            <path
              key={edge.id}
              d={edge.path.d}
              fill="none"
              stroke="transparent"
              strokeWidth="18"
              aria-hidden="true"
              className="cursor-pointer"
              onClick={(e) => pick(edge.id, e.currentTarget)}
            />
          ))}
          {documents.map((d) => (
            <foreignObject key={d.id} {...positions.get(d.id)} width={NODE_W} height={NODE_H}>
              <button
                ref={selected === d.id ? selectedCard : null}
                type="button"
                aria-label={[
                  d.code,
                  d.title,
                  !historical && orphans.has(d.id) && labels.orphan,
                  !historical && changed.has(d.id) && labels.updated,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                aria-pressed={selected === d.id}
                className="block h-full w-full rounded-xl focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-ui-accent"
                onMouseEnter={() => setHover(d.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => {
                  setHover(null)
                  setFocus(d.id)
                }}
                onBlur={() => setFocus(null)}
                onClick={() => onSelect(d.id)}
              />
            </foreignObject>
          ))}
        </svg>
      </div>
      {active && (
        <p aria-live="polite" className="text-xs text-ui-text-2">
          {labels.chain} · {[...chain.docs.keys()].map((key) => byId.get(key).title).join(' · ')}
        </p>
      )}
      {edges.length > 0 && (
        <label className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          {labels.chooseEdge}
          <select
            className="max-w-full rounded border border-ui-line bg-ui-surface px-2 py-1"
            value={edges.some((e) => e.id === picked.id) ? picked.id : ''}
            onChange={(e) => pick(e.target.value, e.currentTarget)}
          >
            <option value="">—</option>
            {edges.map((e) => (
              <option key={e.id} value={e.id}>
                {edgeLabel(e)}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}
