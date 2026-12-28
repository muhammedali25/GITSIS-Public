import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { getProjectVisitSummary, markProjectVisited } from '../../services/visitSummaryService.js'
import HeadingHelp from '../common/HeadingHelp.jsx'
import { IconChevron } from '../common/Icons.jsx'
import { CARD, CARD_LINK, CARD_TITLE } from '../overview/overviewClasses.js'
import { formatDateTime } from '../../utils/format.js'
import { useVisitSlot } from './visitSlot.js'

const RECENT_LIMIT = 5
const COUNT_LABELS = [
  ['changedDocuments', 'visit.documents'],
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
      <ul className="mt-1 text-[13px] text-ui-text [overflow-wrap:anywhere]">
        {rows.map(({ id, code, label, hint, onOpen }) => {
          const name = (
            <>
              {code && <span className="min-w-12 whitespace-nowrap font-semibold">{code}</span>}
              {label && <span>{label}</span>}
            </>
          )
          return (
            <li key={id} className="flex min-h-6 flex-wrap items-center gap-x-2">
              {onOpen ? (
                <button
                  type="button"
                  className="ui-focus flex flex-wrap items-center gap-x-2 rounded text-start text-ui-accent-soft-fg hover:underline"
                  onClick={onOpen}
                >
                  {name}
                </button>
              ) : (
                name
              )}
              {hint && <span className="text-xs text-ui-text-2">{hint}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function documentHint({ action, actorName, isNew }, t) {
  const key = `audit.action.${action}`
  const known = t(key)
  // Ad son işlemi yapanındır. Yeni dokümanı onaylayan kişi onu oluşturmuş gibi yazılmaz.
  const created = isNew && (!action || action === 'DOCUMENT_CREATE')
  const text = created ? t('visit.docNew') : known === key ? t('visit.docChanged') : known
  return [actorName, text].filter(Boolean).join(' · ')
}

function VisitDetails({ data, onNavigate }) {
  const { t } = useLang()
  const { changedDocuments = [], changedItems = [], newFindings = [], newBaselines = [] } = data
  if (![changedDocuments, changedItems, newFindings, newBaselines].some((rows) => rows.length))
    return null

  return (
    <details className="group mt-3 min-w-0">
      <summary className={`${CARD_LINK} -ml-2`}>
        {t('visit.details')}
        <IconChevron
          size={14}
          className="-mr-[3px] shrink-0 rotate-90 group-open:-rotate-90"
          aria-hidden="true"
        />
      </summary>
      <div className="ov-columns mt-3 grid gap-y-3 md:grid-cols-2">
        <UpdateList
          title={t('visit.documents')}
          rows={changedDocuments.map((doc) => ({
            id: doc.documentId,
            code: doc.code,
            label: doc.title,
            hint: documentHint(doc, t),
            onOpen:
              onNavigate &&
              (() => onNavigate('spec-document', `doc=${encodeURIComponent(doc.documentId)}`)),
          }))}
        />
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

function VisitSummary({ projectId, onNavigate }) {
  const { t, lang } = useLang()
  const titleId = useId()
  const slot = useVisitSlot()
  const [state, setState] = useState({ status: 'loading' })
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [markStatus, setMarkStatus] = useState('idle')
  const markRequest = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    getProjectVisitSummary(projectId, { limit: RECENT_LIMIT, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        if (data?.projectId !== projectId) setState({ status: 'unavailable' })
        else if (!Number.isSafeInteger(data.counts?.total) || data.counts.total < 0)
          setState({ status: 'error' })
        else setState({ status: 'ready', data })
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

  const card = (
    <section aria-labelledby={titleId} className={`${CARD} ${slot ? '' : 'mb-3'}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="-my-1 flex min-w-0 flex-wrap items-center gap-x-2">
          <HeadingHelp title={t('visit.title')} help={t('visit.scope')}>
            <h2 id={titleId} className={CARD_TITLE}>
              {t('visit.title')}
            </h2>
          </HeadingHelp>
          {timeLabel && <p className="text-xs text-ui-text-2">{timeLabel}</p>}
        </div>
        {state.status === 'ready' && (
          <button
            type="button"
            disabled={markStatus === 'pending'}
            aria-busy={markStatus === 'pending'}
            className={`${CARD_LINK} -mx-2 disabled:cursor-default disabled:text-ui-text-3`}
            onClick={dismiss}
          >
            {t(markStatus === 'pending' ? 'visit.marking' : 'visit.mark')}
          </button>
        )}
      </div>
      {state.status === 'loading' && (
        // Sayılar ve altındaki satır gelince kart uzamasın diye yerleri şimdiden ayrılır.
        <p
          role="status"
          className="mt-3 h-[3.25rem] text-[13px] leading-5 text-ui-text-2 max-sm:h-auto"
        >
          <span className="gx-wait">{t('visit.loading')}</span>
        </p>
      )}
      {state.status === 'error' && (
        <div className="mt-3 flex min-h-5 flex-wrap items-center gap-2">
          <p role="alert" className="text-[13px] text-ui-err">
            {t('visit.loadError')}
          </p>
          <button
            type="button"
            className={CARD_LINK}
            onClick={() => {
              setState({ status: 'loading' })
              setLoadAttempt((n) => n + 1)
            }}
          >
            {t('visit.retry')}
          </button>
        </div>
      )}
      {markStatus === 'error' && (
        <p role="alert" className="mt-3 text-[13px] text-ui-err">
          {t('visit.markError')}
        </p>
      )}
      {data && (
        <>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[13px] leading-5">
            {data.counts?.total > 0 ? (
              <dl className="flex flex-wrap gap-x-6 gap-y-1">
                {COUNT_LABELS.map(([key, label]) => {
                  const count = data.counts[key] ?? 0
                  return (
                    <div
                      key={key}
                      className={`flex items-baseline gap-1.5 ${count ? 'text-ui-text' : 'text-ui-text-3'}`}
                    >
                      <dt>{t(label)}</dt>
                      <dd className={`tabular-nums ${count ? 'font-semibold' : ''}`}>
                        {count.toLocaleString(lang)}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            ) : (
              <p className="text-ui-text-2">{t('visit.empty')}</p>
            )}
            {work && (work.now > 0 || work.delta) ? (
              <p className="flex flex-wrap items-baseline gap-x-2 text-ui-text-2">
                <span>{t('visit.work', { count: work.now.toLocaleString(lang) })}</span>
                {Number.isFinite(work.delta) && (
                  <span className="text-xs">
                    {t('visit.workDelta', {
                      count: new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' }).format(
                        work.delta,
                      ),
                    })}
                  </span>
                )}
              </p>
            ) : null}
          </div>
          <VisitDetails data={data} onNavigate={onNavigate} />
        </>
      )}
    </section>
  )
  return slot ? createPortal(card, slot) : card
}

export default function SinceLastVisitCard({ projectId, userId, membershipKey, onNavigate }) {
  if (!projectId || !userId) return null
  return (
    <VisitSummary
      key={JSON.stringify([projectId, userId, membershipKey])}
      projectId={projectId}
      onNavigate={onNavigate}
    />
  )
}
