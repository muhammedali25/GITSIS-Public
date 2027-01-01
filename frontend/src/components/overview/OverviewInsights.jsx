import Mark from '../common/Mark.jsx'
import { useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { OVERVIEW_INSIGHTS_STRINGS } from '../../i18n/overviewInsightsKeys.js'
import { formatDateTime } from '../../utils/format.js'
import { formatPercent } from '../../utils/percent.js'
import { stageText } from '../spec/docStage.js'
import { useReducedMotion } from './OverviewMotion.jsx'
import {
  datesInRange,
  documentComparison,
  dueDay,
  hasCount,
  METRICS,
  metricDelta,
  metricPercent,
  overviewHistory,
  shortDay,
  sparklinePoints,
} from './overviewCharts.js'
import SearchSelect from '../common/SearchSelect.jsx'

const DOCUMENT_STATES = ['draft', 'inReview', 'completed', 'obsolete']
const dayLabel = shortDay
const quiet = 'text-[13px] text-ui-text-2'
const tableClass =
  'w-full border-collapse text-left text-[13px] [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-1.5 [&_:is(td,th):first-child]:pl-0 [&_:is(td,th):last-child]:pr-0'
const rowClass = 'border-b border-ui-line'

function InsightPanel({ title, children }) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 rounded-xl border border-ui-line bg-ui-surface p-4"
    >
      <h3 id={id} className="mb-3 text-[13px] font-semibold text-ui-text">
        {title}
      </h3>
      {children}
    </section>
  )
}

function DocName({ id, title, onNavigate }) {
  if (!id || !onNavigate) return title
  return (
    <button
      type="button"
      className="ui-focus break-words text-left text-ui-accent-soft-fg hover:underline"
      onClick={() => onNavigate('spec-document', new URLSearchParams({ doc: id }).toString())}
    >
      {title}
    </button>
  )
}

function Sparkline({ series, metric, baseline, label, descriptionId, motion }) {
  const chart = useRef(null)
  const reduced = useReducedMotion(chart)
  const points = sparklinePoints(series, metric)
  if (!points.length) return null
  let previous = null
  const path = points
    .map((point) => {
      const segment = point ? `${previous ? 'L' : 'M'} ${point.x} ${point.y}` : ''
      previous = point
      return segment
    })
    .join(' ')
  return (
    <svg
      ref={chart}
      role="img"
      aria-label={label}
      aria-describedby={descriptionId}
      viewBox="0 0 120 36"
      className="mt-2 h-9 w-full text-ui-accent"
    >
      <path
        d={path}
        className={reduced || motion === 'reduced' ? undefined : 'ov-line'}
        pathLength="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {points.filter(Boolean).map(({ day, x, y }) => (
        <circle key={day} cx={x} cy={y} r={day === baseline?.day ? 3.5 : 1.7} fill="currentColor" />
      ))}
    </svg>
  )
}

