import { useId, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { getDocumentReadiness } from '../../../services/documentInsightsService.js'
import { errorText } from '../../../utils/errors.js'
import { Badge, Button, Select } from '../../ui/index.js'
import { readinessDestination } from './readinessDestination.js'
import useDocumentInsight from './useDocumentInsight.js'

const FIRST_PAGE = { check: '', offset: 0, history: [] }
const severity = (blocking) => (blocking ? 'di.readiness.blocking' : 'di.readiness.warning')
const labelOf = (check, lang) => check.label?.[lang] || check.label?.tr || check.code

function totalsOf(checks) {
  let blockers = 0
  let warnings = 0
  for (const check of checks) {
    if (check.blocking) blockers += check.count
    else warnings += check.count
  }
  return { blockers, warnings }
}

function CheckSummary({ checks, empty, t }) {
  const { blockers, warnings } = totalsOf(checks)
  // Yazısı olmayan dokümanda denetlenecek madde de yoktur, "engel yok" yanıltır.
  if (empty)
    return (
      <Badge tone="neutral" glyph="–" data-testid="readiness-summary">
        {t('di.readiness.empty')}
      </Badge>
    )
  return (
    <span className="inline-flex flex-wrap gap-1" data-testid="readiness-summary">
      <Badge tone={blockers ? 'err' : 'ok'} glyph={blockers ? '!' : '✓'}>
        {blockers ? t('di.readiness.blockers', { n: blockers }) : t('di.readiness.noBlockers')}
      </Badge>
      {warnings > 0 && (
        <Badge tone="warn" glyph="◐">
          {t('di.readiness.warnings', { n: warnings })}
        </Badge>
      )}
    </span>
  )
}

function IssueRow({ issue, checkLabel, onGoTo, t }) {
  const destination = readinessDestination(issue.goTo)
  const text = (
    <>
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <Badge tone={issue.blocking ? 'err' : 'warn'} glyph={issue.blocking ? '!' : '◐'}>
          {t(severity(issue.blocking))}
        </Badge>
        <span className="text-[11px] font-medium text-ui-text-2">{checkLabel}</span>
      </span>
      <span className="block min-w-0 break-words text-xs font-semibold text-ui-text">
        {[issue.findingCode || issue.code, issue.title].filter(Boolean).join(' · ') || checkLabel}
      </span>
      {(issue.text || issue.message || issue.meaningLabel) && (
        <span className="block break-words text-xs text-ui-text-2">
          {issue.text || issue.message || issue.meaningLabel}
        </span>
      )}
      {issue.visibleOnly && (
        <span className="block text-[11px] text-ui-text-3">
          {t('di.readiness.visibleWorkflow')}
        </span>
      )}
      {issue.approvalGate && (
        <span className="block text-[11px] text-ui-text-3">{t('di.readiness.qualityGate')}</span>
      )}
    </>
  )
  const box = 'block w-full min-w-0 space-y-1 rounded-md border px-2 py-1.5 text-left'
  return (
    <li>
      {destination && onGoTo ? (
        <button
          type="button"
          className={`ui-focus ${box} border-ui-line bg-ui-surface hover:border-ui-accent`}
          onClick={() => onGoTo(destination)}
        >
          {text}
        </button>
      ) : (
        <div className={`${box} border-ui-line bg-ui-surface`}>{text}</div>
      )}
    </li>
  )
}

function ReadinessBody({ data, loading, error, retry, page, setPage, onGoTo, t, lang }) {
  const filterId = useId()
  const checks = data?.checks || []
  const issues = data?.issues || []
  const labels = new Map(checks.map((check) => [check.code, labelOf(check, lang)]))
  const nextOffset = data?.nextOffset
  const hasNext = Number.isInteger(nextOffset) && nextOffset > page.offset
  const hasPrevious = page.history.length > 0

  const previous = () => {
    if (hasPrevious) {
      setPage({ ...page, offset: page.history.at(-1), history: page.history.slice(0, -1) })
    }
  }
  const next = () => {
    if (hasNext) setPage({ ...page, offset: nextOffset, history: [...page.history, page.offset] })
  }

  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs text-ui-text-3" data-testid="readiness-visible-only">
        {t('di.readiness.visibleOnly')}
      </p>
      {data && checks.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-44">
            <label htmlFor={filterId} className="block text-xs font-semibold text-ui-text-2">
              {t('di.readiness.filter')}
            </label>
            <Select
              id={filterId}
              value={page.check}
              onChange={(event) => setPage({ ...FIRST_PAGE, check: event.target.value })}
            >
              <option value="">{t('di.readiness.allChecks')}</option>
              {checks.map((check) => (
                <option key={check.code} value={check.code}>
                  {t('di.readiness.checkOption', {
                    label: labels.get(check.code),
                    n: check.count,
                    severity: t(severity(check.blocking)),
                  })}
                </option>
              ))}
            </Select>
          </div>
          {(hasPrevious || hasNext) && (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" onClick={previous} disabled={!hasPrevious || loading}>
                {t('di.readiness.previous')}
              </Button>
              <Button size="sm" onClick={next} disabled={!hasNext || loading}>
                {t('di.readiness.next')}
              </Button>
            </div>
          )}
        </div>
      )}
      {loading && (
        <p role="status" className="text-xs text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {error && (
        <div className="space-y-1">
          <p role="alert" className="break-words text-xs text-ui-err">
            {errorText(error, t)}
          </p>
          <Button size="sm" onClick={retry}>
            {t('app.retry')}
          </Button>
        </div>
      )}
      {!loading && data && !issues.length && (
        <p role="status" className="text-xs text-ui-text-3">
          {t('di.readiness.none')}
        </p>
      )}
      {!loading && issues.length > 0 && (
        <>
          <p role="status" className="text-xs text-ui-text-3">
            {t('di.readiness.range', {
              from: data.offset + 1,
              to: data.offset + issues.length,
              total: data.total,
            })}
          </p>
          <ul className="space-y-1.5" data-testid="readiness-issues">
            {issues.map((issue, index) => (
              <IssueRow
                key={`${data.offset + index}:${issue.check}:${issue.entityId}`}
                issue={issue}
                checkLabel={labels.get(issue.check) || issue.check}
                onGoTo={onGoTo}
                t={t}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Readiness({ projectId, documentId, accessKey, onGoTo, compact, refreshKey, className }) {
  const { t, lang } = useLang()
  const [page, setPage] = useState(FIRST_PAGE)
  const state = useDocumentInsight(getDocumentReadiness, {
    projectId,
    documentId,
    accessKey,
    refreshKey,
    check: page.check,
    offset: page.offset,
  })
  const summary = state.data && (
    <CheckSummary checks={state.data.checks || []} empty={state.data.empty} t={t} />
  )
  const body = <ReadinessBody {...state} {...{ page, setPage, onGoTo, t, lang }} />

  if (compact) {
    return (
      <details className={`min-w-0 ${className}`} data-testid="baseline-readiness">
        <summary className="ui-focus w-fit cursor-pointer rounded-md border border-ui-line bg-ui-surface px-2 py-1 text-xs font-semibold text-ui-text hover:border-ui-accent">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {t('di.readiness.title')}
            {summary}
          </span>
        </summary>
        <div className="mt-1.5 max-h-[45vh] overflow-y-auto rounded-md border border-ui-line bg-ui-surface-2 p-2.5">
          {body}
        </div>
      </details>
    )
  }
  return (
    <section
      aria-label={t('di.readiness.title')}
      data-testid="baseline-readiness"
      className={`min-w-0 space-y-2 rounded-md border border-ui-line bg-ui-surface-2 p-2.5 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="text-xs font-bold text-ui-text">{t('di.readiness.title')}</h3>
        {summary}
      </div>
      {body}
    </section>
  )
}

function Mark({ projectId, documentId, accessKey, refreshKey }) {
  const { t } = useLang()
  const { data, error } = useDocumentInsight(getDocumentReadiness, {
    projectId,
    documentId,
    accessKey,
    refreshKey,
    check: '',
    offset: 0,
  })
  if (error)
    return (
      <Badge tone="neutral" data-testid="readiness-summary" title={errorText(error, t)}>
        ?
      </Badge>
    )
  if (!data) return null
  const { blockers, warnings } = totalsOf(data.checks || [])
  const blockerText = blockers
    ? t('di.readiness.blockers', { n: blockers })
    : t('di.readiness.noBlockers')
  const warningText = warnings ? t('di.readiness.warnings', { n: warnings }) : ''
  const [tone, glyph, text] = data.empty
    ? ['neutral', '–', t('di.readiness.empty')]
    : blockers
      ? ['err', '!', blockerText]
      : warnings
        ? ['warn', '◐', warningText]
        : ['ok', '✓', t('di.readiness.ready')]
  const detail = data.empty ? text : [blockerText, warningText].filter(Boolean).join(' · ')
  return (
    <Badge
      tone={tone}
      glyph={glyph}
      data-testid="readiness-summary"
      title={`${t('di.readiness.title')}: ${detail}`}
    >
      {text}
    </Badge>
  )
}

/** Baseline düğmesinin içindeki tek rozet: engel, yoksa uyarı, yoksa "Hazır". Döküm ipucundadır. */
export function ReadinessMark({ projectId, documentId, refreshKey }) {
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !documentId) return null
  return (
    <Mark
      key={JSON.stringify([access.key, documentId])}
      accessKey={access.key}
      {...{ projectId, documentId, refreshKey }}
    />
  )
}

export default function BaselineReadiness({
  projectId,
  documentId,
  onGoTo,
  compact = false,
  refreshKey,
  className = '',
}) {
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !documentId) return null
  return (
    <Readiness
      key={JSON.stringify([access.key, documentId])}
      accessKey={access.key}
      {...{ projectId, documentId, onGoTo, compact, refreshKey, className }}
    />
  )
}
