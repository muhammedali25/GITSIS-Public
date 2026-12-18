import { useLayoutEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { getItemTimeline } from '../../services/itemTimelineService.js'
import { Badge, Button } from '../ui/index.js'
import { auditText } from '../../utils/serverText.js'
import { formatDate, formatDateTime } from '../../utils/format.js'

export const TIMELINE_KINDS = [
  'version',
  'vote',
  'workflow',
  'review',
  'finding',
  'verdict',
  'proposal',
  'changeRequest',
  'testRun',
  'defect',
  'baseline',
  'suspect',
  'thread',
  'structure',
]

const INITIAL_REQUEST = { kind: null, cursor: null }
const EMPTY_RESULT = { request: null, events: [], nextCursor: null, error: null, snapshot: null }

function localized(t, key, vars) {
  const text = t(key, vars)
  return text === key ? null : text
}

function actionLabel(t, event) {
  return localized(t, `itemTimeline.${event.kind}.${event.action}`, {
    n: event.version,
    from: event.revertedFromVersion,
  })
}

function eventDetails(event, t, lang) {
  const codeAndTitle = [event.code, event.title].filter(Boolean).join(' · ')
  switch (event.kind) {
    case 'version':
      return [actionLabel(t, event), event.changedByName, event.changeNote]
    case 'vote':
      return [localized(t, `itemTimeline.vote.${event.decision}`), event.voterName, event.comment]
    case 'workflow':
      return [
        [event.fromState, event.toState].filter(Boolean).join(' → '),
        event.actorName,
        event.reason,
      ]
    case 'review':
      return [codeAndTitle, actionLabel(t, event)]
    case 'finding':
      return [event.code, event.authorName, event.text]
    case 'verdict':
      return [
        event.code,
        event.userName,
        localized(t, `review.verdict.${event.verdict}`),
        event.verdictComment,
      ]
    case 'proposal':
      return [event.code, actionLabel(t, event), event.decidedByName || event.proposerName]
    case 'changeRequest':
      return [codeAndTitle, actionLabel(t, event)]
    case 'testRun':
      return [
        event.testCode,
        localized(t, `s10.cyc.row.${event.result}`),
        event.executedByName,
        event.build,
        event.environment,
      ]
    case 'defect':
      return [codeAndTitle, localized(t, `s10.def.status.${event.status}`)]
    case 'baseline':
      return [
        event.name,
        event.documentVersionLabel || event.label,
        localized(t, `bl.sig.status.${event.signatureStatus}`),
      ]
    case 'suspect':
      return [actionLabel(t, event), event.originCode, event.clearResolution]
    case 'thread':
      return [actionLabel(t, event), event.createdByName, event.anchorQuote]
    case 'structure':
      return [auditText(event.message, t, lang), event.actorName, event.reason]
    default:
      return []
  }
}

// Keep page and event order. The local day must match the displayed timestamp.
function groupByDay(events) {
  const days = new Map()
  for (const event of events) {
    const at = event.at ? new Date(event.at) : null
    const date = Number.isFinite(at?.getTime()) ? at : null
    const key = date?.toDateString() ?? 'unknown'
    if (!days.has(key)) days.set(key, { key, date, rows: [] })
    days.get(key).rows.push({ event, date })
  }
  return [...days.values()]
}

function TimelineEvent({ event, date, t, lang }) {
  const [lead, ...details] = eventDetails(event, t, lang)
  const description = details.filter(Boolean).join(' · ')
  return (
    <li className="relative min-w-0 border-l border-ui-line pb-3 pl-4">
      <span
        aria-hidden="true"
        className="absolute -left-1 top-2 h-2 w-2 rounded-full border border-ui-field bg-ui-surface"
      />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge>{t(`itemTimeline.kind.${event.kind}`)}</Badge>
        {date && (
          <time dateTime={event.at} className="text-xs text-ui-text-3">
            {formatDateTime(date)}
          </time>
        )}
      </div>
      {lead && <p className="mt-1 break-words text-[13px] font-medium text-ui-text">{lead}</p>}
      {description && (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-ui-text-2">
          {description}
        </p>
      )}
    </li>
  )
}

function ItemTimeline({ projectId, entityType, entityId }) {
  const { lang, t } = useLang()
  const [request, setRequest] = useState(INITIAL_REQUEST)
  const [result, setResult] = useState(EMPTY_RESULT)

  useLayoutEffect(() => {
    const controller = new AbortController()
    const { kind, cursor } = request
    getItemTimeline(projectId, entityType, entityId, {
      types: kind ? [kind] : undefined,
      cursor,
      signal: controller.signal,
    })
      .then(({ events, nextCursor, counts, total, redacted }) => {
        if (controller.signal.aborted) return
        // Older redacted DTOs carry a category/date. Never render those rows.
        const visible = events.filter(
          (event) => TIMELINE_KINDS.includes(event.kind) && !event.redacted,
        )
        setResult((previous) => ({
          request,
          events: cursor ? [...previous.events, ...visible] : visible,
          nextCursor,
          error: null,
          snapshot: kind || cursor ? previous.snapshot : { counts, total, redacted },
        }))
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const unavailable = error.status === 404 || error.status === 403 || error.status === 401
        setResult((previous) => ({
          ...(unavailable || !cursor ? EMPTY_RESULT : previous),
          snapshot: unavailable ? null : previous.snapshot,
          request,
          error: unavailable ? 'unavailable' : 'error',
        }))
      })
    return () => controller.abort()
  }, [entityId, entityType, projectId, request])

  const pending = result.request !== request
  const sameFilter = result.request?.kind === request.kind
  const events = sameFilter ? result.events : []
  const error = pending ? null : result.error
  const { snapshot } = result
  const counts = snapshot?.counts
  const redacted = snapshot?.redacted ?? 0

  return (
    <section aria-label={t('itemTimeline.tab')} className="min-w-0 space-y-3 p-3">
      {snapshot && (
        <div role="group" aria-label={t('itemTimeline.filters')} className="flex flex-wrap gap-1.5">
          {[null, ...TIMELINE_KINDS.filter((kind) => counts[kind] > 0)].map((kind) => (
            <Button
              key={kind || 'all'}
              variant={request.kind === kind ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={request.kind === kind}
              onClick={() => {
                if (request.kind !== kind) setRequest({ kind, cursor: null })
              }}
            >
              {t(kind ? `itemTimeline.kind.${kind}` : 'itemTimeline.all')}{' '}
              {kind ? counts[kind] : snapshot.total}
            </Button>
          ))}
        </div>
      )}
      {redacted > 0 && (
        <p className="text-xs text-ui-text-3" data-testid="timeline-redacted">
          {t(redacted === 1 ? 'itemTimeline.redacted.one' : 'itemTimeline.redacted.many', {
            n: redacted,
          })}
        </p>
      )}
      {events.length > 0 && (
        <div aria-busy={pending} className="space-y-2" data-testid="timeline-events">
          {groupByDay(events).map(({ key, date, rows }) => (
            <section key={key}>
              <h3 className="mb-2 text-xs font-bold text-ui-text-2">
                {date ? formatDate(date) : t('ux262.e.unknownDate')}
              </h3>
              <ol className="ml-1.5">
                {rows.map(({ event, date }, index) => (
                  <TimelineEvent
                    key={`${event.kind}:${event.at}:${index}`}
                    event={event}
                    date={date}
                    t={t}
                    lang={lang}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      {pending && (
        <p role="status" className="text-xs text-ui-text-3">
          {t('itemTimeline.loading')}
        </p>
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-[13px] text-ui-err">
            {t(`itemTimeline.${error}`)}
          </p>
          <Button
            size="sm"
            onClick={() => setRequest(snapshot ? { ...request } : { ...INITIAL_REQUEST })}
          >
            {t('itemTimeline.retry')}
          </Button>
        </div>
      )}
      {!pending && !error && !events.length && (
        <p role="status" className="text-[13px] text-ui-text-3">
          {t(request.kind ? 'itemTimeline.filteredEmpty' : 'itemTimeline.empty')}
        </p>
      )}
      {sameFilter && !error && result.nextCursor && (
        <Button
          size="sm"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) setRequest({ kind: request.kind, cursor: result.nextCursor })
          }}
        >
          {t('itemTimeline.more')}
        </Button>
      )}
    </section>
  )
}

export default function TimelineTab({ projectId, entityType, entityId, itemVersion }) {
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !entityId || !['requirement', 'testcase'].includes(entityType)) return null

  return (
    <ItemTimeline
      key={JSON.stringify([access.key, entityType, entityId, itemVersion])}
      projectId={projectId}
      entityType={entityType}
      entityId={entityId}
    />
  )
}