function History({ data, from, to, comparisonDay, t, number, signed, motion }) {
  const tableLabel = useId()
  const { series, latest, baseline } = overviewHistory(data, { from, to, comparisonDay })
  return (
    <InsightPanel title={t('history')}>
      {!latest ? (
        <p className={quiet}>
          {t(
            data.scope === 'mine'
              ? 'historyMine'
              : data.availability?.history
                ? 'historyEmpty'
                : 'historyUnavailable',
          )}
        </p>
      ) : (
        <>
          <dl className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <div className="flex flex-wrap gap-x-2">
              <dt className={quiet}>{t('latest')}</dt>
              <dd>
                <time dateTime={latest.day}>{dayLabel(latest.day)}</time>
              </dd>
            </div>
            {baseline && (
              <div className="flex flex-wrap gap-x-2">
                <dt className={quiet}>{t('comparison')}</dt>
                <dd>
                  <time dateTime={baseline.day}>{dayLabel(baseline.day)}</time>
                </dd>
              </div>
            )}
          </dl>
          {!baseline && (
            <p className="mb-3 text-sm text-ui-text-2">
              {t(comparisonDay ? 'comparisonEmpty' : 'priorEmpty')}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {METRICS.map((metric) => {
              const delta = metricDelta(latest, baseline, metric)
              return (
                <div key={metric} className="min-w-0">
                  <h4 className="text-sm font-medium">{t(metric)}</h4>
                  <p className="text-[17px] font-semibold leading-6 tabular-nums">
                    {number(latest[metric])}
                  </p>
                  {delta !== null && (
                    <p className={quiet}>{t('delta', { value: signed.format(delta) })}</p>
                  )}
                  <Sparkline
                    motion={motion}
                    series={series}
                    metric={metric}
                    baseline={baseline}
                    label={t('chart', { metric: t(metric) })}
                    descriptionId={tableLabel}
                  />
                </div>
              )
            })}
          </div>
          <details className="mt-3 text-sm">
            <summary id={tableLabel} className="ui-focus cursor-pointer text-ui-accent">
              {t('historyTable')}
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className={tableClass}>
                <caption className="sr-only">{t('historyTable')}</caption>
                <thead>
                  <tr className={rowClass}>
                    <th scope="col">{t('date')}</th>
                    {METRICS.map((metric) => (
                      <th key={metric} scope="col">
                        {t(metric)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {series.map((row) => (
                    <tr key={row.day} className={rowClass}>
                      <th scope="row">
                        <time dateTime={row.day}>{dayLabel(row.day)}</time>
                      </th>
                      {METRICS.map((metric) => (
                        <td key={metric}>{number(row[metric])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </InsightPanel>
  )
}

function Targets({ data, t, percent }) {
  const id = useId()
  const counts = data.availability?.aggregates ? data.counts : null
  return (
    <InsightPanel title={t('targets')}>
      {data.targetScope === 'personal-view' && (
        <p className="mb-3 text-sm text-ui-text-2">{t('personalTargets')}</p>
      )}
      <dl className="space-y-3">
        {[
          ['coverage', 'covered', 'coverageExpected', 'coverage'],
          ['verification', 'verified', 'requirements', 'verified'],
        ].map(([key, countKey, denominator, targetKey]) => {
          const value = metricPercent(counts?.[countKey], counts?.[denominator])
          const target = data.targets?.[targetKey]
          const targetId = `${id}-${key}`
          return (
            <div key={key}>
              <dt className="font-medium">{t(key)}</dt>
              <dd className="flex items-center gap-3 text-sm">
                <strong>{percent(value)}</strong>
                <span id={targetId} className={quiet}>
                  {target == null ? t('targetUnset') : `${t('target')} ${percent(target)}`}
                </span>
              </dd>
              {value !== null && (
                <meter
                  className="ot-cubuk mt-1 w-full accent-ui-accent"
                  min="0"
                  max="100"
                  value={value}
                  aria-label={t(key)}
                  aria-describedby={targetId}
                />
              )}
            </div>
          )
        })}
      </dl>
    </InsightPanel>
  )
}

function DocumentStatus({ counts, t, number }) {
  // Tek durum varsa çubuk bir şey anlatmaz; sayılar yeter.
  const spread = DOCUMENT_STATES.filter((status) => counts?.[status] > 0).length > 1
  return (
    <InsightPanel title={t('documents')}>
      {counts?.documents === 0 ? (
        <p className={quiet}>{t('noDocuments')}</p>
      ) : (
        <dl className="space-y-2">
          {DOCUMENT_STATES.map((status) => {
            const count = counts?.[status]
            const value = metricPercent(count, counts?.documents)
            return (
              <div key={status} className="text-sm">
                <div className="flex justify-between gap-2">
                  <dt>{t(status)}</dt>
                  <dd>{number(count)}</dd>
                </div>
                {value !== null && spread && (
                  <meter
                    className="ot-cubuk w-full accent-ui-accent"
                    min="0"
                    max="100"
                    value={value}
                    aria-label={t(status)}
                  />
                )}
              </div>
            )
          })}
        </dl>
      )}
    </InsightPanel>
  )
}

function Approvals({ approvals, t, translate, onNavigate, number }) {
  return (
    <InsightPanel title={t('approval')}>
      {!approvals?.length ? (
        <p className={quiet}>{t('approvalEmpty')}</p>
      ) : (
        <ul className="divide-y divide-ui-line">
          {approvals.map(({ documentId, title, total, decided, status, stage }) => {
            const percent = metricPercent(decided, total)
            const unit = ['review', 'control'].includes(stage) ? 'responseCount' : 'approvalCount'
            const label =
              hasCount(total) && hasCount(decided)
                ? t(unit, { total: number(total), decided: number(decided) })
                : t('unknown')
            const state = status === 'open' ? 'inReview' : status
            const statusLabel = DOCUMENT_STATES.includes(state) ? t(state) : t('unknown')
            return (
              <li key={documentId} className="py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <DocName id={documentId} title={title} onNavigate={onNavigate} />
                  <span className={quiet}>{stage ? stageText(stage, translate) : statusLabel}</span>
                </div>
                <p className={quiet}>{label}</p>
                {percent !== null && (
                  <progress
                    className="ot-cubuk w-full accent-ui-accent"
                    aria-label={title}
                    aria-valuetext={label}
                    value={decided}
                    max={total}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </InsightPanel>
  )
}

function PendingChanges({ documents, total, t, number, onNavigate }) {
  const pending = documents
    .filter((doc) => hasCount(doc.pendingChanges) && doc.pendingChanges > 0)
    .sort((a, b) => b.pendingChanges - a.pendingChanges)
  return (
    <InsightPanel title={t('pending')}>
      {total === 0 ? (
        <p className={quiet}>{t('pendingEmpty')}</p>
      ) : (
        <>
          <p className="mb-1 text-[17px] font-semibold leading-6 tabular-nums">{number(total)}</p>
          {pending.length > 0 && (
            <ul className="divide-y divide-ui-line text-sm">
              {pending.map(({ id, title, pendingChanges }) => (
                <li key={id} className="flex justify-between gap-2 py-2">
                  <DocName id={id} title={title} onNavigate={onNavigate} />
                  <span className="tabular-nums">{number(pendingChanges)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </InsightPanel>
  )
}

function Quality({ documents, available, t, number, onNavigate }) {
  const max = Math.max(1, ...documents.map((doc) => doc.qualityIssues).filter(hasCount))
  return (
    <InsightPanel title={t('quality')}>
      {!available ? (
        <p className={quiet}>{t('qualityUnavailable')}</p>
      ) : !documents.length ? (
        <p className={quiet}>{t('noDocuments')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <caption className="sr-only">{t('quality')}</caption>
            <thead>
              <tr className={rowClass}>
                <th scope="col">{t('document')}</th>
                <th scope="col">{t('count')}</th>
              </tr>
            </thead>
            <tbody>
              {documents.map(({ id, title, qualityIssues }) => (
                <tr key={id} className={rowClass}>
                  <th scope="row" className="font-medium">
                    <DocName id={id} title={title} onNavigate={onNavigate} />
                  </th>
                  <td className="tabular-nums">
                    <span
                      className="inline-block rounded-md border border-ui-line px-2 py-1"
                      style={
                        qualityIssues > 0
                          ? {
                              backgroundColor: `rgb(var(--ui-warn) / ${0.08 + (qualityIssues / max) * 0.2})`,
                            }
                          : undefined
                      }
                    >
                      {number(qualityIssues)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </InsightPanel>
  )
}

function Deadlines({ rows, t, onNavigate }) {
  const days = new Map()
  for (const row of rows) {
    if (!days.has(row.day)) days.set(row.day, [])
    days.get(row.day).push(row)
  }
  return (
    <InsightPanel title={t('calendar')}>
      {!days.size ? (
        <p className={quiet}>{t('deadlineEmpty')}</p>
      ) : (
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[...days].map(([day, deadlines]) => (
            <li key={day} className="min-w-0 rounded-lg border border-ui-line bg-ui-surface-2 p-2">
              <time className="block font-semibold" dateTime={day}>
                {dayLabel(day)}
              </time>
              <ul className="mt-1 space-y-1 text-sm">
                {deadlines.map(({ id, documentId, title }) => (
                  <li key={id}>
                    <DocName id={documentId} title={title} onNavigate={onNavigate} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </InsightPanel>
  )
}

function Activity({ rows, t, translate, onNavigate }) {
  return (
    <InsightPanel title={t('activity')}>
      {!rows.length ? (
        <p className={quiet}>{t('activityEmpty')}</p>
      ) : (
        <ol className="space-y-3 border-l border-ui-line pl-4">
          {rows.map(({ id, timestamp, message, action, documentId }) => {
            const key = `audit.action.${action}`
            const actionLabel = translate(key)
            return (
              <li key={id} className="text-sm">
                <time className="block text-xs text-ui-text-2" dateTime={timestamp}>
                  {formatDateTime(timestamp)}
                </time>
                <span className="block font-medium">
                  {actionLabel === key ? t('documentActivity') : actionLabel}
                </span>
                {message && (
                  <p>
                    <DocName id={documentId} title={message} onNavigate={onNavigate} />
                  </p>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </InsightPanel>
  )
}

function DocumentComparison({ documents, approvals, onNavigate, t, number, percent }) {
  const [selected, setSelected] = useState([])
  const hint = useId()
  const limit = 3
  const byId = new Map(documents.map((doc) => [doc.id, doc]))
  const picked = selected.map((id) => byId.get(id)).filter(Boolean)
  const options = documents.filter((doc) => !selected.includes(doc.id))
  return (
    <InsightPanel title={t('compareDocuments')}>
      {!documents.length ? (
        <p className={quiet}>{t('noDocuments')}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchSelect
              aria-label={t('addComparison')}
              aria-describedby={hint}
              className="ui-focus max-w-full rounded-lg border border-ui-line bg-ui-surface px-2 py-1 text-sm disabled:opacity-60"
              value=""
              disabled={picked.length >= limit || !options.length}
              onChange={(event) => {
                const id = event.target.value
                if (byId.has(id))
                  setSelected((current) =>
                    current.length < limit && !current.includes(id) ? [...current, id] : current,
                  )
              }}
            >
              <option value="" disabled>
                {t('addComparison')}
              </option>
              {options.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {[doc.code, doc.title].filter(Boolean).join(' · ')}
                </option>
              ))}
            </SearchSelect>
            <p id={hint} className={quiet}>
              {t('comparisonLimit')}
            </p>
          </div>
          {picked.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className={tableClass}>
                <caption className="sr-only">{t('compareDocuments')}</caption>
                <thead>
                  <tr className={rowClass}>
                    <th scope="col">{t('metric')}</th>
                    {picked.map(({ id, title }) => (
                      <th key={id} scope="col" className="min-w-28">
                        <span>{title}</span>
                        <button
                          type="button"
                          aria-label={t('removeComparison', { document: title })}
                          className="ui-focus ml-1 rounded-md px-1 text-ui-text-2"
                          onClick={() =>
                            setSelected((current) => current.filter((item) => item !== id))
                          }
                        >
                          <Mark>×</Mark>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {documentComparison(picked, approvals).map(
                    ({ metric, values, percentage, max }) => (
                      <tr key={metric} className={rowClass}>
                        <th scope="row">
                          {t(metric)}
                          <span className="block text-xs font-normal text-ui-text-2">
                            {t('scale', { max: percentage ? percent(max) : number(max) })}
                          </span>
                        </th>
                        {picked.map(({ id, title }, index) => {
                          const value = values[index]
                          const shown = percentage ? percent(value) : number(value)
                          const label = t('compareMetric', {
                            document: title,
                            metric: t(metric),
                            value: shown,
                          })
                          return (
                            <td key={id} className="tabular-nums">
                              {onNavigate ? (
                                <button
                                  type="button"
                                  aria-label={label}
                                  className="ui-focus text-ui-accent-soft-fg hover:underline"
                                  onClick={() =>
                                    onNavigate(
                                      'spec-document',
                                      new URLSearchParams({ doc: id }).toString(),
                                    )
                                  }
                                >
                                  {shown}
                                </button>
                              ) : (
                                shown
                              )}
                              {value !== null && (
                                <meter
                                  className="ot-cubuk block w-full accent-ui-accent"
                                  min="0"
                                  max={max}
                                  value={value}
                                  aria-label={label}
                                />
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </InsightPanel>
  )
}

export default function OverviewInsights({ data, from, to, comparisonDay, onNavigate, motion }) {
  const { lang, t: translate } = useLang()
  const id = useId()
  if (!data) return null
  const dictionary = OVERVIEW_INSIGHTS_STRINGS[lang]
  const t = (name, values = {}) => {
    const key = `ovi.${name}`
    const translated = translate(key, values)
    if (translated !== key) return translated
    return dictionary[key].replace(/\{(\w+)\}/g, (_, token) => String(values[token] ?? ''))
  }
  const whole = new Intl.NumberFormat(lang)
  const ratio = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 })
  const signed = new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' })
  const number = (value) => (hasCount(value) ? whole.format(value) : t('unknown'))
  const percent = (value) =>
    hasCount(value) && value <= 100 ? formatPercent(ratio.format(value), lang) : t('unknown')
  const first = from || data.range?.from
  const last = to || data.range?.to
  const documents = data.documents ?? []
  const comparisonScope = JSON.stringify([
    data.project?.id,
    data.scope,
    documents.map(({ id }) => id).sort(),
  ])
  return (
    <section aria-labelledby={id} data-motion={motion} className="space-y-6">
      <h2 id={id} className="text-sm font-semibold">
        {t('title')}
      </h2>
      <History
        motion={motion}
        data={data}
        from={first}
        to={last}
        comparisonDay={comparisonDay}
        t={t}
        number={number}
        signed={signed}
      />
      <p className="text-xs text-ui-text-2">{t('nowNote')}</p>
      <DocumentComparison
        key={comparisonScope}
        documents={documents}
        approvals={data.approvals}
        onNavigate={onNavigate}
        t={t}
        number={number}
        percent={percent}
      />
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <Targets data={data} t={t} percent={percent} />
        <DocumentStatus counts={data.counts} t={t} number={number} />
        <Approvals
          approvals={data.approvals}
          t={t}
          translate={translate}
          number={number}
          onNavigate={onNavigate}
        />
        <PendingChanges
          documents={documents}
          total={data.counts?.pendingChanges}
          t={t}
          number={number}
          onNavigate={onNavigate}
        />
        <Quality
          documents={documents}
          available={data.availability?.quality}
          t={t}
          number={number}
          onNavigate={onNavigate}
        />
        <Deadlines
          rows={datesInRange(data.deadlines, 'dueAt', first, last, dueDay)}
          t={t}
          onNavigate={onNavigate}
        />
        <Activity
          rows={datesInRange(data.activity, 'timestamp', first, last).reverse()}
          t={t}
          translate={translate}
          onNavigate={onNavigate}
        />
      </div>
    </section>
  )
}
