import { useId, useMemo } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { getDocumentHealth } from '../../../services/documentInsightsService.js'
import { errorText } from '../../../utils/errors.js'
import { Badge, Button } from '../../ui/index.js'
import useDocumentInsight from './useDocumentInsight.js'

const HEALTH = {
  red: { tone: 'err', glyph: '!' },
  amber: { tone: 'warn', glyph: '◐' },
  green: { tone: 'ok', glyph: '✓' },
  empty: { tone: 'neutral', glyph: '–' },
}
const REVIEW = {
  in_review: { tone: 'info', glyph: '◐' },
  reviewed: { tone: 'ok', glyph: '✓' },
  partial: { tone: 'warn', glyph: '◒' },
  not_reviewed: { tone: 'neutral', glyph: '○' },
  empty: { tone: 'neutral', glyph: '–' },
}

const rateTone = (rate) => (rate == null ? 'neutral' : rate === 1 ? 'ok' : 'warn')

function SectionMetrics({ metrics, percent, t }) {
  const reviewStatus = Object.hasOwn(REVIEW, metrics.reviewStatus) ? metrics.reviewStatus : 'empty'
  const empty = t('di.map.unavailable')
  const entries = [
    {
      label: t('di.map.coverage'),
      value: metrics.coverageRate == null ? empty : percent.format(metrics.coverageRate),
      glyph: '◎',
      tone: rateTone(metrics.coverageRate),
    },
    {
      label: t('di.map.approval'),
      value: metrics.approvalRate == null ? empty : percent.format(metrics.approvalRate),
      glyph: '✓',
      tone: rateTone(metrics.approvalRate),
    },
    {
      label: t('di.map.quality'),
      value: metrics.qualityAverage == null ? empty : `${metrics.qualityAverage}/100`,
      glyph: '◇',
      tone: metrics.qualityAverage == null ? 'neutral' : 'violet',
    },
    {
      label: t('di.map.review'),
      value: t(`di.map.review.${reviewStatus}`),
      ...REVIEW[reviewStatus],
    },
  ]
  return (
    <span className="mt-1 grid grid-cols-2 gap-1">
      {entries.map(({ label, value, glyph, tone }) => (
        <span key={label} className="min-w-0">
          <span className="block text-[10px] leading-tight text-ui-text-3">{label}</span>
          <Badge
            tone={tone}
            glyph={glyph}
            className="max-w-full !h-auto !whitespace-normal !py-0.5"
          >
            {value}
          </Badge>
        </span>
      ))}
    </span>
  )
}

function SectionItem({ section, active, onJump, percent, t }) {
  const { nodeId, heading, number, depth, subtree } = section
  const descriptionId = useId()
  const label = [number, heading].filter(Boolean).join(' ')
  const health = Object.hasOwn(HEALTH, subtree.health) ? subtree.health : 'empty'
  const text = (
    <>
      <span className="flex min-w-0 gap-1 text-xs font-semibold text-ui-text">
        {number && <span className="shrink-0 font-mono text-ui-text-3">{number}</span>}
        <span className="min-w-0 break-words">{heading}</span>
      </span>
      <span id={descriptionId} className="block">
        <Badge {...HEALTH[health]} className="mt-1 max-w-full !h-auto !whitespace-normal !py-0.5">
          {t(`di.map.health.${health}`)}
        </Badge>
        <SectionMetrics metrics={subtree} percent={percent} t={t} />
      </span>
    </>
  )
  const box = `w-full min-w-0 rounded-md border px-1.5 py-1 text-left ${
    active ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line bg-ui-surface'
  }`
  return (
    <li style={{ paddingInlineStart: `${Math.min(depth || 0, 3) * 4}px` }}>
      {nodeId && onJump ? (
        <button
          type="button"
          data-minimap-node={nodeId}
          onClick={() => onJump(nodeId)}
          aria-label={label}
          aria-describedby={descriptionId}
          aria-current={active ? 'location' : undefined}
          className={`ui-focus ${box} hover:border-ui-accent`}
        >
          {text}
        </button>
      ) : (
        <div className={box}>{text}</div>
      )}
    </li>
  )
}

function onMapKeyDown(event) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const rows = Array.from(event.currentTarget.querySelectorAll('button[data-minimap-node]'))
  const index = rows.indexOf(event.target)
  if (index === -1) return
  const next = {
    ArrowUp: Math.max(0, index - 1),
    ArrowDown: Math.min(rows.length - 1, index + 1),
    Home: 0,
    End: rows.length - 1,
  }[event.key]
  event.preventDefault()
  rows[next]?.focus()
}

function MiniMap({
  projectId,
  documentId,
  accessKey,
  activeNodeId,
  onJump,
  refreshKey,
  className = '',
}) {
  const { lang, t } = useLang()
  const { data, loading, error, retry } = useDocumentInsight(getDocumentHealth, {
    projectId,
    documentId,
    accessKey,
    refreshKey,
  })
  const percent = useMemo(
    () => new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }),
    [lang],
  )
  const sections = data?.sections || []
  const items = data?.items || []
  const unsectioned = data?.unsectioned?.items > 0
  const firstUnsectioned = unsectioned ? items.find((item) => !item.sectionNodeId)?.nodeId : null
  const activeItem = activeNodeId ? items.find((item) => item.nodeId === activeNodeId) : null
  const activeSection = activeItem ? activeItem.sectionNodeId || firstUnsectioned : activeNodeId

  return (
    <nav
      aria-label={t('di.map.title')}
      data-testid="document-minimap"
      onKeyDown={onMapKeyDown}
      className={`flex max-h-64 w-full min-w-0 flex-col border-ui-line bg-ui-surface sm:max-h-full sm:w-44 sm:shrink-0 sm:border-l ${className}`}
    >
      <div className="shrink-0 border-b border-ui-line px-2 py-1.5">
        <h2 className="text-xs font-bold text-ui-text">{t('di.map.title')}</h2>
        {sections.length > 0 && <p className="text-[10px] text-ui-text-3">{t('di.map.subtree')}</p>}
      </div>
      {loading && (
        <p role="status" className="px-2 py-1 text-xs text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {error && (
        <div className="space-y-1 px-2 py-1.5">
          <p role="alert" className="break-words text-xs text-ui-err">
            {errorText(error, t)}
          </p>
          <Button size="sm" onClick={retry}>
            {t('app.retry')}
          </Button>
        </div>
      )}
      {!loading && !error && sections.length === 0 && !unsectioned && (
        <p className="p-2 text-xs text-ui-text-3">{t('di.map.empty')}</p>
      )}
      {(sections.length > 0 || unsectioned) && (
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
          {unsectioned && (
            <SectionItem
              section={{
                nodeId: firstUnsectioned,
                heading: t('di.map.unsectioned'),
                subtree: data.unsectioned,
              }}
              active={Boolean(firstUnsectioned && activeSection === firstUnsectioned)}
              onJump={onJump}
              percent={percent}
              t={t}
            />
          )}
          {sections.map((section) => (
            <SectionItem
              key={section.nodeId}
              section={section}
              active={section.nodeId === activeSection}
              onJump={onJump}
              percent={percent}
              t={t}
            />
          ))}
        </ul>
      )}
    </nav>
  )
}

export default function DocumentMiniMap(props) {
  const access = useReadAccessScope(props.projectId)
  if (!access.enabled || !props.documentId) return null
  return (
    <MiniMap
      key={JSON.stringify([access.key, props.documentId])}
      {...props}
      accessKey={access.key}
    />
  )
}
