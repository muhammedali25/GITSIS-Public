import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import { nodeTypeText, redactedTotal } from './impactUtils.js'
import {
  WAVE_CARD_HEIGHT,
  WAVE_CARD_TOP,
  WAVE_DIRECTIONS,
  WAVE_ROW_HEIGHT,
  WAVE_WIDTH,
  waveLayout,
  waveNodes,
} from './impactWaveUtils.js'

const waveDelay = (depth) => `${Math.min(depth, 6) * 65}ms`

function VisibleEdges({ edges, height }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${WAVE_WIDTH} ${height}`}
      preserveAspectRatio="none"
    >
      {edges.map(({ key, x1, y1, x2, y2, depth, suspect }) => {
        const midpoint = (y1 + y2) / 2
        return (
          <path
            key={key}
            data-testid="impact-wave-edge"
            data-suspect={suspect || undefined}
            d={`M ${x1},${y1} C ${x1},${midpoint} ${x2},${midpoint} ${x2},${y2}`}
            fill="none"
            strokeWidth="2"
            strokeDasharray={suspect ? '4 3' : undefined}
            vectorEffect="non-scaling-stroke"
            className={`${suspect ? 'stroke-ui-warn' : 'stroke-ui-accent/50'} motion-safe:animate-fade-in motion-safe:[animation-fill-mode:backwards]`}
            style={{ animationDelay: waveDelay(depth) }}
          />
        )
      })}
    </svg>
  )
}

function WaveCard({ entry, selected, detailId, onSelect }) {
  const { t } = useLang()
  const { node, suspect } = entry
  return (
    <button
      type="button"
      data-testid="impact-wave-node"
      aria-expanded={selected}
      aria-controls={selected ? detailId : undefined}
      onClick={(event) => onSelect(entry, event.currentTarget)}
      className={`ui-focus mx-1 min-w-0 rounded-md border px-2 text-left leading-tight motion-safe:animate-fade-in motion-safe:[animation-fill-mode:backwards] ${
        selected || node.direction === 'origin'
          ? 'border-ui-accent bg-ui-accent-soft hover:border-ui-focus'
          : 'border-ui-line bg-ui-surface hover:border-ui-accent'
      }`}
      style={{ height: WAVE_CARD_HEIGHT, animationDelay: waveDelay(node.depth) }}
    >
      <span className="flex items-center gap-1 font-mono text-[11px] font-bold text-ui-text">
        {suspect && (
          <span className="shrink-0 text-ui-warn">
            <span aria-hidden="true">!</span>
            <span className="sr-only">{t('iw.suspectEdge')}</span>
          </span>
        )}
        {node.customerClause && <span aria-hidden="true">§</span>}
        <span className="truncate">{node.code || nodeTypeText(node, t)}</span>
      </span>
      {node.title && (
        <span className="block truncate text-[11px] text-ui-text-2">{node.title}</span>
      )}
    </button>
  )
}

function WaveDetail({ detailId, entry, getItemHref, onClose }) {
  const { t } = useLang()
  const panel = useRef(null)
  const { node, suspect } = entry
  const type = nodeTypeText(node, t)
  const itemHref = getItemHref?.(node)
  const title = [node.code, node.title].filter(Boolean).join(' · ') || type
  const customer = node.customerClause
  const customerText = customer
    ? [t('ie.customerClause'), customer.clauseNo, customer.sourceDocument?.name]
        .filter(Boolean)
        .join(' · ')
    : ''
  useEffect(() => {
    panel.current?.focus()
  }, [entry.key])

  return (
    <section
      ref={panel}
      id={detailId}
      tabIndex={-1}
      aria-labelledby={`${detailId}-title`}
      className="ui-focus space-y-1 rounded-md border border-ui-accent/40 bg-ui-surface px-2.5 py-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <h5 id={`${detailId}-title`} className="min-w-0 break-words text-xs font-bold text-ui-text">
          {title}
        </h5>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('iw.closeDetail')}
        </Button>
      </div>
      {type && <p className="break-words text-[11px] text-ui-text-3">{type}</p>}
      {customerText && <p className="break-words text-[11px] text-ui-violet">{customerText}</p>}
      <div className="flex flex-wrap gap-1">
        {suspect && (
          <Badge tone="warn" glyph="!">
            {t('iw.suspectEdge')}
          </Badge>
        )}
        {node.approvals?.wouldReset > 0 && (
          <Badge tone="warn" glyph="↺">
            {t('ie.preview.reset', { n: node.approvals.wouldReset })}
          </Badge>
        )}
        {node.rerunNeeded && (
          <Badge tone="warn" glyph="↻">
            {t('ie.flag.rerun')}
          </Badge>
        )}
        {node.baselines?.some((baseline) => baseline.signed) && (
          <Badge tone="warn" glyph="✎">
            {t('ie.flag.signedBaseline')}
          </Badge>
        )}
      </div>
      {itemHref && (
        <a
          href={itemHref}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-focus inline-block rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
        >
          {t('iw.openItem')}
        </a>
      )}
    </section>
  )
}

export default function ImpactWave({ data, getItemHref }) {
  const { t } = useLang()
  const uid = useId()
  const [expanded, setExpanded] = useState(false)
  const [selectedKey, setSelectedKey] = useState(null)
  const trigger = useRef(null)
  const wave = useMemo(() => waveNodes(data), [data])
  const { rows, points, edges, height } = useMemo(
    () => waveLayout(wave, data.suspectPreview?.links, expanded),
    [wave, data.suspectPreview?.links, expanded],
  )
  const hidden = redactedTotal(data)
  const selected = points.get(selectedKey)
  const detailId = `${uid}-detail`
  const layerLabel = ({ direction, depth }) =>
    direction === 'origin'
      ? t('ie.origin')
      : t('iw.layer', { direction: t(`iw.${direction}`), depth })

  const closeDetail = () => {
    setSelectedKey(null)
    trigger.current?.focus()
  }

  return (
    <section
      aria-labelledby={`${uid}-title`}
      data-testid="impact-wave"
      className="min-w-0 space-y-2 rounded-md border border-ui-line bg-ui-surface-2 p-2"
    >
      <h4 id={`${uid}-title`} className="text-xs font-bold text-ui-text">
        {t('iw.title')}
      </h4>
      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ui-text-2">
        {WAVE_DIRECTIONS.map((dir) => (
          <div key={dir} className="flex items-baseline gap-1">
            <dt>{t(`iw.${dir}`)}</dt>
            <dd className="font-bold tabular-nums">{wave.counts[dir]}</dd>
          </div>
        ))}
      </dl>
      {hidden > 0 && (
        <p data-testid="impact-wave-hidden-nodes" className="text-[11px] text-ui-text-3">
          {t('iw.hiddenNodes', { n: hidden })}
        </p>
      )}
      {wave.available > wave.loaded && (
        <p data-testid="impact-wave-partial" className="text-[11px] text-ui-text-3">
          {t('iw.partial', { shown: wave.loaded, total: wave.available })}
        </p>
      )}
      {data.truncated && <p className="text-[11px] text-ui-text-3">{t('iw.truncated')}</p>}
      {selected && (
        <WaveDetail
          detailId={detailId}
          entry={selected}
          getItemHref={getItemHref}
          onClose={closeDetail}
        />
      )}
      {height > 0 ? (
        <div id={`${uid}-map`} className="relative rounded-md bg-ui-surface-3">
          <VisibleEdges edges={edges} height={height} />
          {rows.map((row, index) => (
            <div
              key={`${row.direction}:${row.depth}:${index}`}
              data-direction={row.direction}
              data-depth={row.depth}
              className="relative"
              style={{ height: WAVE_ROW_HEIGHT }}
            >
              <div className="px-1.5 pt-0.5" style={{ height: WAVE_CARD_TOP }}>
                {row.first && (
                  <h5 className="inline-block rounded bg-ui-surface-3 px-1 text-[11px] font-semibold text-ui-text-2">
                    {layerLabel(row)}
                  </h5>
                )}
              </div>
              <div
                className={`grid ${row.entries.length === 1 ? 'mx-auto max-w-xs' : 'grid-cols-2'}`}
              >
                {row.entries.map((entry) => (
                  <WaveCard
                    key={entry.key}
                    entry={entry}
                    selected={selectedKey === entry.key}
                    detailId={detailId}
                    onSelect={(value, button) => {
                      trigger.current = button
                      setSelectedKey(selectedKey === value.key ? null : value.key)
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-ui-text-3">{t('iw.noItems')}</p>
      )}
      {edges.some((edge) => edge.suspect) && (
        <p className="flex items-center gap-1.5 text-[11px] text-ui-text-2">
          <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-ui-warn" />
          {t('iw.suspectEdge')}
        </p>
      )}
      {wave.canExpand && (
        <Button
          size="sm"
          aria-expanded={expanded}
          aria-controls={`${uid}-map`}
          onClick={() => {
            setSelectedKey(null)
            setExpanded(!expanded)
          }}
        >
          {expanded ? t('iw.showLess') : t('iw.showAll', { n: wave.origins.length + wave.loaded })}
        </Button>
      )}
    </section>
  )
}
