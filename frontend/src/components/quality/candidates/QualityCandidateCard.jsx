import { useId } from 'react'
import { Badge, Button } from '../../ui/index.js'
import { useT } from '../../rich/useT.js'

const ruleKey = (rule) => `qa.candidates.${rule}`

function EvidenceExcerpt({ excerpt, highlight }) {
  if (typeof excerpt?.text !== 'string') return null
  const { text, start, end } = excerpt
  return (
    <p className="whitespace-pre-wrap break-words rounded-md bg-ui-surface-2 p-2 text-sm text-ui-text">
      {Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      start < end &&
      end <= text.length &&
      highlight ? (
        <>
          {text.slice(0, start)}
          <mark className="rounded bg-ui-warn-bg px-0.5 font-semibold text-ui-text underline decoration-2 underline-offset-2">
            {text.slice(start, end)}
          </mark>
          {text.slice(end)}
        </>
      ) : (
        text
      )}
    </p>
  )
}

function Source({ endpoint, evidence, heading, hrefOf, onPropose, busy, highlight }) {
  const t = useT()
  const headingId = useId()
  const itemLabel = endpoint.title || endpoint.code || t('qa.candidates.untitled')
  const href = hrefOf?.(endpoint)
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-2 rounded-md border border-ui-line px-3 py-2"
    >
      <h4 id={headingId} className="text-xs font-semibold text-ui-text-2">
        {heading}
      </h4>
      <p className="break-words text-sm font-semibold text-ui-text">
        {endpoint.code && endpoint.title && (
          <span className="mr-2 font-mono text-ui-accent-soft-fg">{endpoint.code}</span>
        )}
        {itemLabel}
      </p>
      <EvidenceExcerpt excerpt={evidence?.excerpt} highlight={highlight} />
      <div className="flex flex-wrap items-center gap-2">
        {href && (
          <a
            className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg underline"
            href={href}
            aria-label={`${t('qa.candidates.openItem')} ${itemLabel}`}
          >
            {t('qa.candidates.openItem')}
          </a>
        )}
        {onPropose && endpoint.entityType === 'requirement' && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`${t('qa.candidates.propose')} ${itemLabel}`}
            onClick={() => onPropose(endpoint)}
            disabled={busy}
          >
            {t('qa.candidates.propose')}
          </Button>
        )}
      </div>
    </section>
  )
}

export const decisionLabel = (candidate) =>
  candidate.status === 'waived'
    ? 'qa.candidates.restore'
    : ['numeric', 'polarity', 'acronym'].includes(candidate.rule)
      ? 'qa.candidates.waiveContradiction'
      : 'qa.candidates.waiveGap'

export default function QualityCandidateCard({ candidate, hrefOf, onPropose, onDecide, busy }) {
  const t = useT()
  const { rule, status, a, b, evidence, decision, canDecide } = candidate
  const isStale = status === 'stale'
  const sourceProps = {
    hrefOf,
    onPropose: isStale ? null : onPropose,
    busy,
    highlight: rule !== 'lowOverlap',
  }
  return (
    <article className="min-w-0 space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="break-words text-sm font-bold text-ui-text">{t(ruleKey(rule))}</h3>
          {evidence?.topic && (
            <p className="break-words text-sm text-ui-text-2">{evidence.topic}</p>
          )}
        </div>
        <Badge tone={isStale || status === 'waived' ? 'warn' : 'neutral'}>
          {t(ruleKey(status))}
        </Badge>
      </div>
      {isStale && <p className="text-sm text-ui-text-2">{t('qa.candidates.staleEvidence')}</p>}
      {evidence?.visibleOnly && (
        <p className="text-sm text-ui-text-2">{t('qa.candidates.visibleOnly')}</p>
      )}
      <div className={`grid min-w-0 gap-2 ${b ? 'md:grid-cols-2' : ''}`}>
        <Source
          {...sourceProps}
          endpoint={a}
          evidence={evidence?.a}
          heading={t(b ? 'qa.candidates.sideA' : 'qa.candidates.source')}
        />
        {b && (
          <Source
            {...sourceProps}
            endpoint={b}
            evidence={evidence?.b}
            heading={t('qa.candidates.sideB')}
          />
        )}
      </div>
      {decision?.reason && (
        <p className="whitespace-pre-wrap break-words text-sm text-ui-text-2">{decision.reason}</p>
      )}
      {canDecide && !isStale && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDecide(candidate)}>
          {t(decisionLabel(candidate))}
        </Button>
      )}
    </article>
  )
}
