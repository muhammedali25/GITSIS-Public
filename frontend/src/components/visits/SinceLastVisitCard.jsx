import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getProjectVisitSummary, markProjectVisited } from '../../services/visitSummaryService.js'
import { Button } from '../ui/Button.jsx'
import { formatDateTime } from '../../utils/format.js'

const RECENT_LIMIT = 5
const COUNT_LABELS = [
  ['changedRequirements', 'visit.requirements'],
  ['changedTests', 'visit.tests'],
  ['newFindings', 'visit.findings'],
  ['newBaselines', 'visit.baselines'],
]

const lostAccess = (error) => [401, 403, 404].includes(error?.status)

function UpdateList({ title, rows }) {
  if (!rows.length) return null
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-semibold text-ui-text-2">{title}</h3>
      <ul className="mt-1 space-y-1 text-sm text-ui-text [overflow-wrap:anywhere]">
        {rows.map(({ id, code, label, hint }) => (
          <li key={id} className="flex flex-wrap items-baseline gap-x-2">
            {code && <span className="font-mono text-xs font-semibold">{code}</span>}
            {label && <span>{label}</span>}
            {hint && <span className="text-xs text-ui-text-2">{hint}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function VisitDetails({ data }) {
  const { t } = useLang()
  const { changedItems = [], newFindings = [], newBaselines = [] } = data
  if (!changedItems.length && !newFindings.length && !newBaselines.length) return null

  return (
    <details className="mt-3 border-t border-ui-line pt-2">
      <summary className="ui-focus w-fit cursor-pointer rounded text-sm font-semibold text-ui-accent">
        {t('visit.details')}
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <UpdateList
          title={t('visit.changedItems')}
          rows={changedItems.map(({ entityType, id, code, title }) => ({
            id: `${entityType}:${id}`,
            code,
            label: title,
          }))}
        />
        <UpdateList
          title={t('visit.findings')}
          rows={newFindings.map(({ id, code, itemCode }) => ({ id, code, label: itemCode }))}
        />
        <UpdateList
          title={t('visit.baselines')}
          rows={newBaselines.map(({ id, name, documentCode, awaitingMySignature }) => ({
            id,
            code: documentCode,
            label: name,
            hint: awaitingMySignature ? t('visit.awaitingSignature') : null,
          }))}
        />
      </div>
    </details>
  )
}

function VisitSummary({ projectId }) {
  const { t, lang } = useLang()
  const titleId = useId()
  const [state, setState] = useState({ status: 'loading' })
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [markStatus, setMarkStatus] = useState('idle')
  const markRequest = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    getProjectVisitSummary(projectId, { limit: RECENT_LIMIT, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setState(
          data?.projectId === projectId ? { status: 'ready', data } : { status: 'unavailable' },
        )
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ status: lostAccess(error) ? 'unavailable' : 'error' })
      })
    return () => controller.abort()
  }, [projectId, loadAttempt])

  useLayoutEffect(() => () => markRequest.current?.abort(), [])

  const dismiss = async () => {
    if (state.status !== 'ready' || markRequest.current) return
    const controller = new AbortController()
    markRequest.current = controller
    setMarkStatus('pending')
    try {
      const reply = await markProjectVisited(projectId, controller.signal)
      if (!controller.signal.aborted)
        setMarkStatus(reply?.projectId === projectId ? 'dismissed' : 'error')
    } catch (error) {
      if (!controller.signal.aborted) setMarkStatus(lostAccess(error) ? 'dismissed' : 'error')
    } finally {
      markRequest.current = null
    }
  }

  if (state.status === 'unavailable' || markStatus === 'dismissed') return null

  const data = state.data
  const work = data?.work?.total
  const since = data?.since ? new Date(data.since) : null
  const timeLabel =
    data?.sinceSource === 'default'
      ? t('visit.defaultWindow')
      : since && !Number.isNaN(since.valueOf())
        ? t('visit.since', {
            date: formatDateTime(since),
          })
        : null

  return (
    <section
      aria-labelledby={titleId}
      className="mb-3 min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={titleId} className="text-base font-semibold text-ui-text">
            {t('visit.title')}
          </h2>
          {timeLabel && <p className="text-xs text-ui-text-2">{timeLabel}</p>}
        </div>
        {state.status === 'ready' && (
          <Button
            size="sm"
            disabled={markStatus === 'pending'}
            aria-busy={markStatus === 'pending'}
            className="motion-reduce:transition-none"
            onClick={dismiss}
          >
            {t(markStatus === 'pending' ? 'visit.marking' : 'visit.mark')}
          </Button>
        )}
      </div>
      {state.status === 'loading' && (
        <p role="status" className="mt-2 text-sm text-ui-text-2">
          {t('visit.loading')}
        </p>
      )}
      {state.status === 'error' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-ui-err">
            {t('visit.loadError')}
          </p>
          <Button
            size="sm"
            className="motion-reduce:transition-none"
            onClick={() => {
              setState({ status: 'loading' })
              setLoadAttempt((n) => n + 1)
            }}
          >
            {t('visit.retry')}
          </Button>
        </div>
      )}
      {markStatus === 'error' && (
        <p role="alert" className="mt-2 text-sm text-ui-err">
          {t('visit.markError')}
        </p>
      )}
      {data && (
        <>
          {data.counts?.total > 0 ? (
            <dl className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
              {COUNT_LABELS.map(([key, label]) => (
                <div key={key} className="rounded-md bg-ui-surface-2 px-2.5 py-2 text-sm">
                  <dt className="text-xs text-ui-text-2">{t(label)}</dt>
                  <dd className="font-semibold tabular-nums text-ui-text">
                    {(data.counts[key] ?? 0).toLocaleString(lang)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 text-sm text-ui-text-2">{t('visit.empty')}</p>
          )}
          {work && (work.now > 0 || work.delta) ? (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-ui-text-2">
              <span>{t('visit.work', { count: work.now.toLocaleString(lang) })}</span>
              {Number.isFinite(work.delta) && (
                <span className="rounded bg-ui-surface-2 px-1.5 py-0.5 text-xs">
                  {t('visit.workDelta', {
                    count: new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' }).format(
                      work.delta,
                    ),
                  })}
                </span>
              )}
            </p>
          ) : null}
          <VisitDetails data={data} />
        </>
      )}
    </section>
  )
}

export default function SinceLastVisitCard({ projectId, userId, membershipKey }) {
  if (!projectId || !userId) return null
  return (
    <VisitSummary key={JSON.stringify([projectId, userId, membershipKey])} projectId={projectId} />
  )
}
